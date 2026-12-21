# © 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi LICENSE e LICENZA.md.
"""Spillis: the local server. Serves the page, keeps every project on disk (video, recorded takes, state),
downloads YouTube links with yt-dlp, parts a video's voice from its music and writes its lines with the optional AI
(ia.py: Demucs and Whisper) and exports the final video with ffmpeg.

    pythonw -I spillis\\server.py          # starts (or reuses) the server and opens the Spillis window
    python  -I spillis\\server.py --no-window
"""
import json
import mimetypes
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
import uuid
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # -I leaves this folder out of the path
import ia  # noqa: E402  (the optional AI: Demucs and Whisper)

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC = os.path.join(ROOT, 'spillis', 'static')
DATA = os.environ.get('SPILLIS_DATI') or os.path.join(ROOT, 'dati')
PROJECTS = os.path.join(DATA, 'progetti')
EXPORTS = os.path.join(DATA, 'esportati')
STATE = os.path.join(DATA, 'spillis.json')
PORT = int(os.environ.get('SPILLIS_PORTA') or 8740)
VERSION = '0.7.0'
NO_WINDOW = 0x08000000 if os.name == 'nt' else 0
SAFE = re.compile(r'^[A-Za-z0-9_-]{1,64}$')

HOSTS = (f'127.0.0.1:{PORT}', f'localhost:{PORT}')
ORIGINS = tuple('http://' + h for h in HOSTS)
BUSY = 0                      # writes in progress (takes, video, export): no restart in the middle of one
BUSY_LOCK = threading.Lock()
LEAVING = threading.Event()   # a newer server asked this one to make room
LAVORI = None                 # the queue of heavy jobs (ia.Lavori), made when the server starts

os.makedirs(PROJECTS, exist_ok=True)
os.makedirs(EXPORTS, exist_ok=True)


@contextmanager
def busy():
    global BUSY
    with BUSY_LOCK:
        BUSY += 1
    try:
        yield
    finally:
        with BUSY_LOCK:
            BUSY -= 1


# ---- updates: a new version arrives by itself (the page reloads, the server hands over to its new code)
def code_files(only_py=False):
    out = []
    here = os.path.join(ROOT, 'spillis')
    for base in (here,) if only_py else (here, STATIC):
        for name in os.listdir(base):
            path = os.path.join(base, name)
            if os.path.isfile(path) and (name.endswith('.py') or (base == STATIC and not only_py)):
                out.append(path)
    return out


def stamp(only_py=False):
    return str(int(max((os.path.getmtime(p) for p in code_files(only_py)), default=0) * 1000))


def compiles():
    try:
        for path in code_files(True):
            with open(path, encoding='utf-8') as f:
                compile(f.read(), path, 'exec')
        return True
    except (SyntaxError, ValueError, OSError):
        return False


def watch_code():
    """When the program's code changes, start the new server: it takes over as soon as nothing is being written."""
    mine, tried, child = stamp(True), None, None
    while not LEAVING.is_set():
        time.sleep(2)
        if child and child.poll() is None:
            continue  # the new one is waiting for its turn
        now = stamp(True)
        if now in (mine, tried):
            continue
        time.sleep(1.5)  # let the update finish writing its files
        if stamp(True) != now or not compiles():
            continue
        tried = now  # if the new one does not start, this one keeps going until the next change
        child = subprocess.Popen([sys.executable, '-I', os.path.abspath(__file__), '--no-window', '--riavvio'],
                                 creationflags=NO_WINDOW, close_fds=True)


def take_over():
    """The new server: asks the old one to make room (it waits while a take or an export is being written)."""
    while True:
        try:
            req = urllib.request.Request(f'http://127.0.0.1:{PORT}/api/lascia', data=b'{}', method='POST')
            with urllib.request.urlopen(req, timeout=5) as r:
                if json.load(r).get('ok'):
                    break
        except urllib.error.HTTPError as e:
            if e.code != 409:
                return False  # an old server that cannot hand over: it stays
        except OSError:
            break  # nobody there: just start
        time.sleep(1)
    for _ in range(600):
        if not running():
            return True
        time.sleep(0.1)
    return False


def tool(name):
    """ffmpeg / yt-dlp: from PATH, or next to this Python."""
    found = shutil.which(name)
    if found:
        return found
    cand = os.path.join(os.path.dirname(sys.executable), 'Scripts', name + '.exe')
    return cand if os.path.exists(cand) else name


