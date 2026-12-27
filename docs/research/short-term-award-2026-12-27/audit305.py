"""Audit chronology, recompute daily statistics and check matching and same-day differences."""

import json
import sys

import numpy as np
import pandas as pd

from titles305 import HERE, source

sys.path.insert(0, str(HERE.parent / "short-term-preview-2026-12-27"))
# isort: split
from audit295 import independent_returns

REFS = ["style", "industry", "tape"]


def timeline(e, days):
    import bisect
    from collections import Counter, defaultdict

    records, _ = source()
    by = defaultdict(list)
    groups = defaultdict(list)
    for r in records:
        r["D"] = pd.Timestamp(r["date"])
        r["T"] = days[bisect.bisect_left(days, r["D"])]
        groups[(r["code"], r["T"])].append(r)
        by[r["code"]].append(r)
    chosen = {
        k: min(
            g,
            key=lambda r: (
                ["notice", "candidate", "other"].index(r["kind"]),
                not r["grid"],
                r["D"],
                r["id"],
            ),
        )
        for k, g in groups.items()
    }
    batch = Counter(v["T"] for v in chosen.values() if v["grid"])
    for a in e.itertuples():
        y = chosen[a.code, a.day]
        assert (
            a.id == y["id"]
            and a.date == y["D"]
            and a.buy == days[days.get_loc(a.day) + 1]
        )
        earlier = [b for b in by[a.code] if b["T"] < a.day]
        seen = [
            b
            for b in earlier
            if b["kind"] == "candidate" and (a.date - b["D"]).days <= 60
        ]
        prior = [b for b in earlier if (a.date - b["D"]).days <= 365]
        assert a.N == (y["kind"] == "notice") and a.P == (y["kind"] == "candidate")
        assert a.NP == (a.N and bool(seen)) and a.PR == (a.P and bool(prior))
        if seen:
            assert (
                a.priorId
                == min(seen, key=lambda b: ((a.date - b["D"]).days, b["id"]))["id"]
            )
        else:
            assert pd.isna(a.priorId)
        assert batch[a.day] == a.gridCount
    return {
        "checked": len(e),
        "grid": int(e.grid.sum()),
        "ratio": int(e.ratio.notna().sum()),
        "missingPathDay": int(e.pathGap.isna().sum()),
        "pathLater": int(e.pathGap.gt(0).sum()),
        "midnight": int(e.midnight.sum()),
    }


def paired(z):
    out = {}
    for u, v in [("GH", "GL"), ("NP", "N0"), ("PN", "PR"), ("P", "N")]:
        x = pd.concat(
            [z[z[k]].groupby("day").net.mean().rename(k) for k in [u, v]], axis=1
        ).dropna()
        y = x[u] - x[v]
        out[u + "-" + v] = (
            {
                "days": len(y),
                "first": float(x[u].mean()),
                "second": float(x[v].mean()),
                "diff": float(y.mean()),
                "positive": int((y > 0).sum()),
            }
            if len(y)
            else {"days": 0}
        )
    return out


def summary(x):
    d = x.groupby("day")[["net", "ret", "overnight", *REFS]].mean()
    return {
        "events": len(x),
        "days": len(d),
        "missed": int((x.status == 1).sum()),
        **(d.mean().to_dict() if len(d) else {}),
    }


def grid_audit(used):
    grid = json.loads((HERE / "grid.json").read_text())
    z = used[used.G & used.ratio.notna()].copy()
    by = {x["id"]: x["strict"] for x in grid}
    z["strict"] = z.id.map(by)
    missing = z.strict.isna()
    changed = ~missing & (z.GH != z.strict.ge(10))
    same = ~missing & ~changed
    first = z[~missing].copy()
    revised = first.copy()
    revised["GH"] = revised.strict.ge(10)
    revised["GL"] = ~revised.GH
    summary_rows = {}
    for name, x in [
        ("original", z),
        ("comparable", first),
        ("strict", revised),
        ("consistent", z[same]),
    ]:
        summary_rows[name] = {
            "pair": paired(x)["GH-GL"],
            "high": summary(x[x.GH]),
            "low": summary(x[x.GL]),
        }
    return {
        "total": len(grid),
        "codes": sum(x["codeHit"] for x in grid),
        "pdf": sum("sha256" in x for x in grid),
        "ratios": sum(x["ratio"] is not None for x in grid),
        "n": len(z),
        "same": int(same.sum()),
        "moved": int(changed.sum()),
        "missing": int(missing.sum()),
        "movedIds": z[changed].id.tolist(),
        "repeated": [
            {"id": r["id"], "value": r["strict"], "used": bool(r["id"] in set(z.id))}
            for r in grid
            if r["ratio"] == 111.14
        ],
        "summary": summary_rows,
    }


def run():
    results = json.loads((HERE / "results.json").read_text())["tests"]
    e = pd.read_csv(
        HERE / "events.csv.gz",
        dtype={"code": str, "id": str, "priorId": str},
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
    used = e.dropna(subset=REFS)
    out = {
        "grid": grid_audit(used),
        "pairs": paired(used),
        "timeline": timeline(e, days),
        "execution": execution,
        "slices": {},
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
        out["slices"][key] = {
            name: summary(x[mask])
            for name, mask in [
                ("all", x[key]),
                ("pre", x.day.dt.year < 2021),
                ("post", x.day.dt.year >= 2021),
                ("batch", x.gridCount >= 3),
                ("other", x.gridCount < 3),
                ("noGrid", ~x.grid),
                ("filled", x.status != 1),
            ]
        }
        out["slices"][key]["drop10"] = (
            float(d.net.sort_values().iloc[:-10].mean()) if len(d) > 10 else None
        )
        out["slices"][key]["bestYear"] = int(
            d.net.groupby(d.index.year).mean().idxmax()
        )
        out["slices"][key]["yearsUp"] = int(
            (d.net.groupby(d.index.year).mean() > 0).sum()
        )
        out["slices"][key]["years"] = d.index.year.nunique()
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    run()
