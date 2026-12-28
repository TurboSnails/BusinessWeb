"""Retrospective next report comparisons. Never imported by the strategy."""

import json
import re
from collections import Counter

import numpy as np
import pandas as pd
from labels376 import HERE, normalize


def phase(value):
    s = normalize(value).replace("首期", "第一期")
    digits = "零一二三四五六七八九十"

    def integer(a):
        if a.isdigit():
            return int(a)
        if "十" in a:
            h, _, l = a.partition("十")
            return 10 * digits.index(h or "一") + digits.index(l or "零")
        return digits.index(a) if a in digits else -1

    return [
        {integer(a) for a in re.findall(r"第([零一二三四五六七八九十\d]{1,3})期", s)},
        set(re.findall(r"(20\d\d)年(?:度)?(?:第.{1,3}期)?员工持股", s)),
    ]


def conflict(title_a, title_b):
    return any(
        len(a | b) > 1 for a, b in zip(phase(title_a), phase(title_b), strict=True)
    )


def compare(r, g):
    now = g[g.date == r.date]
    future = g[g.date > r.date]
    if len(now) != 1:
        return "same_day", None
    if future.empty or (future.date.iloc[0] - r.date).days > 45:
        return "absent", None
    rows = future[future.date == future.date.iloc[0]]
    if len(rows) != 1:
        return "multiple", None
    nxt = rows.iloc[0]
    if conflict(r.title, nxt.title):
        return "different", nxt
    if nxt.cls == "U":
        return "unparsed", nxt
    if not r.comparable or not nxt.comparable:
        return "period", nxt
    if nxt.qty > r.qty:
        return "up", nxt
    if nxt.qty == r.qty:
        return "flat", nxt
    return "down", nxt


def pairs(e, strict=False):
    def load(f):
        return pd.read_csv(
            HERE / f, dtype={"ann_id": str, "code": str}, parse_dates=["date"]
        )

    h = load("complete.csv.gz")
    review = pd.read_csv(HERE / "review.csv.gz", dtype={"ann_id": str})
    h = h.merge(review, on="ann_id", how="left", validate="1:1")
    assert h.multiple.notna().equals(h.cls.eq("C"))
    h["qty"] = h.revised.fillna(h.qty)
    if strict:
        h.loc[h.multiple.eq(1) | h.mixed.eq(1), "cls"] = "U"
    h["comparable"] = h.cls.eq("C")
    history = pd.concat([load("labels.csv.gz"), h]).sort_values(["date", "ann_id"])
    assert history.ann_id.is_unique
    groups = dict(tuple(history.groupby("code")))
    out = []
    for r in e[e.prior_valid & (e.date <= "2023-06-16")].itertuples():
        why, nxt = compare(r, groups[r.code])
        row = {
            k: getattr(r, k)
            for k in (
                "ann_id",
                "code",
                "date",
                "cls",
                "qty",
                "title",
                "pdf_url",
                "priorV",
                "comparable",
            )
        }
        for k in ["ann_id", "date", "cls", "qty", "title", "pdf_url"]:
            row["next_" + k] = nxt[k] if nxt is not None else None
        row["outcome"] = why
        out.append(row)
    return pd.DataFrame(out)


def summary(f):
    f = f.assign(up=f.outcome.eq("up"), known=f.outcome.isin(["up", "flat", "down"]))
    counts = {}
    for v in (False, True):
        x = f[f.priorV == v]
        n = len(x)
        k = int(x.known.sum())
        u = int(x.up.sum())
        counts[str(int(v))] = {
            "n": n,
            "known": k,
            "up": u,
            "rate": u / k if k else None,
            "lo": u / n if n else None,
            "hi": (u + n - k) / n if n else None,
            "details": Counter(x.outcome),
        }
    lo, hi = counts["0"], counts["1"]
    result = {
        "groups": counts,
        "issuers": f.code.nunique(),
        "valid": 0,
        "ci": None,
        "diff": None,
        "bounds": None,
    }
    if not min(lo["known"], hi["known"]):
        return result
    result.update(
        diff=hi["rate"] - lo["rate"], bounds=[hi["lo"] - lo["hi"], hi["hi"] - lo["lo"]]
    )
    matrix = f.groupby(["code", "priorV"])[["up", "known"]].sum().unstack(fill_value=0)
    vals = matrix.values
    n = len(vals)
    rng = np.random.default_rng(376)
    draws = []
    for i in range(0, 9999, 200):
        take = rng.integers(n, size=(min(200, 9999 - i), n))
        a, b, c, d = vals[take].sum(axis=1).T
        ok = (c > 0) & (d > 0)
        draws.extend(b[ok] / d[ok] - a[ok] / c[ok])
    result.update(
        valid=len(draws),
        ci=np.quantile(draws, [0.025, 0.975]).tolist() if draws else None,
    )
    return result


if __name__ == "__main__":
    from study376 import csv

    e = pd.read_csv(
        HERE / "events.csv.gz", dtype={"ann_id": str, "code": str}, parse_dates=["date"]
    )
    p = pairs(e)
    csv(p, "pairs")
    out = {k: summary(p[p.cls == k]) for k in ("Z", "B")}
    strict = pairs(e, strict=True)
    alt = {k: summary(strict[strict.cls == k]) for k in ("Z", "B")}
    (HERE / "strict.json").write_text(json.dumps(alt, indent=2, allow_nan=False) + "\n")
    print(out)
    (HERE / "follow.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")
