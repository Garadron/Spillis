# © 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi LICENSE e LICENZA.md.
"""The automatic test of Spillis: a fake video and a fake microphone, in a throwaway data folder.

Checks: the page opens with no errors; the tutorial starts by itself the first time, walks every step on a real
button (bubble fully on screen, lit area visible), and never again (also in a fresh browser); a video loads; a take is
recorded, saved and survives a reload; Annulla works; the export makes an mp4. Screenshots day and night.

    python -I tests\\prova_spillis.py
"""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8749
URL = f'http://127.0.0.1:{PORT}/'
SHOTS = os.path.join(ROOT, 'docs', 'screenshot')
ok = True


def check(cond, what):
    global ok
    print(('OK   ' if cond else 'NO   ') + what)
    ok = ok and bool(cond)


def main():
    data = tempfile.mkdtemp(prefix='spillis-prova-')
    video = os.path.join(data, 'prova.mp4')
    subprocess.run([shutil.which('ffmpeg') or 'ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i',
                    'testsrc=size=640x360:rate=25:duration=8', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=8',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', video], check=True)
    env = dict(os.environ, SPILLIS_DATI=data, SPILLIS_PORTA=str(PORT))
    srv = subprocess.Popen([sys.executable, '-I', os.path.join(ROOT, 'spillis', 'server.py'), '--no-window'], env=env)
    os.makedirs(SHOTS, exist_ok=True)
    try:
        for _ in range(50):
            try:
                urllib.request.urlopen(URL + 'api/ping', timeout=1)
                break
            except OSError:
                time.sleep(0.1)
        with sync_playwright() as pw:
            b = pw.chromium.launch(args=['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
                                         '--autoplay-policy=no-user-gesture-required'])
            ctx = b.new_context(viewport={'width': 1400, 'height': 900}, permissions=['microphone'])
            pg = ctx.new_page()
            errors = []
            pg.on('pageerror', lambda e: errors.append(str(e)))
            pg.goto(URL)
            pg.wait_for_selector('#tour:not([hidden])', timeout=5000)
            check(True, 'il tutorial parte da solo la prima volta')
            steps = pg.evaluate('PASSI.length')
            for i in range(steps):
                pg.wait_for_timeout(350)  # the lit area slides into place
                info = pg.evaluate("""() => { const b = document.getElementById('tour-bolla').getBoundingClientRect();
                    const l = document.getElementById('tour-luce').getBoundingClientRect();
                    const inside = b.left >= 0 && b.top >= 0 && b.right <= innerWidth && b.bottom <= innerHeight;
                    const overlap = !(b.right <= l.left || b.left >= l.right || b.bottom <= l.top || b.top >= l.bottom);
                    return {inside, overlap, w: l.width, h: l.height, el: PASSI[passo].el,
                            exists: !!document.getElementById(PASSI[passo].el)}; }""")
                check(info['exists'] and info['w'] > 10 and info['h'] > 10, f"passo {i + 1}: il tasto «{info['el']}» c'è")
                check(info['inside'] and not info['overlap'], f'passo {i + 1}: la bolla è intera e non copre il tasto')
                pg.click('#t-avanti')
            check(pg.is_hidden('#tour'), 'il tutorial si chiude alla fine')
            pg.reload()
            pg.wait_for_timeout(800)
            check(pg.is_hidden('#tour'), 'alla seconda apertura il tutorial non parte')
            ctx2 = b.new_context(viewport={'width': 1400, 'height': 900})
            p2 = ctx2.new_page()
            p2.goto(URL)
            p2.wait_for_timeout(800)
            check(p2.is_hidden('#tour'), 'neanche in un browser nuovo')
            ctx2.close()

            check(pg.evaluate("document.querySelector('.cameo').naturalWidth > 0"), 'Spillo Pio fa il cameo nella schermata vuota')
            pg.click('#b-storia')
            pg.wait_for_selector('.storia img', timeout=3000)
            pg.wait_for_timeout(400)
            check(pg.evaluate("[...document.querySelectorAll('.storia img')].every(i => i.complete && i.naturalWidth > 0)"),
                  'la storia di Spillis mostra il disegno e la foto')
            pg.screenshot(path=os.path.join(SHOTS, 'storia.png'))
            pg.click('.finestra .b.primario')
            req = urllib.request.Request(URL + 'api/stato', data=b'{"tutorial_visto": "0.1.0"}', method='PUT')
            urllib.request.urlopen(req, timeout=3)
            pg.reload()
            pg.wait_for_timeout(800)
            check(pg.is_hidden('#tour') and pg.inner_text('#novita').strip() == '1 novità',
                  'dopo l\'aggiornamento il tutorial non parte e il tasto segna «1 novità»')
            pg.click('#b-tutorial')
            check('di 1' in pg.inner_text('#tour-bolla'), 'dal tasto si vede solo il passo nuovo')
            pg.click('#t-esci')
            pg.set_input_files('#file', video)
            pg.wait_for_function("document.getElementById('video').readyState >= 1", timeout=10000)
            check(pg.is_hidden('#vuoto'), 'il video si carica')
            pg.click('#b-metro')
            pg.uncheck('#conteggio')
            pg.click('#b-rec')
            pg.wait_for_timeout(2500)
            pg.click('#b-rec')
            pg.wait_for_function("S.p.tracce[0].clip.length === 1", timeout=5000)
            check(True, 'la ripresa compare sulla traccia')
            pg.wait_for_timeout(800)
            pid = pg.evaluate('S.p.id')
            saved = json.load(open(os.path.join(data, 'progetti', pid, 'progetto.json'), encoding='utf-8'))
            clip = saved['tracce'][0]['clip']
            check(len(clip) == 1 and os.path.exists(os.path.join(data, 'progetti', pid, 'riprese', clip[0]['file'])),
                  'la ripresa è salvata sul disco')
            pg.click('#b-traccia')
            pg.click('#b-rec')
            pg.wait_for_timeout(1500)
            pg.click('#b-rec')
            pg.wait_for_function("S.p.tracce[1] && S.p.tracce[1].clip.length === 1", timeout=5000)
            check(True, 'seconda voce registrata sulla seconda traccia')
            pg.click('#b-annulla')
            check(pg.evaluate('S.p.tracce[1].clip.length') == 0, 'Annulla toglie l\'ultima ripresa')
            pg.reload()
            pg.wait_for_function("S.p && S.p.tracce[0].clip.length === 1 && Object.keys(S.buf).length >= 1", timeout=8000)
            check(True, 'dopo aver riaperto, le riprese ci sono ancora')
            pg.evaluate("vai(1.0)")
            pg.wait_for_timeout(300)
            for tema in ('notte', 'giorno'):
                pg.evaluate(f"tema('{tema}')")
                pg.wait_for_timeout(300)
                pg.screenshot(path=os.path.join(SHOTS, f'pc-{tema}.png'))
            pg.set_viewport_size({'width': 420, 'height': 900})
            pg.wait_for_timeout(300)
            pg.screenshot(path=os.path.join(SHOTS, 'stretto-giorno.png'))
            pg.set_viewport_size({'width': 1400, 'height': 900})
            pg.click('#b-esporta')
            pg.wait_for_selector('#apri-esp', timeout=60000)
            out = os.listdir(os.path.join(data, 'esportati'))
            check(len(out) == 1 and out[0].endswith('.mp4'), 'l\'esportazione fa il video')
            check(not errors, 'nessun errore nella pagina' + (': ' + '; '.join(errors) if errors else ''))
            b.close()
    finally:
        srv.terminate()
        srv.wait(5)
        shutil.rmtree(data, ignore_errors=True)
    print('TUTTO BENE' if ok else 'QUALCOSA NON VA')
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
