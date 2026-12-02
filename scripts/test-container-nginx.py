#!/usr/bin/env python3
"""Exercise the container's nginx routing against a local fake API, without Docker."""
import http.client
import http.server
import os
from pathlib import Path
import re
import shutil
import socket
import ssl
import subprocess
import tempfile
import threading
import time
import unittest
import yaml

ROOT = Path(__file__).resolve().parents[1]


class Backend(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = ('%s|%s|%s|%s' % (
            self.path,
            self.headers.get('X-Forwarded-Proto', ''),
            self.headers.get('Upgrade', ''),
            self.headers.get('X-Forwarded-For', ''),
        )).encode()
        self.send_response(200)
        # Emit upstream security headers to verify nginx hides them instead of duplicating.
        self.send_header('X-Frame-Options', 'SAMEORIGIN')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Content-Security-Policy', "default-src 'unsafe-inline'")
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
        (html / 'sw.js').write_text('self.addEventListener("install", () => {});')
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
        if 'listen 8080;' not in config:
            raise AssertionError('frontend/nginx.container.conf must listen on unprivileged port 8080')
        config = config.replace('listen 8080;', f'listen 127.0.0.1:{cls.port};')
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

    def request_all_headers(self, path, headers=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.port, timeout=3)
        try:
            conn.request('GET', path, headers=headers or {})
            response = conn.getresponse()
            return response.status, response.getheaders(), response.read().decode()
        finally:
            conn.close()

    def test_api_websocket_and_upload_routing(self):
        self.assertEqual(
            self.request('/api/products?a=1', {'X-Forwarded-Proto': 'https'})[2],
            '/products?a=1|https||127.0.0.1',
        )
        # Untrusted client X-Forwarded-For must NOT be prepended; invalid XFP must fall back to $scheme.
        self.assertEqual(
            self.request('/api/products?b=2', {
                'X-Forwarded-For': '203.0.113.99, 10.0.0.5',
                'X-Forwarded-Proto': 'javascript',
            })[2],
            '/products?b=2|http||127.0.0.1',
        )
        self.assertEqual(
            self.request('/uploads/pet-gallery/pic.png')[2],
            '/uploads/pet-gallery/pic.png|http||127.0.0.1',
        )
        self.assertEqual(
            self.request('/ws/support', {'Upgrade': 'websocket'})[2],
            '/ws/support|http|websocket|127.0.0.1',
        )

    def test_security_header_hardening_and_deduplication(self):
        for path in ('/api/products', '/ws/support', '/uploads/pet-gallery/pic.png'):
            status, raw_headers, _ = self.request_all_headers(path)
            self.assertEqual(status, 200)
            by_name = {}
            for name, value in raw_headers:
                by_name.setdefault(name.lower(), []).append(value)
            self.assertEqual(by_name.get('x-frame-options'), ['DENY'], f'duplicate/wrong XFO on {path}')
            self.assertEqual(by_name.get('x-content-type-options'), ['nosniff'], f'duplicate XCTO on {path}')
            self.assertEqual(len(by_name.get('content-security-policy', [])), 1, f'duplicate CSP on {path}')
            self.assertNotIn('nginx/', ' '.join(by_name.get('server', [])))

        _, upload_headers, _ = self.request('/uploads/pet-gallery/pic.png')
        self.assertEqual(
            upload_headers['Content-Security-Policy'],
            "default-src 'none'; img-src 'self'; sandbox; frame-ancestors 'none'",
        )

    def test_edge_and_static_nginx_config_contracts(self):
        edge_template = (ROOT / 'deploy/nginx/shoptest-edge.conf.template').read_text()
        static_conf = (ROOT / 'deploy/nginx/shoptest-static.conf').read_text()
        container_conf = (ROOT / 'frontend/nginx.container.conf').read_text()

        for name, content in (
            ('shoptest-edge.conf.template', edge_template),
            ('shoptest-static.conf', static_conf),
            ('nginx.container.conf', container_conf),
        ):
            self.assertIn('server_tokens off;', content, name)
            self.assertNotIn('$proxy_add_x_forwarded_for', content, name)
            self.assertNotIn('wss://$host', content, name)
            self.assertIn("object-src 'none'", content, name)
            self.assertIn("default-src 'none'; img-src 'self'; sandbox; frame-ancestors 'none'", content, name)
            self.assertIn('proxy_hide_header Content-Security-Policy;', content, name)
            self.assertIn('proxy_hide_header X-Frame-Options;', content, name)

        self.assertIn('geo $realip_remote_addr $shop_trusted_proxy', edge_template)
        self.assertIn('proxy_set_header X-Forwarded-Proto $shop_forwarded_proto;', edge_template)
        self.assertNotIn('if ($http_x_forwarded_proto != "https")', edge_template)
        self.assertIn('wss://${CANONICAL_SERVER_NAME}', edge_template)
        self.assertNotIn('ws:', container_conf)

        admin_loyalty_matches = re.findall(
            r'location ~ \^/admin\(\?:/\(\?:[^\n]*\bloyalty\b[^\n]*\)',
            edge_template,
        )
        self.assertEqual(
            len(admin_loyalty_matches),
            2,
            'shoptest-edge.conf.template must allow /admin/loyalty in both HTTP and HTTPS SPA allowlists',
        )
        sw_blocks = re.findall(r'location = /sw\.js \{[^}]+\}', edge_template, flags=re.DOTALL)
        self.assertEqual(
            len(sw_blocks),
            2,
            'shoptest-edge.conf.template must define location = /sw.js in both HTTP and HTTPS server blocks',
        )
        for block in sw_blocks:
            self.assertIn(
                'add_header Cache-Control "no-cache, no-store, must-revalidate" always;',
                block,
            )
            self.assertIn('add_header X-Content-Type-Options "nosniff" always;', block)
            self.assertIn('add_header X-Frame-Options "DENY" always;', block)

        container_sw_match = re.search(r'location = /sw\.js \{[^}]+\}', container_conf, flags=re.DOTALL)
        self.assertIsNotNone(container_sw_match, 'frontend/nginx.container.conf must define location = /sw.js')
        self.assertIn(
            'add_header Cache-Control "no-cache, no-store, must-revalidate" always;',
            container_sw_match.group(0),
        )

        static_admin_loyalty_matches = re.findall(
            r'location ~ \^/admin\(\?:/\(\?:[^\n]*\bloyalty\b[^\n]*\)',
            static_conf,
        )
        self.assertEqual(
            len(static_admin_loyalty_matches),
            1,
            'deploy/nginx/shoptest-static.conf must allow /admin/loyalty in its SPA allowlist',
        )
        static_sw_match = re.search(r'location = /sw\.js \{[^}]+\}', static_conf, flags=re.DOTALL)
        self.assertIsNotNone(static_sw_match, 'deploy/nginx/shoptest-static.conf must define location = /sw.js')
        self.assertIn(
            'add_header Cache-Control "no-cache, no-store, must-revalidate" always;',
            static_sw_match.group(0),
        )
        self.assertIn('add_header X-Content-Type-Options "nosniff" always;', static_sw_match.group(0))
        self.assertIn('add_header X-Frame-Options "DENY" always;', static_sw_match.group(0))
        self.assertIn(
            'add_header Strict-Transport-Security "max-age=31536000; includeSubDomains; preload" always;',
            static_sw_match.group(0),
        )
        self.assertIn('client_max_body_size 10m;', static_conf)

    def test_edge_template_nginx_syntax_and_untrusted_xfp_rejection(self):
        edge_template = (ROOT / 'deploy/nginx/shoptest-edge.conf.template').read_text()
        with tempfile.TemporaryDirectory(prefix='shop-edge-nginx-') as tmpdir:
            tmp_path = Path(tmpdir)
            cert_path = tmp_path / 'dummy.crt'
            key_path = tmp_path / 'dummy.key'
            htpasswd = tmp_path / 'htpasswd'
            htpasswd.write_text('admin:$apr1$dummy$dummy\n')
            subprocess.run(
                [
                    'openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
                    '-keyout', str(key_path), '-out', str(cert_path),
                    '-days', '1', '-subj', '/CN=localhost',
                ],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            replacements = {
                '${CANONICAL_SERVER_NAME}': 'petsanything.com',
                '${CANONICAL_REDIRECT_NAMES}': 'www.petsanything.com',
                '${CSP_EXTRA_CONNECT_SRC}': '',
                '${F2B_IP_REDIRECT_NAME}': '192.0.2.10',
                '${F2B_SERVER_NAME}': 'fail2ban.example.test',
                '${F2B_AUTH_FILE}': str(htpasswd),
                '${F2B_DASHBOARD_PORT}': '8790',
                '${F2B_SSL_CERTIFICATE}': str(cert_path),
                '${F2B_SSL_CERTIFICATE_KEY}': str(key_path),
                '${SUB2API_SERVER_NAME}': 'api.example.test',
                '${PDF_SERVER_NAME}': 'pdf.example.test',
                '${PDF_SSL_CERTIFICATE}': str(cert_path),
                '${PDF_SSL_CERTIFICATE_KEY}': str(key_path),
                '${SWITCHER_SERVER_NAME}': 'switch.example.test',
                '${SWITCHER_SSL_CERTIFICATE}': str(cert_path),
                '${SWITCHER_SSL_CERTIFICATE_KEY}': str(key_path),
                '${HTTPS_LISTEN_PORT}': '8443',
                '${SSL_CERTIFICATE}': str(cert_path),
                '${SSL_CERTIFICATE_KEY}': str(key_path),
                '${CLIENT_MAX_BODY_SIZE}': '10m',
                '${BACKEND_ORIGIN}': f'http://127.0.0.1:{self.backend.server_port}',
            }
            rendered = edge_template
            for token, value in replacements.items():
                rendered = rendered.replace(token, value)
            rendered = rendered.replace('listen 80 default_server;', 'listen 127.0.0.1:18080 default_server;')
            rendered = rendered.replace('listen 80;', 'listen 127.0.0.1:18080;')
            rendered = rendered.replace('listen 8443 ssl default_server;', 'listen 127.0.0.1:18443 ssl default_server;')
            rendered = rendered.replace('listen 8443 ssl;', 'listen 127.0.0.1:18443 ssl;')
            conf_file = tmp_path / 'nginx.conf'
            conf_file.write_text(f'pid {tmp_path}/nginx.pid;\nerror_log stderr;\nevents {{}}\nhttp {{\n{rendered}\n}}\n')
            result = subprocess.run(
                ['nginx', '-t', '-p', str(tmp_path), '-c', str(conf_file)],
                capture_output=True, text=True,
            )
            self.assertEqual(result.returncode, 0, result.stderr)

    def test_edge_template_admin_loyalty_spa_and_sw_js_headers(self):
        edge_template = (ROOT / 'deploy/nginx/shoptest-edge.conf.template').read_text()
        with tempfile.TemporaryDirectory(prefix='shop-edge-live-') as tmpdir:
            tmp_path = Path(tmpdir)
            os.chmod(tmp_path, 0o755)
            html = tmp_path / 'html'
            html.mkdir()
            (html / 'index.html').write_text('shop-shell')
            (html / 'sw.js').write_text('self.addEventListener("install", () => {});')
            (html / 'assets').mkdir()
            (html / 'assets/bundle.js').write_text('console.log("ok");')
            cert_path = tmp_path / 'dummy.crt'
            key_path = tmp_path / 'dummy.key'
            htpasswd = tmp_path / 'htpasswd'
            htpasswd.write_text('admin:$apr1$dummy$dummy\n')
            subprocess.run(
                [
                    'openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
                    '-keyout', str(key_path), '-out', str(cert_path),
                    '-days', '1', '-subj', '/CN=petsanything.com',
                ],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            with socket.socket() as s1, socket.socket() as s2:
                s1.bind(('127.0.0.1', 0))
                s2.bind(('127.0.0.1', 0))
                http_port = s1.getsockname()[1]
                https_port = s2.getsockname()[1]

            replacements = {
                '${CANONICAL_SERVER_NAME}': 'petsanything.com',
                '${CANONICAL_REDIRECT_NAMES}': 'www.petsanything.com',
                '${CSP_EXTRA_CONNECT_SRC}': '',
                '${F2B_IP_REDIRECT_NAME}': '192.0.2.10',
                '${F2B_SERVER_NAME}': 'fail2ban.example.test',
                '${F2B_AUTH_FILE}': str(htpasswd),
                '${F2B_DASHBOARD_PORT}': '8790',
                '${F2B_SSL_CERTIFICATE}': str(cert_path),
                '${F2B_SSL_CERTIFICATE_KEY}': str(key_path),
                '${SUB2API_SERVER_NAME}': 'api.example.test',
                '${PDF_SERVER_NAME}': 'pdf.example.test',
                '${PDF_SSL_CERTIFICATE}': str(cert_path),
                '${PDF_SSL_CERTIFICATE_KEY}': str(key_path),
                '${SWITCHER_SERVER_NAME}': 'switch.example.test',
                '${SWITCHER_SSL_CERTIFICATE}': str(cert_path),
                '${SWITCHER_SSL_CERTIFICATE_KEY}': str(key_path),
                '${HTTPS_LISTEN_PORT}': str(https_port),
                '${SSL_CERTIFICATE}': str(cert_path),
                '${SSL_CERTIFICATE_KEY}': str(key_path),
                '${CLIENT_MAX_BODY_SIZE}': '10m',
                '${BACKEND_ORIGIN}': f'http://127.0.0.1:{self.backend.server_port}',
            }
            rendered = edge_template
            for token, value in replacements.items():
                rendered = rendered.replace(token, value)
            rendered = rendered.replace('root /usr/share/nginx/html;', f'root {html};')
            rendered = rendered.replace('listen 80 default_server;', f'listen 127.0.0.1:{http_port} default_server;')
            rendered = rendered.replace('listen 80;', f'listen 127.0.0.1:{http_port};')
            rendered = rendered.replace(
                f'listen {https_port} ssl default_server;',
                f'listen 127.0.0.1:{https_port} ssl default_server;',
            )
            rendered = rendered.replace(
                f'listen {https_port} ssl;',
                f'listen 127.0.0.1:{https_port} ssl;',
            )
            conf_file = tmp_path / 'nginx.conf'
            conf_file.write_text(
                f'pid {tmp_path}/nginx.pid;\nerror_log stderr;\nevents {{}}\nhttp {{\n{rendered}\n}}\n'
            )

            proc = subprocess.Popen(
                ['nginx', '-p', str(tmp_path), '-c', str(conf_file), '-g', 'daemon off;'],
                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
            )
            try:
                for port in (http_port, https_port):
                    for _ in range(100):
                        if proc.poll() is not None:
                            raise RuntimeError(proc.stderr.read().decode())
                        try:
                            conn = socket.create_connection(('127.0.0.1', port), timeout=0.1)
                            conn.close()
                            break
                        except OSError:
                            time.sleep(0.05)
                    else:
                        raise RuntimeError(f'edge nginx did not listen on port {port}')

                ssl_ctx = ssl._create_unverified_context()

                def fetch(scheme, path):
                    if scheme == 'https':
                        conn = http.client.HTTPSConnection('127.0.0.1', https_port, timeout=3, context=ssl_ctx)
                    else:
                        conn = http.client.HTTPConnection('127.0.0.1', http_port, timeout=3)
                    try:
                        conn.request('GET', path, headers={'Host': 'petsanything.com'})
                        resp = conn.getresponse()
                        return resp.status, dict(resp.getheaders()), resp.read().decode()
                    finally:
                        conn.close()

                for scheme in ('http', 'https'):
                    for loyalty_path in ('/admin/loyalty', '/admin/loyalty/', '/admin/loyalty/tiers'):
                        status, headers, body = fetch(scheme, loyalty_path)
                        self.assertEqual(
                            (status, body),
                            (200, 'shop-shell'),
                            f'{scheme} {loyalty_path} must serve SPA shell instead of 404',
                        )
                        self.assertIn('no-store', headers.get('Cache-Control', ''), f'{scheme} {loyalty_path}')

                    unknown_status, _, _ = fetch(scheme, '/admin/does-not-exist')
                    self.assertEqual(unknown_status, 404, f'{scheme} unknown admin route must still 404')

                    sw_status, sw_headers, sw_body = fetch(scheme, '/sw.js')
                    self.assertEqual(sw_status, 200, f'{scheme} /sw.js')
                    self.assertEqual(sw_body, 'self.addEventListener("install", () => {});')
                    self.assertEqual(
                        sw_headers.get('Cache-Control'),
                        'no-cache, no-store, must-revalidate',
                        f'{scheme} /sw.js must never be 30d cached',
                    )
                    self.assertEqual(sw_headers.get('X-Content-Type-Options'), 'nosniff')
                    self.assertEqual(sw_headers.get('X-Frame-Options'), 'DENY')
                    self.assertIn("object-src 'none'", sw_headers.get('Content-Security-Policy', ''))
                    if scheme == 'https':
                        self.assertIn('max-age=31536000', sw_headers.get('Strict-Transport-Security', ''))

                    js_status, js_headers, _ = fetch(scheme, '/assets/bundle.js')
                    self.assertEqual(js_status, 200, f'{scheme} /assets/bundle.js')
                    self.assertEqual(js_headers.get('Cache-Control'), 'public, max-age=2592000')
            finally:
                proc.terminate()
                proc.wait(timeout=5)
                proc.stderr.close()

    def test_static_conf_admin_loyalty_spa_and_sw_js_headers(self):
        static_conf = (ROOT / 'deploy/nginx/shoptest-static.conf').read_text()
        with tempfile.TemporaryDirectory(prefix='shop-static-live-') as tmpdir:
            tmp_path = Path(tmpdir)
            os.chmod(tmp_path, 0o755)
            html = tmp_path / 'html'
            html.mkdir()
            (html / 'index.html').write_text('shop-shell')
            (html / 'sw.js').write_text('self.addEventListener("install", () => {});')
            (html / 'assets').mkdir()
            (html / 'assets/bundle.js').write_text('console.log("ok");')
            cert_path = tmp_path / 'dummy.crt'
            key_path = tmp_path / 'dummy.key'
            subprocess.run(
                [
                    'openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
                    '-keyout', str(key_path), '-out', str(cert_path),
                    '-days', '1', '-subj', '/CN=petsanything.com',
                ],
                check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )
            with socket.socket() as s1, socket.socket() as s2:
                s1.bind(('127.0.0.1', 0))
                s2.bind(('127.0.0.1', 0))
                http_port = s1.getsockname()[1]
                https_port = s2.getsockname()[1]

            rendered = static_conf
            rendered = rendered.replace('listen 80;', f'listen 127.0.0.1:{http_port};')
            rendered = rendered.replace('listen 443 ssl;', f'listen 127.0.0.1:{https_port} ssl;')
            rendered = rendered.replace(
                '/etc/letsencrypt/live/petsanything.com/fullchain.pem',
                str(cert_path),
            )
            rendered = rendered.replace(
                '/etc/letsencrypt/live/petsanything.com/privkey.pem',
                str(key_path),
            )
            rendered = rendered.replace('root /var/www/shoptest;', f'root {html};')
            rendered = rendered.replace(
                'http://127.0.0.1:8081',
                f'http://127.0.0.1:{self.backend.server_port}',
            )
            conf_file = tmp_path / 'nginx.conf'
            conf_file.write_text(
                f'pid {tmp_path}/nginx.pid;\nerror_log stderr;\nevents {{}}\nhttp {{\n{rendered}\n}}\n'
            )

            syntax = subprocess.run(
                ['nginx', '-t', '-p', str(tmp_path), '-c', str(conf_file)],
                capture_output=True, text=True,
            )
            self.assertEqual(syntax.returncode, 0, syntax.stderr)

            proc = subprocess.Popen(
                ['nginx', '-p', str(tmp_path), '-c', str(conf_file), '-g', 'daemon off;'],
                stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
            )
            try:
                for port in (http_port, https_port):
                    for _ in range(100):
                        if proc.poll() is not None:
                            raise RuntimeError(proc.stderr.read().decode())
                        try:
                            conn = socket.create_connection(('127.0.0.1', port), timeout=0.1)
                            conn.close()
                            break
                        except OSError:
                            time.sleep(0.05)
                    else:
                        raise RuntimeError(f'static nginx did not listen on port {port}')

                ssl_ctx = ssl._create_unverified_context()

                def fetch_https(path):
                    conn = http.client.HTTPSConnection('127.0.0.1', https_port, timeout=3, context=ssl_ctx)
                    try:
                        conn.request('GET', path, headers={'Host': 'petsanything.com'})
                        resp = conn.getresponse()
                        return resp.status, dict(resp.getheaders()), resp.read().decode()
                    finally:
                        conn.close()

                for loyalty_path in ('/admin/loyalty', '/admin/loyalty/', '/admin/loyalty/tiers'):
                    status, headers, body = fetch_https(loyalty_path)
                    self.assertEqual(
                        (status, body),
                        (200, 'shop-shell'),
                        f'static conf {loyalty_path} must serve SPA shell instead of 404',
                    )
                    self.assertIn('no-store', headers.get('Cache-Control', ''), f'static conf {loyalty_path}')

                unknown_status, _, _ = fetch_https('/admin/does-not-exist')
                self.assertEqual(unknown_status, 404, 'static conf unknown admin route must still 404')

                sw_status, sw_headers, sw_body = fetch_https('/sw.js')
                self.assertEqual(sw_status, 200, 'static conf /sw.js')
                self.assertEqual(sw_body, 'self.addEventListener("install", () => {});')
                self.assertEqual(
                    sw_headers.get('Cache-Control'),
                    'no-cache, no-store, must-revalidate',
                    'static conf /sw.js must never be 30d cached',
                )
                self.assertEqual(sw_headers.get('X-Content-Type-Options'), 'nosniff')
                self.assertEqual(sw_headers.get('X-Frame-Options'), 'DENY')
                self.assertIn("object-src 'none'", sw_headers.get('Content-Security-Policy', ''))
                self.assertIn('max-age=31536000', sw_headers.get('Strict-Transport-Security', ''))

                js_status, js_headers, _ = fetch_https('/assets/bundle.js')
                self.assertEqual(js_status, 200, 'static conf /assets/bundle.js')
                self.assertEqual(js_headers.get('Cache-Control'), 'public, max-age=2592000')
            finally:
                proc.terminate()
                proc.wait(timeout=5)
                proc.stderr.close()

    def test_spa_cache_and_health(self):
        self.assertEqual(self.request('/healthz')[0], 204)
        status, headers, body = self.request('/products/123')
        self.assertEqual((status, body), (200, 'shop-shell'))
        self.assertIn('no-store', headers['Cache-Control'])
        self.assertEqual(headers['X-Content-Type-Options'], 'nosniff')
        self.assertIn("camera=()", headers['Permissions-Policy'])
        self.assertIn("frame-ancestors 'none'", headers['Content-Security-Policy'])
        self.assertNotIn("ws:", headers['Content-Security-Policy'])
        status, headers, body = self.request('/admin/loyalty')
        self.assertEqual((status, body), (200, 'shop-shell'))
        self.assertIn('no-store', headers['Cache-Control'])
        status, headers, body = self.request('/sw.js')
        self.assertEqual((status, body), (200, 'self.addEventListener("install", () => {});'))
        self.assertEqual(headers['Cache-Control'], 'no-cache, no-store, must-revalidate')
        self.assertEqual(headers['X-Content-Type-Options'], 'nosniff')
        self.assertEqual(headers['X-Frame-Options'], 'DENY')
        self.assertIn("object-src 'none'", headers['Content-Security-Policy'])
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


class ContainerHardeningContractTest(unittest.TestCase):
    TMPFS_SIZE_PATTERN = re.compile(r'(?:^|,)size=[1-9]\d*[kKmMgG](?:,|$)')

    def _parse_and_validate_bounded_tmpfs(self, svc, label):
        tmpfs = svc.get('tmpfs', [])
        self.assertIsInstance(tmpfs, list, f'{label} tmpfs must be a list')
        parsed = {}
        for entry in tmpfs:
            self.assertIsInstance(entry, str, f'{label} tmpfs entry {entry!r} must be a mount string with size=')
            path, sep, opts = entry.partition(':')
            self.assertTrue(path.startswith('/'), f'{label} tmpfs path {entry!r} must be absolute')
            self.assertTrue(
                sep and self.TMPFS_SIZE_PATTERN.search(opts),
                f'{label} tmpfs entry {entry!r} must include a bounded size= cap (e.g. size=64m)',
            )
            parsed[path] = opts
        return parsed

    def test_frontend_container_runs_unprivileged_on_port_8080(self):
        dockerfile = (ROOT / 'deploy/frontend.Dockerfile').read_text()
        container_conf = (ROOT / 'frontend/nginx.container.conf').read_text()

        self.assertIn('FROM nginxinc/nginx-unprivileged:1.27-alpine', dockerfile)
        self.assertNotIn('FROM nginx:1.27-alpine', dockerfile)
        self.assertIn('EXPOSE 8080', dockerfile)
        self.assertNotIn('EXPOSE 80\n', dockerfile)
        self.assertIn('http://127.0.0.1:8080/healthz', dockerfile)

        self.assertIn('listen 8080;', container_conf)
        self.assertNotIn('listen 80;', container_conf)

    def test_java_dockerfiles_use_exec_for_sigterm_and_non_root_user(self):
        for rel_path in (
            'deploy/backend.Dockerfile',
            'deploy/backend.source.Dockerfile',
            'deploy/gateway.Dockerfile',
        ):
            content = (ROOT / rel_path).read_text()
            self.assertIn('USER shoptest', content, rel_path)
            self.assertIn('exec java $JAVA_OPTS -jar ', content, rel_path)
            self.assertNotIn('"java $JAVA_OPTS -jar ', content, rel_path)

    def test_docker_compose_files_enforce_least_privilege_hardening(self):
        compose_files = (
            'deploy/docker-compose.container.yml',
            'deploy/docker-compose.backend.yml',
            'deploy/docker-compose.nacos-gateway.yml',
            'deploy/docker-compose.frontend-edge.yml',
        )
        loaded = {}
        loaded_docs = {}
        for rel_path in compose_files:
            doc = yaml.safe_load((ROOT / rel_path).read_text())
            self.assertIsInstance(doc, dict, rel_path)
            services = doc.get('services')
            self.assertIsInstance(services, dict, rel_path)
            self.assertTrue(services, rel_path)
            loaded[rel_path] = services
            loaded_docs[rel_path] = doc

            for svc_name, svc in services.items():
                label = f'{rel_path}:{svc_name}'
                self.assertIs(svc.get('read_only'), True, f'{label} must set read_only: true')
                self.assertIn('ALL', svc.get('cap_drop', []), f'{label} must drop ALL capabilities')
                self.assertIn(
                    'no-new-privileges:true',
                    svc.get('security_opt', []),
                    f'{label} must set security_opt no-new-privileges:true',
                )
                tmpfs_mounts = self._parse_and_validate_bounded_tmpfs(svc, label)
                self.assertIn('/tmp', tmpfs_mounts, f'{label} must mount /tmp as bounded tmpfs')
                if rel_path != 'deploy/docker-compose.frontend-edge.yml':
                    self.assertFalse(svc.get('cap_add'), f'{label} must not add Linux capabilities')

        container_services = loaded['deploy/docker-compose.container.yml']
        self.assertIn(
            '${SHOP_BIND_IP:-127.0.0.1}:${SHOP_HTTP_PORT:-8088}:8080',
            container_services['frontend'].get('ports', []),
        )
        container_frontend_tmpfs = self._parse_and_validate_bounded_tmpfs(
            container_services['frontend'], 'deploy/docker-compose.container.yml:frontend'
        )
        for path in ('/tmp', '/var/cache/nginx', '/var/run'):
            self.assertIn(path, container_frontend_tmpfs)
        self.assertIn('uploads:/app/uploads', container_services['backend'].get('volumes', []))

        backend_services = loaded['deploy/docker-compose.backend.yml']
        self.assertIn('../uploads:/app/uploads', backend_services['shoptest-backend'].get('volumes', []))

        nacos_services = loaded['deploy/docker-compose.nacos-gateway.yml']
        nacos_volumes_def = loaded_docs['deploy/docker-compose.nacos-gateway.yml'].get('volumes', {})
        self.assertEqual(
            str(nacos_services['redis'].get('user')),
            '999:999',
            'deploy/docker-compose.nacos-gateway.yml:redis must run as non-root user 999:999',
        )
        self.assertIn('redis-data:/data', nacos_services['redis'].get('volumes', []))
        self.assertIn('../uploads:/app/uploads', nacos_services['backend'].get('volumes', []))
        self.assertIn('nacos-data:/home/nacos/data', nacos_services['nacos'].get('volumes', []))
        self.assertIn('nacos-logs:/home/nacos/logs', nacos_services['nacos'].get('volumes', []))
        self.assertIn('nacos-conf:/home/nacos/conf', nacos_services['nacos'].get('volumes', []))
        self.assertIn('nacos-conf', nacos_volumes_def)
        nacos_tmpfs = self._parse_and_validate_bounded_tmpfs(
            nacos_services['nacos'], 'deploy/docker-compose.nacos-gateway.yml:nacos'
        )
        for path in ('/tmp', '/home/nacos/work'):
            self.assertIn(path, nacos_tmpfs)

        edge_frontend = loaded['deploy/docker-compose.frontend-edge.yml']['shoptest-frontend']
        self.assertEqual(
            set(edge_frontend.get('cap_add', [])),
            {'NET_BIND_SERVICE', 'CHOWN', 'SETUID', 'SETGID'},
            'deploy/docker-compose.frontend-edge.yml:shoptest-frontend must grant NET_BIND_SERVICE, CHOWN, SETUID, SETGID for nginx:1.27-alpine',
        )
        edge_frontend_tmpfs = self._parse_and_validate_bounded_tmpfs(
            edge_frontend, 'deploy/docker-compose.frontend-edge.yml:shoptest-frontend'
        )
        for path in ('/tmp', '/var/cache/nginx', '/var/run', '/etc/nginx/conf.d'):
            self.assertIn(path, edge_frontend_tmpfs)
        self.assertEqual(
            edge_frontend.get('environment', {}).get('CLIENT_MAX_BODY_SIZE'),
            '${CLIENT_MAX_BODY_SIZE:-10m}',
            'deploy/docker-compose.frontend-edge.yml must default CLIENT_MAX_BODY_SIZE to 10m to match backend upload limits',
        )

    def test_java_compose_log_paths_tmpfs_and_curl_healthchecks(self):
        backend_dockerfiles = (
            'deploy/backend.Dockerfile',
            'deploy/backend.source.Dockerfile',
        )
        for rel_path in backend_dockerfiles:
            content = (ROOT / rel_path).read_text()
            self.assertIn('/app/logs', content, f'{rel_path} must create /app/logs mountpoint for read_only rootfs')

        gateway_dockerfile = (ROOT / 'deploy/gateway.Dockerfile').read_text()
        if 'alpine' in gateway_dockerfile:
            self.assertIn(
                'apk add --no-cache curl',
                gateway_dockerfile,
                'deploy/gateway.Dockerfile (Alpine) must install curl for curl-based healthchecks',
            )

        compose_expectations = (
            (
                'deploy/docker-compose.backend.yml',
                'shoptest-backend',
                ('/tmp', '/app/logs', '/home/shoptest/logs', '/home/shoptest/nacos'),
                'http://127.0.0.1:8081/actuator/health',
                True,
            ),
            (
                'deploy/docker-compose.container.yml',
                'backend',
                ('/tmp', '/app/logs'),
                'http://127.0.0.1:8081/actuator/health',
                True,
            ),
            (
                'deploy/docker-compose.nacos-gateway.yml',
                'backend',
                ('/tmp', '/app/logs', '/home/shoptest/logs', '/home/shoptest/nacos'),
                'http://127.0.0.1:8081/actuator/health',
                True,
            ),
            (
                'deploy/docker-compose.nacos-gateway.yml',
                'gateway',
                ('/tmp', '/home/shoptest/logs', '/home/shoptest/nacos'),
                'http://127.0.0.1:8080/actuator/health',
                False,
            ),
        )

        for rel_path, svc_name, required_tmpfs, expected_health_url, require_log_env in compose_expectations:
            doc = yaml.safe_load((ROOT / rel_path).read_text())
            svc = doc['services'][svc_name]
            label = f'{rel_path}:{svc_name}'

            tmpfs_mounts = self._parse_and_validate_bounded_tmpfs(svc, label)
            for path in required_tmpfs:
                self.assertIn(path, tmpfs_mounts, f'{label} must mount {path} as bounded tmpfs')

            if require_log_env:
                env = svc.get('environment', {})
                if isinstance(env, dict):
                    log_file = str(env.get('LOG_FILE_NAME', ''))
                else:
                    log_file = next(
                        (item.split('=', 1)[1] for item in env if str(item).startswith('LOG_FILE_NAME=')),
                        '',
                    )
                self.assertIn(
                    '/tmp/logs/shop-backend.log',
                    log_file,
                    f'{label} must default LOG_FILE_NAME to /tmp/logs/shop-backend.log for read_only rootfs',
                )

            health_test = svc.get('healthcheck', {}).get('test', [])
            health_cmd = ' '.join(str(part) for part in health_test) if isinstance(health_test, list) else str(health_test)
            self.assertIn('curl -fsS', health_cmd, f'{label} healthcheck must use curl -fsS')
            self.assertNotIn('wget', health_cmd, f'{label} healthcheck must not rely on wget')
            self.assertIn(expected_health_url, health_cmd, f'{label} healthcheck must probe {expected_health_url}')


if __name__ == '__main__':
    unittest.main()