def console_python():
    """This server's own Python, the one with a console (pythonw.exe has none to give its output back)."""
    exe = sys.executable
    if os.path.basename(exe).lower() == 'pythonw.exe':
        alt = os.path.join(os.path.dirname(exe), 'python.exe')
        if os.path.exists(alt):
            return alt
    return exe


def ytdlp():
    """yt-dlp from this same Python when it has it (pip keeps that one up to date), else the program on the PATH.
    The PATH can lead to an older copy (one among the user's own packages, for example), two versions behind."""
    import importlib.util
    if importlib.util.find_spec('yt_dlp'):
        return [console_python(), '-I', '-m', 'yt_dlp']
    return [tool('yt-dlp')]


def js_runtime():
    """YouTube checks downloaders with JavaScript: yt-dlp uses deno by itself; without it, node does the job."""
    if shutil.which('deno'):
        return []
    node = shutil.which('node')
    return ['--js-runtimes', 'node:' + node] if node else []


def log(text):
    """A few lines on the PC (dati/registro.txt) with what went wrong, in the tools' own words."""
    path = os.path.join(DATA, 'registro.txt')
    try:
        if os.path.exists(path) and os.path.getsize(path) > 200_000:
            os.replace(path, path + '.vecchio')
        with open(path, 'a', encoding='utf-8') as f:
            f.write(time.strftime('%Y-%m-%d %H:%M:%S ') + text.strip() + '\n')
    except OSError:
        pass


JSON_LOCK = threading.RLock()  # two saves at once must not trip over each other (Windows locks open files)


def read_json(path, default):
    with JSON_LOCK:
        try:
            with open(path, encoding='utf-8') as f:
                return json.load(f)
        except (OSError, ValueError):
            return default


def update_state(**changes):
    """Read, change and write the app state in one go, so two changes at once do not undo each other."""
    with JSON_LOCK:
        st = read_json(STATE, {})
        st.update(changes)
        write_json(STATE, st)


def write_json(path, data):
    with JSON_LOCK:
        tmp = f'{path}.{uuid.uuid4().hex[:8]}.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, indent=1)
        for attempt in range(20):  # an antivirus or the search index may hold the file for a moment
            try:
                os.replace(tmp, path)
                return
            except PermissionError:
                if attempt == 19:
                    raise
                time.sleep(0.05)


def project_dir(pid):
    if not pid or not SAFE.match(pid):
        raise ValueError('progetto non valido')
    return os.path.join(PROJECTS, pid)


def new_project(name='Progetto nuovo'):
    pid = time.strftime('%Y%m%d-%H%M%S-') + uuid.uuid4().hex[:4]
    d = project_dir(pid)
    os.makedirs(os.path.join(d, 'riprese'), exist_ok=True)
    data = {'id': pid, 'nome': name, 'creato': time.strftime('%Y-%m-%d %H:%M'), 'video': None,
            'bpm': 100, 'metronomo': False, 'conteggio': True, 'volume_originale': 1.0, 'zoom': 60,
            'tracce': [{'id': 't1', 'nome': 'Voce 1', 'volume': 1.0, 'muto': False, 'solo': False, 'clip': []}]}
    write_json(os.path.join(d, 'progetto.json'), data)
    update_state(ultimo=pid)
    return data


def list_projects():
    out = []
    for pid in sorted(os.listdir(PROJECTS), reverse=True):
        p = read_json(os.path.join(PROJECTS, pid, 'progetto.json'), None)
        if p:
            out.append({'id': pid, 'nome': p.get('nome', pid), 'creato': p.get('creato', ''),
                        'tracce': len(p.get('tracce', []))})
    return out


YTDLP_UPDATE_EVERY = 6 * 3600  # seconds between two updates of yt-dlp made because a download failed


