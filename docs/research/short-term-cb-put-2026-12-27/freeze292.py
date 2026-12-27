"""Corrections only from pre-entry documents, audited against the last known put per bond."""

from collections import Counter

from fetch292 import HERE, f
from parse292 import BONDS, IX, complete, parse
from pdf292 import load, save

# key (bond, original start) -> correcting document, changed fields
FIXES = {
    ("128041", "2019-10-14"): ("1206951960", {"price": 100.169}),
    ("113534", "2022-08-15"): ("1214250675", {"price": 100.53}),
    ("113672", "2024-01-26"): (
        "1218956398",
        {"start": "2024-01-29", "end": "2024-02-02"},
    ),
    ("113058", "2025-01-08"): ("1222187280", {"price": 100.78}),
    ("113584", "2025-06-05"): ("1223713733", {"price": 100.0}),
}


def freeze(raw):
    docs = {r["id"]: r for r in raw}
    used = set()
    keep = {}
    for v in raw:
        if v["amend"]:
            continue
        z = v.copy()
        if z["id"] == "1210969834":
            # Body specifies 2021-09-08 through 09-14, opening bullets typo 2020.
            z.update(start="2021-09-08", end="2021-09-14")
        if not complete(z):
            continue
        k = z["code"]
        z.update(corrected="", available=z["day"], name=BONDS[k]["SECURITY_NAME_ABBR"])
        key = k, z["start"]
        if key in FIXES:
            doc, patch = FIXES[key]
            assert docs[doc]["code"] == k and docs[doc]["day"] < z["start"]
            used.add(doc)
            z.update(corrected=doc, available=max(z["day"], docs[doc]["day"]), **patch)
        if not ("2018" <= z["end"] < "2026-11"):
            continue
        assert z["start"] in IX and z["end"] in IX
        key = (k, z["end"])
        if key in keep:
            old = keep[key]
            if old["price"] != z["price"] or old["start"] != z["start"]:
                print(
                    "conflict",
                    old["id"],
                    z["id"],
                    old["price"],
                    z["price"],
                    old["start"],
                    z["start"],
                )
            continue
        keep[key] = z
    assert len(used) == len(FIXES)
    return sorted(keep.values(), key=lambda z: (z["start"], z["code"]))


def main():
    raw = [parse(v) for v in load("notices.csv")]
    save("fields.csv", raw)
    print(
        "exceptions",
        [(z["id"], z["title"][:14]) for z in raw if not complete(z) and not z["amend"]],
    )
    print("edits", [(z["id"], z["code"]) for z in raw if z["amend"]])
    rows = freeze(raw)
    save("windows.csv", rows)
    print(
        len(raw),
        len(rows),
        len({z["code"] for z in rows}),
        Counter(IX[z["end"]] - IX[z["start"]] for z in rows),
    )
    last = []
    for k, v in BONDS.items():
        start = (v["EXECUTE_START_DATEHS"] or "")[:10]
        if not "2018" <= start < "2026-11":
            continue
        end = v["EXECUTE_END_DATE"][:10]
        if end >= "2026-11":
            continue
        same = [
            r
            for r in rows
            if r["code"] == k and r["start"] == start and r["end"] == end
        ]
        last.append(
            {
                "code": k,
                "name": v["SECURITY_NAME_ABBR"],
                "start": start,
                "end": end,
                "id": same[0]["id"] if same else "",
            }
        )
    save("coverage.csv", last)
    print("latest", len(last), "missing", [z for z in last if not z["id"]])
    ids = [
        z["id"]
        for i in range(3)
        for part in f.read(HERE / f"index{i}.json.gz")
        for z in part["rows"]
    ]
    print("index", len(ids), len(set(ids)))


if __name__ == "__main__":
    main()
