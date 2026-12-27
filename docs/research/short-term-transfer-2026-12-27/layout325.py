"""Independently re-read each page. Keep page numbers out of monetary values."""

import json
import re
import sys
import unicodedata
from hashlib import sha256
from pathlib import Path

import pandas as pd
import pymupdf
from source325 import HERE, prices


def bypage(file, code):
    found = set()
    with pymupdf.open(stream=file.read_bytes(), filetype="pdf") as doc:
        for page in doc:
            text = re.sub(
                r"\s",
                "",
                unicodedata.normalize(
                    "NFKC", re.sub(r"(?m)^\s*[0-9]{1,2}\s*$", "。", page.get_text())
                ),
            )
            found.update(prices(text + "。" + code, code))
    return sorted(found)


if __name__ == "__main__":
    codes = (
        pd.read_csv(HERE / "eligible.csv.gz", dtype=str)
        .query("kind == 'S'")
        .set_index("id")
        .code
    )
    out = {}
    for r in json.loads((HERE / "docs.json").read_text()):
        if not r["sha256"]:
            continue
        file = Path(sys.argv[1]) / r["id"]
        assert r["sha256"] == sha256(file.read_bytes()).hexdigest()
        if not r["codeFound"] or r["id"] not in codes.index:
            continue
        q = bypage(file, codes[r["id"]])
        if q != r["quotes"]:
            out[r["id"]] = {"combined": r["quotes"], "pages": q}
    (HERE / "layout.json").write_text(json.dumps(out, indent=2) + "\n")
    print(len(out))
