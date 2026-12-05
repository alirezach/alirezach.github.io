"""Writes .ci/status.txt and trimmed logs after a render on GitHub.

The report says which parts rendered and lists a few facts about the result,
so a render can be checked without opening the Actions log.
"""
import collections
import datetime
import json
import os
import pathlib
import re
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[2]
CI = ROOT / ".ci"
DOCS = ROOT / "docs"
NL = chr(10)
ANSI = re.compile(chr(27) + re.escape("[") + "[0-9;]*[A-Za-z]")
NOTABLE = re.compile("ERROR|WARN|[Ee]rror:|rror running|not found|Undefined|Missing|cannot|Cannot")
PAGES = ["index.html", "projects.html", "blog.html", "about.html", "cv.html", "404.html", "blog/2024-07-26-welcome/index.html"]
MARKS = ["hero", "scene", "hero-facts", "band", "page-head", "work-row", "row", "mirror-row", "now-row", "cv-item", "tl-row", "cv-cert", "chip", "quarto-post", "navbar-logo", "quarto-color-scheme-toggle"]
STYLE_CHECKS = (("components", ".work-row"), ("cv", ".cv-item"), ("Vazirmatn", "vazirmatn"), ("Roboto Mono", "roboto mono"), ("font import", "fonts.googleapis.com"), ("home", ".scene-frame"), ("signal colour", "e39a1d"), ("dark paper", "1f1f29"))
# Scripts, styles and fonts a page loads from another site.
EXTERNAL = re.compile('<(?:script|link)[^>]+(?:src|href)="https?://([^/"]+)', re.I)
FONT_URL = re.compile(r'url\(["\']?((?:[.][.]/)*fonts/[^"\')]+[.]woff2)')
OWN_HOST = "alirezach.github.io"
# name@host.tld; the last part must be letters, so "package@2.11.8" is not one
MAIL = re.compile(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:[.][A-Za-z0-9-]+)*[.][A-Za-z]{2,}")
OWN = {"status.txt", "html.log", "pdf.log", "cv-pdf.txt"}
out = []


def add(line=""):
    out.append(line)


def yn(flag):
    return "yes" if flag else "no"


def run(*cmd, binary=False):
    try:
        done = subprocess.run(cmd, cwd=ROOT, capture_output=True, timeout=120)
    except Exception:
        return None
    if done.returncode != 0:
        return None
    return done.stdout if binary else done.stdout.decode("utf-8", "replace").strip()


def read_log(path):
    path = pathlib.Path(path)
    if not path.exists():
        return []
    text = ANSI.sub("", path.read_text(encoding="utf-8", errors="replace"))
    return [line.rstrip()[:300] for line in text.splitlines() if line.strip()]


def write_tail(name, sources, keep):
    lines = []
    for label, path in sources:
        chunk = read_log(path)
        if chunk:
            lines.append("== " + label + ": " + str(len(chunk)) + " lines, last " + str(min(keep, len(chunk))) + " kept")
            lines.extend(chunk[-keep:])
    target = CI / name
    if lines:
        target.write_text(NL.join(lines) + NL, encoding="utf-8")
    elif target.exists():
        target.unlink()
    return lines


def clean(match):
    if not match:
        return "-"
    return " ".join(re.sub("<[^>]+>", " ", match.group(1)).split())[:90] or "-"


def page(name):
    path = DOCS / name
    if not path.exists():
        add("  " + name + ": MISSING")
        return
    html = path.read_text(encoding="utf-8", errors="replace")
    counts = collections.Counter()
    for value in re.findall('class="([^"]*)"', html):
        counts.update(value.split())
    marks = " ".join(mark + "=" + str(counts[mark]) for mark in MARKS if counts[mark]) or "-"
    left = ", ".join(sorted(item for item in counts if item.startswith("x-"))) or "none"
    title = clean(re.search("<title>(.*?)</title>", html, re.S))
    heading = clean(re.search("<h1[^>]*>(.*?)</h1>", html, re.S))
    add("  " + name + ": " + str(len(html)) + " chars | title: " + title + " | h1: " + heading)
    add("    marks: " + marks)
    add("    placeholders left: " + left + " | site.js: " + yn("site.js" in html) + " | pixel.js: " + yn("pixel.js" in html) + " | chart: " + yn("data-usd-plot" in html) + " | svg: " + str(html.count("<svg")) + " | img: " + str(html.count("<img")))
    hosts = sorted(set(host.lower() for host in EXTERNAL.findall(html)) - {OWN_HOST})
    add("    loads from other sites: " + (", ".join(hosts) or "nothing"))
    if name == "index.html":
        nav = [clean(match) for match in re.finditer('<a class="nav-link[^>]*>(.*?)</a>', html, re.S)]
        add("    nav: " + " / ".join(item for item in nav if item != "-")[:240])
        add("    css: " + " ".join(re.findall('<link[^>]*href="([^"]+[.]css)"', html))[:400])


