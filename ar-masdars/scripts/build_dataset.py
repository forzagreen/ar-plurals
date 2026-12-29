#!/usr/bin/env python3
"""Build every published artifact from the two hand-curated master tables.

Input  : sources/المصادر.csv               verb pattern -> masdar pattern (one rule per row)
         sources/معاني صيغ الزوائد.csv     augmented verb form -> meaning (one meaning per row)
Output : data/csv/<name>.csv    (UTF-8 BOM, same columns as the master)
         data/json/<name>.json  (adds the structured `أمثلة` list)
         data/xlsx/<name>.xlsx  (formatted, RTL sheet)
         site/assets/data.js    (window.MASDARS = {...} — what the site reads)

The masters are the source of truth: never hand-edit data/* or site/assets/data.js,
change the master (or this script) and re-run. Rows keep the master order, which
follows the book. The build stops with a list of errors if a row is malformed.

Example cell grammar (both tables): items separated by the Arabic comma «،»;
an item may end with a parenthesised gloss, which may itself contain «،» and «:».
    المصادر              : <فعل> <مصدر> [(شرح)]      e.g.  مَشَى مُشاء (مشى بطنُه)
    معاني صيغ الزوائد    : <مثال> [(شرح)]            e.g.  أَلْبَنَ الرجلُ (صار ذا لَبَن)
"""
import csv
import json
import os
import re
import sys
from datetime import date

import openpyxl
from openpyxl.styles import Alignment, Font, PatternFill

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

RLM, LRM = "‏", "‎"
ARABIC_INDIC = re.compile("[\u0660-\u0669\u06f0-\u06f9]")  # Arabic-Indic digits, both sets

MASDAR = {
    "name": "المصادر",
    "key": "masdar",
    "headers": ["الباب", "الفعل", "التعدي", "الدلالة", "الشرط", "المصدر", "الحكم",
                "الأمثلة", "ملاحظة", "الصفحة"],
    "required": ["الباب", "الفعل", "المصدر", "الحكم", "الأمثلة", "الصفحة"],
    "allowed": {
        "الباب": ["مصادر الثلاثي", "مصادر غير الثلاثي", "مصدر المرة", "مصدر الهيئة",
                  "المصدر الميمي"],
        "التعدي": ["", "متعدٍّ", "لازم"],
        "الحكم": ["قياسي", "سماعي", "نادر", "شاذ"],
    },
    "widths": [18, 13, 9, 14, 38, 16, 9, 60, 60, 9],
}
MAANI = {
    "name": "معاني صيغ الزوائد",
    "key": "maani",
    "headers": ["الصيغة", "المعنى", "عبارة الكتاب", "الورود", "الأمثلة", "ملاحظة", "الصفحة"],
    "required": ["الصيغة", "المعنى", "عبارة الكتاب", "الورود", "الصفحة"],
    "allowed": {"الورود": ["مشهور", "قليل", "نادر"]},
    "widths": [13, 22, 40, 9, 70, 60, 9],
}


def clean(s):
    """Semantic value: drop bidi marks, collapse whitespace."""
    if s is None:
        return ""
    return re.sub(r"\s+", " ", s.replace(RLM, "").replace(LRM, "")).strip()


def rtl_fix(s):
    """Force RTL base direction for cells not starting with a strong RTL letter,
    so a leading '(' or digit renders on the correct side."""
    for ch in s:
        if ch.isspace():
            continue
        if "؀" <= ch <= "ۿ" or "ݐ" <= ch <= "ݿ":
            return s
        return RLM + s
    return s


# ------------------------------- examples ---------------------------------
def split_items(cell):
    """Split a cell on «،» outside parentheses -> list of (body, gloss)."""
    items, depth, cur = [], 0, ""
    for ch in cell:
        if ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        if ch == "،" and depth == 0:
            items.append(cur)
            cur = ""
        else:
            cur += ch
    items.append(cur)
    out = []
    for it in items:
        it = it.strip()
        if not it:
            continue
        m = re.match(r"^(.*?)\s*\((.*)\)$", it)
        body, gloss = (m.group(1).strip(), m.group(2).strip()) if m else (it, "")
        out.append((body, gloss))
    return out


def parse_pairs(cell):
    """المصادر: each item is exactly `<فعل> <مصدر>` (+ optional gloss)."""
    out, errors = [], []
    for body, gloss in split_items(cell):
        toks = body.split()
        if len(toks) != 2:
            errors.append(f"مثال ليس على صورة «فعل مصدر»: {body!r}")
            continue
        rec = {"فعل": toks[0], "مصدر": toks[1]}
        if gloss:
            rec["شرح"] = gloss
        out.append(rec)
    return out, errors


def parse_examples(cell):
    """معاني صيغ الزوائد: each item is a free example (+ optional gloss)."""
    out = []
    for body, gloss in split_items(cell):
        rec = {"مثال": body}
        if gloss:
            rec["شرح"] = gloss
        out.append(rec)
    return out, []


