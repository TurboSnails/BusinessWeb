"""L-327. Fixed contracts, prices and one-lot economics. Times label bar starts."""

import csv
import gzip
import json
from decimal import ROUND_HALF_UP
from decimal import Decimal as D

import numpy as np
import pandas as pd
from fetch327 import DAILY, P, select

CHANGE = "20230320"
RULES = ["T", "R", "TS", "RS"]


def fee(amt, bp):
    return (amt * bp / 10000).quantize(D(".01"), rounding=ROUND_HALF_UP)


def signal(px, prev):
    return (int(px > prev) - int(px < prev), abs(px - prev) * 100 >= prev)


def fill(k, day, ref, direction, entry, exit_, mode):
    a, b = entry[0], exit_[0]
    if mode == "bad":
        a, b = (entry[1], exit_[2]) if direction == 1 else (entry[2], exit_[1])
    elif mode == "avg":
        a, b = [x[5] / x[4] / k for x in (entry, exit_)]
    took = direction * (entry[0] - ref) < D(".095") * ref
    blocked = took and direction * (ref - exit_[0]) >= D(".095") * ref
    gross = (b - a) * k * direction if took else D(0)
    commission = (
        (fee(a * k, D(1)) + fee(b * k, D("4.22" if day < CHANGE else "3.07")))
        if took
        else D(0)
    )
    slip = D(".8") * k if took else D(0)

    def rate(y):
        return float(y * 10000 / (a * k))

    return {
        "entry": float(a),
        "exit": float(b),
        "fill": took,
        "blocked": blocked,
        "gross": rate(gross),
        "commission": float(commission),
        "feeOnly": rate(gross - commission),
        "net": rate(gross - commission - slip),
        "double": rate(gross - 2 * (commission + slip)),
        "pnl": float(gross - commission - slip),
    }


def panels():
    selection = select()
    with gzip.open(DAILY, "rt") as f:
        days = {r["code"] + "-" + r["day"]: r for r in csv.DictReader(f)}
    data = json.loads(gzip.decompress((P / "bars.json.gz").read_bytes()))
    times = [
        f"{t // 60:02d}:{t % 60:02d}" for i in (570, 780) for t in range(i, i + 120, 5)
    ]
    info, orders = [], []
    for key, q in selection.items():
        code, d = key.split("-")
        k = 200 if code.startswith("IC") else 300
        prev = days[code + "-" + q["prev"]]
        today = days[key]
        assert q["eligible"] and key in data and [r[0] for r in data[key]] == times
        bars = {r[0]: list(map(D, r[1:])) for r in data[key]}
        b = [v for v in bars.values() if v[4] > 0]
        assert all(
            bars[t][4] > 0
            for t in ["09:55", "14:00", "14:20", "14:30", "14:35", "14:50", "14:55"]
        )
        for o, h, l, c, v, money in b:
            assert (
                0 < l <= min(o, c) <= max(o, c) <= h and l * k * v <= money <= h * k * v
            )
        daily = [
            b[0][0],
            max(x[1] for x in b),
            min(x[2] for x in b),
            b[-1][3],
            sum(x[4] for x in b),
            sum(x[5] for x in b),
        ]
        match = [
            v == D(today[f]) * (10000 if f == "turnover" else 1)
            for v, f in zip(
                daily,
                ["open", "high", "low", "close", "volume", "turnover"],
                strict=True,
            )
        ]
        px, pc, ref = bars["09:55"][3], D(prev["close"]), D(prev["settle"])
        sign, strong = signal(px, pc)
        meta = {
            "code": code,
            "day": d,
            "prev": q["prev"],
            "prev_close": float(pc),
            "settle": float(ref),
            "first": float(px),
            "sign": sign,
            "strong": strong,
            "strict": all(match),
        }
        info.append(
            {
                **meta,
                **dict(
                    zip(
                        ["openOK", "highOK", "lowOK", "closeOK", "volumeOK", "moneyOK"],
                        match,
                        strict=True,
                    )
                ),
                "zero": 48 - len(b),
            }
        )
        if not sign:
            continue
        for rule in RULES:
            if rule.endswith("S") and not strong:
                continue
            direction = sign if rule.startswith("T") else -sign
            ent, end = bars["14:30"], bars["14:50"]
            result = fill(k, d, ref, direction, ent, end, "standard")
            late = fill(k, d, ref, direction, bars["14:35"], bars["14:55"], "standard")
            orders.append(
                {
                    **meta,
                    "key": code[:2] + "_" + rule,
                    "direction": direction,
                    "exposure": direction * int(result["fill"]),
                    **result,
                    "late": late["net"],
                    "lateBlocked": late["blocked"],
                    "worst": fill(k, d, ref, direction, ent, end, "bad")["net"],
                    "avg": fill(k, d, ref, direction, ent, end, "avg")["net"],
                    "market": float((end[0] / ent[0] - 1) * 10000),
                    "earlier": float(
                        direction * (bars["14:20"][0] / bars["14:00"][0] - 1) * 10000
                    ),
                    "volIn": int(ent[4]),
                    "volOut": int(end[4]),
                }
            )
    return pd.DataFrame(info), pd.DataFrame(orders)


