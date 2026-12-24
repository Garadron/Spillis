# © 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi LICENSE e LICENZA.md.
"""How far the picture (and the video's own sound) is from the timeline while playing. Not a pass/fail test: a ruler.

A throwaway Spillis with its own data folder and a video with a beep and a white flash at every second; no sound comes
out. It prints the picture minus the timeline, in milliseconds, right after the start and later on. Most of that number
is the time the sound takes to come out (the timeline is what is being prepared, the video's clock is what is heard),
and latenza() already counts it when it puts a take in its place: what matters is «il resto».

    python tests\\misura_tempo.py            (Edge, the one Spillis opens in; «chromium» for Playwright's own)
"""
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8747
URL = f'http://127.0.0.1:{PORT}/'
STARTS = (0, 3.37, 7.8, 0, 5.5)
MEASURE = '''async () => {
  const v = document.getElementById('video'), out = [];
  await suona();
  const t0 = performance.now();
  await new Promise((res) => {
    const f = () => {
      if (!v.paused) out.push([performance.now() - t0, (v.currentTime - posizione()) * 1000]);
      if (performance.now() - t0 < 5000) requestAnimationFrame(f); else res();
    };
    f();
  });
  const uscita = (S.ctx.baseLatency + S.ctx.outputLatency) * 1000;
  ferma();
  return [out, uscita];
}'''


def main():
    browser = sys.argv[1] if len(sys.argv) > 1 else 'msedge'
    data = tempfile.mkdtemp(prefix='spillis-tempo-')
    video = os.path.join(data, 'battiti.mp4')
    subprocess.run([shutil.which('ffmpeg') or 'ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i',
                    "color=black:s=640x360:r=30:d=20,drawbox=c=white:t=fill:enable='lt(mod(t,1),0.1)'",
                    '-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*1000*t)*lt(mod(t,1),0.02)':s=48000:d=20",
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '60', '-c:a', 'aac', '-shortest', video], check=True)
    env = dict(os.environ, SPILLIS_DATI=data, SPILLIS_PORTA=str(PORT), SPILLIS_IA_FINTA='1')
    srv = subprocess.Popen([sys.executable, '-I', os.path.join(ROOT, 'spillis', 'server.py'), '--no-window'], env=env)
    try:
        for _ in range(100):
            try:
                urllib.request.urlopen(URL + 'api/ping', timeout=1)
                break
            except OSError:
                time.sleep(0.1)
        seen = urllib.request.Request(URL + 'api/stato', data=b'{"tutorial_visto": "999.0.0"}', method='PUT')
        urllib.request.urlopen(seen, timeout=3)
        with sync_playwright() as pw:
            b = pw.chromium.launch(channel=None if browser == 'chromium' else browser,
                                   args=['--mute-audio', '--use-fake-device-for-media-stream',
                                         '--use-fake-ui-for-media-stream', '--autoplay-policy=no-user-gesture-required'])
            pg = b.new_context(permissions=['microphone'], viewport={'width': 1400, 'height': 900}).new_page()
            pg.goto(URL)
            pg.wait_for_function('!!S.p', timeout=15000)
            pg.set_input_files('#file', video)
            pg.wait_for_function("document.getElementById('video').readyState >= 1 && !!S.orig", timeout=20000)
            for start in STARTS:
                pg.evaluate(f'vai({start})')
                pg.wait_for_timeout(500)
                rows, out = pg.evaluate(MEASURE)

                def mean(a, z):
                    s = [d for t, d in rows if a <= t < z]
                    return sum(s) / len(s) if s else float('nan')
                print(f'da {start:4.1f} s, immagine meno timeline: subito {mean(100, 300):4.0f} ms, poi '
                      f'{mean(1000, 5000):4.0f} ms; il suono esce dopo {out:3.0f} ms; il resto {mean(1000, 5000) + out:4.0f} ms')
            b.close()
    finally:
        srv.terminate()
        srv.wait(10)
        shutil.rmtree(data, ignore_errors=True)


if __name__ == '__main__':
    main()
