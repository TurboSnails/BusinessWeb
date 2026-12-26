"""Verify the deepest prior discounts and extreme conversion outcomes on a second tape."""

import hashlib
import json
import subprocess
import sys
from time import sleep

import pandas as pd

from convert227 import HERE, read, write


def get(symbol, row):
    assert row.end < "2023-11-01"
    url = f"https://web.ifzq.gtimg.cn/appstock/app/fqkline/get?param={symbol},day,{row.prev},{row.end},80,"
    sleep(0.4)
    raw = subprocess.check_output(
        ["curl", "--retry", "2", "--compressed", "--max-time", "20", "-fsSL", url]
    )
    z = json.loads(raw)["data"].get(symbol, {})
    return {
        "url": url,
        "sha": hashlib.sha256(raw).hexdigest(),
        "rows": [x[:3] for x in z.get("day", []) if row.prev <= x[0] <= row.end],
    }


def main():
    f = pd.read_csv(HERE / "events.csv", dtype={"code": str, "stock": str})
    samples = []
    for k in "UO":
        a = f[f.converted & (f.rule == k)]
        samples.extend(
            [
                a.nlargest(3, "prev_discount"),
                a.nlargest(3, "net"),
                a.nsmallest(3, "net"),
            ]
        )
    df = pd.concat(samples).drop_duplicates(["entry", "code"])
    path = HERE / "quotes.json"
    if "--fetch" in sys.argv:
        out = {}
        for r in df.itertuples():
            venue = "sh" if r.code.startswith("11") else "sz"
            for code in (r.code, r.stock):
                out[r.entry + code] = get(venue + code, r)
        write(path, out)
    snap = read(path)
    rows = []
    for r in df.itertuples():
        b = {d: (float(o), float(c)) for d, o, c in snap[r.entry + r.code]["rows"]}
        s = {d: (float(o), float(c)) for d, o, c in snap[r.entry + r.stock]["rows"]}
        rec = {"entry": r.entry, "code": r.code, "stock": r.stock, "end": r.end}
        for k, quotes, d, j, v in [
            ("prev_cb", b, r.prev, 1, r.prev_cb),
            ("prev_stock", s, r.prev, 1, r.prev_stock),
            ("buy", b, r.entry, 0, r.buy),
            ("stock_open", s, r.entry, 0, r.stock_open),
            ("stock_close", s, r.entry, 1, r.stock_close),
            ("sell", s, r.end, 0, r.sell),
        ]:
            rec[k] = quotes[d][j] - v if d in quotes else None
        rows.append(rec)
    g = pd.DataFrame(rows)
    g.to_csv(HERE / "check.csv", index=False)
    print(len(g), g.count(), g.iloc[:, 4:].abs().max())


if __name__ == "__main__":
    main()
