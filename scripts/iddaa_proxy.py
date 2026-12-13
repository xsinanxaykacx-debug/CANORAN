# -*- coding: utf-8 -*-
"""CANLIORANARSIVI için bağımsız İddaa API proxy servisi.
Yalnızca localhost üzerinde dinler; eski EXOR/FIRO proxy'sinden bağımsızdır.
"""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs
from urllib.error import HTTPError, URLError
import json
import urllib.request

HOST = "127.0.0.1"
PORT = 8000
ALLOWED_PREFIXES = ("/sportsbook/", "/statistics/", "/live-results")


class Handler(BaseHTTPRequestHandler):
    def send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Access-Control-Allow-Origin", "http://127.0.0.1:3000")
        self.send_header("Vary", "Origin")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "http://127.0.0.1:3000")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        parsed = urlparse(self.path)
        if parsed.path != "/iddaa-api":
            self.send_json(404, {"error": "Not found"})
            return

        path = parse_qs(parsed.query).get("path", [""])[0].strip()
        if not path.startswith(ALLOWED_PREFIXES):
            self.send_json(403, {"error": "İzin verilmeyen İddaa API yolu."})
            return

        host = "https://sportsbookv2.iddaa.com" if path.startswith("/sportsbook/") else "https://statisticsv2.iddaa.com"
        request = urllib.request.Request(
            host + path,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36",
                "Accept": "application/json, text/plain, */*",
                "Accept-Language": "tr-TR,tr;q=0.9,en;q=0.8",
                "Referer": "https://www.iddaa.com/",
                "Platform": "web",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=25) as response:
                body = response.read()
                self.send_response(response.status)
                self.send_header("Content-Type", response.headers.get("Content-Type", "application/json; charset=utf-8"))
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.send_header("Access-Control-Allow-Origin", "http://127.0.0.1:3000")
                self.end_headers()
                self.wfile.write(body)
        except HTTPError as exc:
            self.send_json(exc.code, {"error": "İddaa API HTTP hatası", "status": exc.code, "reason": str(exc.reason)})
        except (URLError, TimeoutError, OSError) as exc:
            self.send_json(502, {"error": "İddaa bağlantı hatası", "detail": str(exc)})
        except Exception as exc:
            self.send_json(500, {"error": "Proxy hatası", "detail": str(exc)})

    def log_message(self, fmt, *args):
        print("[%s] %s" % (self.log_date_time_string(), fmt % args), flush=True)


if __name__ == "__main__":
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"CANLIORANARŞİVİ İddaa proxy hazır: http://{HOST}:{PORT}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
