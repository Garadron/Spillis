# © 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi LICENSE e LICENZA.md.
"""The optional AI of Spillis, all on this PC: Demucs parts the voice of a video from its music, Whisper writes its lines.

Nothing is downloaded until the person says yes in the page, after reading what it is for and how much it weighs. It
all goes in one folder (dati/ia: a Python of its own with PyTorch, Demucs and Whisper, and their models), so it goes away
in one go. The jobs run one at a time, at low priority, and wait while OBS is streaming: a live comes first. They are
written down (dati/lavori.json), so a new version of Spillis, or a restart of the PC, picks them up again.
"""
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import uuid

HERE = os.path.dirname(os.path.abspath(__file__))
WORKER = os.path.join(HERE, 'ia_lavoro.py')
NO_WINDOW = 0x08000000 if os.name == 'nt' else 0
LOW = 0x00000040 if os.name == 'nt' else 0          # IDLE_PRIORITY_CLASS: «bassa» in Task Manager
TORCH = '2.7.1'                                      # cu128 also runs the newest NVIDIA cards
DEMUCS = '4.0.1'
WHISPER = '20250625'
FINTA = os.environ.get('SPILLIS_IA_FINTA') == '1'    # the automatic test: the same jobs, without downloading any AI
PAUSA = float(os.environ.get('SPILLIS_IA_ATTESA') or 20)  # seconds between two looks at OBS while a job waits
ACTIVE = ('in coda', 'diretta', 'lavoro')
PARTS = ('separa', 'battute')                        # what can be installed: Demucs, Whisper
NEEDS = {'separa': 'separa', 'battute': 'battute'}   # the job and the part of the AI it needs


class Stopped(Exception):
    """A job stopped on purpose: by the person («Ferma»), or because a live began."""


# ---- is OBS streaming? Its own log says so: no password, no account, the same on every PC
def obs_logs():
    return os.environ.get('SPILLIS_OBS_LOG') or os.path.join(os.environ.get('APPDATA', ''), 'obs-studio', 'logs')


def obs_running():
    if os.environ.get('SPILLIS_OBS_LOG'):
        return True  # the test: its log says it all
    if os.name != 'nt':
        return False
    try:
        r = subprocess.run(['tasklist', '/FI', 'IMAGENAME eq obs64.exe', '/NH', '/FO', 'CSV'], capture_output=True,
                           text=True, errors='replace', timeout=10, creationflags=NO_WINDOW)
        return 'obs64.exe' in r.stdout.lower()
    except (OSError, subprocess.TimeoutExpired):
        return False


def in_diretta():
    """OBS is open and its newest log has «Streaming Start» after the last «Streaming Stop»."""
    d = obs_logs()
    try:
        newest = max((os.path.join(d, f) for f in os.listdir(d) if f.endswith('.txt')), key=os.path.getmtime)
        on = False
        with open(newest, encoding='utf-8', errors='replace') as f:
            for line in f:
                if '==== Streaming Start' in line:
                    on = True
                elif '==== Streaming Stop' in line:
                    on = False
    except (OSError, ValueError):
        return False
    return on and obs_running()


_GPU = []


def nvidia():
    """The NVIDIA card's name, or None: PyTorch for it is bigger, and much faster."""
    if FINTA:
        return None
    if not _GPU:
        found = None
        exe = shutil.which('nvidia-smi') or os.path.join(os.environ.get('SystemRoot', r'C:\Windows'), 'System32',
                                                         'nvidia-smi.exe')
        try:
            r = subprocess.run([exe, '--query-gpu=name', '--format=csv,noheader'], capture_output=True, text=True,
                               errors='replace', timeout=15, creationflags=NO_WINDOW)
            if r.returncode == 0 and r.stdout.strip():
                found = r.stdout.strip().splitlines()[0].strip()
        except (OSError, subprocess.TimeoutExpired):
            pass
        _GPU.append(found)
    return _GPU[0]


def whisper_model(gpu):
    """With a graphics card the big and fast «turbo»; on the processor alone the small one, which keeps up."""
    return 'turbo' if gpu else 'small'


