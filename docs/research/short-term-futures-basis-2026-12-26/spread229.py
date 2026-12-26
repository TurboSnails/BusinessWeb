"""Frozen L-229. Futures carry signals, unlevered ETF execution only."""

import csv
import gzip
import json
import sys
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
PRIOR = HERE.parent / "short-term-csi-calendar-2026-12-26"
sys.path.insert(0, str(PRIOR))
# isort: split
import itertools

import windows222 as w

START = "2017-01-01"
LAST = "2026-11-13"
CODES = {"IF": "510300", "IC": "510500"}
FEATURES = ["r1", "r20", "vol"]


def save(name, obj):
    blob = (
        json.dumps(obj, ensure_ascii=False, allow_nan=False, indent=2, default=float)
        + "\n"
    ).encode()
    (HERE / name).write_bytes(
        gzip.compress(blob, mtime=0) if name.endswith(".gz") else blob
    )


def panel(fut, days, bars, expiries):
    book = {}
    for t in fut.sort_values(["day", "code"]).itertuples(index=False):
        d = t.day
        book.setdefault(d, []).append(t)
    assert all(len(v) == len({x.code for x in v}) == 4 for v in book.values())
    assert all(d in book for d in days if "2015-05" <= d <= w.STOP)
    assert all(
        b.op and b.cl and b.ref
        for d, b in zip(days, bars, strict=True)
        if d >= "2015-05"
    )
    daily = pd.Series(
        [1.0]
        + [
            ((b.cl + b.cash) * b.split / a.cl if a.cl and b.cl else np.nan)
            for a, b in itertools.pairwise(bars)
        ]
    )
    trailing = daily.rolling(20).apply(np.prod, raw=True) - 1
    vol = daily.rolling(20).std()
    rows = []
    for i, d in enumerate(days):
        if not "2015-05" <= d <= LAST:
            continue
        near, far = book[d][:2]
        prev = book[days[i - 1]][:2]
        expiry = expiries[near.code[2:]]
        assert d <= expiry and expiry in days
        if d == expiry or [t.code for t in prev] != [near.code, far.code]:
            continue
        if min(min(t.volume, t.close, t.settle) for t in [near, far, *prev]) <= 0:
            continue
        assert all(
            a.settle == b.pre_settle for a, b in zip(prev, (near, far), strict=True)
        ), d
        rows.append(
            {
                "i": i,
                "date": d,
                "front": near.code,
                "second": far.code,
                "dte": (date.fromisoformat(expiry) - date.fromisoformat(d)).days,
                "delta": 1e4 * (far.close / near.close - prev[1].close / prev[0].close),
                "settle": 1e4
                * (far.settle / near.settle - prev[1].settle / prev[0].settle),
                "oi": near.oi + far.oi - prev[0].oi - prev[1].oi,
                "r1": daily[i] - 1,
                "r20": trailing[i],
                "vol": vol[i],
            }
        )
    df = classify(pd.DataFrame(rows).set_index("i"))
    sample = df.loc[df.date >= START].copy()
    assert sample.lo.notna().all()
    # Outcomes enter diagnostics only after signal generation and never feed matching.
    reversal = []
    for i, t in sample.iterrows():
        a, b = book[t.date][:2]
        c, e = book[days[i + 1]][:2]
        assert (a.code, b.code) == (c.code, e.code)
        reversal.append(1e4 * (e.close / c.close - b.close / a.close))
    sample["next_delta"] = reversal
    return sample


def classify(df):
    history = df.delta.shift(1).rolling(252)
    df = df.assign(lo=history.quantile(0.10), hi=history.quantile(0.90))
    df["signal"] = np.select(
        [(df.delta < df.lo) & (df.delta < 0), (df.delta > df.hi) & (df.delta > 0)],
        [-1, 1],
        default=0,
    )
    return df