def infer(x, mu, weights, starts):
    n = len(x)
    u = x / weights.mean()
    lrv = u @ u + 2 * sum((1 - i / 21) * (u[:-i] @ u[i:]) for i in range(1, 21))

    def sums(y):
        acc = np.r_[0, np.cumsum(np.r_[y, y[:21]])]
        return (
            acc[starts + np.minimum(21, n - np.arange(starts.shape[1]) * 21)]
            - acc[starts]
        ).sum(1)

    den = sums(weights)
    valid = den > 0
    sims = sums(x)[valid] / den[valid]
    return {
        "mean": mu,
        "t": mu * n / np.sqrt(max(lrv, 1e-20)),
        "p": float((1 + (sims >= mu).sum()) / (1 + len(sims))),
    }


def evaluate(g, cal, starts):
    d = g.set_index("day")
    idx = cal.get_indexer(d.index)
    assert d.index.is_unique and (idx >= 0).all()
    w = np.zeros(len(cal))
    w[idx] = 1
    a, b = d.exposure.mean(), d.market.mean()
    centered = d.net - d.net.mean()
    y = {
        "net": (centered, d.net.mean()),
        "direction": (
            centered - a * (d.market - b) - b * (d.exposure - a),
            d.net.mean() - a * b,
        ),
        "earlier": (
            centered - (d.earlier - d.earlier.mean()),
            d.net.mean() - d.earlier.mean(),
        ),
    }
    tests = {}
    for label, (v, m) in y.items():
        z = np.zeros(len(cal))
        z[idx] = v
        assert abs(z.sum()) < 1e-7
        tests[label] = infer(z, m, w, starts)
    conditions = {
        "pre": d.index < CHANGE,
        "post": d.index >= CHANGE,
        "long": d.direction > 0,
        "short": d.direction < 0,
        "strict": d.strict,
    }
    split = {
        k: {"n": int(mask.sum()), "mean": d[mask].net.mean()}
        for k, mask in conditions.items()
    }
    nav = 3e6 + d.pnl.cumsum()
    peak = nav.cummax().clip(lower=3e6)
    return {
        "n": len(d),
        "fills": int(d["fill"].sum()),
        "blocked": int(d.blocked.sum()),
        "lateBlocked": int(d.lateBlocked.sum()),
        "test": tests,
        "p": max(v["p"] for v in tests.values()),
        "split": split,
        "trim": d.drop(d.net.nlargest(10).index).net.mean(),
        "means": d[["gross", "feeOnly", "net", "double", "late", "worst", "avg"]]
        .mean()
        .to_dict(),
        "annual": d.groupby(d.index.str[:4]).net.agg(["size", "mean"]).to_dict("index"),
        "end": nav.iloc[-1],
        "min": nav.min(),
        "dd": (nav / peak - 1).min(),
        "win": (d.net > 0).mean(),
    }


def main():
    panel, orders = panels()
    cal = pd.Index(sorted(panel.day.unique()))
    n = len(cal)
    assert len(panel) == n * 2
    starts = np.random.default_rng(327).integers(0, n, (9999, (n + 20) // 21))
    tests = {k: evaluate(g, cal, starts) for k, g in orders.groupby("key", sort=False)}
    high = 0
    for i, r in enumerate(sorted(tests.values(), key=lambda z: z["p"])):
        high = max(high, min(1, r["p"] * (len(tests) - i)))
        r["holm"] = high
        r["watch"] = bool(
            high <= 0.05
            and r["n"] >= 200
            and r["blocked"] == 0
            and r["min"] > 0
            and all(v["t"] >= 3 and v["mean"] >= 1 for v in r["test"].values())
            and all(
                r["split"][p]["n"] >= 50 and r["split"][p]["mean"] > 0
                for p in ("pre", "post")
            )
            and min(r["trim"], r["means"]["double"], r["means"]["late"]) > 0
        )
    for k, d in [("orders", orders), ("panel", panel)]:
        d.to_csv(
            P / (k + ".csv.gz"), index=False, compression={"method": "gzip", "mtime": 0}
        )
    info = (
        panel.groupby(panel.code.str[:2])[
            [
                "openOK",
                "highOK",
                "lowOK",
                "closeOK",
                "volumeOK",
                "moneyOK",
                "strict",
                "zero",
            ]
        ]
        .sum()
        .to_dict("index")
    )
    (P / "results.json").write_text(
        json.dumps(
            {"n": n, "stats": info, "tests": tests},
            indent=2,
            allow_nan=False,
            default=float,
        )
        + "\n"
    )
    print(info)
    for k, r in tests.items():
        print(
            k,
            r["n"],
            r["blocked"],
            *(round(v, 3) for v in r["means"].values()),
            r["holm"],
            r["watch"],
        )


if __name__ == "__main__":
    main()