def peso(parte, gpu, base):
    """What the download weighs: (download, on disk) in GB. base: PyTorch is already there."""
    torch = (0, 0) if base else ((3.4, 5.6) if gpu else (0.3, 0.9))
    own = {'separa': (0.1, 0.2), 'battute': ((1.7, 1.8) if gpu else (0.5, 0.6))}[parte]
    down, disk = torch[0] + own[0], torch[1] + own[1]
    return f'circa {misura(down * 1e9)} da scaricare ({misura(disk * 1e9)} sul disco)'


def misura(n):
    if n >= 1e9:
        return f'{n / 1e9:.1f} GB'.replace('.', ',')
    return f'{round(n / 1e8) * 100} MB' if n >= 1e8 else f'{max(1, round(n / 1e6))} MB'


def firma_video(path):
    try:
        st = os.stat(path)
        return f'{st.st_size}-{int(st.st_mtime)}'
    except OSError:
        return None


def kill_tree(p):
    if p.poll() is not None:
        return
    if os.name == 'nt':
        subprocess.run(['taskkill', '/T', '/F', '/PID', str(p.pid)], capture_output=True, creationflags=NO_WINDOW)
    else:
        p.kill()
    try:
        p.wait(5)  # its files are free again before anyone touches them
    except subprocess.TimeoutExpired:
        pass


