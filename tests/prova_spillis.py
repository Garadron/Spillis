# © 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi LICENSE e LICENZA.md.
"""The automatic test of Spillis: a fake video and a fake microphone, in a throwaway data folder.

Checks: the page opens with no errors; the tutorial starts by itself the first time, walks every step on a real
button (bubble fully on screen, lit area visible), and never again (also in a fresh browser); the microphone menu lists
the devices, the level moves, the choice is remembered, the 3-second check records and plays back; a video loads; its
voice and music come apart (the AI is a stand-in: the same jobs, nothing downloaded), first asking, waiting while OBS is
streaming, with «Ferma» and «Fallo adesso lo stesso»; the lines are written (from the parted voice), shown over the
video and in the timeline, one line is recorded and stops by itself, a line is corrected; a take is recorded, saved and
survives a reload; Annulla works; a new version arrives by itself (page and server); the export makes an mp4.
Screenshots day and night.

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
    video, video2 = os.path.join(data, 'prova.mp4'), os.path.join(data, 'prova2.mp4')
    for path, hz in ((video, 330), (video2, 440)):
        subprocess.run([shutil.which('ffmpeg') or 'ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i',
                        'testsrc=size=640x360:rate=25:duration=8', '-f', 'lavfi', '-i', f'sine=frequency={hz}:duration=8',
                        '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path], check=True)
    obs = os.path.join(data, 'obs')  # a stand-in for OBS's log folder: the test says when the «live» is on
    os.makedirs(obs)
    # YouTube's refusals in simple words, and the ones a newer yt-dlp fixes (the server's own code, no network)
    os.environ['SPILLIS_DATI'] = data
    sys.path.insert(0, os.path.join(ROOT, 'spillis'))
    import server as srvmod
    e403 = 'ERROR: [youtube] abc: unable to download video data: HTTP Error 403: Forbidden'
    check('403' in (srvmod.why_youtube(e403) or '') and srvmod.fixed_by_update(e403),
          'l\'errore 403 di YouTube si spiega in italiano, e Spillis aggiorna lo scaricatore e riprova')
    check('privato' in (srvmod.why_youtube('ERROR: [youtube] abc: Private video. Sign in if you\'ve been granted access')
                        or '') and not srvmod.fixed_by_update('ERROR: Private video'),
          'un video privato si spiega, e non si aggiorna niente per niente')
    env = dict(os.environ, SPILLIS_DATI=data, SPILLIS_PORTA=str(PORT), SPILLIS_IA_FINTA='1', SPILLIS_IA_ATTESA='0.5',
               SPILLIS_OBS_LOG=obs)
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
            # a busy microphone: Spillis says which one, and opens «Trova il microfono giusto» with all of them
            pg.evaluate('''() => {
              const orig = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
              const elenco = navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);
              window.__occupati = []; window.__finto = null; window.__fisso = false;
              // one more input that always sounds the same, like a capture card with a game on
              navigator.mediaDevices.enumerateDevices = async () => {
                const l = await elenco();
                return window.__fisso ? [...l, { deviceId: 'fisso', kind: 'audioinput', label: 'Ingresso sempre uguale', groupId: 'f' }] : l;
              };
              navigator.mediaDevices.getUserMedia = async (c) => {
                const id = (c && c.audio && c.audio.deviceId && c.audio.deviceId.exact) || 'default';
                if (window.__occupati.includes(id)) throw new DOMException('Device in use', 'NotReadableError');
                if (id === window.__finto || id === 'fisso') { // the «voice»: silent first, then it speaks
                  const o = S.ctx.createOscillator(), g = S.ctx.createGain(), d = S.ctx.createMediaStreamDestination();
                  g.gain.value = id === 'fisso' ? 0.5 : 0; o.connect(g).connect(d); o.start();
                  if (id !== 'fisso') window.__voce = g;
                  return d.stream;
                }
                return orig(c);
              };
            }''')
            pg.evaluate('''(id) => { window.__scelto = id; window.__occupati = [id, 'default']; window.__fisso = true;
                           window.__finto = [...document.querySelectorAll('#mic-scelta option')].map((o) => o.value)
                             .find((v) => v && v !== id);
                           chiudiMicrofono(); S.micFallito = null; apriMicrofono().catch(erroreMicrofono); }''',
                        pg.evaluate('S.micId'))
            check(aspetta(pg, "document.getElementById('finestra').textContent.includes('adesso è occupato') && "
                              "document.querySelectorAll('#trova .tr-riga').length >= 2", 6000),
                  'se il microfono è occupato Spillis lo dice, e apre «Trova il microfono giusto» con tutti i microfoni')
            check(aspetta(pg, "[...document.querySelectorAll('#trova .tr-riga')].some((r) => r.dataset.id === window.__scelto "
                              "&& r.classList.contains('spento') && r.textContent.includes('occupato'))", 6000),
                  'quello occupato lo dice')
            check(aspetta(pg, "[...document.querySelectorAll('#trova .tr-riga:not(.spento) .livello div')]"
                              ".some((b) => parseFloat(b.style.width) > 1)", 6000), 'le barre degli altri si muovono')
            check(aspetta(pg, "document.getElementById('tr-fase').textContent.includes('silenzio')", 6000) and
                  not pg.evaluate("!!document.querySelector('#trova .tr-riga.sembra')"),
                  'prima Spillis chiede un attimo di silenzio')
            check(aspetta(pg, "document.getElementById('tr-fase').textContent.includes('parla')", 6000),
                  'poi chiede di parlare')
            pg.evaluate('window.__voce.gain.value = 1')
            check(aspetta(pg, "document.getElementById('tr-fase').textContent.startsWith('Trovato') && "
                              "document.querySelector('#trova .tr-riga.sembra').dataset.id === window.__finto", 8000),
                  'e riconosce l\'ingresso dove la voce sale, non quello che suona sempre uguale')
            check(pg.evaluate("(() => { const r = document.querySelector('#trova .tr-riga[data-id=\"fisso\"]'); "
                              "return !!r && !r.classList.contains('sembra') && parseFloat(r.querySelector('.livello div').style.width) > 1; })()"),
                  'l\'ingresso sempre uguale si vede muovere, ma non viene scelto')
            for tema in ('giorno', 'notte'):
                pg.evaluate(f"tema('{tema}')")
                pg.wait_for_timeout(250)
                pg.locator('#finestra').screenshot(path=os.path.join(SHOTS, f'trova-{tema}.png'))
            altro = pg.evaluate("document.querySelector('#trova .tr-riga.sembra').dataset.id")
            pg.evaluate('window.__finto = null; window.__voce.gain.value = 0')
            pg.click('#trova .tr-riga.sembra button')
            check(aspetta(pg, f"!!S.micStream && S.micId === {json.dumps(altro)}", 6000) and pg.is_hidden('#velo') and
                  pg.evaluate('S.trova === null'), '«Usa questo» passa a quel microfono, e gli altri si spengono')
            st = json.load(open(os.path.join(data, 'spillis.json'), encoding='utf-8'))
            check((st.get('microfono') or {}).get('id') == altro, 'e Spillis se lo ricorda')
            pg.evaluate('window.__occupati = []; window.__fisso = false')
            pg.evaluate("avviso('Prova di un errore', 'errore')")
            check(pg.is_visible('#avviso .chiudi'), 'ogni messaggio ha il tasto per chiuderlo')
            pg.click('#avviso .chiudi')
            check(pg.is_hidden('#avviso'), 'il tasto chiude il messaggio')
            pg.evaluate("avviso('Prova di un errore', 'errore', 500)")
            pg.wait_for_timeout(900)
            check(pg.is_hidden('#avviso'), 'un messaggio di errore se ne va da solo')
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

            # voice and music apart. OBS is «live» first: the job waits, and starts by itself when the live is over
            live = os.path.join(obs, 'diretta.txt')

            def diretta(on):
                with open(live, 'a', encoding='utf-8') as f:
                    f.write('12:00:00.000: ==== Streaming %s ====\n' % ('Start' if on else 'Stop'))
            diretta(True)
            pg.click('#b-separa')
            check(aspetta(pg, "!document.getElementById('velo').hidden && "
                              "document.getElementById('finestra').textContent.includes('Demucs')", 5000),
                  'la prima volta Spillis spiega che cosa scarica, prima di scaricare')
            check(any(x in pg.inner_text('#finestra') for x in (' MB ', ' GB ')), 'e dice quanto pesa')
            pg.click('#ia-si')
            waiting = ("!document.getElementById('sep-lavoro').hidden && !document.getElementById('b-sep-subito').hidden"
                       " && document.getElementById('sep-testo').textContent.includes('diretta')")
            check(aspetta(pg, waiting, 8000), 'se OBS è in diretta aspetta, lo dice, e c\'è «Fallo adesso lo stesso»')
            diretta(False)
            check(aspetta(pg, '!!S.stem && S.stem.voci.duration > 7.5 && S.stem.musica.duration > 7.5', 30000),
                  'finita la diretta, scarica l\'IA e separa voce e musica da solo')
            names = pg.evaluate("[...document.querySelectorAll('#teste-orig .testa .su span')].map(x => x.textContent)")
            check(names == ['Voci originali', 'Musica'], 'nella timeline ci sono «Voci originali» e «Musica»')
            check(pg.evaluate("S.p.originali.voci.muto && document.getElementById('video').muted && "
                              "document.querySelector('#teste-orig [data-stem=voci] .muto').classList.contains('acceso')"),
                  'la voce originale è già tolta: si sente solo la musica')
            pid = pg.evaluate('S.p.id')
            sep_dir = os.path.join(data, 'progetti', pid, 'separazione')
            check(all(os.path.exists(os.path.join(sep_dir, f)) for f in ('voci.wav', 'musica.wav')) and
                  os.path.exists(os.path.join(data, 'progetti', pid, 'separazione.json')), 'voce e musica sono salvate sul PC')
            check(pg.inner_text('#b-separa').startswith('✓') and pg.is_hidden('#sep-lavoro'),
                  'il tasto dice che voce e musica sono separate')
            pg.evaluate('vai(0)')
            pg.click('#b-play')
            pg.wait_for_timeout(400)
            check(pg.evaluate('S.playing && S.sources.some(x => x.buffer === S.stem.musica)'), 'play fa sentire la musica separata')
            pg.click('#b-play')
            for tema in ('giorno', 'notte'):
                pg.evaluate(f"tema('{tema}')")
                pg.wait_for_timeout(250)
                pg.screenshot(path=os.path.join(SHOTS, f'separate-{tema}.png'))
            # a new video: the old voice and music go. The AI is on the PC now: no more questions
            pg.set_input_files('#file', video2)
            check(aspetta(pg, "!S.stem && !S.p.separazione && document.getElementById('teste-orig').textContent.includes('Video originale')", 8000)
                  and not os.path.exists(os.path.join(data, 'progetti', pid, 'separazione.json')),
                  'un video nuovo toglie la voce e la musica di quello vecchio')
            pg.wait_for_function("document.getElementById('video').readyState >= 1", timeout=10000)
            diretta(True)
            pg.click('#b-separa')
            check(aspetta(pg, waiting, 8000) and pg.is_hidden('#velo'), 'l\'IA è già sul PC: niente domande, e in diretta aspetta')
            pg.click('#b-sep-ferma')
            pg.click('#c-si')
            check(aspetta(pg, "document.getElementById('sep-lavoro').hidden && !document.getElementById('b-separa').hidden", 8000),
                  '«Ferma» ferma il lavoro, e si può ricominciare')
            pg.click('#b-separa')
            check(aspetta(pg, waiting, 8000), 'di nuovo in attesa della fine della diretta')
            pg.click('#b-sep-subito')
            check(aspetta(pg, '!!S.stem && S.stem.chiave === S.p.separazione.fatto', 30000),
                  '«Fallo adesso lo stesso» separa subito, anche in diretta')
            diretta(False)

            # the lines: Whisper (a stand-in here) writes them; REC records one line and stops by itself at its end
            pg.click('#b-battute')
            check(aspetta(pg, "!document.getElementById('velo').hidden && "
                              "document.getElementById('finestra').textContent.includes('Whisper')", 5000),
                  'per le battute Spillis chiede prima il permesso per Whisper, con il peso')
            pg.click('#ia-si')
            check(aspetta(pg, 'S.p.battute && S.p.battute.length === 3', 30000), 'Whisper scrive le battute')
            pid = pg.evaluate('S.p.id')
            tr = json.load(open(os.path.join(data, 'progetti', pid, 'battute.json'), encoding='utf-8'))
            check(tr.get('fonte') == 'voci', 'Whisper ha ascoltato la voce separata, non tutto il suono')
            check(pg.evaluate("document.querySelectorAll('#corsia-battute .battuta').length") == 3 and
                  pg.is_visible('#teste-battute') and pg.inner_text('#b-battute').startswith('✓'),
                  'le battute sono nella timeline, e il tasto lo dice')
            pg.evaluate('vai(S.p.battute[0].start + 0.2)')
            check(aspetta(pg, "!document.getElementById('copione').hidden && "
                              "document.getElementById('copione-ora').textContent === S.p.battute[0].testo", 3000),
                  'sotto il video si legge la battuta del momento')
            pg.click('#corsia-battute .battuta[data-id="b2"]')
            check(pg.inner_text('#b-rec').startswith('● REC battuta'), 'scelta una battuta, il tasto dice «REC battuta»')
            pg.click('#b-rec')
            check(aspetta(pg, '!S.rec && S.p.tracce[0].clip.length === 1', 15000),
                  'la registrazione della battuta si ferma da sola alla sua fine')
            c, b2 = pg.evaluate('[S.p.tracce[0].clip[0], S.p.battute[1]]')
            check(abs(c['start'] - b2['start']) < 0.25 and abs(c['len'] - (b2['end'] - b2['start'] + 0.35)) < 0.35,
                  f"la ripresa copre solo la battuta ({c['start']:.2f}–{c['start'] + c['len']:.2f} s, "
                  f"la battuta {b2['start']:.2f}–{b2['end']:.2f} s)")
            for tema in ('giorno', 'notte'):
                pg.evaluate(f"tema('{tema}'); vai(S.p.battute[1].start + 0.3)")
                pg.wait_for_timeout(250)
                pg.screenshot(path=os.path.join(SHOTS, f'battute-{tema}.png'))
            pg.click('#b-annulla')
            check(pg.evaluate('S.p.tracce[0].clip.length') == 0, 'Annulla toglie la ripresa della battuta')
            pg.dblclick('#corsia-battute .battuta[data-id="b2"]')
            pg.fill('#bt-testo', 'Seconda battuta, corretta.')
            pg.click('#bt-si')
            check(pg.evaluate('S.p.battute[1].testo') == 'Seconda battuta, corretta.', 'una battuta si corregge con il doppio clic')
            pg.evaluate('scegliBattuta("b1")')
            pg.keyboard.press('ArrowRight')
            dopo = pg.evaluate('S.battuta')
            pg.keyboard.press('ArrowLeft')
            check(dopo == 'b2' and pg.evaluate('S.battuta') == 'b1', 'con le frecce si passa alla battuta dopo e a quella prima')
            pg.evaluate('scegliBattuta(null)')

            # the yellow line follows the pointer: on the ruler, by the line itself, on an empty spot of a track;
            # while playing, playback goes on from where it is let go
            def tira(x0, x1, y):
                pg.mouse.move(x0, y)
                pg.mouse.down()
                pg.mouse.move((x0 + x1) / 2, y, steps=3)
                pg.mouse.move(x1, y, steps=3)
                pg.mouse.up()
            left, z = pg.evaluate("[document.getElementById('contenuto').getBoundingClientRect().left, zoom()]")
            bb = pg.locator('#righello').bounding_box()
            yr = bb['y'] + bb['height'] / 2
            pg.evaluate('vai(0)')
            tira(left + 1.0 * z, left + 3.0 * z, yr)
            check(abs(pg.evaluate('S.pos') - 3.0) < 0.1 and
                  abs(pg.evaluate("document.getElementById('video').currentTime") - 3.0) < 0.2,
                  'trascinando sul righello, la linea gialla e il video seguono il mouse')
            bb = pg.locator('#corsie-orig .corsia').first.bounding_box()
            yl, xl = bb['y'] + bb['height'] / 2, left + 3.0 * z + 1
            presa = pg.evaluate(f"document.elementFromPoint({xl}, {yl}) === document.getElementById('testina')")
            tira(xl, left + 1.5 * z, yl)
            check(presa and abs(pg.evaluate('S.pos') - 1.5) < 0.1, 'si prende e si trascina anche la linea gialla stessa')
            bb = pg.locator('#corsie-tracce .corsia').first.bounding_box()
            tira(left + 2.0 * z, left + 2.5 * z, bb['y'] + bb['height'] / 2)
            check(abs(pg.evaluate('S.pos') - 2.5) < 0.1, 'e in un punto vuoto di una traccia')
            pg.evaluate('playPausa()')
            pg.wait_for_timeout(300)
            tira(left + 2.8 * z, left + 4.0 * z, yr)
            pg.wait_for_timeout(300)
            pos = pg.evaluate('posizione()')
            check(pg.evaluate('S.playing') and 4.0 < pos < 4.8,
                  f'mentre suona la trascini, e poi continua da lì ({pos:.2f} s)')
            pg.evaluate('ferma(); vai(0)')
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

            # cut the start and the end of a take by dragging its edges; Annulla brings the whole take back
            def trascina(sel, dx):
                bb = pg.locator(sel).bounding_box()
                x, y = bb['x'] + bb['width'] / 2, bb['y'] + bb['height'] / 2
                pg.mouse.move(x, y)
                pg.mouse.down()
                pg.mouse.move(x + dx / 2, y, steps=4)
                pg.mouse.move(x + dx, y, steps=4)
                pg.mouse.up()
            z = pg.evaluate('zoom()')
            c0 = pg.evaluate('({...S.p.tracce[0].clip[0]})')
            trascina('#corsie-tracce .clip .bordo.dx', -0.5 * z)
            c1 = pg.evaluate('({...S.p.tracce[0].clip[0]})')
            check(abs(c1['len'] - (c0['len'] - 0.5)) < 0.05 and c1['start'] == c0['start'] and c1['in'] == c0['in'],
                  f"il bordo destro taglia la fine della ripresa (da {c0['len']:.2f} a {c1['len']:.2f} s)")
            trascina('#corsie-tracce .clip .bordo.sx', 0.3 * z)
            c2 = pg.evaluate('({...S.p.tracce[0].clip[0]})')
            check(abs(c2['start'] - (c0['start'] + 0.3)) < 0.05 and abs(c2['in'] - (c0['in'] + 0.3)) < 0.05 and
                  abs(c2['start'] + c2['len'] - (c1['start'] + c1['len'])) < 0.01,
                  'il bordo sinistro taglia l\'inizio, e la voce resta al suo tempo')
            trascina('#corsie-tracce .clip .bordo.dx', 5 * z)
            c3 = pg.evaluate('[S.p.tracce[0].clip[0], S.buf[S.p.tracce[0].clip[0].file].duration]')
            check(abs(c3[0]['in'] + c3[0]['len'] - c3[1]) < 0.01, 'il bordo non va oltre la fine di quello che hai registrato')
            pg.wait_for_timeout(900)
            saved = json.load(open(os.path.join(data, 'progetti', pid, 'progetto.json'), encoding='utf-8'))
            check(abs(saved['tracce'][0]['clip'][0]['in'] - c2['in']) < 0.01, 'il taglio è salvato nel progetto')
            for _ in range(3):
                pg.click('#b-annulla')
            c4 = pg.evaluate('({...S.p.tracce[0].clip[0]})')
            check(all(abs(c4[k] - c0[k]) < 1e-6 for k in ('start', 'in', 'len')), 'Annulla riporta la ripresa intera')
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
            destra = pg.evaluate("Math.max(...[...document.querySelectorAll('.corpo, .schermo, .trasporto, .timeline, "
                                 "#copione p')].map((e) => Math.round(e.getBoundingClientRect().right)))")
            check(destra <= 420, f'nella finestra stretta niente esce dallo schermo (fino a {destra} su 420)')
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