def update_ytdlp():
    """YouTube changes often, and an old yt-dlp gets «HTTP Error 403: Forbidden»: update it, at most every few hours."""
    with JSON_LOCK:
        if time.time() - read_json(STATE, {}).get('ytdlp_aggiornato', 0) < YTDLP_UPDATE_EVERY:
            return False
        update_state(ytdlp_aggiornato=time.time())
    cmd = ytdlp()
    cmd = cmd[:2] + ['-m', 'pip', 'install', '-U', '-q', '--disable-pip-version-check', 'yt-dlp[default]'] \
        if cmd[-1] == 'yt_dlp' else cmd + ['-U']
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace',
                           creationflags=NO_WINDOW, timeout=600)
    except (OSError, subprocess.TimeoutExpired) as e:
        log(f'aggiornamento di yt-dlp non riuscito: {e}')
        return False
    log('aggiornamento di yt-dlp: ' + ('fatto' if r.returncode == 0 else 'non riuscito: ' + (r.stderr or r.stdout)[-500:]))
    return r.returncode == 0


def why_youtube(err):
    """What yt-dlp said, in simple words; None when there are none better than «non sono riuscito»."""
    low = err.lower()
    if 'private video' in low:
        return 'Questo video è privato: Spillis può scaricare solo i video pubblici.'
    if 'confirm your age' in low or 'age-restricted' in low or 'inappropriate for some users' in low:
        return ('Per questo video YouTube vuole che si entri con un account (il limite di età): Spillis non può '
                'scaricarlo. Scaricalo in un altro modo e caricalo con «Scegli un video dal PC».')
    if 'not a bot' in low:
        return 'YouTube adesso chiede di dimostrare di non essere un robot: riprova tra qualche minuto.'
    if 'members-only' in low or 'join this channel' in low:
        return 'Questo video è solo per gli abbonati del canale: Spillis non può scaricarlo.'
    if 'live event' in low or 'premieres in' in low or 'is live' in low:
        return 'Questo video non è ancora finito (è una diretta o una prima): riprova quando è finito.'
    if 'video unavailable' in low or 'not available in your country' in low or 'has been removed' in low:
        return 'Questo video non è disponibile: forse è stato tolto, o in Italia non si vede.'
    if 'unsupported url' in low or 'is not a valid url' in low:
        return 'Questo link non porta a un video che Spillis sa scaricare.'
    if 'getaddrinfo' in low or 'timed out' in low or 'connection' in low or 'network is unreachable' in low:
        return 'Non riesco a raggiungere YouTube: controlla la connessione a internet e riprova.'
    if '403' in low:
        return 'YouTube ha rifiutato lo scaricamento (errore 403).'
    return None


def fixed_by_update(err):
    """The errors a newer yt-dlp usually fixes: YouTube changed something on its side."""
    low = err.lower()
    return any(x in low for x in ('403', 'http error 400', 'nsig', 'signature', 'unable to extract',
                                  'requested format is not available', 'only images are available'))


def youtube(pid, url):
    """The video of a link, as video.mp4 in the project. If YouTube refuses, yt-dlp is updated and tried again."""
    if not re.match(r'^https?://', url or ''):
        raise ValueError('Il link deve cominciare con https://')
    d = project_dir(pid)

    def attempt():
        for old in os.listdir(d):
            if old.startswith('video.'):
                os.remove(os.path.join(d, old))
        cmd = ytdlp() + js_runtime() + [
            '--no-playlist', '--no-progress', '--ffmpeg-location', os.path.dirname(tool('ffmpeg')),
            '-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b', '--merge-output-format', 'mp4',
            '-o', os.path.join(d, 'video.%(ext)s'), '--print', 'after_move:title', url]
        r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace',
                           creationflags=NO_WINDOW, timeout=1800)
        files = [f for f in os.listdir(d) if f.startswith('video.') and not f.endswith(('.part', '.ytdl'))]
        err = '' if r.returncode == 0 and files else \
            ([x for x in (r.stderr or r.stdout or '').strip().splitlines() if 'ERROR' in x] or
             (r.stderr or r.stdout or 'errore sconosciuto').strip().splitlines()[-1:] or ['errore sconosciuto'])[-1]
        return r, files, err

    r, files, err = attempt()
    updated = False
    if err:
        log(f'YouTube, {url}: {err}')
        if fixed_by_update(err) and update_ytdlp():
            updated = True
            r, files, err = attempt()
            if err:
                log(f'YouTube, di nuovo dopo l\'aggiornamento: {err}')
    if err:
        msg = why_youtube(err) or 'Non sono riuscito a scaricare il video.'
        if updated:
            msg += ' Ho già aggiornato lo scaricatore e riprovato: riprova più tardi, oppure scarica il video in un ' \
                   'altro modo e caricalo con «Scegli un video dal PC».'
        raise RuntimeError(msg)
    return files[0], (r.stdout.strip().splitlines() or ['Video da YouTube'])[-1], updated


