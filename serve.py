"""Build Relay and serve only the application at a loopback address."""
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
import runpy
from urllib.parse import urlsplit

root = Path(__file__).resolve().parent
runpy.run_path(str(root/'tools/build.py'))
app = (root/'dist/Relay.html').read_bytes()

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if urlsplit(self.path).path not in ('/', '/Relay.html'):
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(app)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        self.wfile.write(app)

if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 8393), Handler) as server:
        print('Open http://127.0.0.1:8393/ in your browser. Ctrl-C to stop.', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass
