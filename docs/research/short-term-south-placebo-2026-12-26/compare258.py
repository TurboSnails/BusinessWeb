"""Placebo for L-257 and exact attribution of already reported returns."""

import csv
import gzip
import json
from collections import Counter
from datetime import date
from statistics import mean

import numpy as np

from fetch258 import HERE, save

OLD = HERE.parent / "short-term-south-holidays-2026-12-26"
CUTOFF = "2014-11-14"
REFORM = "2023-04-24"


def read(path):
    with path.open() as f:
        return list(csv.DictReader(f))


def load():
    t = json.loads(gzip.decompress((HERE / "market.json.gz").read_bytes()))
    s = json.loads(gzip.decompress((HERE / "sina.json.gz").read_bytes()))
    cn = {k for k, v in t["sh000001"].items() if v > 0}
    assert cn == {k for k, v in t["sz399001"].items() if v > 0}
    hk = {k for k, v in t["hkHSI"].items() if k <= CUTOFF and v > 0}
    quotes = {k: v for k, v in t["hk02800"].items() if k <= CUTOFF and v[-1] > 0}
    assert hk - quotes.keys() == {"2005-12-13", "2009-04-06"}
    assert quotes.keys() - hk == {"2000-06-07", "2000-12-01"}
    for d in hk - quotes.keys():
        assert s[d][-1] > 0 and 0 < s[d][3] <= min(s[d][:2]) <= max(s[d][:2]) <= s[d][2]
        quotes[d] = s[d]
    assert {d for d, r in s.items() if r[-1] > 0} - quotes.keys() == {
        "2009-10-10",
        "2010-09-23",
        "2013-04-04",
    }
    div = {r["day"]: float(r["amount"]) for r in read(HERE / "dividends.csv")}
    assert len(div) == 54 and not {k for k in div if k <= CUTOFF} - quotes.keys()
    days = sorted(quotes)
    m = [
        {
            "day": d,
            "open": quotes[d][0],
            "close": quotes[d][1],
            "div": div.get(d, 0),
            "closed": d not in cn,
            "weekday": date.fromisoformat(d).weekday(),
        }
        for d in days
    ]
    return m, cn, s


def windows(m):
    spans = []
    blocked = np.zeros(len(m), dtype=bool)
    for i, x in enumerate(m):
        if not x["closed"] or (i and m[i - 1]["closed"]):
            continue
        r = i + 1
        while r < len(m) and m[r]["closed"]:
            r += 1
        blocked[max(i - 1, 0) : r + 4] = True
        if i and r < len(m):
            spans.append((i, r))
    return spans, blocked


def calc(m):
    spans, blocked = windows(m)
    o = np.array([x["open"] for x in m])
    c = np.array([x["close"] for x in m])
    level = np.cumprod(1 + np.array([x["div"] for x in m]) / c)
    yr = np.array([x["day"][:4] for x in m])
    wd = np.array([x["weekday"] for x in m])
    out = []
    for f, r in spans:
        for rule, i, j in [("A", f, r - 1), ("C", r, r)]:
            n = j - i
            base = np.flatnonzero(
                np.convolve(blocked, np.ones(n + 1), mode="valid") == 0
            )
            control = base[(yr[base] == yr[i]) & (wd[base] == wd[i])]
            g = c[j] * level[j] / (o[i] * level[i]) - 1
            bench = float(
                np.mean(
                    c[control + n] * level[control + n] / (o[control] * level[control])
                    - 1
                )
            )
            net = (1 + g) * 999 / 1001 - 1
            out.append(
                {
                    "rule": rule,
                    "F": m[f]["day"],
                    "R": m[r]["day"],
                    "days": r - f,
                    "buy": m[i]["day"],
                    "sell": m[j]["day"],
                    "gross": float(g),
                    "net": float(net),
                    "n": len(control),
                    "control": bench,
                    "diff": float(net - bench),
                }
            )
    return out


def old(cn):
    m = read(OLD / "daily.csv")
    assert not any(r["day"] not in cn and not r["holiday"] for r in m)
    orders = {(x["R"], x["rule"]): x for x in read(OLD / "orders.csv")}
    out = []
    legs = []
    for e in read(OLD / "episodes.csv"):
        f = int(e["f"])
        r = int(e["r"])
        level = 1.0
        extra = 0
        parts = {True: 0.0, False: 0.0}
        for i in range(f, r):
            x = m[i]
            common = x["day"] in cn
            start = float(x["open"] if i == f else m[i - 1]["close"])
            raw = (float(x["close"]) + (float(x["div"]) if i > f else 0)) / start - 1
            amount = level * raw
            parts[common] += amount
            legs.append(
                {
                    "R": e["R"],
                    "day": x["day"],
                    "cn_open": common,
                    "raw": raw,
                    "prior": level,
                    "contribution": amount,
                }
            )
            level += amount
            extra += int(common)
        assert abs(level - 1 - float(orders[e["R"], "A"]["gross"])) < 1e-11
        for k in "AC":
            u = orders[e["R"], k]
            out.append(
                {
                    "rule": k,
                    "F": e["F"],
                    "R": e["R"],
                    "days": r - f,
                    "buy": u["buy"],
                    "sell": u["sell"],
                    "gross": float(u["gross"]),
                    "net": float(u["net"]),
                    "diff": float(u["diff"]),
                    "cn_open": extra,
                    "open_contribution": parts[True] if k == "A" else None,
                    "closed_contribution": parts[False] if k == "A" else None,
                }
            )
    return out, legs


def quotes(m, s, early):
    mapping = {x["day"]: x for x in m}
    points = sorted(
        {(x[d], col) for x in early for d, col in [("buy", "open"), ("sell", "close")]}
    )
    out = []
    for d, col in points:
        v = mapping[d][col]
        other = s[d][int(col == "close")] if d in s and s[d][-1] > 0 else None
        status = (
            "single"
            if d == "2009-04-06" or other is None
            else "agree"
            if v == other
            else "differ"
        )
        out.append({"day": d, "field": col, "main": v, "sina": other, "status": status})
    return out


def summary(rows):
    return {
        "n": len(rows),
        "wins": sum(r["net"] > 0 for r in rows),
        "gross": mean(r["gross"] for r in rows),
        "net": mean(r["net"] for r in rows),
        "diff": mean(r["diff"] for r in rows),
        "drop3": mean(sorted(r["diff"] for r in rows)[:-3]) if len(rows) > 3 else None,
    }


def intervals(rows, draws):
    ys = sorted({x["buy"][:4] for x in rows})
    byyear = [[x["diff"] for x in rows if x["buy"][:4] == y] for y in ys]
    samples = np.array([sum(x) for x in byyear])[draws].sum(axis=1) / np.array(
        [len(x) for x in byyear]
    )[draws].sum(axis=1)
    return np.quantile(samples, [0.025, 0.975]).tolist()


def matched(a, b):
    shared = {x["days"] for x in a} & {x["days"] for x in b}
    left = [x for x in a if x["days"] in shared]
    right = [x for x in b if x["days"] in shared]
    result = {
        "pre_n": len(left),
        "post_n": len(right),
        "pre_freq": dict(Counter(x["days"] for x in left)),
        "post_freq": dict(Counter(x["days"] for x in right)),
    }
    for k in ["gross", "diff"]:
        result["pre_" + k] = mean(
            mean(x[k] for x in left if x["days"] == z["days"]) for z in right
        )
        result["post_" + k] = mean(z[k] for z in right)
    return result


def main():
    m, cn, s = load()
    a = calc(m)
    b, legs = old(cn)
    save("early.csv", a)
    save("original.csv", b)
    save("legs.csv", legs)
    checks = quotes(m, s, a)
    save("endpoints.csv", checks)
    result = {}
    years = []
    draws = np.random.default_rng(258).integers(0, 15, size=(19999, 15))
    for k in "AC":
        pre = [x for x in a if x["rule"] == k]
        post = [x for x in b if x["rule"] == k]
        pure = [x for x in post if x["cn_open"] == 0]
        groups = {
            "pre": pre,
            "pre1": [x for x in pre if x["buy"] < "2008"],
            "pre2": [x for x in pre if x["buy"] >= "2008"],
            "post": post,
            "pure": pure,
            "mixed": [x for x in post if x["cn_open"] > 0],
            "before": [x for x in post if x["R"] < REFORM],
            "after": [x for x in post if x["R"] >= REFORM],
        }
        result[k] = {label: summary(group) for label, group in groups.items()}
        result[k]["ci"] = intervals(pre, draws)
        result[k]["matched"] = matched(pre, pure)
        for label, group in [("pre", pre), ("post", post)]:
            for y in sorted({x["buy"][:4] for x in group}):
                sub = [x for x in group if x["buy"][:4] == y]
                years.append(
                    {
                        "era": label,
                        "rule": k,
                        "year": y,
                        "n": len(sub),
                        "net": mean(x["net"] for x in sub),
                        "diff": mean(x["diff"] for x in sub),
                        "total_diff": sum(x["diff"] for x in sub),
                    }
                )
        if k == "A":
            for label in ["post", "before", "after", "mixed", "pure"]:
                group = groups[label]
                result[k][label].update(
                    open_days=sum(x["cn_open"] for x in group),
                    total_days=sum(x["days"] for x in group),
                    opened=mean(x["open_contribution"] for x in group),
                    closed=mean(x["closed_contribution"] for x in group),
                )
    result["quotes"] = dict(Counter(x["status"] for x in checks))
    save("annual.csv", years)
    (HERE / "results.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )
    print("days", len(m), len(legs), result["quotes"])
    for k in "AC":
        for label, x in result[k].items():
            print(
                k,
                label,
                *(
                    [x["n"], x["wins"]]
                    + [round(x[f] * 100, 4) for f in ("gross", "net", "diff", "drop3")]
                    + [round(x[f] * 100, 4) for f in ("opened", "closed") if f in x]
                    if "n" in x
                    else [x]
                ),
            )


if __name__ == "__main__":
    main()
