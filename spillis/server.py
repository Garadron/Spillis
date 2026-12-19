# © 2026 Emmanuel Surace (Garadron). Uso gratuito non commerciale: vedi LICENSE e LICENZA.md.
"""Spillis: the local server. Serves the page, keeps every project on disk (video, recorded takes, state),
downloads YouTube links with yt-dlp and exports the final video with ffmpeg.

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
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC = os.path.join(ROOT, 'spillis', 'static')
DATA = os.environ.get('SPILLIS_DATI') or os.path.join(ROOT, 'dati')
PROJECTS = os.path.join(DATA, 'progetti')
EXPORTS = os.path.join(DATA, 'esportati')
STATE = os.path.join(DATA, 'spillis.json')
PORT = int(os.environ.get('SPILLIS_PORTA') or 8740)
VERSION = '0.2.0'
NO_WINDOW = 0x08000000 if os.name == 'nt' else 0
SAFE = re.compile(r'^[A-Za-z0-9_-]{1,64}$')

os.makedirs(PROJECTS, exist_ok=True)
os.makedirs(EXPORTS, exist_ok=True)


def tool(name):
    """ffmpeg / yt-dlp: from PATH, or next to this Python."""
    found = shutil.which(name)
    if found:
        return found
    cand = os.path.join(os.path.dirname(sys.executable), 'Scripts', name + '.exe')
    return cand if os.path.exists(cand) else name


def read_json(path, default):
    try:
        with open(path, encoding='utf-8') as f:
            return json.load(f)
    except (OSError, ValueError):
        return default


def write_json(path, data):
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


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
    st = read_json(STATE, {})
    st['ultimo'] = pid
    write_json(STATE, st)
    return data


def list_projects():
    out = []
    for pid in sorted(os.listdir(PROJECTS), reverse=True):
        p = read_json(os.path.join(PROJECTS, pid, 'progetto.json'), None)
        if p:
            out.append({'id': pid, 'nome': p.get('nome', pid), 'creato': p.get('creato', ''),
                        'tracce': len(p.get('tracce', []))})
    return out


def youtube(pid, url):
    if not re.match(r'^https?://', url or ''):
        raise ValueError('Il link deve cominciare con https://')
    d = project_dir(pid)
    for old in os.listdir(d):
        if old.startswith('video.'):
            os.remove(os.path.join(d, old))
    cmd = [tool('yt-dlp'), '--no-playlist', '--no-progress', '--ffmpeg-location', os.path.dirname(tool('ffmpeg')),
           '-f', 'bv*[height<=1080][ext=mp4]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b', '--merge-output-format', 'mp4',
           '-o', os.path.join(d, 'video.%(ext)s'), '--print', 'after_move:title', url]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding='utf-8', errors='replace',
                       creationflags=NO_WINDOW, timeout=1800)
    files = [f for f in os.listdir(d) if f.startswith('video.') and not f.endswith(('.part', '.ytdl'))]
    if r.returncode != 0 or not files:
        last = (r.stderr or r.stdout or '').strip().splitlines()[-1:] or ['errore sconosciuto']
        raise RuntimeError('Non sono riuscito a scaricare il video: ' + last[0][:200])
    return files[0], (r.stdout.strip().splitlines() or ['Video da YouTube'])[-1]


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
    def do_GET(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == '/api/ping':
                return self.send_json({'ok': True, 'versione': VERSION})
            if u.path == '/api/stato':
                return self.send_json(read_json(STATE, {}))
            if u.path == '/api/progetti':
                return self.send_json({'progetti': list_projects(), 'ultimo': read_json(STATE, {}).get('ultimo')})
            if u.path == '/api/progetto':
                pid = q.get('id') or read_json(STATE, {}).get('ultimo')
                p = read_json(os.path.join(project_dir(pid), 'progetto.json'), None) if pid else None
                if not p:
                    p = new_project()
                st = read_json(STATE, {})
                st['ultimo'] = p['id']
                write_json(STATE, st)
                return self.send_json(p)
            if u.path.startswith('/media/'):
                parts = u.path.split('/')
                if len(parts) == 4:
                    return self.send_file(os.path.join(project_dir(parts[2]), os.path.basename(parts[3])))
                if len(parts) == 5 and parts[3] == 'riprese':
                    return self.send_file(os.path.join(project_dir(parts[2]), 'riprese', os.path.basename(parts[4])))
                return self.send_json({'errore': 'non trovato'}, 404)
            rel = 'index.html' if u.path in ('/', '') else u.path.lstrip('/')
            path = os.path.normpath(os.path.join(STATIC, rel))
            if not path.startswith(STATIC):
                return self.send_json({'errore': 'no'}, 403)
            return self.send_file(path)
        except ValueError as e:
            return self.send_json({'errore': str(e)}, 400)

    def do_PUT(self):
        u = urlparse(self.path)
        q = {k: v[0] for k, v in parse_qs(u.query).items()}
        try:
            if u.path == '/api/stato':
                st = read_json(STATE, {})
                new = json.loads(self.body().decode('utf-8'))
                st.update({k: v for k, v in new.items() if k in ('tutorial_visto',)})
                write_json(STATE, st)
                return self.send_json({'ok': True})
            d = project_dir(q.get('id'))
            if u.path == '/api/progetto':
                data = json.loads(self.body().decode('utf-8'))
                data['id'] = q['id']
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
            d = project_dir(q.get('id'))
            if u.path == '/api/video':
                ext = os.path.splitext(q.get('nome', 'video.mp4'))[1].lower()
                if ext not in ('.mp4', '.webm', '.mov', '.mkv', '.m4v'):
                    raise ValueError('Questo tipo di file non lo leggo: usa mp4, webm, mov o mkv')
                for old in os.listdir(d):
                    if old.startswith('video.'):
                        os.remove(os.path.join(d, old))
                with open(os.path.join(d, 'video' + ext), 'wb') as f:
                    f.write(self.body())
                return self.send_json({'ok': True, 'file': 'video' + ext})
            if u.path == '/api/youtube':
                url = json.loads(self.body().decode('utf-8')).get('url', '')
                f, title = youtube(q['id'], url)
                return self.send_json({'ok': True, 'file': f, 'titolo': title})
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
    if running():
        if window:
            open_window()
        return
    srv = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    if window:
        threading.Timer(0.6, open_window).start()
    srv.serve_forever()


if __name__ == '__main__':
    main()
