"""Minute-level price and liquidity corrections from the affected UTC days."""

import hashlib
import json
import zipfile
from concurrent.futures import ThreadPoolExecutor

import pandas as pd
from fetch335 import CACHE, HERE
from nav335 import prices


def scan(r):
    p = CACHE / (r["key"] + ".zip")
    assert hashlib.sha256(p.read_bytes()).hexdigest() == r["sha256"]
    with zipfile.ZipFile(p) as z:
        head = not z.open(z.namelist()[0]).read(1).isdigit()
    d = pd.read_csv(p, skiprows=int(head), header=None, usecols=[0, 1, 2, 4])
    d.columns = ["id", "price", "qty", "time"]
    assert d.id.is_monotonic_increasing and d.id.is_unique
    unit = 1000 if d.time.min() > 10**14 else 1
    start = pd.Timestamp(r["period"]).value // 10**6
    assert d.time.min() >= start * unit and d.time.max() < (start + 86400000) * unit
    if not d.time.is_monotonic_increasing:
        d = d.sort_values(["time", "id"])
    ms = d.time // unit
    minute = ms // 60000
    x = d.groupby(minute).agg(
        c=("price", "last"),
        h=("price", "max"),
        l=("price", "min"),
        n=("id", "size"),
        v=("qty", "sum"),
        last=("time", "last"),
    )
    x["age"] = (x.index + 1) * 60000 - x["last"] / unit
    x.index = pd.to_datetime(x.index, unit="m")
    return x


def main():
    sources = json.loads((HERE / "full-sources.json").read_text())
    base = {c: prices(c) for c in ["BTC", "ETH"]}
    out = []
    with ThreadPoolExecutor(3) as pool:
        for i, (r, x) in enumerate(zip(sources, pool.map(scan, sources), strict=True)):
            k = "spot" if r["kind"] == "s" else "perp"
            c = r["coin"]
            d = base[c].loc[r["period"]]
            z = x.reindex(d.index).drop(columns="last")
            z["coin"] = c
            z["kind"] = k
            z["before"] = d[k + "_c"]
            z["zero"] = d[k + "_zero"]
            z["diff"] = z.c.notna() & (
                z.before.isna() | z.zero.eq(1) | (z.before - z.c).abs().gt(1e-8)
            )
            if k == "spot":
                for name in ["h", "l"]:
                    z["diff"] |= (d[k + "_" + name] - z[name]).abs().gt(1e-8)
            z["conflict"] = z.c.isna() & z.before.notna() & z.zero.eq(0)
            out.append(z)
            if i % 10 == 0:
                print(i, flush=True)
    a = pd.concat(out).reset_index()
    assert not a.duplicated(["minute", "coin", "kind"]).any()
    a.to_csv(
        HERE / "reconciliation.csv.gz",
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )
    print(a.groupby(["coin", "kind"])[["diff", "conflict"]].sum())


if __name__ == "__main__":
    main()
