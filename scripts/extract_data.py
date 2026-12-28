"""Turn the two food sources into data/*.json.

    python3 scripts/extract_data.py BANK_KALORI.pdf path/to/Open-Food-Calories.json

Needs pdfplumber. Values are copied as published; doubtful ones are flagged, not changed.
"""
import json, re, sys
import pdfplumber


def clean(s):
    return re.sub(r"\s+", " ", s or "").strip()


def split_pair(s):
    """'Malay | English' -> (malay, english). The PDF uses |, the look-alikes U+01C0 / U+2502, or a capital I."""
    parts = re.split(r"\s*[|\u01c0\u2502]\s*", s, maxsplit=1)
    if len(parts) == 1:
        parts = re.split(r"\s+I\s+", s, maxsplit=1)
    a = parts[0].strip(" |")
    b = parts[1].strip(" |") if len(parts) > 1 else ""
    return (a, b or a)


def kkm(pdf_path):
    rows = []
    with pdfplumber.open(pdf_path) as pdf:
        for page in pdf.pages:
            for table in page.extract_tables():
                for r in table:
                    if r and len(r) == 5 and r[0] and "NAMA" not in r[0]:
                        rows.append([clean(c) for c in r])
    out, seen = [], {}
    for name, serving, weight, kcal, ref in rows:
        if weight.endswith("gg"):  # one row on page 13 is two lines printed on top of each other
            print("skipped unreadable row:", name)
            continue
        malay, english = split_pair(name)
        flags = []
        m = re.match(r"^([\d.]+)\s*(g|ml)?$", weight, re.I)
        grams = float(m[1]) if m and float(m[1]) > 0 else None
        unit = (m[2] or "g").lower() if m else "g"
        if grams is None:
            flags.append(f"weight unclear in source: '{weight}'")
        elif not m[2]:
            flags.append("unit missing in source, assumed grams")
        cal = float(kcal) if re.match(r"^[\d.]+$", kcal) else None
        if cal is None:
            flags.append("calories missing in source")
        per100 = None
        if grams and cal is not None:
            per100 = round(cal * 100 / grams, 1)
            if per100 > 900:
                flags.append("impossible: more than 9 kcal per gram")
                per100 = None
        key = re.sub(r"[^a-z0-9]+", "-", english.lower()).strip("-") or "food"
        seen[key] = seen.get(key, 0) + 1
        out.append({
            "ext_key": f"kkm:{key}:{seen[key]}",
            "name": english,
            "name_alt": malay if malay.lower() != english.lower() else None,
            "serving_label": split_pair(serving)[1] or None,
            "serving_g": grams,
            "serving_kcal": cal,
            "unit": unit,
            "kcal_100": per100,
            "source": "kkm",
            "source_ref": {"brand": "Brand"}.get(ref, ref) or None,
            "flags": "; ".join(flags) or None,
        })
    return out


def ofc(json_path):
    items = json.load(open(json_path, encoding="utf-8"))
    # Same English name and calories = duplicate. Keep the one with macros.
    best = {}
    for x in items:
        k = (x["name"]["en"].strip().lower(), x["kcal_per_100g"])
        full = x["protein_g"] is not None
        if k not in best or (full and best[k]["protein_g"] is None):
            best[k] = x
    out = []
    for x in best.values():
        p, c, f, kc = x["protein_g"], x["carbs_g"], x["fat_g"], x["kcal_per_100g"]
        flags = []
        if None not in (p, c, f):
            calc = 4 * p + 4 * c + 9 * f + 7 * (x["alcohol_g"] or 0)
            if abs(calc - kc) > max(30, 0.2 * kc):
                flags.append(f"macros add up to {round(calc)} kcal, source says {round(kc)}")
        if x["confidence"] == "unknown":
            flags.append("source not stated")
        unit_g = x["weight_per_unit"]
        out.append({
            "ext_key": f"ofc:{x['id']}",
            "name": x["name"]["en"].strip(),
            "name_alt": x["name"]["fr"].strip(),
            "serving_label": "1 piece" if unit_g else None,
            "serving_g": unit_g,
            "serving_kcal": round(kc * unit_g / 100, 1) if unit_g else None,
            "unit": "ml" if x["type"] == "liquid" else "g",
            "kcal_100": kc,
            "protein_100": p,
            "carbs_100": c,
            "fat_100": f,
            "fibre_100": x["fiber_g"],
            "sugar_100": x["sugars_g"],
            "sodium_100": round(x["salt_g"] * 400) if x["salt_g"] is not None else None,
            "source": "ofc",
            "source_ref": x["source"],
            "flags": "; ".join(flags) or None,
        })
    return out


if __name__ == "__main__":
    for name, rows in (("kkm", kkm(sys.argv[1])), ("ofc", ofc(sys.argv[2]))):
        with open(f"data/{name}.json", "w", encoding="utf-8") as fh:
            fh.write("[\n" + ",\n".join(json.dumps({k: v for k, v in r.items() if v is not None}, ensure_ascii=False) for r in rows) + "\n]\n")
        print(name, len(rows), "rows,", sum("flags" in r and r["flags"] is not None for r in rows), "flagged")
