"""Keep the expiry chain and the contemporaneous futures from CFFEX daily bulletins."""

import csv
import gzip
import hashlib
import json
import re
import sys
from datetime import date, timedelta
from pathlib import Path
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
ARCHIVE = HERE.parent / "short-term-futures-basis-2026-12-26"
CAL = HERE.parent / "short-term-expiry-2026-12-25/cffex.csv"
sys.path.insert(0, str(ARCHIVE))
from fetch229 import get

PAIR = {"IO": "IF", "HO": "IH", "MO": "IM"}


def dump(file, obj):
    path = HERE / file
    raw = (
        json.dumps(
            obj,
            ensure_ascii=False,
            allow_nan=False,
            indent=None if file.endswith(".gz") else 2,
        )
        + "\n"
    ).encode()
    path.write_bytes(gzip.compress(raw, mtime=0) if file.endswith(".gz") else raw)


def read(file):
    raw = (HERE / file).read_bytes()
    return json.loads(gzip.decompress(raw) if file.endswith(".gz") else raw)


def extract():
    inputs = {}
    for meta in json.loads((ARCHIVE / "sources.json").read_text()):
        ym = meta["ym"]
        if ym < "201912":
            continue
        path = get(ym)
        assert hashlib.sha256(path.read_bytes()).hexdigest() == meta["sha256"]
        with ZipFile(path) as z:
            for file in z.namelist():
                name = Path(file).name
                if not re.fullmatch(r"\d{8}_1.csv", name):
                    continue
                d = date.fromisoformat(name[:8]).isoformat()
                if d > "2026-11-27":
                    continue
                assert d not in inputs
                inputs[d] = path, file
    ds = sorted(inputs)
    cal = list(csv.DictReader(CAL.read_text().splitlines()))
    out = {}
    for row in cal:
        y, d = row["yymm"], row["expiry"]
        if y < "2001":
            continue
        ref = date.fromisoformat(d[:8] + "01")
        friday = ref + timedelta(days=14 + (4 - ref.weekday()) % 7)
        assert d == next(x for x in ds if x >= str(friday))
        i = ds.index(d)
        days = {}
        for t in ds[i - 5 : i + 1]:
            p, file = inputs[t]
            b = {}
            with ZipFile(p) as z:
                rows = csv.reader(z.read(file).decode("gb18030").splitlines())
                h = [x.strip() for x in next(rows)]
                assert (
                    h[0] == "合约代码" and h[9] == "今结算" and h[13].lower() == "delta"
                ), h
                for r in rows:
                    if not r:
                        continue
                    k = r[0].strip()
                    if k[2:6] != y or not re.fullmatch(
                        r"(I[FHM]\d{4}|[IHM]O\d{4}-[PC]-\d+)", k
                    ):
                        continue
                    assert k not in b
                    b[k] = [
                        float(r[j])
                        if r[j].strip() not in ("", "--", "-", "null")
                        else None
                        for j in [1, 2, 3, 4, 5, 6, 8, 9, 10, 13]
                    ]
            days[t] = b
        out[y] = days
    dump("chains.json.gz", out)
    for kind in PAIR:
        good = [
            ym
            for ym, b in out.items()
            if any(k.startswith(kind) for k in list(b.values())[-1])
        ]
        print(kind, len(good), good[0], good[-1])


if __name__ == "__main__":
    extract()