def site():
    if not DOCS.exists():
        add("  docs/ is missing")
        return
    files = [path for path in DOCS.rglob("*") if path.is_file()]
    top = sorted(path.name + ("/" if path.is_dir() else "") for path in DOCS.iterdir())
    add("  docs: " + str(len(files)) + " files | " + " ".join(top)[:500])
    for name in PAGES:
        page(name)
    # The email address must not be readable in what the site serves as text.
    found = []
    for path in files:
        if "site_libs" not in path.parts and path.suffix.lower() in (".html", ".json", ".xml", ".js", ".css", ".txt"):
            hits = set(MAIL.findall(path.read_text(encoding="utf-8", errors="replace")))
            if hits:
                found.append(str(path.relative_to(DOCS)) + " (" + str(len(hits)) + ")")
    add("  email addresses readable in the pages: " + (", ".join(found[:12]) or "none"))


def styles():
    folder = DOCS / "site_libs" / "bootstrap"
    sheets = sorted(folder.glob("*.css")) if folder.exists() else []
    if not sheets:
        add("  no theme CSS in docs/site_libs/bootstrap")
    for sheet in sheets:
        raw = sheet.read_text(encoding="utf-8", errors="replace")
        css = raw.lower()
        line = "  " + sheet.name + ": " + str(len(css)) + " chars | " + " ".join(label + "=" + yn(needle in css) for label, needle in STYLE_CHECKS)
        wanted = sorted(set(FONT_URL.findall(raw)))
        if wanted or "@font-face" in css:
            missing = [url for url in wanted if not (sheet.parent / url).exists()]
            line += " | own font files: " + str(len(wanted)) + ", missing: " + (", ".join(missing) or "none")
        add(line)


def fonts():
    add("  fetch step: " + os.environ.get("FONTS_OUTCOME", "?"))
    for line in read_log("/tmp/fonts.log")[-14:]:
        add("    " + line[:200])
    source = ROOT / "styles" / "fonts.scss"
    text = source.read_text(encoding="utf-8", errors="replace") if source.exists() else ""
    add("  styles/fonts.scss: " + str(text.count("@font-face")) + " font faces | Google import: " + yn("fonts.googleapis.com" in text))
    for label, folder in (("fonts", ROOT / "fonts"), ("docs/site_libs/bootstrap/fonts", DOCS / "site_libs" / "bootstrap" / "fonts"), ("docs/fonts", DOCS / "fonts")):
        files = sorted(item for item in folder.iterdir() if item.is_file()) if folder.is_dir() else []
        add("  " + label + ": " + (", ".join(item.name + " " + str(item.stat().st_size) for item in files) or "no files"))


def pdf():
    path = DOCS / "cv.pdf"
    stray = ROOT / "cv.pdf"
    (CI / "cv-pdf.txt").unlink(missing_ok=True)
    if not path.exists() and stray.exists() and DOCS.exists():
        stray.replace(path)
    published = run("git", "rev-parse", "--verify", "--quiet", "origin/gh-pages:docs/cv.pdf")
    if not path.exists():
        old = run("git", "show", "origin/gh-pages:docs/cv.pdf", binary=True) if DOCS.exists() else None
        if not old:
            add("  docs/cv.pdf: MISSING")
            return
        path.write_bytes(old)
        add("  no new PDF: restored the published docs/cv.pdf so the download link keeps working")
    same = bool(published) and run("git", "hash-object", str(path)) == published
    line = "  docs/cv.pdf: " + str(path.stat().st_size) + " bytes | " + ("identical to the published PDF" if same else "new")
    try:
        from pypdf import PdfReader

        reader = PdfReader(str(path))
        gap = NL + NL + "----- page break -----" + NL + NL
        text = gap.join((sheet.extract_text() or "") for sheet in reader.pages)
        text = re.sub("[0-9]{9,}", "[number]", text)
        text = MAIL.sub("[email]", text)
        (CI / "cv-pdf.txt").write_text(text[:12000] + NL, encoding="utf-8")
        line += " | pages: " + str(len(reader.pages)) + " | text: " + str(len(text)) + " chars, see .ci/cv-pdf.txt"
    except Exception as err:
        line += " | not inspected (" + str(err)[:80] + ")"
    add(line)


