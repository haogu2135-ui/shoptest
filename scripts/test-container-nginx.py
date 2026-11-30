#!/usr/bin/env python3
"""Exercise the container's nginx routing against a local fake API, without Docker."""
import http.client
import http.server
import os
from pathlib import Path
import shutil
import socket
import subprocess
import tempfile
import threading
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]


class Backend(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = ('%s|%s|%s' % (self.path, self.headers.get('X-Forwarded-Proto', ''),
                              self.headers.get('Upgrade', ''))).encode()
        self.send_response(200)
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_args):
        pass


class ContainerNginxTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        if not shutil.which('nginx'):
            raise unittest.SkipTest('nginx is not installed')
        cls.tmp = tempfile.TemporaryDirectory(prefix='shop-nginx-')
        directory = Path(cls.tmp.name)
        os.chmod(directory, 0o755)
        html = directory / 'html'
        html.mkdir()
        (html / 'index.html').write_text('shop-shell')
        (html / 'runtime-config.js').write_text('runtime')
        (html / '.well-known').mkdir()
        (html / '.well-known/security.txt').write_text('Contact: https://petsanything.com/\n')
        (html / 'assets').mkdir()
        (html / 'assets/hero.webp').write_bytes(b'webp')
        (html / 'static').mkdir()
        (html / 'static/app.js').write_text('const storefrontPayload = ' + repr('asset-' * 400) + ';')
        cls.backend = http.server.ThreadingHTTPServer(('127.0.0.1', 0), Backend)
        cls.backend_thread = threading.Thread(target=cls.backend.serve_forever, daemon=True)
        cls.backend_thread.start()
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            cls.port = sock.getsockname()[1]
        config = (ROOT / 'frontend/nginx.container.conf').read_text()
        config = config.replace('listen 80;', f'listen 127.0.0.1:{cls.port};')
        config = config.replace('/usr/share/nginx/html', str(html))
        config = config.replace('http://backend:8081', f'http://127.0.0.1:{cls.backend.server_port}')
        config_path = directory / 'nginx.conf'
        config_path.write_text(f'pid {directory}/nginx.pid;\nerror_log stderr;\nevents {{}}\nhttp {{\n{config}\n}}\n')
        cls.process = subprocess.Popen(['nginx', '-p', str(directory), '-c', str(config_path), '-g', 'daemon off;'],
                                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
        for _ in range(100):
            if cls.process.poll() is not None:
                raise RuntimeError(cls.process.stderr.read().decode())
            try:
                conn = socket.create_connection(('127.0.0.1', cls.port), timeout=.1)
                conn.close()
                break
            except OSError:
                time.sleep(.05)
        else:
            raise RuntimeError('nginx did not start')

    @classmethod
    def tearDownClass(cls):
        cls.process.terminate()
        cls.process.wait(timeout=5)
        cls.process.stderr.close()
        cls.backend.shutdown()
        cls.backend.server_close()
        cls.backend_thread.join(timeout=5)
        cls.tmp.cleanup()

    def request(self, path, headers=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=3)
        try:
            conn.request('GET', path, headers=headers or {})
            response = conn.getresponse()
            return response.status, dict(response.getheaders()), response.read().decode()
        finally:
            conn.close()

    def request_raw(self, path, headers=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=3)
        try:
            conn.request('GET', path, headers=headers or {})
            response = conn.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            conn.close()

    def test_api_websocket_and_upload_routing(self):
        self.assertEqual(self.request('/api/products?a=1', {'X-Forwarded-Proto': 'https'})[2], '/products?a=1|https|')
        self.assertEqual(self.request('/uploads/pet-gallery/pic.png')[2], '/uploads/pet-gallery/pic.png|http|')
        self.assertEqual(self.request('/ws/support', {'Upgrade': 'websocket'})[2], '/ws/support|http|websocket')

    def test_spa_cache_and_health(self):
        self.assertEqual(self.request('/healthz')[0], 204)
        status, headers, body = self.request('/products/123')
        self.assertEqual((status, body), (200, 'shop-shell'))
        self.assertIn('no-store', headers['Cache-Control'])
        self.assertEqual(headers['X-Content-Type-Options'], 'nosniff')
        self.assertIn("camera=()", headers['Permissions-Policy'])
        self.assertIn("frame-ancestors 'none'", headers['Content-Security-Policy'])
        status, headers, body = self.request('/.well-known/security.txt')
        self.assertEqual((status, body), (200, 'Contact: https://petsanything.com/\n'))
        self.assertIn('max-age=86400', headers['Cache-Control'])
        self.assertIn("default-src 'none'", headers['Content-Security-Policy'])
        status, headers, body = self.request('/assets/hero.webp')
        self.assertEqual((status, body), (200, 'webp'))
        self.assertIn('max-age=2592000', headers['Cache-Control'])
        self.assertEqual(headers['X-Content-Type-Options'], 'nosniff')
        self.assertIn('immutable', self.request('/static/app.js')[1]['Cache-Control'])
        static_headers = self.request('/static/app.js')[1]
        self.assertIn("object-src 'none'", static_headers['Content-Security-Policy'])
        status, headers, body = self.request_raw('/static/app.js', {'Accept-Encoding': 'gzip'})
        self.assertEqual(status, 200)
        self.assertEqual(headers['Content-Encoding'], 'gzip')
        self.assertIn('Accept-Encoding', headers['Vary'])
        self.assertEqual(body[:2], b'\x1f\x8b')
        status, headers, _ = self.request('/static/missing.js')
        self.assertEqual(status, 404)
        self.assertNotIn('immutable', headers.get('Cache-Control', ''))
        self.assertEqual(self.request('/static/app.js.map')[0], 404)


if __name__ == '__main__':
    unittest.main()
