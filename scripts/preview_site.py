"""Serve the entire site with loopback-only API proxying and review banner.

Start the local Wrangler worker on port 8788 before running this script.
"""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import urllib.request
import urllib.error
import argparse

ROOT = Path(__file__).resolve().parents[1]


class ReviewHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def do_GET(self):
        if self.path.startswith('/__preview/store') or self.path.startswith('/__preview/analytics'):
            return self.proxy()
        if self.path.split('?')[0] == '/__preview/label':
            data = b'<h1>SIMULATED POSTAGE LABEL</h1><p>No postage has been bought. This local preview is not a usable shipping label.</p>'
            self.send_response(200); self.send_header('Content-Type', 'text/html'); self.end_headers(); self.wfile.write(data); return
        if self.path.split('?')[0] == '/__preview/client.js':
            data = (ROOT / 'scripts/local-preview/client.js').read_bytes()
            self.send_response(200); self.send_header('Content-Type', 'application/javascript'); self.end_headers(); self.wfile.write(data); return
        path = Path(self.translate_path(self.path))
        if path.is_dir():
            path = path / 'index.html'
        if path.suffix == '.html' and path.is_file():
            html = path.read_text(encoding='utf-8').replace('<head>', '<head><script src="/__preview/client.js"></script>', 1)
            data = html.encode('utf-8')
            self.send_response(200); self.send_header('Content-Type', 'text/html; charset=utf-8'); self.send_header('Cache-Control', 'no-store'); self.end_headers(); self.wfile.write(data); return
        return super().do_GET()

    def proxy(self):
        target = 'http://127.0.0.1:8788' + self.path.removeprefix('/__preview')
        body = self.rfile.read(int(self.headers.get('Content-Length', '0'))) if self.command not in ('GET', 'HEAD') else None
        headers = {key: value for key, value in self.headers.items() if key.lower() in ('authorization', 'content-type')}
        req = urllib.request.Request(target, data=body, headers=headers, method=self.command)
        try:
            response = urllib.request.urlopen(req, timeout=30)
        except urllib.error.HTTPError as error:
            response = error
        except urllib.error.URLError:
            self.send_response(503); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b'{"error":"Start the local review API on port 8788 first."}'); return
        with response:
            self.send_response(response.status); self.send_header('Content-Type', response.headers.get('Content-Type', 'application/json')); self.send_header('Cache-Control', 'no-store'); self.end_headers(); self.wfile.write(response.read())

    def do_POST(self):
        if self.path.startswith('/__preview/'):
            return self.proxy()
        self.send_error(405)

    do_PUT = do_POST
    do_DELETE = do_POST


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8038)
    args = parser.parse_args()
    print(f'Local review: http://127.0.0.1:{args.port} (no live provider operations)', flush=True)
    ThreadingHTTPServer(('127.0.0.1', args.port), ReviewHandler).serve_forever()