def brief(value, depth=0):
    if isinstance(value, dict):
        if depth >= 2:
            return "{" + str(len(value)) + " keys}"
        return "{" + ", ".join(str(key) + ": " + brief(item, depth + 1) for key, item in list(value.items())[:14]) + "}"
    if isinstance(value, list):
        first = json.dumps(value[:1], ensure_ascii=False)[:70]
        last = json.dumps(value[-1:], ensure_ascii=False)[:70]
        return "[" + str(len(value)) + " items, first " + first + ", last " + last + "]"
    return json.dumps(value, ensure_ascii=False)[:60]


def live():
    path = ROOT / "data" / "live.json"
    if not path.exists():
        add("  data/live.json: MISSING")
        return
    data = json.loads(path.read_text(encoding="utf-8"))
    add("  data/live.json: " + str(path.stat().st_size) + " bytes")
    add("    " + brief(data)[:1500])
    add("    changed in this run: " + yn(bool(run("git", "status", "--porcelain", "--", "data/live.json"))))


def logs():
    html_log = write_tail("html.log", (("quarto render --to html", "/tmp/html.log"), ("retry without the data refresh", "/tmp/html2.log")), 70)
    pdf_log = write_tail("pdf.log", (("quarto render cv.qmd --to modern2-cv-pdf", "/tmp/pdf.log"),), 90)
    add("  .ci/html.log: " + str(len(html_log)) + " lines | .ci/pdf.log: " + str(len(pdf_log)) + " lines")
    for label, path in (("html", "/tmp/html.log"), ("html retry", "/tmp/html2.log"), ("pdf", "/tmp/pdf.log")):
        hits = [line for line in read_log(path) if NOTABLE.search(line)]
        for line in hits[:20]:
            add("  [" + label + "] " + line[:220])
        if len(hits) > 20:
            add("  [" + label + "] ... " + str(len(hits) - 20) + " more notable lines")


def main():
    CI.mkdir(exist_ok=True)
    for old in CI.iterdir():
        if old.is_file() and old.name not in OWN:
            old.unlink()
    env = os.environ.get
    add("workflow: v2")
    add("commit: " + env("GITHUB_SHA", "?"))
    add("run: " + env("GITHUB_RUN_ID", "?") + ", attempt " + env("GITHUB_RUN_ATTEMPT", "?") + ", " + env("GITHUB_EVENT_NAME", "?") + " on " + env("GITHUB_REF_NAME", "?"))
    add("when: " + datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M UTC"))
    add("quarto: " + (run("quarto", "--version") or "?"))
    add("html: " + env("HTML_OUTCOME", "?") + " | retry without the data refresh: " + env("HTML_RETRY_OUTCOME", "?"))
    add("pdf: " + env("PDF_OUTCOME", "?"))
    add()
    add("prepare:")
    notes = pathlib.Path("/tmp/prepare.txt")
    for line in notes.read_text(encoding="utf-8").splitlines() if notes.exists() else ["no notes"]:
        add("  " + line)
    add()
    for title, step in (("site", site), ("styles", styles), ("fonts", fonts), ("cv pdf", pdf), ("data", live), ("logs", logs)):
        add(title + ":")
        try:
            step()
        except Exception as err:
            add("  failed: " + str(err)[:200])
        add()
    text = NL.join(out).rstrip() + NL
    (CI / "status.txt").write_text(text, encoding="utf-8")
    print(text, end="")


if __name__ == "__main__":
    main()
