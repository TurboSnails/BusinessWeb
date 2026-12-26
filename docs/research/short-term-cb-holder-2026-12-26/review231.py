"""Diagnostic review of the post-change weak subset. No new order selection."""

import hashlib
import sys
from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from run231 import group
from select231 import HERE, m
from source231 import f


def review():
    z = pd.read_csv(
        HERE / "events.csv",
        dtype={"code": str, "id": str},
        float_precision="round_trip",
    )
    z = z[z.rule == "S5"]
    w = z[(z.entry >= "2022-08-01") & z.weak]
    d = (
        w.groupby("entry")
        .mean(numeric_only=True)
        .sort_values("net", ascending=False, kind="stable")
    )
    out = {
        "full": group(w),
        "trim": {str(n): group(w[~w.entry.isin(d.index[:n])]) for n in (1, 3, 5)},
        "late": {
            "net": d.late.mean(),
            **{k: (d.late - d[k + "_late"]).mean() for k in "AB"},
        },
        "overlap_filled": group(z[z.overlap & z.status.eq("exit")]),
        "missed": z[z.status != "exit"][["entry", "code", "status", "overlap"]].to_dict(
            "records"
        ),
        "by_year": {yr: group(u) for yr, u in w.groupby(w.entry.str[:4])},
    }
    fails = []
    for r in m.read(HERE / "orders.json.gz"):
        if r["rule"] != "S5":
            continue
        for mode in ("primary", "late"):
            for k, t in r[mode].items():
                if t["status"] == "unresolved":
                    fails.append([r["id"], mode, k, t["entry"], t["last"]])
    out["unresolved"] = fails
    return out, w.nlargest(5, "net")


def check(top):
    import pymupdf

    with ThreadPoolExecutor(2) as pool:
        jobs = [(t, pool.submit(f.f.load, f.f.PDF + t.path)) for t in top.itertuples()]
    checks = []
    for t, j in jobs:
        path = j.result()
        with pymupdf.open(path) as doc:
            text = "".join("".join(p.get_text() for p in doc).split())
        checks.append(
            {
                "id": t.id,
                "code": t.code,
                "name": t.name,
                "entry": t.entry,
                "path": t.path,
                "net": t.net,
                "bond_code": t.code in text,
                "mentions": text.count("减持"),
                "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            }
        )
    return checks


if __name__ == "__main__":
    result, top = review()
    if len(sys.argv) > 1:
        sys.path.append(sys.argv[1])
        m.write(HERE / "top.json", check(top))
    assert list(top.id) == [a["id"] for a in m.read(HERE / "top.json")]
    m.write(HERE / "review.json", result)
    print(result)