def has_audio(path):
    r = subprocess.run([tool('ffmpeg'), '-hide_banner', '-i', path], capture_output=True, text=True,
                       encoding='utf-8', errors='replace', creationflags=NO_WINDOW)
    return 'Audio:' in r.stderr


def export(pid, wav_bytes, original_volume):
    d = project_dir(pid)
    p = read_json(os.path.join(d, 'progetto.json'), {})
    if not p.get('video'):
        raise ValueError('Prima carica un video')
    video = os.path.join(d, p['video'])
    voices = os.path.join(d, 'voci_mix.wav')
    with open(voices, 'wb') as f:
        f.write(wav_bytes)
    name = re.sub(r'[^\w\- ]', '', p.get('nome', 'Spillis')).strip() or 'Spillis'
    out = os.path.join(EXPORTS, f"{name} {time.strftime('%Y-%m-%d %H.%M.%S')}.mp4")
    v = max(0.0, min(2.0, float(original_volume)))
    if has_audio(video) and v > 0.001:
        fc = f'[0:a]volume={v:.3f}[a0];[1:a]apad[a1];[a0][a1]amix=inputs=2:duration=first:normalize=0[a]'
    else:
        fc = '[1:a]apad[a]'
    cmd = [tool('ffmpeg'), '-y', '-hide_banner', '-loglevel', 'error', '-i', video, '-i', voices,
           '-filter_complex', fc, '-map', '0:v:0', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k',
           '-shortest', '-movflags', '+faststart', out]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace',
                       creationflags=NO_WINDOW)
    if r.returncode != 0:
        # some sources cannot be stream-copied into mp4: re-encode the picture
        cmd[cmd.index('copy')] = 'libx264'
        r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace',
                           creationflags=NO_WINDOW)
    if r.returncode != 0:
        raise RuntimeError('Esportazione non riuscita: ' + (r.stderr.strip().splitlines() or ['?'])[-1][:200])
    return out


def open_in_explorer(path):
    if os.name == 'nt':
        subprocess.Popen(['explorer', '/select,', os.path.normpath(path)])