def match(df, i):
    pool = df[(df.signal == 0) & (abs(df.index - i) >= 7)]
    close = pool.loc[abs(pool.index - i) <= 252]
    ranks = df.loc[[i, *close.index], FEATURES].rank(pct=True)
    dist = (ranks.iloc[1:] - ranks.iloc[0]).abs().sum(axis=1)
    a = sorted(close.index, key=lambda j: (dist[j], abs(i - j), j))[:10]
    d = df.at[i, "date"]
    month = pool[(pool.date.str[5:7] == d[5:7]) & (pool.date.str[:4] != d[:4])]
    b = sorted(
        month.index,
        key=lambda j: (abs(df.at[j, "dte"] - df.at[i, "dte"]), abs(i - j), j),
    )[:10]
    return {"A": a, "B": b}


def influence(idx, values, x, reference, n):
    # The two arms need their own centers. Reuse is netted before inference.
    y = values[idx]
    ref = reference[x]
    score = np.zeros(n)
    np.add.at(score, idx, (y - y.mean()) / len(y))
    np.add.at(score, x.ravel(), -(ref - ref.mean()).ravel() / ref.size)
    assert abs(score.sum()) < 1e-12
    return score


def infer(score, effect, starts):
    n = len(score)
    v = score @ score + 2 * sum(
        (1 - l / 21) * (score[l:] @ score[:-l]) for l in range(1, 21)
    )
    s = np.r_[0, np.cumsum(np.r_[score, score[:20]])]
    sums = s[starts + 21] - s[starts]
    width = n - 21 * (starts.shape[1] - 1)
    sums[:, -1] = s[starts[:, -1] + width] - s[starts[:, -1]]
    return {
        "t": effect / np.sqrt(v),
        "p": (1 + np.sum(sums.sum(axis=1) >= effect)) / (len(starts) + 1),
    }


def holm(rules):
    p = 0.0
    for left, row in zip(
        range(len(rules), 0, -1),
        sorted(rules.values(), key=lambda t: t["p"]),
        strict=True,
    ):
        p = max(p, min(1.0, left * row["p"]))
        row["holm"] = p


def evaluate(df, sign, days, bars, orders, starts, stop):
    all_idx = list(df.index[df.signal == sign])
    pairs = {i: match(df, i) for i in all_idx}
    idx = [i for i, m in pairs.items() if min(map(len, m.values())) == 10]
    account = w.portfolio(days, bars, [orders[0][i] for i in all_idx])
    values = {}
    for lag, keys in enumerate(
        [
            ["gross", "net", "gap", "double", "day", "night", "later", "fee"],
            ["gross", "net"],
        ]
    ):
        for k in keys:
            values[k + str(lag)] = np.array(
                [t[k] if t else np.nan for t in orders[lag]], float
            )
    y = values["net0"]
    a = df.loc[idx]
    result = {
        "signals": len(all_idx),
        "n": len(idx),
        "unmatched": [days[i] for i in all_idx if i not in idx],
        "filled": sum(orders[0][i]["filled"] for i in idx),
        "account": account["summary"],
        "win": np.mean(y[idx] > 0),
        "settle_agrees": np.mean(a.settle * sign > 0),
        "oi_up": np.mean(a.oi > 0),
        "delta": a.delta.mean(),
        "next_delta": a.next_delta.mean(),
        "reverts": np.mean(a.next_delta * sign < 0),
    }
    result.update(
        {
            k: np.nanmean(values[k + "0"][idx])
            for k in ["net", "gross", "gap", "day", "night", "later", "fee"]
        }
    )
    result["by_oi"] = {}
    for label, sub in [("increase", a.oi > 0), ("other", a.oi <= 0)]:
        js = a.index[sub]
        result["by_oi"][label] = {"n": len(js), "net": y[js].mean()}
    ranked = sorted(idx, key=lambda j: (-y[j], j))
    masks = {
        "base": idx,
        "early": [i for i in idx if days[i] < "2022"],
        "late": [i for i in idx if days[i] >= "2022"],
        "trim": ranked[10:],
        "double": idx,
        "delay": idx,
    }
    for year in sorted({d[:4] for d in a.date}):
        masks[year] = [i for i in idx if days[i][:4] == year]
    cases = {}
    for name, subset in masks.items():
        lag = str(int(name == "delay"))
        target = values["double0" if name == "double" else "net" + lag][subset]
        row = {"n": len(subset), "net": target.mean()}
        for k in ("A", "B"):
            controls = np.array([pairs[j][k] for j in subset])
            ref = values["gross" + lag][controls].mean()
            row[k] = target.mean() - ref
            if name == "base":
                score = influence(idx, y, controls, values["gross0"], stop)
                result[k] = row[k]
                result[k + "_stats"] = {
                    **infer(score, row[k], starts),
                    "reference": ref,
                    "equal_fee_diff": target.mean() - values["net0"][controls].mean(),
                    "unique": len(np.unique(controls)),
                    "max_reuse": int(np.bincount(controls.ravel()).max()),
                }
        cases[name] = row
    result["scenarios"] = cases
    result["p"] = max(result[k + "_stats"]["p"] for k in ("A", "B"))
    return result, {"pairs": pairs, "account": account}


