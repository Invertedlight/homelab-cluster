#!/usr/bin/env python3
"""Mock BlueBubbles send API for staging n8n.

Accepts POST /api/v1/message/text, logs the request, and returns success.
Query values are not logged: httpQueryAuth puts the password there.
This process does not open any outbound connection.
"""

import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlsplit

SEND_PATH = "/api/v1/message/text"


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/healthz":
            self._send(200, b"ok\n", "text/plain")
            return
        self._send(404, b"not found\n", "text/plain")

    def do_POST(self):
        split = urlsplit(self.path)
        length = int(self.headers.get("Content-Length", "0") or "0")
        raw = self.rfile.read(length) if length else b""
        query_keys = ",".join(sorted(parse_qs(split.query, keep_blank_values=True)))
        print(
            f"request method=POST path={split.path} query_keys={query_keys} "
            f"body={raw.decode('utf-8', 'replace')}",
            flush=True,
        )
        if split.path != SEND_PATH:
            self._send(404, b'{"status":404,"message":"not found"}\n', "application/json")
            return
        payload = json.dumps(
            {
                "status": 200,
                "message": "Message sent!",
                "data": {"guid": "mock", "text": "accepted"},
            }
        ).encode()
        self._send(200, payload, "application/json")

    def _send(self, code, payload, content_type):
        self.send_response(code)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, fmt, *args):
        return


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", 1234), Handler).serve_forever()
