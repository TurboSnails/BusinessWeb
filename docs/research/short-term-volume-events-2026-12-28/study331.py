"""Matched contrasts, all returns expressed in percentage points."""

import json

import numpy as np
import pandas as pd
from events331 import HERE, METRICS, REFS, load


def events():
    raw = load()
    cols = ["study", "arm", "day", "code"]
    panel = pd.read_csv(HERE / "counts.csv.gz", dtype={"code": str})
    assert raw[cols].equals(panel[cols]) and raw.V.equals(panel.hit)
    assert not raw.duplicated(["study", "day", "code"]).any()
    raw = pd.concat([raw, panel[["up", "down", "eligible"]]], axis=1)
    raw["year"] = raw.day.str[:4].astype(int)
    raw["usable"] = raw.eligible & raw[REFS].notna().all(axis=1)
    assert raw.loc[raw.usable, METRICS].notna().all().all()
    raw[METRICS] *= 100
    return raw


def pair(d, daily=False):
    keys = ["study", "arm", *(["day"] if daily else ["year", "up", "down"])]
    a = d.groupby(keys).V
    hits = a.transform("sum")
    others = a.transform("size") - hits
    f = d.loc[(hits > 0) & (others > 0)].copy()
    f["hits"] = hits.loc[f.index]
    f["others"] = others.loc[f.index]
    f["cell"] = f.groupby(keys).ngroup()
    f["w"] = np.where(f.V, 1, -f.hits / f.others) / f.groupby("study").V.transform(
        "sum"
    )
    return f


def bounds(mu, sd):
    return [mu - 1.96 * sd, mu + 1.96 * sd]


def intervals(f, calendar):
    # Each study has total positive weight +1 and negative weight -1.
    out = {}
    w = f.w / f.study.nunique()
    y = f.industry_both
    mean = float((w * y).sum())
    for mode, keys in [("cell", ["cell", "V"]), ("study", ["study", "V"])]:
        g = [f[k] for k in keys]
        centered = y - (w * y).groupby(g).transform("sum") / w.groupby(g).transform(
            "sum"
        )
        scores = w * centered
        assert f.day.isin(calendar).all()
        daily = scores.groupby(f.day).sum().reindex(calendar, fill_value=0).to_numpy()
        hac = daily @ daily + 2 * sum(
            (1 - lag / 31) * (daily[:-lag] @ daily[lag:]) for lag in range(1, 31)
        )
        cluster = scores.groupby(f.code).sum()
        out[mode] = {
            "hac": bounds(mean, float(np.sqrt(hac))),
            "stock": bounds(mean, float(np.linalg.norm(cluster))),
        }
    return out


def describe(f):
    r = {
        "studies": int(f.study.nunique()),
        "cells": int(f.cell.nunique()),
        "n": int(f.V.sum()),
        "controls": int((~f.V).sum()),
    }
    if not len(f):
        return r
    side = f[METRICS].mul(f.w, axis=0).groupby([f.study, f.V]).sum()
    good = side.xs(True, level=1)
    other = -side.xs(False, level=1)
    diff = good - other
    r.update(
        hit=good.mean().to_dict(),
        other=other.mean().to_dict(),
        diff=diff.mean().to_dict(),
        positive=int((diff.industry_both > 0).sum()),
    )
    return r


def counts(raw):
    return {
        "all": len(raw),
        "hits": int(raw.V.sum()),
        "eligible": int(raw.usable.sum()),
        "eligibleHits": int((raw.V & raw.usable).sum()),
    }


def analyze(raw, calendar):
    d = raw[raw.usable]
    top = (
        d[d.V]
        .sort_values(["industry_both", "day", "code"], ascending=[False, True, True])
        .groupby("study")
        .head(2)
    )
    scenarios = {
        "main": pair(d),
        "daily": pair(d, True),
        "before": pair(d[d.year < 2021]),
        "after": pair(d[d.year >= 2021]),
        "trim": pair(d.drop(top.index)),
        "unique": pair(d[~d.duplicated(["code", "day"], keep=False)]),
    }
    f = scenarios["main"]
    result = {
        "counts": counts(raw),
        "intervals": intervals(f, calendar),
        "singleHit": int((f.V & (f.hits == 1)).sum()),
        "cases": {},
        "groups": {},
    }
    for k, q in scenarios.items():
        result["cases"][k] = describe(q)
    for i, group in raw.groupby("study"):
        item = {
            "counts": counts(group),
            "cases": {k: describe(q[q.study == i]) for k, q in scenarios.items()},
        }
        if f.study.nunique() > 1:
            item["without"] = describe(f[f.study != i])["diff"]["industry_both"]
        result["groups"][int(i)] = item
    return result, f


def run():
    raw = events()
    calendar = pd.read_csv(HERE / "calendar.csv").day
    summaries = {}
    rows = []
    for family, d in (
        ("events", raw[raw.study != 238]),
        ("north", raw[raw.study == 238]),
    ):
        result, f = analyze(d, calendar)
        summaries[family] = result
        rows.append(f.assign(family=family))
        print(family, result["counts"], result["intervals"], result["singleHit"])
        for k, v in result["cases"].items():
            print(
                k,
                v["studies"],
                v["positive"],
                v["n"],
                v["controls"],
                round(v["diff"]["industry_both"], 4),
                round(v["diff"]["net"], 4),
            )
        for i, g in result["groups"].items():
            q = g["cases"]["main"]
            print(
                i,
                q["n"],
                q["controls"],
                round(q.get("diff", {}).get("industry_both", 0), 4),
            )
    (HERE / "results.json").write_text(
        json.dumps(summaries, indent=2, allow_nan=False) + "\n"
    )
    fields = [
        "family",
        "study",
        "arm",
        "day",
        "code",
        "up",
        "down",
        "V",
        "cell",
        "hits",
        "others",
        "w",
        *METRICS,
    ]
    pd.concat(rows)[fields].to_csv(
        HERE / "pairs.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )


if __name__ == "__main__":
    run()