def main():
    dd, bb, _ = w.inputs()
    # Fund manager's 2022-08-29 split result, effective after the Aug 26 close.
    split_bar = bb["510500"][dd.index("2022-08-29")]
    assert split_bar.split in (1.1454, 1.14539) and not split_bar.cash
    split_bar.ref *= split_bar.split / 1.14539
    split_bar.split = 1.14539
    offset = next(i for i, d in enumerate(dd) if d >= START)
    days = dd[offset:]
    stop = days.index(LAST) + 1
    starts = np.random.default_rng(229).integers(stop, size=(9999, (stop + 20) // 21))
    futures = pd.read_csv(HERE / "contracts.csv.gz", dtype={"day": str})
    futures["day"] = pd.to_datetime(futures.day, format="%Y%m%d").dt.strftime(
        "%Y-%m-%d"
    )
    with (w.EXP / "cffex.csv").open() as stream:
        calendar = {r["yymm"]: r["expiry"] for r in csv.DictReader(stream)}
    tests = {}
    audit = {"days": days, "products": {}, "events": {}}
    for product, k in CODES.items():
        df = panel(futures[futures.code.str.startswith(product)], dd, bb[k], calendar)
        df.index = df.index - offset
        bars = bb[k][offset:]
        orders = [
            [w.trade(bars, i + 1 + lag) if i in df.index else None for i in range(stop)]
            for lag in (0, 1)
        ]
        audit["products"][product] = {
            "panel": df.reset_index().to_dict("records"),
            "orders": orders,
        }
        for side, sign in [("weak", -1), ("strong", 1)]:
            rule = product + "_" + side
            tests[rule], audit["events"][rule] = evaluate(
                df, sign, days, bars, orders, starts, stop
            )
    holm(tests)
    for key, r in tests.items():
        r["watch"] = bool(
            r["n"] >= max(100, 0.9 * r["signals"])
            and r["net"] > 0
            and r["holm"] <= 0.05
            and r["account"]["nav"] > 1e6
            and not r["account"]["open"]
            and all(
                r[k] >= 0.0025
                and r[k + "_stats"]["t"] >= 3
                and all(
                    r["scenarios"][case][k] > 0
                    for case in ["early", "late", "trim", "double", "delay"]
                )
                for k in ("A", "B")
            )
        )
        print(
            key,
            r["n"],
            *(round(r[k] * 100, 4) for k in ["net", "A", "B"]),
            r["holm"],
            r["watch"],
        )
    save("results.json", {"tests": tests})
    save("audit.json.gz", audit)


if __name__ == "__main__":
    main()
