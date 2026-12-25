"""Post-hoc comparison with nonzero 511380 basket quantities. No trading signals."""

import hashlib
import re
import sys
from pathlib import Path
from statistics import mean

import numpy as np
import pandas as pd

from parity208 import DS, HERE, IX, SRC, e, fit, read, residual, write
from stats208 import table

# isort: split
from pcf207 import CACHE
from verify_pcf207 import one

RAW = HERE.parents[2] / "data-raw/etf-flow-signal-cn"


def archive():
    z = pd.read_csv(RAW / "derived/shares.csv.gz", dtype={"code": str})
    derived = z[z.code.eq("511380")].set_index("date").shares.to_dict()
    files = read(SRC / "extra.json.gz")
    proofs = read(SRC / "verified.json")
    sources = {}
    for d in read(SRC / "orders.json.gz")["M1P"]:
        i = IX[d]
        key = DS[i + 1]
        page = files[key]
        assert one((key, page))[1] == proofs[key]
        raw = (CACHE / key[:4] / Path(page["file"]).name).read_bytes()
        unit = int(re.search(rb"CreationRedemptionUnit[=>](\d+)", raw)[1])
        assert unit > 0
        row = {
            "day": key,
            "unit": unit,
            "file": page["file"],
            "sha256": hashlib.sha256(raw).hexdigest(),
        }
        for j in [-6, -1]:
            day = DS[i + j]
            p = RAW / "raw/sse" / (day + ".json.gz")
            (r,) = [v for v in read(p)["result"] if v["SEC_CODE"] == "511380"]
            assert r["STAT_DATE"] == day
            shares = round(float(str(r["TOT_VOL"]).replace(",", "")) * 1e4)
            assert shares > 0 and shares == derived[day]
            row[str(j)] = {
                "date": day,
                "vol": r["TOT_VOL"],
                "shares": shares,
                "sha256": hashlib.sha256(p.read_bytes()).hexdigest(),
            }
        sources[d] = row
    write(HERE / "fund.json", sources)


def gap(z, field, value):
    x = z.groupby(["month", z[field].gt(0)])[value].mean().unstack()
    a = (x[True] - x[False]).dropna()
    return {
        "months": len(a),
        "diff": float(a.mean()) if len(a) else None,
        "positive": int((a > 0).sum()),
    }


def rho(x, y):
    return float(x.rank().corr(y.rank()))


def cross(z, field):
    vals = []
    for _, g in z.dropna(subset=[field, "relative"]).groupby("month"):
        if len(g) >= 4 and min(g[field].nunique(), g.relative.nunique()) > 1:
            vals.append(rho(g.relative, g[field]))
    return {
        "n": len(vals),
        "avg": mean(vals) if vals else None,
        "positive": sum(v > 0 for v in vals),
    }


def longitudinal(z, field):
    a = z.groupby("month")[[field, "resid"]].mean().dropna()
    ranks = a.rank()
    centered = ranks - ranks.groupby(ranks.index.str[:4]).transform("mean")
    return {
        "months": len(a),
        "raw": rho(a[field], a.resid),
        "within_year": float(centered[field].corr(centered.resid)),
    }


def holdout(z):
    x = z.dropna(subset=["out_resid", "resid"])
    a = x.groupby("month")[["resid", "out_resid"]].mean()
    return {
        "n": len(x),
        "months": len(a),
        "fit": a.resid.mean(),
        "omit": a.out_resid.mean(),
        "positive": int(a.out_resid.gt(0).sum()),
    }


def main():
    if "--archive" in sys.argv:
        archive()
    src = read(HERE / "fund.json")
    snap = read(SRC / "pcf.json.gz") | read(SRC / "extra.json.gz")
    _, q, _, _ = e.data()
    legs = table("legs")
    good = legs[legs.status.eq("ok")]
    z = table("events")
    events = z[z.month.ge("2020-05")]
    rows = []
    for d, g in events.groupby("roll"):
        f = src[d]
        i = IX[d]
        s = f["-6"]["shares"]
        panel = good[good.roll.eq(d)]
        old = panel[~panel.new].set_index("code").to_dict(orient="index")
        young = panel[panel.new].set_index("code").to_dict(orient="index")
        for r in g.itertuples():
            k = r.code
            out = {
                "month": r.month,
                "roll": d,
                "code": k,
                "excess": r.excess,
                "rerating": r.rerating,
                "resid": r.resid,
                "shares": s,
                "growth": f["-1"]["shares"] / s - 1,
            }
            for name, shift in [("D", 0), ("D1", 1), ("D5", 5)]:
                basket = snap[DS[i + shift]]["basket"]
                out[name] = basket[k][0] if k in basket else -1
            volumes = [q[k][day][2] for day in DS[i - 10 : i - 5] if day in q[k]]
            qty = max(out["D1"], 0) * 10 * s / f["unit"]
            out.update(
                unit=f["unit"],
                quote_days=len(volumes),
                adv=mean(volumes),
                qty=qty,
                relative=qty / mean(volumes),
            )
            if np.isfinite(r.resid):
                peers = r.peers.split()
                model = fit([v for c, v in old.items() if c not in peers])
                if model:
                    coef = model[0]
                    out["out_resid"] = residual(young[k], coef) - mean(
                        residual(old[c], coef) for c in peers
                    )
            rows.append(out)
    a = pd.DataFrame(rows)
    assert len(a) == 562
    a.to_csv(HERE / "basket.csv", index=False)
    fields = ["excess", "rerating", "resid"]
    top = read(HERE / "results.json")["after"]["best5"]
    res = {}
    for key in ["D", "D1", "D5"]:
        res[key] = {
            "absent": int(a[key].lt(0).sum()),
            "zero": int(a[key].eq(0).sum()),
            "positive": int(a[key].gt(0).sum()),
            "gaps": {k: gap(a, key, k) for k in fields},
        }
    eligible = a[a.D1.gt(0)]
    res.update(
        cross={k: cross(a, k) for k in ["excess", "resid"]},
        positive_cross={k: cross(eligible, k) for k in ["excess", "resid"]},
        quantiles=eligible.relative.quantile([0.25, 0.5, 0.75, 1]).to_dict(),
        level=longitudinal(a, "shares"),
        growth=longitudinal(a, "growth"),
        holdout={
            k: holdout(f)
            for k, f in [
                ("all", a),
                ("early", a[a.month < "2024"]),
                ("later", a[a.month >= "2024"]),
                ("trim", a[~a.month.isin(top)]),
            ]
        },
    )
    write(HERE / "basket.json", res)
    print(res)


if __name__ == "__main__":
    main()