class Lavori:
    """The queue of heavy jobs: download a part of the AI, part a video's voice from its music, write its lines."""

    def __init__(self, data, projects, ffmpeg, read_json, write_json):
        self.dir = os.path.join(data, 'ia')
        self.venv = os.path.join(self.dir, 'venv')
        self.py = os.path.join(self.venv, 'Scripts', 'python.exe') if os.name == 'nt' else \
            os.path.join(self.venv, 'bin', 'python')
        self.file = os.path.join(data, 'lavori.json')
        self.projects, self.ffmpeg = projects, ffmpeg
        self.read_json, self.write_json = read_json, write_json
        self.lock = threading.RLock()
        self.wake = threading.Event()
        self.closing = False
        self.current = None
        self.proc = None
        self.jobs = []
        for j in read_json(self.file, []):
            if isinstance(j, dict) and j.get('stato') in ACTIVE:  # left halfway: it starts again
                j.update(stato='in coda', fase='In coda', pct=None)
                self.jobs.append(j)
        threading.Thread(target=self._loop, daemon=True).start()

    # ---- what the page sees
    def ready_file(self, parte):
        return os.path.join(self.dir, parte + '.json')  # written once that part is installed and tested

    def pronta(self, parte='separa'):
        return os.path.exists(self.ready_file(parte)) and (FINTA or os.path.exists(self.py))

    def _result(self, pid, name, files, p=None):
        """A job's result for this project's video; None if there is none, or it belongs to an old video."""
        d = os.path.join(self.projects, pid)
        p = p or self.read_json(os.path.join(d, 'progetto.json'), {})
        r = self.read_json(os.path.join(d, name), None)
        if not isinstance(r, dict) or not p.get('video') or r.get('video') != p['video']:
            return None
        if r.get('firma') != firma_video(os.path.join(d, p['video'])):
            return None
        if not all(os.path.exists(os.path.join(d, 'separazione', r.get(k) or '-')) for k in files):
            return None
        return r

    def separazione(self, pid, p=None):
        return self._result(pid, 'separazione.json', ('voci', 'musica'), p)

    def battute(self, pid, p=None):
        return self._result(pid, 'battute.json', (), p)

    def stato(self, pid=None):
        gpu = nvidia()
        base = FINTA or os.path.isdir(os.path.join(self.venv, 'Lib', 'site-packages', 'torch'))
        with self.lock:
            jobs = [dict(j) for j in self.jobs if j['tipo'] == 'installa' or (pid and j.get('progetto') == pid)]
        out = {'pronta': {x: self.pronta(x) for x in PARTS}, 'gpu': gpu,
               'peso': {x: peso(x, gpu, base) for x in PARTS}, 'lavori': jobs}
        if pid:
            out['separazione'] = self.separazione(pid)
            out['trascrizione'] = self.battute(pid)
        return out

    # ---- what the page asks
    def chiedi(self, pid, tipo='separa'):
        """A job for this project; the download of the part of the AI it needs comes first, if it is not there yet."""
        if tipo not in NEEDS:
            raise ValueError('lavoro sconosciuto')
        parte = NEEDS[tipo]
        with self.lock:
            for j in self.jobs:
                if j['tipo'] == tipo and j.get('progetto') == pid and j['stato'] in ACTIVE:
                    return j
            if not self.pronta(parte) and not any(j['tipo'] == 'installa' and j.get('parte', 'separa') == parte
                                                  and j['stato'] in ACTIVE for j in self.jobs):
                self._new('installa', None, parte=parte)
            j = self._new(tipo, pid)
            self._save()
        self.wake.set()
        return j

    def subito(self, jid):
        """«Fallo adesso lo stesso»: the person knows a live is on, and wants it now (the download too)."""
        with self.lock:
            j = self._find(jid)
            if not j:
                raise ValueError('lavoro non trovato')
            for x in self.jobs:
                if x is j or (x['tipo'] == 'installa' and x['stato'] in ACTIVE):
                    x['subito'] = True
            self._save()
        self.wake.set()

    def ferma(self, jid):
        """«Ferma»: the job goes. Stopping a download also stops what was waiting for it."""
        with self.lock:
            j = self._find(jid)
            if not j:
                raise ValueError('lavoro non trovato')
            todo = [j]
            if j['tipo'] == 'installa':
                todo += [x for x in self.jobs if x['stato'] in ACTIVE and x['tipo'] != 'installa'
                         and NEEDS[x['tipo']] == j.get('parte', 'separa')]
            for x in todo:
                if x['stato'] in ACTIVE:
                    x.update(stato='fermato', fase='Fermato', pct=None, fermato=True, finito=time.time())
            if self.current in todo and self.proc:
                kill_tree(self.proc)
            self._save()
        self.wake.set()

    def dimentica(self, pid):
        """A new video in the project: the old voice, music and lines go, and so does a job still to do on it."""
        with self.lock:
            for x in self.jobs:
                if x.get('progetto') == pid and x['stato'] in ACTIVE:
                    x.update(stato='fermato', fase='Fermato: è arrivato un video nuovo', pct=None, fermato=True,
                             finito=time.time())
                    if self.current is x and self.proc:
                        kill_tree(self.proc)
            self._save()
        d = os.path.join(self.projects, pid)
        for name in ('separazione.json', 'battute.json'):
            try:
                os.remove(os.path.join(d, name))
            except OSError:
                pass
        shutil.rmtree(os.path.join(d, 'separazione'), ignore_errors=True)

    def cedi(self):
        """A new version of Spillis wants to take over: yes, unless a job is running right now."""
        with self.lock:
            if self.current:
                return False
            self.closing = True
        self.wake.set()
        return True

    # ---- inside
    def _new(self, tipo, pid, **extra):
        j = {'id': uuid.uuid4().hex[:10], 'tipo': tipo, 'progetto': pid, 'stato': 'in coda', 'fase': 'In coda',
             'pct': None, 'subito': False, 'errore': None, 'creato': time.time(), **extra}
        self.jobs.append(j)
        return j

    def _find(self, jid):
        return next((j for j in self.jobs if j['id'] == jid), None)

    def _save(self):
        with self.lock:
            # finished jobs stay a while for the page to see how they ended, then go
            now = time.time()
            self.jobs = [j for j in self.jobs if j['stato'] in ACTIVE or now - j.get('finito', now) < 600][-40:]
            self.write_json(self.file, [j for j in self.jobs if j['stato'] in ACTIVE])

    def _set(self, job, **kw):
        with self.lock:
            if job.get('fermato') and kw.get('stato') != 'fermato':
                return  # stopped: what the step still prints does not bring it back
            job.update(kw)
            if kw.get('stato') in ('fatto', 'errore', 'fermato'):
                job['finito'] = time.time()
            if 'stato' in kw:
                self._save()

    def _loop(self):
        while True:
            with self.lock:
                if self.closing:
                    return
                job = next((j for j in self.jobs if j['stato'] in ('in coda', 'diretta')), None)
            if not job:
                self.wake.wait(30)
                self.wake.clear()
                continue
            if not job['subito'] and in_diretta():
                if job['stato'] != 'diretta':
                    self._set(job, stato='diretta', pct=None,
                              fase='Sei in diretta: comincio da solo quando la diretta finisce.')
                self.wake.wait(PAUSA)
                self.wake.clear()
                continue
            with self.lock:
                if self.closing or job['stato'] not in ('in coda', 'diretta'):
                    continue
                self.current = job
                self._set(job, stato='lavoro', fase='Comincio', pct=0, errore=None)
            try:
                {'installa': self._install, 'separa': self._separate, 'battute': self._lines}[job['tipo']](job)
                self._set(job, stato='fatto', fase='Fatto', pct=100)
            except Stopped as e:
                if str(e) == 'diretta':
                    self._set(job, stato='diretta', pct=None,
                              fase='È cominciata una diretta: mi sono fermato, riprendo da solo quando finisce.')
            except Exception as e:  # noqa: BLE001 - shown in the page, in plain words
                self._set(job, stato='errore', pct=None, errore=str(e)[:400], fase='Non è andato')
                if job['tipo'] == 'installa':  # what was waiting for this part of the AI cannot go on without it
                    with self.lock:
                        for x in self.jobs:
                            if (x['tipo'] != 'installa' and x['stato'] in ('in coda', 'diretta')
                                    and NEEDS[x['tipo']] == job.get('parte', 'separa')):
                                self._set(x, stato='errore', pct=None, fase='Non è andato',
                                          errore='L\'IA non si è scaricata: ' + str(e)[:300])
            finally:
                with self.lock:
                    self.current, self.proc = None, None
                    self._save()

    def _run(self, job, cmd, read=None):
        """One step, at low priority. read(line) gets each line it prints. If a live begins (and the person did not
        say «adesso») it stops, and the job waits for the end of the live; «Ferma» stops it too."""
        env = dict(os.environ, PYTHONUTF8='1', PYTHONIOENCODING='utf-8',
                   TORCH_HOME=os.path.join(self.dir, 'modelli'), PIP_NO_INPUT='1')
        p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL,
                             env=env, text=True, encoding='utf-8', errors='replace', bufsize=1,
                             creationflags=NO_WINDOW | LOW)
        with self.lock:
            self.proc = p
        live = []

        def watch():
            while p.poll() is None:
                time.sleep(min(10.0, PAUSA))
                if p.poll() is None and not job.get('subito') and in_diretta():
                    live.append(True)
                    kill_tree(p)
                    return
        threading.Thread(target=watch, daemon=True).start()
        tail = []
        for line in p.stdout:
            line = line.rstrip()
            if not line:
                continue
            tail = (tail + [line])[-40:]
            if read:
                read(line)
        rc = p.wait()
        if job.get('fermato'):
            raise Stopped('fermato')
        if live:
            raise Stopped('diretta')
        if rc != 0:
            raise RuntimeError(self._why(tail))
        return tail

    @staticmethod
    def _why(tail):
        """The one line that says what went wrong, in the words we have."""
        for line in reversed(tail):
            if line.startswith('{"errore"'):
                try:
                    return str(json.loads(line)['errore'])[:300]
                except (ValueError, KeyError):
                    pass
            if 'No space left' in line or 'Errno 28' in line:
                return 'Il disco è pieno: libera un po\' di spazio e riprova.'
            if re.search(r'(ConnectionError|Max retries|getaddrinfo|timed out|NewConnectionError)', line):
                return 'Non riesco a scaricare: controlla la connessione a internet e riprova.'
            if line.startswith('ERROR:'):
                return line[6:].strip()[:300]
        return (tail[-1] if tail else 'errore sconosciuto')[:300]

    def _pip_progress(self, job, a, b, nome):
        def read(line):
            m = re.match(r'Progress (\d+) of (\d+)', line)
            if m:
                cur, tot = int(m.group(1)), int(m.group(2))
                if tot > 50e6:  # the big download gets a real bar
                    self._set(job, fase=f'Scarico {nome}: {misura(cur)} di {misura(tot)}', pct=a + (b - a) * cur / tot)
            elif line.startswith('Installing collected packages'):
                self._set(job, fase=f'Metto {nome} sul PC: ancora un momento', pct=b)
        return read

    def _worker_progress(self, job, a, b, fase, info=None):
        def read(line):
            if not line.startswith('{'):
                return
            try:
                msg = json.loads(line)
            except ValueError:
                return
            if 'pct' in msg:
                self._set(job, fase=fase, pct=a + (b - a) * float(msg['pct']) / 100)
            if 'fatto' in msg and info is not None:
                info.update(msg['fatto'])
        return read

    def _install(self, job):
        parte = job.get('parte', 'separa')
        gpu = nvidia()
        if FINTA:
            for i, fase in enumerate(('Preparo lo spazio per l\'IA', 'Scarico PyTorch, il motore dell\'IA',
                                      'Scarico ' + ('Demucs' if parte == 'separa' else 'Whisper'),
                                      'Scarico il modello', 'Provo che tutto funzioni')):
                self._set(job, fase=fase, pct=i * 20)
                time.sleep(0.25)
                if job.get('fermato'):
                    raise Stopped('fermato')
            os.makedirs(self.dir, exist_ok=True)
            self.write_json(self.ready_file(parte), {'finta': True, 'data': time.strftime('%Y-%m-%d %H:%M')})
            return
        if not os.path.exists(self.py):
            self._set(job, fase='Preparo lo spazio per l\'IA', pct=1)
            os.makedirs(self.dir, exist_ok=True)
            self._run(job, [sys.executable, '-m', 'venv', self.venv])
        pip = [self.py, '-m', 'pip', 'install', '--no-cache-dir', '--progress-bar', 'raw', '--disable-pip-version-check']
        index = 'https://download.pytorch.org/whl/' + ('cu128' if gpu else 'cpu')
        self._set(job, fase='Scarico PyTorch, il motore dell\'IA', pct=2)
        self._run(job, pip + [f'torch=={TORCH}', f'torchaudio=={TORCH}', '--index-url', index],
                  self._pip_progress(job, 2, 60, 'PyTorch, il motore dell\'IA'))
        info = {}
        if parte == 'separa':
            self._set(job, fase='Scarico Demucs', pct=60)
            self._run(job, pip + [f'demucs=={DEMUCS}'], self._pip_progress(job, 60, 70, 'Demucs'))
            self._set(job, fase='Scarico il modello che separa la voce', pct=70)
            self._run(job, [self.py, '-I', WORKER, 'modello'],
                      self._worker_progress(job, 70, 95, 'Scarico il modello che separa la voce'))
            self._set(job, fase='Provo che tutto funzioni', pct=95)
            self._run(job, [self.py, '-I', WORKER, 'prova'],
                      self._worker_progress(job, 95, 99, 'Provo che tutto funzioni', info))
            info.update(demucs=DEMUCS)
        else:
            self._set(job, fase='Scarico Whisper', pct=60)
            self._run(job, pip + [f'openai-whisper=={WHISPER}'], self._pip_progress(job, 60, 66, 'Whisper'))
            self._set(job, fase='Scarico il modello che ascolta le parole', pct=66)
            self._run(job, [self.py, '-I', WORKER, 'prova-battute', whisper_model(gpu)],
                      self._worker_progress(job, 66, 99, 'Scarico il modello che ascolta le parole', info))
        self.write_json(self.ready_file(parte), {'torch': TORCH, 'gpu': gpu, **info,
                                                 'data': time.strftime('%Y-%m-%d %H:%M')})

    def _video(self, job):
        pid = job['progetto']
        d = os.path.join(self.projects, pid)
        p = self.read_json(os.path.join(d, 'progetto.json'), {})
        if not p.get('video'):
            raise RuntimeError('Prima carica un video.')
        video = os.path.join(d, p['video'])
        firma = firma_video(video)
        if not firma:
            raise RuntimeError('Il video non c\'è più: caricalo di nuovo.')
        return pid, d, p, video, firma

    def _audio(self, job, src, raw, args):
        """The sound of src as raw float32 (args: channels and rate), through ffmpeg."""
        self._run(job, [self.ffmpeg, '-y', '-hide_banner', '-loglevel', 'error', '-i', src, '-vn', *args, '-f', 'f32le',
                        raw])
        if not os.path.exists(raw) or os.path.getsize(raw) < 4000:
            raise RuntimeError('Questo video non ha audio.')

    def _separate(self, job, lo=0.0, hi=100.0):
        pid, d, p, video, firma = self._video(job)
        if not self.pronta('separa'):
            raise RuntimeError('L\'IA non è ancora pronta: tocca di nuovo «Separa voce e musica».')

        def at(x):
            return lo + (hi - lo) * x / 100
        out = os.path.join(d, 'separazione')
        os.makedirs(out, exist_ok=True)
        raw = os.path.join(out, 'audio.f32')
        self._set(job, fase='Preparo l\'audio del video', pct=at(2))
        try:
            self._audio(job, video, raw, ['-ac', '2', '-ar', '44100'])
            info = {}
            cmd = [sys.executable, '-I', WORKER, 'finta', raw, out] if FINTA else \
                [self.py, '-I', WORKER, 'separa', raw, out]
            self._set(job, fase='Separo la voce dalla musica', pct=at(5))
            self._run(job, cmd, self._worker_progress(job, at(5), at(99), 'Separo la voce dalla musica', info))
        finally:
            try:
                os.remove(raw)
            except OSError:
                pass
        if job.get('fermato'):
            raise Stopped('fermato')
        self.write_json(os.path.join(d, 'separazione.json'),
                        {'video': p['video'], 'firma': firma, 'voci': 'voci.wav', 'musica': 'musica.wav',
                         'fatto': time.strftime('%Y-%m-%d %H:%M:%S'), **info})

    def _lines(self, job):
        """The lines of the video, written by Whisper. If Demucs is on the PC, Whisper hears the voice alone: it
        understands it much better than over the music, and makes nothing up when the music plays alone."""
        pid, d, p, video, firma = self._video(job)
        if not self.pronta('battute'):
            raise RuntimeError('L\'IA non è ancora pronta: tocca di nuovo «Scrivi le battute».')
        lo = 0.0
        if not self.separazione(pid, p) and self.pronta('separa'):
            try:
                self._separate(job, 0, 40)
                lo = 40.0
            except Stopped:
                raise
            except Exception:  # noqa: BLE001 - then Whisper hears the whole sound: still fine
                pass
        sep = self.separazione(pid, p)
        src = os.path.join(d, 'separazione', sep['voci']) if sep else video
        raw, out = os.path.join(d, 'battute.f32'), os.path.join(d, 'battute.tmp.json')
        self._set(job, fase='Preparo la voce' if sep else 'Preparo l\'audio del video', pct=lo + 2)
        model = whisper_model(nvidia())
        try:
            self._audio(job, src, raw, ['-ac', '1', '-ar', '16000'])
            info = {}
            cmd = [sys.executable, '-I', WORKER, 'finte-battute', raw, out] if FINTA else \
                [self.py, '-I', WORKER, 'battute', raw, out, model]
            fase = 'Ascolto e scrivo le battute'
            self._set(job, fase=fase, pct=lo + 5)
            self._run(job, cmd, self._worker_progress(job, lo + 5, 99, fase, info))
            got = self.read_json(out, None)
        finally:
            for f in (raw, out):
                try:
                    os.remove(f)
                except OSError:
                    pass
        if job.get('fermato'):
            raise Stopped('fermato')
        if not isinstance(got, dict) or not isinstance(got.get('battute'), list):
            raise RuntimeError('Whisper non ha scritto niente.')
        self.write_json(os.path.join(d, 'battute.json'),
                        {'video': p['video'], 'firma': firma, 'fonte': 'voci' if sep else 'video',
                         'lingua': got.get('lingua'), 'modello': info.get('modello', model),
                         'fatto': time.strftime('%Y-%m-%d %H:%M:%S'), 'battute': got['battute']})
