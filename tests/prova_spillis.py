# © 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi LICENSE e LICENZA.md.
"""The automatic test of Spillis: a fake video and a fake microphone, in a throwaway data folder.

Checks: the page opens with no errors; the tutorial starts by itself the first time, walks every step on a real
button (bubble fully on screen, lit area visible), and never again (also in a fresh browser); the microphone menu lists
the devices, the level moves, the choice is remembered, the 3-second check records and plays back; a video loads; a take
is recorded, saved and survives a reload; Annulla works; a new version arrives by itself (page and server); the export
makes an mp4. Screenshots day and night.

    python -I tests\\prova_spillis.py
"""
import json
import os
import shutil
import signal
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


def aspetta(pg, js, timeout=8000):
    """True when the condition comes true in time (a failed wait is a NO, not a crash)."""
    try:
        pg.wait_for_function(js, timeout=timeout)
        return True
    except Exception:
        return False


def ping():
    with urllib.request.urlopen(URL + 'api/ping', timeout=3) as r:
        return json.load(r)


def touch(*parts):
    os.utime(os.path.join(ROOT, 'spillis', *parts))


def main():
    data = tempfile.mkdtemp(prefix='spillis-prova-')
    video = os.path.join(data, 'prova.mp4')
    subprocess.run([shutil.which('ffmpeg') or 'ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i',
                    'testsrc=size=640x360:rate=25:duration=8', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=8',
                    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', video], check=True)
    env = dict(os.environ, SPILLIS_DATI=data, SPILLIS_PORTA=str(PORT))
    srv = subprocess.Popen([sys.executable, '-I', os.path.join(ROOT, 'spillis', 'server.py'), '--no-window'], env=env)
    os.makedirs(SHOTS, exist_ok=True)
    last_pid = None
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
            # the version before the newest step, and how many steps came after it
            prev, n_new = pg.evaluate("""() => { const vs = [...new Set(PASSI.map(p => p.v))].sort((a, b) => vNum(a) - vNum(b));
                const prev = vs[vs.length - 2]; return [prev, PASSI.filter(p => vNum(p.v) > vNum(prev)).length]; }""")
            req = urllib.request.Request(URL + 'api/stato', data=json.dumps({'tutorial_visto': prev}).encode(), method='PUT')
            urllib.request.urlopen(req, timeout=3)
            pg.reload()
            pg.wait_for_timeout(800)
            check(pg.is_hidden('#tour') and pg.inner_text('#novita').strip() == f'{n_new} novità',
                  f'dopo l\'aggiornamento il tutorial non parte e il tasto segna «{n_new} novità»')
            pg.click('#b-tutorial')
            check(f'di {n_new}' in pg.inner_text('#tour-bolla'), 'dal tasto si vedono solo i passi nuovi')
            pg.click('#t-esci')

            # microphone and headphones
            check(aspetta(pg, 'S.micStream && S.livelloMax > 0.01'), 'il microfono si accende da solo e il livello si muove')
            check(aspetta(pg, "parseFloat(document.querySelector('#mic-livello div').style.width) > 1"), 'la barra del livello si muove sullo schermo')
            names = pg.evaluate("[...document.querySelectorAll('#mic-scelta option')].map(o => o.textContent)")
            check(len(names) >= 2 and all(n.strip() for n in names), 'il menu mostra i microfoni con il loro nome: ' + ', '.join(names))
            chosen, chosen_name = pg.evaluate("[1].map(i => document.querySelectorAll('#mic-scelta option')[i]).map(o => [o.value, o.textContent])[0]")
            pg.select_option('#mic-scelta', index=1)
            check(aspetta(pg, f"S.micId === {json.dumps(chosen)} && !!S.micStream"), 'scelto un altro microfono, Spillis passa a quello')
            st = json.load(open(os.path.join(data, 'spillis.json'), encoding='utf-8'))
            check((st.get('microfono') or {}).get('id') == chosen, 'la scelta è scritta sul PC')
            pg.reload()
            # Windows (and the browser) may give the device a new id: Spillis finds it again by its name
            name = json.dumps(chosen_name)
            check(aspetta(pg, f"!!S.micStream && S.micNome === {name} && S.micId !== '' && "
                              f"document.getElementById('mic-scelta').selectedOptions[0].textContent === {name}"),
                  'dopo aver riaperto, il microfono scelto è ancora quello')
            outs = pg.evaluate("[...document.querySelectorAll('#uscita-scelta option')].map(o => o.value)")
            check(pg.is_visible('#uscita-scelta') and len(outs) >= 1, f'il menu delle cuffie c\'è ({len(outs)} voci)')
            if len(outs) >= 2:
                pg.select_option('#uscita-scelta', index=1)
                check(aspetta(pg, f"S.ctx.sinkId === {json.dumps(outs[1])}"), 'scelte le cuffie, il suono va lì')
            pg.click('#b-prova')
            check(aspetta(pg, "S.inProva && document.getElementById('b-prova').textContent.startsWith('Parla')", 3000),
                  'la prova conta i secondi mentre parli')
            check(aspetta(pg, "!S.inProva && !!S.provaBuf && !document.getElementById('prova-esito').hidden", 12000),
                  'la prova registra e fa riascoltare')
            dur = pg.evaluate('S.provaBuf ? S.provaBuf.duration : 0')
            check(2.9 <= dur <= 3.1, f'la prova dura 3 secondi ({dur:.2f})')
            print('     esito della prova: ' + pg.inner_text('#prova-esito').splitlines()[0])
            for tema in ('giorno', 'notte'):
                pg.evaluate(f"tema('{tema}')")
                pg.wait_for_timeout(200)
                pg.locator('#r-mic').screenshot(path=os.path.join(SHOTS, f'prova-{tema}.png'))
            pg.set_input_files('#file', video)
            pg.wait_for_function("document.getElementById('video').readyState >= 1", timeout=10000)
            check(pg.is_hidden('#vuoto'), 'il video si carica')
            pg.click('#b-metro')
            pg.uncheck('#conteggio')
            pg.click('#b-rec')
            pg.wait_for_timeout(2500)
            check(pg.evaluate("document.getElementById('mic-scelta').disabled && document.getElementById('b-prova').disabled"),
                  'mentre registri il microfono non si cambia')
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

            # updates: a new page arrives by itself when nothing is going on; during a take it asks first
            pg.evaluate('window.__vecchia = 1')
            touch('static', 'style.css')
            check(aspetta(pg, '!window.__vecchia', 15000), 'la pagina nuova arriva da sola quando non stai facendo niente')
            aspetta(pg, 'S.p && !!S.micStream')
            pg.evaluate('window.__vecchia = 1')
            files0 = pg.evaluate('S.p.tracce.flatMap(t => t.clip.map(c => c.file))')
            pg.click('#b-rec')
            pg.wait_for_timeout(300)
            touch('static', 'style.css')
            check(aspetta(pg, "!!document.getElementById('b-aggiorna')", 15000) and pg.evaluate('window.__vecchia === 1'),
                  'mentre registri non si ricarica: compare l\'avviso con «Riavvia adesso»')
            pg.click('#b-aggiorna')
            check(aspetta(pg, f'!window.__vecchia && S.p && S.p.tracce.some(t => t.clip.some(c => !{json.dumps(files0)}.includes(c.file)))', 15000),
                  '«Riavvia adesso» tiene la ripresa e porta la versione nuova')
            pid0 = ping()['pid']
            pg.evaluate('window.__vecchia = 1')
            touch('server.py')
            new_pid = None
            for _ in range(100):
                time.sleep(0.25)
                try:
                    new_pid = ping()['pid']
                except OSError:
                    continue
                if new_pid != pid0:
                    break
            last_pid = new_pid
            check(new_pid and new_pid != pid0, 'il server nuovo prende il posto di quello vecchio, senza riavviare a mano')
            check(aspetta(pg, '!window.__vecchia && !!S.p', 15000), 'e la pagina passa da sola al server nuovo')
            check(srv.wait(10) == 0, 'il server vecchio si chiude da solo, in ordine')
            pg.evaluate("vai(1.0)")
            pg.wait_for_timeout(300)
            for tema in ('notte', 'giorno'):
                pg.evaluate(f"tema('{tema}')")
                pg.wait_for_timeout(300)
                pg.screenshot(path=os.path.join(SHOTS, f'pc-{tema}.png'))
                pg.locator('#r-mic').screenshot(path=os.path.join(SHOTS, f'microfono-{tema}.png'))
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
        if srv.poll() is None:
            srv.terminate()
            srv.wait(5)
        try:  # the server that took over, if any
            pid = ping()['pid']
            if pid != srv.pid:
                os.kill(pid, signal.SIGTERM)
        except OSError:
            pass
        time.sleep(0.5)
        shutil.rmtree(data, ignore_errors=True)
    print('TUTTO BENE' if ok else 'QUALCOSA NON VA')
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
