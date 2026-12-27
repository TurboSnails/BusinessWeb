"""Assemble the nearest eligible expiry at each signal, then look up that fixed pair."""

import csv
import gzip
import hashlib
import json
import re
import sys
from collections import Counter
from datetime import date
from pathlib import Path
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-putwrite-2026-12-27"))
import itertools

from extract285 import ARCHIVE, CAL, PAIR, get


def read(name):
    b = (HERE / name).read_bytes()
    return json.loads(gzip.decompress(b) if name.endswith(".gz") else b)


def write(name, data):
    small = name.endswith(".gz")
    raw = (
        json.dumps(
            data, ensure_ascii=False, allow_nan=False, indent=None if small else 2
        )
        + "\n"
    ).encode()
    (HERE / name).write_bytes(gzip.compress(raw, mtime=0) if small else raw)


def inputs():
    sources = {}
    for meta in json.loads((ARCHIVE / "sources.json").read_text()):
        if meta["ym"] < "201912":
            continue
        p = get(meta["ym"])
        assert hashlib.sha256(p.read_bytes()).hexdigest() == meta["sha256"]
        with ZipFile(p) as z:
            for fn in z.namelist():
                name = Path(fn).name
                if re.fullmatch(r"\d{8}_1.csv", name):
                    d = date.fromisoformat(name[:8]).isoformat()
                    if d <= "2026-11-27":
                        assert d not in sources
                        sources[d] = p, fn
    return sources


def choose(book, kind, exp, i):
    valid = [
        ym
        for ym, end in exp.items()
        if end - i >= 5 and PAIR[kind] + ym in book and kind + ym in book
    ]
    if not valid:
        return None
    ym = min(valid)
    strikes = book[kind + ym]
    ref = book[PAIR[kind] + ym][6]
    both = [k for k, v in strikes.items() if "C" in v and "P" in v]
    if not both:
        return None
    k = min(both, key=lambda k: (abs(k - ref), k))
    return ym, k, len(both)


def load_day(z, fn, exp, j):
    rows = csv.reader(z.read(fn).decode("gb18030").splitlines())
    h = next(rows)
    assert h[0].strip() == "合约代码" and h[9].strip() == "今结算"
    book = {}
    for r in rows:
        if not r:
            continue
        code = r[0].strip()
        ym = code[2:6]
        if code[:2] not in (*PAIR, *PAIR.values()) or ym not in exp or exp[ym] - j > 65:
            continue
        rec = [
            float(r[idx]) if r[idx].strip() not in ("", "-", "--", "null") else None
            for idx in (1, 2, 3, 4, 5, 6, 9, 10)
        ]
        if code[:2] in PAIR:
            _, side, k = code.split("-")
            book.setdefault(code[:6], {}).setdefault(int(k), {})[side] = rec
        else:
            book[code] = rec
    return book


def collect():
    source = inputs()
    ds = sorted(source)
    exp = {
        r["yymm"]: ds.index(r["expiry"])
        for r in csv.DictReader(CAL.read_text().splitlines())
        if r["yymm"] >= "2001"
    }
    panel = {k: {} for k in PAIR}
    first = {}
    status = Counter()

    def daily():
        for p in sorted({p for p, fn in source.values()}):
            with ZipFile(p) as z:
                for j, d in enumerate(ds):
                    path, fn = source[d]
                    if path == p:
                        yield j, load_day(z, fn, exp, j)

    q = []
    for j, book in daily():
        q.append(book)
        if len(q) < 5:
            continue
        i = j - 3
        for k, f in PAIR.items():
            pick = choose(q[0], k, exp, i)
            if not pick:
                continue
            first.setdefault(k, i)
            ym, K, n = pick
            ts = []
            for day in q:
                pair = day[k + ym][K]
                ts.append([pair["C"], pair["P"], day[f + ym]])
            assert all(
                earlier[t][6] == later[t][7]
                for earlier, later in itertools.pairwise(ts)
                for t in range(3)
            )
            active = all(row[3] > 0 and row[5] > 0 for row in ts[0][:2])
            status[k, active] += 1
            panel[k][ds[i]] = {
                "ym": ym,
                "K": K,
                "nstrike": n,
                "days": exp[ym] - i,
                "active": active,
                "quotes": ts,
            }
        q.pop(0)
    print(status, [(k, ds[i], max(panel[k])) for k, i in first.items()])
    write("panel.json.gz", {"dates": ds, "expiry": exp, "panel": panel})


if __name__ == "__main__":
    collect()