# -------------------------------- loading ---------------------------------
def load(spec, parser):
    path = os.path.join(ROOT, "sources", spec["name"] + ".csv")
    rows, errors = [], []
    with open(path, encoding="utf-8-sig", newline="") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != spec["headers"]:
            sys.exit(f"{path}: unexpected header {reader.fieldnames}")
        for n, raw in enumerate(reader, start=2):
            row = {h: clean(raw.get(h)) for h in spec["headers"]}
            if not any(row.values()):
                continue
            where = f"{spec['name']}.csv السطر {n}"
            for h in spec["required"]:
                if not row[h]:
                    errors.append(f"{where}: العمود «{h}» فارغ")
            for h, ok in spec["allowed"].items():
                if row[h] not in ok:
                    errors.append(f"{where}: قيمة غير معروفة في «{h}»: {row[h]!r}")
            for h, v in row.items():
                if ARABIC_INDIC.search(v):
                    errors.append(f"{where}: أرقام هندية في «{h}» (المعتمد 0-9)")
                if v.count("(") != v.count(")"):
                    errors.append(f"{where}: أقواس غير متوازنة في «{h}»")
            parsed, errs = parser(row["الأمثلة"])
            errors += [f"{where}: {e}" for e in errs]
            row["_examples"] = parsed
            rows.append(row)
    return rows, errors


# -------------------------------- writers ---------------------------------
def write_csv(spec, rows):
    path = os.path.join(ROOT, "data", "csv", spec["name"] + ".csv")
    with open(path, "w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(spec["headers"])
        w.writerows([rtl_fix(r[h]) for h in spec["headers"]] for r in rows)


def write_xlsx(spec, rows):
    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = spec["name"]
    ws.sheet_view.rightToLeft = True
    ws.append(spec["headers"])
    for r in rows:
        ws.append([rtl_fix(r[h]) for h in spec["headers"]])
    header_fill = PatternFill("solid", fgColor="1F6F54")
    bold_white = Font(bold=True, color="FFFFFF")
    for cell in ws[1]:
        cell.font = bold_white
        cell.fill = header_fill
        cell.alignment = Alignment(horizontal="center", vertical="center",
                                   wrap_text=True, readingOrder=2)
    wrap = Alignment(vertical="top", wrap_text=True, readingOrder=2)
    for row in ws.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = wrap
    for i, wdt in enumerate(spec["widths"], start=1):
        ws.column_dimensions[openpyxl.utils.get_column_letter(i)].width = wdt
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    wb.save(os.path.join(ROOT, "data", "xlsx", spec["name"] + ".xlsx"))


def write_json(spec, rows):
    data = []
    for r in rows:
        rec = {h: r[h] for h in spec["headers"]}
        rec["أمثلة"] = r["_examples"]
        data.append(rec)
    with open(os.path.join(ROOT, "data", "json", spec["name"] + ".json"), "w",
              encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
        f.write("\n")


def site_rows(masdar, maani):
    """Both tables in one ascii-keyed shape: src -> dst, a type, a condition/phrase."""
    a = [{"sec": r["الباب"], "src": r["الفعل"], "dst": r["المصدر"], "type": r["الحكم"],
          "cond": r["الشرط"], "trans": r["التعدي"], "sem": r["الدلالة"],
          "ex": [{"a": e["فعل"], "b": e["مصدر"], **({"g": e["شرح"]} if "شرح" in e else {})}
                 for e in r["_examples"]],
          "examples": r["الأمثلة"], "note": r["ملاحظة"], "page": r["الصفحة"]} for r in masdar]
    b = [{"src": r["الصيغة"], "dst": r["المعنى"], "type": r["الورود"],
          "cond": r["عبارة الكتاب"],
          "ex": [{"a": e["مثال"], **({"g": e["شرح"]} if "شرح" in e else {})}
                 for e in r["_examples"]],
          "examples": r["الأمثلة"], "note": r["ملاحظة"], "page": r["الصفحة"]} for r in maani]
    return a, b


def write_site_data(masdar, maani):
    a, b = site_rows(masdar, maani)
    payload = {"generated": date.today().isoformat(),
               "tables": {"masdar": {"rows": a}, "maani": {"rows": b}}}
    path = os.path.join(ROOT, "site", "assets", "data.js")
    with open(path, "w", encoding="utf-8") as f:
        f.write("// Auto-generated by scripts/build_dataset.py — do not edit by hand.\n")
        f.write("window.MASDARS = ")
        f.write(json.dumps(payload, ensure_ascii=False, indent=0))
        f.write(";\n")


def summary(title, rows, src, dst, type_key):
    types = {}
    for r in rows:
        types[r[type_key]] = types.get(r[type_key], 0) + 1
    print(f"{title}")
    print(f"  rows            : {len(rows)}")
    print(f"  source patterns : {len({r[src] for r in rows})}")
    print(f"  target patterns : {len({r[dst] for r in rows})}")
    print(f"  distinct edges  : {len({(r[src], r[dst]) for r in rows})}")
    print(f"  examples        : {sum(len(r['_examples']) for r in rows)}")
    print(f"  by {type_key}: " + "، ".join(f"{k} {v}" for k, v in types.items()))


def main():
    masdar, e1 = load(MASDAR, parse_pairs)
    maani, e2 = load(MAANI, parse_examples)
    if e1 or e2:
        print("\n".join(e1 + e2))
        sys.exit(f"{len(e1) + len(e2)} error(s) — nothing written")
    for d in ("csv", "json", "xlsx"):
        os.makedirs(os.path.join(ROOT, "data", d), exist_ok=True)
    for spec, rows in ((MASDAR, masdar), (MAANI, maani)):
        write_csv(spec, rows)
        write_xlsx(spec, rows)
        write_json(spec, rows)
    write_site_data(masdar, maani)
    summary("المصادر", masdar, "الفعل", "المصدر", "الحكم")
    summary("معاني صيغ الزوائد", maani, "الصيغة", "المعنى", "الورود")
    print("wrote data/{csv,json,xlsx} + site/assets/data.js")


if __name__ == "__main__":
    main()
