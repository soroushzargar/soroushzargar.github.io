#!/usr/bin/env python3
"""
Local preview server for the four design directions.

    python3 designs/serve.py            # gallery on http://localhost:8000
    python3 designs/serve.py --port 9000 --host 0.0.0.0

One process, several ports:

    BASE      gallery: all four designs side by side
    BASE + 1  design 1 (preprint)
    BASE + 2  design 2 (coverage)
    BASE + 3  design 3 (topology)
    BASE + 4  design 4 (folio)
    BASE + 5  the current site, untouched

Each design folder is an *overlay* on the repository root: a request is
answered from designs/<name>/ when the file exists there, and from the root
otherwise. So a design's pages see data/, blogs/, portrait.jpg, resume.pdf and
assets/asd-plots/ at exactly the paths they have in production; promoting a
design means copying its folder over the root (see designs/README.md).

HTML pages on the design ports get one extra <script> injected: a small
switcher pinned to the bottom-right corner that jumps to the same page in the
other designs. It is added by this server only; it is not in the design files.
No dependencies beyond the standard library.
"""

import argparse
import json
import mimetypes
import posixpath
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent.parent
DESIGNS_DIR = ROOT / "designs"

DESIGNS = [
    {"slug": "preprint", "name": "Preprint", "offset": 1},
    {"slug": "coverage", "name": "Coverage", "offset": 2},
    {"slug": "topology", "name": "Topology", "offset": 3},
    {"slug": "folio",    "name": "Folio",    "offset": 4},
]
CURRENT = {"slug": "current", "name": "Current site", "offset": 5}

mimetypes.add_type("text/markdown", ".md")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("font/woff2", ".woff2")
mimetypes.add_type("font/ttf", ".ttf")
mimetypes.add_type("application/javascript", ".js")

TEXT_TYPES = ("text/", "application/javascript", "application/json", "image/svg+xml")


def make_handler(site, base_port):
    """site: one of DESIGNS, CURRENT, or None for the gallery."""

    overlay = DESIGNS_DIR / site["slug"] if site and site is not CURRENT else None

    class Handler(BaseHTTPRequestHandler):
        server_version = "DesignPreview/1.0"

        def log_message(self, fmt, *args):  # keep the console quiet
            if args and str(args[1]).startswith(("4", "5")):
                label = site["slug"] if site else "gallery"
                sys.stderr.write("[%s] %s\n" % (label, fmt % args))

        # ── routing ────────────────────────────────────────────────────
        def resolve(self, url_path):
            path = posixpath.normpath(unquote(url_path))
            parts = [p for p in path.split("/") if p and p not in (".", "..")]
            rel = "/".join(parts)
            if url_path.endswith("/") or rel == "":
                rel = (rel + "/index.html").lstrip("/")

            if site is None:  # gallery
                if rel in ("index.html", ""):
                    return DESIGNS_DIR / "gallery.html"
                return None

            candidates = []
            if overlay is not None:
                candidates.append(overlay / rel)
            candidates.append(ROOT / rel)
            for c in candidates:
                try:
                    c = c.resolve()
                except OSError:
                    continue
                if (c == ROOT or ROOT in c.parents) and c.is_file():
                    return c
                if c.is_dir() and (c / "index.html").is_file():
                    return c / "index.html"
            return None

        def not_found_page(self):
            if site is None:
                return None
            for c in ([overlay / "404.html"] if overlay else []) + [ROOT / "404.html"]:
                if c.is_file():
                    return c
            return None

        # ── responses ──────────────────────────────────────────────────
        def do_HEAD(self):
            self.handle_get(head=True)

        def do_GET(self):
            self.handle_get(head=False)

        def handle_get(self, head):
            url = urlsplit(self.path)

            if url.path == "/__preview.js" and site is not None:
                return self.send_bytes(200, "application/javascript", switcher_js(site, base_port), head)
            if url.path == "/__designs.json":
                return self.send_bytes(200, "application/json", designs_json(base_port), head)

            target = self.resolve(url.path)
            status = 200
            if target is None:
                target = self.not_found_page()
                status = 404
                if target is None:
                    return self.send_bytes(404, "text/plain", b"Not found", head)

            ctype = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
            body = target.read_bytes()
            if ctype == "text/html" and site is not None:
                body = inject(body)
            self.send_bytes(status, ctype, body, head)

        def send_bytes(self, status, ctype, body, head):
            if isinstance(body, str):
                body = body.encode("utf-8")
            if ctype.startswith(TEXT_TYPES):
                ctype += "; charset=utf-8"
            self.send_response(status)
            self.send_header("Content-Type", ctype)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            if not head:
                try:
                    self.wfile.write(body)
                except (BrokenPipeError, ConnectionResetError):
                    pass

    return Handler


def inject(html_bytes):
    tag = b'<script src="/__preview.js" defer></script>'
    idx = html_bytes.lower().rfind(b"</body>")
    if idx == -1:
        return html_bytes + tag
    return html_bytes[:idx] + tag + html_bytes[idx:]


def all_sites(base_port):
    return [dict(d, port=base_port + d["offset"]) for d in DESIGNS + [CURRENT]]


def designs_json(base_port):
    return json.dumps({"gallery": base_port, "sites": all_sites(base_port)})


def switcher_js(site, base_port):
    config = json.dumps({"current": site["slug"], "gallery": base_port, "sites": all_sites(base_port)})
    return (DESIGNS_DIR / "preview-switcher.js").read_text("utf-8").replace("__CONFIG__", config)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=8000, help="gallery port; designs use the next five (default 8000)")
    parser.add_argument("--host", default="127.0.0.1", help="interface to bind (default 127.0.0.1)")
    args = parser.parse_args()

    sites = [(None, args.port)] + [(s, args.port + s["offset"]) for s in DESIGNS + [CURRENT]]
    servers = []
    for site, port in sites:
        try:
            httpd = ThreadingHTTPServer((args.host, port), make_handler(site, args.port))
        except OSError as err:
            sys.exit("Port %d is busy (%s). Try: python3 designs/serve.py --port 9000" % (port, err))
        httpd.daemon_threads = True
        servers.append(httpd)
        threading.Thread(target=httpd.serve_forever, daemon=True).start()

    host = "localhost" if args.host in ("127.0.0.1", "0.0.0.0") else args.host
    print("\n  Design preview\n")
    print("  Gallery      http://%s:%d" % (host, args.port))
    for d in DESIGNS:
        print("  %d. %-9s  http://%s:%d" % (d["offset"], d["name"], host, args.port + d["offset"]))
    print("  Current      http://%s:%d" % (host, args.port + CURRENT["offset"]))
    print("\n  Ctrl+C to stop.\n")

    try:
        threading.Event().wait()
    except KeyboardInterrupt:
        print("\n  Stopped.")
        for s in servers:
            s.shutdown()


if __name__ == "__main__":
    main()
