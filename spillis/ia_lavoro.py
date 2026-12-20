# © 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi LICENSE e LICENZA.md.
"""The heavy work of Spillis' AI. It runs in the AI's own Python (dati/ia/venv), at low priority, started by ia.py,
and says how it is going in JSON lines on stdout: {"pct": 42.5} while it works, {"fatto": {...}} at the end.

    python -I ia_lavoro.py modello                    # downloads the model that parts the voice (once)
    python -I ia_lavoro.py prova                      # 3 seconds of noise through it: does everything work?
    python -I ia_lavoro.py separa <audio.f32> <dir>   # 44.1 kHz stereo float32 in; voci.wav and musica.wav out
    python -I ia_lavoro.py finta <audio.f32> <dir>    # the same two files without any AI (the automatic test)
"""
import json
import os
import sys
import time
import types
import wave
from array import array

SR = 44100
BLOCK = 240 * SR   # a few minutes at a time, so a long video does not fill the memory
OVERLAP = 4 * SR   # the blocks overlap and fade into each other: no seam in the voice
_last = [0.0]


def say(**kw):
    print(json.dumps(kw, ensure_ascii=False), flush=True)


def pct(p, force=False):
    now = time.monotonic()
    if force or now - _last[0] >= 0.4:
        _last[0] = now
        say(pct=round(max(0.0, min(100.0, p)), 1))


class _Pieces:
    """demucs.apply walks the pieces of the audio through tqdm: this counts them instead of drawing a bar."""
    hook = None

    def __init__(self, it, **_):
        self.it = list(it)

    def __iter__(self):
        n = max(1, len(self.it))
        for i, x in enumerate(self.it):
            if _Pieces.hook:
                _Pieces.hook(i / n)
            yield x
        if _Pieces.hook:
            _Pieces.hook(1.0)


class _Download:
    """torch.hub's download bar, as percentages."""

    def __init__(self, total=None, **_):
        self.total, self.n = total or 0, 0

    def update(self, n):
        self.n += n
        if self.total:
            pct(100 * self.n / self.total)

    def close(self):
        pass

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False


def model():
    """The voice specialist of htdemucs_ft, Meta's best Demucs: of its four fine-tuned models, the one whose whole
    weight is on the voice. Alone it parts the voice as well as all four, in a quarter of the time and download.
    If that cannot be found, plain htdemucs."""
    import yaml
    from demucs import pretrained
    name = 'htdemucs'
    try:
        with open(pretrained.REMOTE_ROOT / 'htdemucs_ft.yaml', encoding='utf-8') as f:
            bag = yaml.safe_load(f)
        for sig, w in zip(bag['models'], bag['weights']):
            w = [float(x) for x in w]
            if len(w) == 4 and w[3] > 0 and sum(w) == w[3]:  # all on the 4th source, the voice
                name = sig
    except Exception:  # noqa: BLE001 - an older or newer demucs: the plain model is fine
        pass
    m = pretrained.get_model(name)
    if 'vocals' not in m.sources or (name != 'htdemucs' and m.sources.index('vocals') != 3):
        name = 'htdemucs'
        m = pretrained.get_model(name)
    m.eval()
    return m, m.sources.index('vocals'), name


def device():
    import torch
    if torch.cuda.is_available():
        return 'cuda'
    torch.set_num_threads(max(1, (os.cpu_count() or 2) - 2))  # a little room for the music and the page
    return 'cpu'


def through(m, x, dev):
    """The model over one stretch of audio. If the graphics card runs out of memory, the processor takes over."""
    import torch
    from demucs.apply import apply_model
    try:
        with torch.no_grad():
            return apply_model(m, x[None], device=dev, shifts=1, split=True, overlap=0.25, progress=True,
                               num_workers=0)[0], dev
    except RuntimeError as e:
        if dev != 'cuda' or 'out of memory' not in str(e).lower():
            raise
        torch.cuda.empty_cache()
        return through(m, x, 'cpu')


def write_wav(path, x):
    """x: (channels, samples) float in -1..1, written as 16-bit PCM (through a .tmp: never half a file)."""
    import numpy as np
    data = (np.clip(x.T, -1.0, 1.0) * 32767.0).round().astype('<i2').tobytes()
    tmp = path + '.tmp'
    with wave.open(tmp, 'wb') as w:
        w.setnchannels(x.shape[0])
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data)
    os.replace(tmp, path)


