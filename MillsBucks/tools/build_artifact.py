#!/usr/bin/env python3
"""Derive the Artifact-hosted build from web/index.html.

The host takes one complete HTML document and serves nothing beside it, so the
manifest, the icons and the service worker have nothing to point at and are
dropped. Everything else — markup, styles, logic, localStorage — is the same
file the repo ships.

    python3 tools/build_artifact.py [outfile]
"""
import io
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "web" / "index.html"
OUT = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "build" / "artifact.html"

# what the host's gallery search reads; it describes the page, never saved data
SEARCH = ("A reward tracker for kids, like a chore chart or allowance ledger. A parent logs Mills Bucks earned "
          "for reading, school, sports and helping at home, spends them on rewards, and sees the balance in "
          "dollars. Each way of earning has a daily or weekly limit. Banknote greens, one large balance figure, "
          "and tabs for Home, Earn, Spend, History and Settings.")

html = io.open(SRC, encoding="utf-8").read()


def cut(pattern, replacement="", expect=1):
    """Replace exactly `expect` matches, so a change in the source cannot slip through."""
    global html
    html, n = re.subn(pattern, lambda _: replacement, html, flags=re.S)
    if n != expect:
        raise SystemExit(f"expected {expect} of {pattern!r} in {SRC}, found {n}")


cut(r'<link rel="(?:manifest|apple-touch-icon|icon)"[^>]*>\n', expect=3)
cut(r'if\("serviceWorker" in navigator\)\{.*?\n\}\n')
cut(r"</title>\n", f'</title>\n<meta name="claude:search" content="{SEARCH}">\n')

if not html.startswith("<!doctype html>") or not html.rstrip().endswith("</html>"):
    raise SystemExit("the build is not a complete HTML document")
for word in ('rel="manifest"', "icons/icon-", "serviceWorker"):
    if word in html:
        raise SystemExit(f"artifact build still contains {word!r}")

OUT.parent.mkdir(parents=True, exist_ok=True)
io.open(OUT, "w", encoding="utf-8").write(html)
print(f"wrote {OUT} ({OUT.stat().st_size} bytes)")
