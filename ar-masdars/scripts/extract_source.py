#!/usr/bin/env python3
"""Fetch the digitised text of «شذا العرف في فن الصرف» and cut out the chapters
the two tables were built from, so every row can be checked against the book.

    python scripts/extract_source.py                # download from OpenITI (GitHub)
    python scripts/extract_source.py --file <path>  # use a copy already on disk

Writes plain-text excerpts to sources/book/ (git-ignored — the text is not
redistributed here, only reproduced locally):

    sources/book/أبنية الفعل.txt           التقسيم الثالث للفعل (ص 21-29)
    sources/book/معاني صيغ الزوائد.txt     فصل في معاني صيغ الزوائد (ص 29-35)
    sources/book/المصدر.txt                المصدر (ص 56-61)

The digitisation is the Shamela edition (book 11243, مكتبة الرشد، الرياض) as
distributed by the OpenITI project. Its body text is unvocalised, and footnote
numbers are glued to the preceding word (e.g. «شللا1»); both are left as they are.
A page marker closes the page it names, so it is printed as «[نهاية ص N]».
"""
import argparse
import os
import re
import sys
import urllib.request

URL = ("https://raw.githubusercontent.com/OpenITI/OpenArabic_mARkdownRAW/"
       "master/data/Shamela_0011243")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "sources", "book")

# (output name, heading that opens the excerpt, heading that closes it)
SECTIONS = [
    ("أبنية الفعل", "التقسيم الثالث للفعل", "فصل فى معانى صيغ الزوائد"),
    ("معاني صيغ الزوائد", "فصل فى معانى صيغ الزوائد", "التقسيم الرابع للفعل"),
    ("المصدر", "المصدر", "اسم الفاعل"),
]
HEAD = re.compile(r"^### \|+ ?(.*)$")
PAGE = re.compile(r"PageV\d+P0*(\d+)")


def paragraphs(text):
    """Yield (kind, text) with `~~` continuation lines joined to their paragraph."""
    cur = None
    for line in text.splitlines():
        if line.startswith("~~"):
            if cur is not None:
                cur[1] += " " + line[2:].strip()
            continue
        if cur is not None:
            yield tuple(cur)
        m = HEAD.match(line)
        if m:
            cur = ["head", m.group(1).strip()]
        elif line.startswith("# "):
            cur = ["para", line[2:].strip()]
        else:
            cur = None
    if cur is not None:
        yield tuple(cur)


def excerpt(paras, start, end):
    out, on = [], False
    for kind, text in paras:
        if kind == "head":
            if not on and text.startswith(start):
                on = True
            elif on and text.startswith(end):
                break
        if not on:
            continue
        text = PAGE.sub(lambda m: f" [نهاية ص {m.group(1)}] ", text)
        text = re.sub(r"\s+", " ", text).strip()
        if not text:
            continue
        out.append(("== " + text + " ==") if kind == "head" else text)
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--file", help="local copy of the OpenITI file (skips the download)")
    args = ap.parse_args()
    if args.file:
        with open(args.file, encoding="utf-8") as f:
            text = f.read()
    else:
        with urllib.request.urlopen(URL, timeout=60) as r:
            text = r.read().decode("utf-8")
    paras = list(paragraphs(text))
    os.makedirs(OUT, exist_ok=True)
    for name, start, end in SECTIONS:
        lines = excerpt(paras, start, end)
        if not lines:
            sys.exit(f"section not found: {start}")
        path = os.path.join(OUT, name + ".txt")
        with open(path, "w", encoding="utf-8") as f:
            f.write("\n".join(lines) + "\n")
        print(f"{name}.txt  {len(lines)} paragraphs")


if __name__ == "__main__":
    main()
