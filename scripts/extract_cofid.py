"""Turn the CoFID 2021 spreadsheet into data/cofid.json.

    python3 scripts/extract_cofid.py path/to/CoFID_2021.xlsx

Needs openpyxl. Values are per 100 g (per 100 ml for alcoholic drinks). CoFID's "Tr" (trace)
becomes 0 and "N" (present, amount unknown) is left empty.
McCance and Widdowson's Composition of Foods Integrated Dataset, Open Government Licence v3.0.
"""
import json, re, sys
import openpyxl


def num(v):
    s = str(v).strip().strip("()")
    if s == "Tr":
        return 0.0
    try:
        return round(float(s), 2)
    except ValueError:
        return None


def table(book, sheet):
    rows = book[sheet].iter_rows(values_only=True)
    head = [str(h or "").strip() for h in next(rows)]
    next(rows), next(rows)  # column codes and long names
    for r in rows:
        if r[0]:
            yield str(r[0]).strip(), dict(zip(head[1:], r[1:]))


def cofid(path):
    book = openpyxl.load_workbook(path, read_only=True)
    sodium = {code: num(r.get("Sodium (mg)")) for code, r in table(book, "1.4 Inorganics")}
    out, seen = [], {}
    for code, r in table(book, "1.3 Proximates"):
        kcal = num(r.get("Energy (kcal) (kcal)"))
        if kcal is None:
            continue
        seen[code] = seen.get(code, 0) + 1  # one code is used for two different foods
        out.append({
            "ext_key": f"cofid:{code}" + (f":{seen[code]}" if seen[code] > 1 else ""),
            "name": re.sub(r"\s+", " ", r["Food Name"]).strip(),
            "unit": "ml" if str(r.get("Group") or "").startswith("Q") else "g",
            "kcal_100": kcal,
            "protein_100": num(r.get("Protein (g)")),
            "carbs_100": num(r.get("Carbohydrate (g)")),
            "fat_100": num(r.get("Fat (g)")),
            "fibre_100": num(r.get("AOAC fibre (g)")),
            "sugar_100": num(r.get("Total sugars (g)")),
            "sodium_100": sodium.get(code),
            "source": "cofid",
            "source_ref": f"CoFID 2021, {code}",
        })
    return out


if __name__ == "__main__":
    rows = cofid(sys.argv[1])
    with open("data/cofid.json", "w", encoding="utf-8") as fh:
        fh.write("[\n" + ",\n".join(json.dumps({k: v for k, v in r.items() if v is not None}, ensure_ascii=False) for r in rows) + "\n]\n")
    print(len(rows), "rows,", sum(all(r[k] is not None for k in ("protein_100", "carbs_100", "fat_100")) for r in rows), "with all three macros")
