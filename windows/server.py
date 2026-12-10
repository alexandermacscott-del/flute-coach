"""Flute Coach local server: serves the app on http://localhost:8000 (the
microphone needs localhost or https) and saves the practice log the app
sends to practice-log.json in this folder, so Claude can read it."""
import http.server
import os

FOLDER = os.path.dirname(os.path.abspath(__file__))
LOG = os.path.join(FOLDER, "practice-log.json")
MAX_BYTES = 20 * 1024 * 1024


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=FOLDER, **kwargs)

    def do_POST(self):
        if self.path != "/practice-log" or self.client_address[0] not in ("127.0.0.1", "::1"):
            self.send_error(404)
            return
        length = int(self.headers.get("Content-Length", 0))
        if length <= 0 or length > MAX_BYTES:
            self.send_error(413)
            return
        body = self.rfile.read(length)
        tmp = LOG + ".tmp"
        with open(tmp, "wb") as f:
            f.write(body)
        os.replace(tmp, LOG)
        self.send_response(204)
        self.end_headers()


with http.server.ThreadingHTTPServer(("", 8000), Handler) as httpd:
    print("Flute Coach is running at http://localhost:8000/flute-coach.html - close this window to stop.")
    httpd.serve_forever()
