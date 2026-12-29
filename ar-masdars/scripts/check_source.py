#!/usr/bin/env python3
"""Sanity check: is every example word of the two masters attested in the book?

Run `python scripts/extract_source.py` first. Each example word is stripped of
its (added) vocalisation and looked up, as a substring, in the excerpt its row
came from. Anything not found is printed: it is either a word supplied when the
tables were prepared (e.g. the verb of a masdar the book cites alone), a
correction of a slip in the digitised text, or a mistake. docs/REVIEW.md lists
the expected ones; anything else needs a look.

This cannot check the vocalisation — the digitised text has none.
"""
import csv
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_dataset import clean, split_items  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BOOK = os.path.join(ROOT, "sources", "book")
DIAC = re.compile("[ً-ْٰـ]")


def norm(s):
    s = DIAC.sub("", s)
    s = re.sub("[أإآٱ]", "ا", s).replace("ى", "ي").replace("ة", "ه")
    s = re.sub(r"[0-9]", "", s)                      # footnote numbers glued to words
    return re.sub(r"[^ء-ي ]", " ", s)


def book(*names):
    text = ""
    for n in names:
        path = os.path.join(BOOK, n + ".txt")
        if not os.path.exists(path):
            sys.exit("missing " + path + " — run scripts/extract_source.py first")
        with open(path, encoding="utf-8") as f:
            text += " " + f.read()
    return re.sub(r"\s+", " ", norm(text))


def rows(name):
    with open(os.path.join(ROOT, "sources", name + ".csv"), encoding="utf-8-sig", newline="") as f:
        return list(csv.DictReader(f))


def main():
    checks = [("المصادر", ("المصدر",)), ("معاني صيغ الزوائد", ("معاني صيغ الزوائد", "أبنية الفعل"))]
    total = missing = 0
    for name, excerpts in checks:
        hay = book(*excerpts)
        print(f"== {name} ==")
        for n, r in enumerate(rows(name), start=2):
            for body, _gloss in split_items(clean(r["الأمثلة"])):
                for word in body.split():
                    w = norm(word).strip()
                    if not w:
                        continue
                    total += 1
                    if w not in hay:
                        missing += 1
                        head = r.get("الفعل") or r.get("الصيغة")
                        tail = r.get("المصدر") or r.get("المعنى")
                        print(f"  السطر {n}  {head} ← {tail}:  {word}")
    print(f"{total} example words checked, {missing} not found in the book text")


if __name__ == "__main__":
    main()