class Handler(BaseHTTPRequestHandler):
    server_version = 'Spillis/' + VERSION

    def log_message(self, *a):
        pass

    # ---- helpers
    def send_json(self, data, code=200):
        body = json.dumps(data, ensure_ascii=False).encode('utf-8')
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(body)

    def body(self):
        n = int(self.headers.get('Content-Length') or 0)
        data = b''
        while len(data) < n:
            chunk = self.rfile.read(min(1 << 20, n - len(data)))
            if not chunk:
                break
            data += chunk
        return data

    def send_file(self, path, cache=False):
        if not os.path.isfile(path):
            return self.send_json({'errore': 'non trovato'}, 404)
        size = os.path.getsize(path)
        ctype = mimetypes.guess_type(path)[0] or 'application/octet-stream'
        if path.endswith('.js'):
            ctype = 'text/javascript'
        start, end = 0, size - 1
        rng = self.headers.get('Range')
        m = re.match(r'bytes=(\d*)-(\d*)', rng or '')
        if m and size:
            if m.group(1):
                start = int(m.group(1))
                end = int(m.group(2)) if m.group(2) else size - 1
            else:
                start = max(0, size - int(m.group(2)))
            end = min(end, size - 1)
            self.send_response(206)
            self.send_header('Content-Range', f'bytes {start}-{end}/{size}')
        else:
            self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Accept-Ranges', 'bytes')
        self.send_header('Content-Length', str(end - start + 1 if size else 0))
        self.send_header('Cache-Control', 'max-age=3600' if cache else 'no-cache')
        self.end_headers()
        with open(path, 'rb') as f:
            f.seek(start)
            left = end - start + 1 if size else 0
            try:
                while left > 0:
                    chunk = f.read(min(1 << 20, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
            except (ConnectionResetError, BrokenPipeError, ConnectionAbortedError):
                pass

    # ---- routes
    def allowed(self, writing):
        """Only Spillis' own page: other sites (and addresses that point here by a trick) get nothing."""
        origin = self.headers.get('Origin')
        if self.headers.get('Host') not in HOSTS or (writing and origin is not None and origin not in ORIGINS):
            self.send_json({'errore': 'no'}, 403)
            return False
        return True

    def do_GET(self):
        if not self.allowed(False):
            return
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == '/api/ping':
                return self.send_json({'ok': True, 'versione': VERSION, 'firma': stamp(), 'pid': os.getpid()})
            if u.path == '/api/stato':
                return self.send_json(read_json(STATE, {}))
            if u.path == '/api/progetti':
                return self.send_json({'progetti': list_projects(), 'ultimo': read_json(STATE, {}).get('ultimo')})
            if u.path == '/api/progetto':
                pid = q.get('id') or read_json(STATE, {}).get('ultimo')
                p = read_json(os.path.join(project_dir(pid), 'progetto.json'), None) if pid else None
                if not p:
                    p = new_project()
                update_state(ultimo=p['id'])
                p['separazione'] = LAVORI.separazione(p['id'], p)  # the server's own: the page never writes them
                p['trascrizione'] = LAVORI.battute(p['id'], p)
                return self.send_json(p)
            if u.path == '/api/ia':
                pid = q.get('id')
                if pid:
                    project_dir(pid)
                return self.send_json(LAVORI.stato(pid))
            if u.path.startswith('/media/'):
                parts = u.path.split('/')
                if len(parts) == 4:
                    return self.send_file(os.path.join(project_dir(parts[2]), os.path.basename(parts[3])))
                if len(parts) == 5 and parts[3] in ('riprese', 'separazione'):
                    return self.send_file(os.path.join(project_dir(parts[2]), parts[3], os.path.basename(parts[4])))
                return self.send_json({'errore': 'non trovato'}, 404)
            rel = 'index.html' if u.path in ('/', '') else u.path.lstrip('/')
            path = os.path.normpath(os.path.join(STATIC, rel))
            if not path.startswith(STATIC):
                return self.send_json({'errore': 'no'}, 403)
            return self.send_file(path)
        except ValueError as e:
            return self.send_json({'errore': str(e)}, 400)

    def do_PUT(self):
        if not self.allowed(True):
            return
        with busy():
            return self.put()

    def put(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == '/api/stato':
                new = json.loads(self.body().decode('utf-8'))
                if not isinstance(new, dict):
                    raise ValueError('stato non valido')
                st = {}
                for k, v in new.items():
                    if k == 'tutorial_visto' and isinstance(v, str) and len(v) < 20:
                        st[k] = v
                    elif k in ('microfono', 'uscita'):  # the chosen device: {id, nome}, or None for Windows' own
                        ok = v is None or (isinstance(v, dict) and isinstance(v.get('id'), str) and
                                           isinstance(v.get('nome'), str) and len(v['id']) < 300 and len(v['nome']) < 300)
                        if not ok:
                            raise ValueError('periferica non valida')
                        st[k] = None if v is None else {'id': v['id'], 'nome': v['nome']}
                update_state(**st)
                return self.send_json({'ok': True})
            d = project_dir(q.get('id'))
            if u.path == '/api/progetto':
                data = json.loads(self.body().decode('utf-8'))
                if not isinstance(data, dict):
                    raise ValueError('progetto non valido')
                data['id'] = q['id']
                data.pop('separazione', None)  # written by the AI jobs, not by the page
                data.pop('trascrizione', None)
                write_json(os.path.join(d, 'progetto.json'), data)
                return self.send_json({'ok': True})
            if u.path == '/api/ripresa':
                name = q.get('nome', '')
                if not SAFE.match(name):
                    raise ValueError('nome non valido')
                os.makedirs(os.path.join(d, 'riprese'), exist_ok=True)
                with open(os.path.join(d, 'riprese', name + '.wav'), 'wb') as f:
                    f.write(self.body())
                return self.send_json({'ok': True, 'file': name + '.wav'})
            return self.send_json({'errore': 'non trovato'}, 404)
        except (ValueError, KeyError) as e:
            return self.send_json({'errore': str(e)}, 400)

    def do_POST(self):
        if not self.allowed(True):
            return
        if urlparse(self.path).path == '/api/lascia':
            with BUSY_LOCK:
                if BUSY or not LAVORI.cedi():  # a take, an export or an AI job still running: wait
                    return self.send_json({'errore': 'occupato'}, 409)
                LEAVING.set()
            self.send_json({'ok': True})
            threading.Thread(target=self.server.shutdown, daemon=True).start()
            return
        with busy():
            return self.post()

    def post(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == '/api/nuovo':
                return self.send_json(new_project())
            if u.path == '/api/apri':
                target = EXPORTS
                if q.get('file'):
                    f = os.path.join(EXPORTS, os.path.basename(q['file']))
                    if os.path.exists(f):
                        target = f
                open_in_explorer(target)
                return self.send_json({'ok': True})
            if u.path == '/api/ia/subito':
                LAVORI.subito(q.get('lavoro', ''))
                return self.send_json({'ok': True})
            if u.path == '/api/ia/ferma':
                LAVORI.ferma(q.get('lavoro', ''))
                return self.send_json({'ok': True})
            d = project_dir(q.get('id'))
            if u.path in ('/api/ia/separa', '/api/ia/battute'):
                p = read_json(os.path.join(d, 'progetto.json'), {})
                if not p.get('video') or not os.path.exists(os.path.join(d, p['video'])):
                    raise ValueError('Prima carica un video.')
                LAVORI.chiedi(q['id'], u.path.rsplit('/', 1)[1])
                return self.send_json(LAVORI.stato(q['id']))
            if u.path == '/api/video':
                ext = os.path.splitext(q.get('nome', 'video.mp4'))[1].lower()
                if ext not in ('.mp4', '.webm', '.mov', '.mkv', '.m4v'):
                    raise ValueError('Questo tipo di file non lo leggo: usa mp4, webm, mov o mkv')
                LAVORI.dimentica(q['id'])  # the voice and music of the old video go with it
                for old in os.listdir(d):
                    if old.startswith('video.'):
                        os.remove(os.path.join(d, old))
                with open(os.path.join(d, 'video' + ext), 'wb') as f:
                    f.write(self.body())
                return self.send_json({'ok': True, 'file': 'video' + ext})
            if u.path == '/api/youtube':
                url = json.loads(self.body().decode('utf-8')).get('url', '')
                if re.match(r'^https?://', url or ''):
                    LAVORI.dimentica(q['id'])
                f, title, updated = youtube(q['id'], url)
                return self.send_json({'ok': True, 'file': f, 'titolo': title, 'aggiornato': updated})
            if u.path == '/api/esporta':
                out = export(q['id'], self.body(), q.get('volume', '1'))
                return self.send_json({'ok': True, 'file': os.path.basename(out)})
            return self.send_json({'errore': 'non trovato'}, 404)
        except (ValueError, RuntimeError, KeyError, subprocess.TimeoutExpired) as e:
            return self.send_json({'errore': str(e)}, 400)


def running():
    try:
        with socket.create_connection(('127.0.0.1', PORT), timeout=0.5):
            return True
    except OSError:
        return False


def open_window():
    url = f'http://127.0.0.1:{PORT}/'
    edge = [os.path.join(os.environ.get(k, ''), 'Microsoft', 'Edge', 'Application', 'msedge.exe')
            for k in ('ProgramFiles(x86)', 'ProgramFiles')]
    edge = next((e for e in edge if os.path.exists(e)), None)
    if edge:
        subprocess.Popen([edge, f'--app={url}', '--window-size=1400,900'])
    else:
        import webbrowser
        webbrowser.open(url)


def main():
    if os.name == 'nt':
        try:
            import ctypes
            ctypes.windll.shell32.SetCurrentProcessExplicitAppUserModelID('Garadron.Spillis')
        except Exception:
            pass
    window = '--no-window' not in sys.argv
    if '--riavvio' in sys.argv:
        if not take_over():
            return
    elif running():
        if window:
            open_window()
        return
    srv = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    global LAVORI
    LAVORI = ia.Lavori(DATA, PROJECTS, tool('ffmpeg'), read_json, write_json)
    threading.Thread(target=watch_code, daemon=True).start()
    if window:
        threading.Timer(0.6, open_window).start()
    srv.serve_forever()
    srv.socket.close()  # the new server comes in; a write still in progress finishes first
    for _ in range(3000):
        with BUSY_LOCK:
            if not BUSY:
                break
        time.sleep(0.1)


if __name__ == '__main__':
    main()
