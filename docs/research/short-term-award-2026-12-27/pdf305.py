"""Archive issuer file hashes and annual sales ratios. Raw PDFs stay outside the repository."""

import csv
import gzip
import hashlib
import json
import re
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from strict305 import strict_ratio
from titles305 import HERE, clean, ratio, source

sys.path.insert(0, str(HERE.parent / "short-term-preview-2026-12-27"))
# isort: split
import pdf295
from pypdf.errors import PdfReadError

CACHE = Path("/tmp/bw305/pdf")
pdf295.CACHE = CACHE


def doc(r):
    info = {k: r[k] for k in ["id", "code", "title", "date", "path"]}
    text = ""
    if re.fullmatch(r"finalpage/[0-9-]+/[0-9]+[.]PDF", r["path"] or "", re.IGNORECASE):
        try:
            info = pdf295.doc(r)
            if "error" not in info:
                text = clean((CACHE / (r["id"] + ".txt")).read_text())
        except (ValueError, OSError, KeyError, IndexError, PdfReadError) as e:
            info["error"] = type(e).__name__
    else:
        info["error"] = "format"
    info["codeHit"] = r["code"] in text
    info["ratio"] = ratio(text) if info["codeHit"] else None
    info["strict"] = strict_ratio(text) if info["codeHit"] else None
    info["gridHit"] = bool(re.search("国家电网|南方电网|国网|南网", text))
    return info


def sample(records):
    with gzip.open(HERE / "events.csv.gz", "rt") as f:
        rows = sorted(
            csv.DictReader(f), key=lambda r: hashlib.sha256(r["id"].encode()).digest()
        )
    by = {r["id"]: r for r in records}
    out = {}
    for tag in ["P", "N", "GH", "GL", "NP"]:
        for r in [r for r in rows if r[tag] == "True"][: 10 if tag == "NP" else 15]:
            out.setdefault(r["id"], {**by[r["id"]], "rules": [], "priorId": ""})[
                "rules"
            ].append(tag)
            if tag == "NP":
                i = r["priorId"]
                out[r["id"]]["priorId"] = i
                out.setdefault(i, {**by[i], "rules": [], "priorId": ""})[
                    "rules"
                ].append("prior")
    return list(out.values())


def main(proof):
    records, _ = source()
    selected = sample(records) if proof else [r for r in records if r["grid"]]
    print(len(selected), flush=True)
    CACHE.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(4) as pool:
        out = list(pool.map(doc, selected))
    if proof:
        for r, z in zip(out, selected, strict=True):
            r.update(rules=z["rules"], priorId=z["priorId"])
    name = "proof" if proof else "grid"
    (HERE / (name + ".json")).write_text(
        json.dumps(out, ensure_ascii=False, indent=2) + "\n"
    )
    print(
        name,
        "parsed",
        sum(r["codeHit"] for r in out),
        "ratios",
        sum(r["ratio"] is not None for r in out),
    )


if __name__ == "__main__":
    main("--proof" in sys.argv)
