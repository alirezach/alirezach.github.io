"""Prepares a checkout for a render on GitHub. Safe to run more than once.

1. Derives the two portrait crops from images/profile.jpg when they are missing.
2. Makes the modern2-cv LaTeX template portable. Its original footer loads the
   Windows font "Segoe UI Emoji", so the PDF could only be built on Windows.
3. Removes files that nothing refers to any more.
"""
import pathlib
import shutil
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[2]
BACKSLASH = chr(92)
LF = chr(10)
CRLF = chr(13) + chr(10)

# Web portrait (home page, link previews) and the square photo of the PDF sidebar.
PORTRAITS = {"portrait.jpg": (704, 880), "profile-cv.jpg": (1000, 1000)}

FOOTER = {
    "L": r"\fancyfoot[L]{\color{gray}\fontsize{8}{8}\selectfont Updated: $if(cv-updated)$$cv-updated$$else$\today$endif$}",
    "C": r"\fancyfoot[C]{\color{gray}\fontsize{8}{8}\selectfont $if(cvweb)$Web version: \href{https://$cvweb$}{$cvweb$}$endif$}",
    "R": r"\fancyfoot[R]{\color{gray}\fontsize{8}{8}\selectfont \thepage}",
}

# File to remove, and the text that would show it is still in use.
STALE = {"styles/english.scss": "english.scss", "cv-updated-date.tex": "cv-updated-date"}
STALE_DIRS = ("_freeze/cv", "_freeze/about")
SKIP = {"docs", "_freeze", ".git", ".ci", ".github", ".quarto", "renv", "site_libs"}
TEXT = {".qmd", ".md", ".yml", ".yaml", ".tex", ".lua", ".scss", ".css", ".ts", ".js", ".r", ".rmd"}


def portraits():
    folder = ROOT / "images"
    missing = {name: size for name, size in PORTRAITS.items() if not (folder / name).exists()}
    if not missing:
        return "portraits: present"
    source = folder / "profile.jpg"
    if not source.exists():
        return "portraits: images/profile.jpg not found"
    try:
        from PIL import Image, ImageOps

        resample = getattr(Image, "Resampling", Image).LANCZOS
        with Image.open(source) as photo:
            photo = ImageOps.exif_transpose(photo).convert("RGB")
            for name, size in missing.items():
                crop = ImageOps.fit(photo, size, resample, centering=(0.5, 0.5))
                crop.save(folder / name, "JPEG", quality=84, optimize=True, progressive=True)
        return "portraits: created " + ", ".join(sorted(missing))
    except Exception as err:
        for name in missing:
            shutil.copyfile(source, folder / name)
        return "portraits: copied the original photo (" + str(err) + ")"


def depth(line):
    """Net brace depth of a line, ignoring escaped braces."""
    total, previous = 0, ""
    for char in line:
        if previous != BACKSLASH:
            total += (char == "{") - (char == "}")
        previous = char
    return total


def template():
    path = ROOT / "_extensions" / "schochastics" / "modern2-cv" / "template.tex"
    if not path.exists():
        return "template: not found"
    text = path.read_bytes().decode("utf-8")
    if "segemoji" not in text:
        return "template: already portable"
    eol = CRLF if CRLF in text else LF
    lines = text.split(eol)
    out, hits, font_at, i = [], [], None, 0
    while i < len(lines):
        line = lines[i]
        start = line.lstrip()
        indent = line[: len(line) - len(start)]
        key = next((k for k in FOOTER if start.startswith(BACKSLASH + "fancyfoot[" + k + "]")), None)
        if "segemoji" in start and start.startswith(BACKSLASH + "newfont"):
            font_at = len(out)
            hits.append("font line")
            i += 1
        elif key:
            level, last = depth(line), i
            while level > 0 and last + 1 < len(lines) and last - i < 6:
                last += 1
                level += depth(lines[last])
            if level != 0:
                return "template: footer not understood, left unchanged"
            out.append(indent + FOOTER[key])
            hits.append("footer " + key)
            i = last + 1
        else:
            out.append(line)
            i += 1
    if "segemoji" in eol.join(out):
        # Something else still uses the emoji font: give it a harmless definition.
        out.insert(font_at if font_at is not None else 0, BACKSLASH + "providecommand{" + BACKSLASH + "segemoji}{}")
        hits.append("neutral definition")
    path.write_bytes(eol.join(out).encode("utf-8"))
    return "template: made portable (" + ", ".join(hits) + ")"


def in_use(needle, target):
    for path in ROOT.rglob("*"):
        if path == target or not path.is_file() or path.suffix.lower() not in TEXT:
            continue
        if SKIP.intersection(path.relative_to(ROOT).parts):
            continue
        try:
            if needle in path.read_text(encoding="utf-8", errors="ignore"):
                return True
        except OSError:
            pass
    return False


def stale():
    removed = []
    for name, needle in STALE.items():
        target = ROOT / name
        if target.exists() and not in_use(needle, target):
            subprocess.run(["git", "rm", "-q", "-f", "--ignore-unmatch", name], cwd=ROOT, check=False, capture_output=True)
            if target.exists():
                target.unlink()
            removed.append(name)
    for name in STALE_DIRS:
        target = ROOT / name
        if target.exists():
            subprocess.run(["git", "rm", "-r", "-q", "-f", "--ignore-unmatch", name], cwd=ROOT, check=False, capture_output=True)
            shutil.rmtree(target, ignore_errors=True)
            removed.append(name + "/")
    return "removed: " + (", ".join(removed) if removed else "nothing")


def main():
    notes = []
    for step in (portraits, template, stale):
        try:
            notes.append(step())
        except Exception as err:  # a failed step must not stop the render
            notes.append(step.__name__ + ": failed (" + str(err) + ")")
    report = LF.join(notes) + LF
    print(report, end="")
    try:
        pathlib.Path("/tmp/prepare.txt").write_text(report, encoding="utf-8")
    except OSError:
        pass


if __name__ == "__main__":
    main()
