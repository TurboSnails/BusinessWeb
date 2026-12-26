"""Sum IO and HO contracts and verify previous open interest contract by contract."""

import csv
import hashlib
import json
import re
import sys
from datetime import date
from pathlib import Path
from zipfile import ZipFile

HERE = Path(__file__).resolve().parent
ARCHIVE = HERE.parent / "short-term-futures-basis-2026-12-26"
sys.path.insert(0, str(ARCHIVE))
from fetch229 import get

CODES = {"IO": "510300", "HO": "510050"}


def num(x):
    v = float(x)
    assert int(v) == v
    return int(v)


def summarize(day, rows, prev):
    out = []
    curr = {}
    totals = {}
    for r in rows:
        if not r:
            continue
        code = r[0].strip()
        if code == "小计":
            if totals:
                assert len(totals) == 1
                k, t = totals.popitem()
                assert [sum(t[j : j + 2]) for j in [0, 2]] == [
                    num(r[i]) for i in (4, 6)
                ], (day, k, t, r)
                out.append([day, k] + t)
            continue
        if code[:2] not in CODES:
            continue
        match = re.fullmatch(r"(IO|HO)(\d{4})-([CP])-\d+", code)
        assert match and code not in curr, code
        k = match[1]
        side = int(match[3] == "P")
        v, oi, delta = [num(r[i]) for i in [4, 6, 7]]
        old = oi - delta
        assert old == prev.get(code, 0), (day, code, old, prev.get(code))
        assert min(v, oi, old) >= 0
        curr[code] = oi
        t = totals.setdefault(k, [0] * 9)
        for j, a in enumerate((v, oi, old)):
            t[2 * j + side] += a
        t[6] += 1
        t[7] += int(code not in prev)
    assert not totals
    dropped = {k: 0 for k in CODES}
    for code in prev.keys() - curr.keys():
        assert code[2:6] == day[2:4] + day[5:7], (day, code)
        dropped[code[:2]] += prev[code]
    for x in out:
        x[-1] = dropped[x[1]]
    assert len(out) == len({x[1] for x in out})
    return out, curr


def main():
    data = []
    prev = {}
    seen = set()
    for meta in json.loads((ARCHIVE / "sources.json").read_text()):
        if meta["ym"] < "201912":
            continue
        p = get(meta["ym"])
        assert hashlib.sha256(p.read_bytes()).hexdigest() == meta["sha256"]
        with ZipFile(p) as z:
            for file in sorted(z.namelist(), key=lambda name: Path(name).name):
                name = Path(file).name
                if not re.fullmatch(r"\d{8}_1.csv", name):
                    continue
                d = date.fromisoformat(name[:8]).isoformat()
                if d > "2026-11-27":
                    continue
                assert d not in seen
                seen.add(d)
                rows = csv.reader(z.read(file).decode("gb18030").splitlines())
                h = next(rows)
                assert [h[i].strip() for i in [0, 4, 6, 7]] == [
                    "合约代码",
                    "成交量",
                    "持仓量",
                    "持仓变化",
                ]
                out, prev = summarize(d, rows, prev)
                data.extend(out)
    with (HERE / "counts.csv").open("w") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(
            [
                "day",
                "product",
                "cv",
                "pv",
                "co",
                "po",
                "old_c",
                "old_p",
                "series",
                "new",
                "removed_oi",
            ]
        )
        w.writerows(sorted(data))
    for k in CODES:
        x = [r for r in data if r[1] == k]
        print(k, len(x), x[0], x[-1], sum(r[8] for r in x))


if __name__ == "__main__":
    main()
