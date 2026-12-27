"""Audit chronology, recompute daily statistics and decompose reply contrasts."""

import gzip
import json
import sys
from collections import defaultdict

import numpy as np
import pandas as pd

from titles299 import HERE, classify

sys.path.insert(0, str(HERE.parent / "short-term-preview-2026-12-27"))
# isort: split
from audit295 import independent_returns

REFS = ["style", "industry", "tape"]


def stats(x):
    return {
        "n": len(x),
        "net": float(x.groupby("day").net.mean().mean()) if len(x) else None,
    }


def timeline(e):
    pages = json.loads(gzip.decompress((HERE / "pages.json.gz").read_bytes()))
    rows = {}
    by = defaultdict(list)
    coverage = []
    for p in pages:
        for r in p["rows"]:
            assert rows.setdefault(r["id"], r) == r
    for r in rows.values():
        k = classify(r["code"], r["title"])
        if k in ["reply", "delay"]:
            by[r["code"], r["stamp"][:4]].append((r["stamp"][:10], k))
    for y in range(2015, 2024):
        start = str(y) + "-01-01"
        end = str(y) + ("-07-31" if y == 2023 else "-12-31")
        given = [x["count"] for x in pages if x["a"] == start and x["b"] == end]
        selected = [r for r in rows.values() if start <= r["stamp"][:10] <= end]
        coverage.append([y, max(given), len(selected)])
        assert len(selected) >= max(given)
    for r in e.itertuples():
        earlier = [z for z in by[r.code, str(r.year)] if z[0] < str(r.date.date())]
        assert not any(z[1] == "reply" for z in earlier)
        prior = len({z[0] for z in earlier})
        assert r.before == prior
        assert (r.kind == "reply") == r.R
        assert [r.R0, r.R1, r.R2] == [
            r.R and prior == 0,
            r.R and prior == 1,
            r.R and prior >= 2,
        ]
        assert [r.D1, r.D2] == [not r.R and prior == 0, not r.R and prior == 1]
        assert (r.R and r.relative > 0) == r.RS and (r.R and not r.RS) == r.RW
    return coverage


def contrast(z):
    fields = ["net", *REFS]
    a = z[z.R].groupby(["day", z.before.gt(0)])[fields].mean().reset_index()
    annual = a.groupby([a.day.dt.year, "before"])[fields].mean()
    diff = (annual.xs(True, level=1) - annual.xs(False, level=1)).dropna()
    pair = z[z.R & z.before.gt(0)].merge(
        z[z.D1], on=["year", "code"], suffixes=("_r", "_d"), validate="1:1"
    )
    assert (pair.day_r > pair.day_d).all()
    return {
        "years": diff.to_dict("index"),
        "annual": diff.mean().to_dict(),
        "n": len(pair),
        "pairs": {
            key: float((pair[key + "_r"] - pair[key + "_d"]).mean()) for key in fields
        },
        "overlap": int((pair.t_r - pair.t_d < 10).sum()),
        "byType": {
            label: {
                "n": len(x),
                "first": float(x.net_d.mean()),
                "reply": float(x.net_r.mean()),
                "weeks": float((x.day_r - x.day_d).dt.days.median() / 7),
            }
            for label, x in pair.groupby("before_r", sort=True)
            if len(x)
        },
    }


def run():
    results = json.loads((HERE / "results.json").read_text())["tests"]
    e = pd.read_csv(
        HERE / "events.csv.gz",
        dtype={"code": str, "id": str},
        parse_dates=["day", "date", "buy"],
    )
    c = pd.read_csv(HERE / "peers.csv.gz", dtype={"peer": str, "id": str})
    curves = pd.read_csv(HERE / "curves.csv.gz", parse_dates=["date"])
    orders = pd.read_csv(
        HERE / "orders.csv.gz", dtype={"code": str}, parse_dates=["buy", "sell"]
    )
    assert not e.duplicated(["code", "day"]).any() and np.allclose(
        e.id.map(c.groupby("id").net.mean()), e.peer_net, equal_nan=True
    )
    execution, days = independent_returns(orders, curves, results)
    assert (days[days.searchsorted(e.date)] == e.day).all() and (
        days[days.searchsorted(e.date) + 1] == e.buy
    ).all()
    used = e.dropna(subset=REFS)
    reply = used[used.R]
    out = {
        "coverage": timeline(e),
        "execution": execution,
        "contrast": contrast(used),
        "clock": {},
        "sameDay": {},
    }
    for key, r in results.items():
        x = used[used[key]]
        d = x.groupby("day")[["net", *REFS]].mean()
        assert (
            len(x) == r["matched"]
            and len(d) == r["dates"]
            and abs(d.net.mean() - r["net"]) < 1e-10
        )
        for k in REFS:
            y = d[k]
            v = (y - y.mean()).reindex(
                days[(days >= d.index.min()) & (days <= d.index.max())], fill_value=0
            )
            sd = np.sqrt((np.convolve(v, np.ones(31)) ** 2).sum() / 31)
            assert abs(y.sum() / sd - r[k]["t_hac"]) < 1e-7
        late = (x.stamp.str[11:19] >= "15:00:00") & ~x.weekend
        out["clock"][key] = {
            "late": stats(x[late]),
            "holiday": stats(x[x.weekend]),
            "hour00": stats(x[x.stamp.str[11:13] == "00"]),
            "pathSame": int((x.pathGap == 0).sum()),
        }
        out["sameDay"][key] = (
            x.groupby("day")[["net", "gap", "intraday", "ret", "overnight"]]
            .mean()
            .mean()
            .to_dict()
        )
    assert len(reply) == len(used[used.R0 | used.R1 | used.R2])
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    run()