def separa(src, out):
    import numpy as np
    import torch
    import demucs.apply
    t0 = time.monotonic()
    demucs.apply.tqdm = types.SimpleNamespace(tqdm=_Pieces)
    m, iv, name = model()
    dev = device()
    mix = np.fromfile(src, dtype='<f4')
    mix = mix[: len(mix) // 2 * 2].reshape(-1, 2).T.copy()  # (2, samples)
    n = mix.shape[1]
    if n < SR // 5:
        raise RuntimeError('L\'audio è troppo corto')
    blocks, a = [], 0
    while True:
        b = min(n, a + BLOCK)
        blocks.append((a, b))
        if b >= n:
            break
        a = b - OVERLAP
    total, done = sum(b - a for a, b in blocks), 0
    voice = np.zeros_like(mix)
    for k, (a, b) in enumerate(blocks):
        _Pieces.hook = lambda f, d=done, ln=b - a: pct(100 * (d + f * ln) / total)
        seg = torch.from_numpy(mix[:, a:b])
        ref = seg.mean(0)
        mu, sd = ref.mean(), ref.std() + 1e-8   # Demucs works on a normalised mix, as its own command does
        y, dev = through(m, (seg - mu) / sd, dev)
        v = (y[iv] * sd + mu).numpy()
        w = np.ones(b - a, dtype=np.float32)
        if k > 0:
            w[:OVERLAP] = np.linspace(0.0, 1.0, OVERLAP, dtype=np.float32)
        if k < len(blocks) - 1:
            w[-OVERLAP:] = np.linspace(1.0, 0.0, OVERLAP, dtype=np.float32)
        voice[:, a:b] += v * w
        done += b - a
    music = mix - voice  # the music is everything that is not the voice: together they give back the original
    peak = max(float(np.abs(voice).max()), float(np.abs(music).max()), 1e-9)
    gain = 1.0 / peak if peak > 0.999 else 1.0  # never clipped: both get the same small turn down
    write_wav(os.path.join(out, 'voci.wav'), voice * gain)
    write_wav(os.path.join(out, 'musica.wav'), music * gain)
    pct(100, True)
    say(fatto={'dispositivo': dev, 'modello': name, 'secondi': round(time.monotonic() - t0, 1),
               'durata': round(n / SR, 2)})


def finta(src, out):
    """The automatic test's stand-in: half of the mix in each file, so together they give back the original."""
    t0 = time.monotonic()
    a = array('f')
    with open(src, 'rb') as f:
        a.frombytes(f.read())
    if sys.byteorder != 'little':
        a.byteswap()
    half = array('h', (max(-32767, min(32767, int(v * 16383.5))) for v in a))
    for p in (20, 50, 80):
        pct(p, True)
        time.sleep(0.15)
    for name in ('voci.wav', 'musica.wav'):
        tmp = os.path.join(out, name + '.tmp')
        with wave.open(tmp, 'wb') as w:
            w.setnchannels(2)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes(half.tobytes())
        os.replace(tmp, os.path.join(out, name))
    say(fatto={'dispositivo': 'finto', 'modello': 'finto', 'secondi': round(time.monotonic() - t0, 1),
               'durata': round(len(a) / 2 / SR, 2)})


def scarica_modello():
    import torch.hub
    torch.hub.tqdm = _Download
    _, _, name = model()
    pct(100, True)
    say(fatto={'modello': name})


def prova():
    import numpy as np
    import torch
    import demucs.apply
    demucs.apply.tqdm = types.SimpleNamespace(tqdm=_Pieces)
    t0 = time.monotonic()
    m, iv, name = model()
    dev = device()
    x = torch.from_numpy((np.random.default_rng(0).standard_normal((2, 3 * SR)) * 0.1).astype('float32'))
    y, dev = through(m, x, dev)
    if tuple(y.shape[-2:]) != (2, 3 * SR) or not bool(torch.isfinite(y).all()):
        raise RuntimeError('il modello non ha dato un risultato valido')
    say(fatto={'dispositivo': dev, 'scheda': torch.cuda.get_device_name(0) if dev == 'cuda' else None,
               'modello': name, 'torch': torch.__version__, 'secondi': round(time.monotonic() - t0, 1)})


def main():
    what = sys.argv[1] if len(sys.argv) > 1 else ''
    try:
        if what == 'separa':
            separa(sys.argv[2], sys.argv[3])
        elif what == 'finta':
            finta(sys.argv[2], sys.argv[3])
        elif what == 'modello':
            scarica_modello()
        elif what == 'prova':
            prova()
        else:
            raise RuntimeError('lavoro sconosciuto: ' + what)
    except Exception as e:  # noqa: BLE001 - the server shows it in plain words
        say(errore=f'{type(e).__name__}: {e}'[:400])
        sys.exit(1)


if __name__ == '__main__':
    main()
