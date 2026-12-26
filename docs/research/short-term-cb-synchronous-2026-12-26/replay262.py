"""Synchronize fixed L-255 fractional counterfactuals. No trade selection."""

import json
from collections import defaultdict

import numpy as np

from fetch262 import BOOKS, ETF, HERE, ORIG, load, read, save

UNIT = 1_000_000
BARS = read(HERE / "bars.json.gz")
PEERS = json.loads((HERE / "peers.json").read_text())
QC = {(r["scale"], r["code"], r["day"]): r for r in load(HERE / "checks.csv")}
EX = defaultdict(set)
for item in load(HERE / "coupons.csv"):
    EX[item["code"]].add(item["ex"])


def row(scale, k, p):
    z = BARS[scale + "-" + k]["days"][p["date"]]
    [r] = [x for x in z if x[0] == p["time"]]
    _, o, h, l, c, v = r
    assert v > 0 and 0 < l <= min(o, c) <= max(o, c) <= h
    q = QC[scale, k, p["date"]]
    factor = 10 if k.startswith("11") else 1
    last = float(q["daily_close"]) if p["time"] == "15:00" else c
    return {
        "mid": (o + h + l + c) / 4,
        "op": float(q["daily_open"]),
        "low": l,
        "high": h,
        "volume": v * factor,
        "fix": (o + h + l + last) / 4,
        "flag": q["status"] != "ok",
        "use": q["status"] != "ok" and p["time"] == "15:00",
    }


def dividend(k, r):
    return any(r["entry"] < d <= r["end"] for d in EX[k])


def counterfactual(scale, k, r, budget, volume):
    parts = {a: [row(scale, k, p) for p in r[a]] for a in ("buys", "sales")}

    def simulate(buy, sell):
        qty = sum(
            p["qty"] * p["price"] * 1003 / UNIT / budget / b[buy]
            for p, b in zip(r["buys"], parts["buys"], strict=True)
        )
        price = (
            sum(
                p["qty"] * b[sell]
                for p, b in zip(r["sales"], parts["sales"], strict=True)
            )
            / r["qty"]
        )
        return qty, qty * price - r["cost"] / UNIT / budget

    qty, net = simulate("mid", "mid")
    for a in ("buys", "sales"):
        for p, b in zip(r[a], parts[a], strict=True):
            # Combine both sides at a timestamp without netting across matched orders.
            units = (
                p["qty"] * p["price"] * 1003 / UNIT / budget / b["mid"]
                if a == "buys"
                else p["qty"] / r["qty"] * qty
            )
            key = (k, p["date"], p["time"])
            u = volume.setdefault(
                key, {"volume": b["volume"], "buy": 0.0, "sell": 0.0, "legs": 0}
            )
            assert u["volume"] == b["volume"]
            u["legs"] += 1
            u["buy" if a == "buys" else "sell"] += units
    return {
        "mid": net,
        "op": simulate("op", "op")[1],
        "fix": simulate("fix", "fix")[1],
        "worst": simulate("high", "low")[1],
        "best": simulate("low", "high")[1],
        "flag": any(b["flag"] for g in parts.values() for b in g),
        "use": any(b["use"] for g in parts.values() for b in g),
    }


def detail(name, book, r, v):
    scale = name.split("_")[1]
    nm = r["leg"] == "M"
    assert (
        sum(p["qty"] for p in r["buys"])
        == sum(p["qty"] for p in r["sales"])
        == r["qty"]
    )
    assert sum(p["qty"] * p["price"] * 1003 for p in r["buys"]) == r["cost"]
    assert sum(p["qty"] * p["price"] * 997 for p in r["sales"]) == r["cost"] + r["pnl"]
    etf = counterfactual(scale, ETF, r, 1, v)
    names = PEERS[r["code"]] if nm else []
    old = [counterfactual(scale, k, r, 3, v) for k in names]
    actual_bad = any(x["qc"] != "ok" for x in r["buys"] + r["sales"])
    fields = {
        "scenario": name,
        "book": book,
        "uid": r["uid"],
        "leg": r["leg"],
        "code": r["code"],
        "entry": r["entry"],
        "end": r["end"],
        "qty": r["qty"],
        "cost": r["cost"] / UNIT,
        "pnl": r["pnl"] / UNIT,
        "turnover": sum(
            p["qty"] * p["price"] / 1000 for a in ("buys", "sales") for p in r[a]
        ),
        "peers": " ".join(names),
        "coupon": dividend(r["code"], r),
        "peer_coupon": any(dividend(k, r) for k in names),
        "actual_bad": actual_bad,
        "etf_bad": etf["flag"],
        "time_bad": etf["use"],
        "old_bad": any(x["flag"] for x in old),
    }
    for tag in ["mid", "op", "fix", "worst", "best"]:
        fields["etf_" + tag] = etf[tag]
        fields["mixed_" + tag] = sum(x[tag] for x in old) if nm else etf[tag]
    return fields


def paths(a):
    b = np.array(a)
    n = len(b)
    rng = np.random.default_rng(262)
    start = rng.integers(0, n, size=(19999, (n + 2) // 3, 1))
    indices = ((start + np.arange(3)) % n).reshape(19999, -1)[:, :n]
    l, h = np.quantile(b[indices].mean(axis=1), [0.025, 0.975])
    return {
        "total": float(sum(b)),
        "avg": float(b.mean()),
        "lo": float(l),
        "hi": float(h),
        "trim3": float(sum(sorted(b)[:-3])),
        "positive": int(sum(b > 1e-6)),
        "negative": int(sum(b < -1e-6)),
    }


def months(name):
    year, mo = map(int, name[:7].split("-"))
    return [
        f"{i // 12}-{i % 12 + 1:02}" for i in range(12 * year + mo - 1, 2026 * 12 + 11)
    ]


def summarize(name, rows):
    month = {m: defaultdict(float) for m in months(name)}
    # For extremes, cancel identical original orders first. Then value remaining
    # order differences in opposite adverse directions in the two accounts.
    keys = defaultdict(list)
    for r in rows:
        keys[r["uid"]].append(r)
    same = {
        uid
        for uid, z in keys.items()
        if len(z) == 2 and all(z[0][k] == z[1][k] for k in z[0] if k != "book")
    }
    cols = [
        "raw",
        "eto",
        "etf",
        "mix",
        "other",
        "m_raw",
        "m_etf",
        "m_mix",
        "clean",
        "strict",
        "fix",
        "nocoupon",
        "low",
        "high",
        "turnover",
    ]
    for r in rows:
        if r["uid"] in same:
            continue
        v = month[r["entry"][:7]]
        s = 1 if r["book"] == "NMR" else -1
        pnl = s * r["pnl"]
        mix = pnl - s * r["mixed_mid"]
        etf = pnl - s * r["etf_mid"]
        v["raw"] += pnl
        v["etf"] += etf
        v["eto"] += pnl - s * r["etf_op"]
        v["mix"] += mix
        if r["leg"] == "M":
            v["m_raw"] += pnl
            v["m_etf"] += etf
            v["m_mix"] += mix
        else:
            v["other"] += mix
        v["turnover"] += s * r["turnover"]
        if not (r["actual_bad"] or r["old_bad"] or (r["leg"] != "M" and r["time_bad"])):
            v["clean"] += mix
            if r["leg"] == "M" or not r["etf_bad"]:
                v["strict"] += mix
        v["fix"] += pnl - s * r["mixed_fix"]
        if not (r["coupon"] or r["peer_coupon"]):
            v["nocoupon"] += mix
        v["low"] += pnl - s * r["mixed_best" if s > 0 else "mixed_worst"]
        v["high"] += pnl - s * r["mixed_worst" if s > 0 else "mixed_best"]
    calendar = [
        dict(scenario=name, month=m, **{col: v[col] for col in cols})
        for m, v in month.items()
    ]
    for t in calendar:
        assert (
            abs(t["mix"] - t["m_mix"] - t["other"]) < 1e-6
            and t["low"] <= t["mix"] + 1e-6 <= t["high"] + 2e-6
        )
    out = {col: paths([r[col] for r in calendar]) for col in cols}
    out["bp"] = {
        tag: out[tag]["total"] / out["turnover"]["total"] * 10000
        if out["turnover"]["total"] > 0
        else None
        for tag in ["raw", "etf", "mix"]
    }
    out["identical"] = len(same)
    out["books"] = {}
    for book in BOOKS:
        z = [r for r in rows if r["book"] == book]
        out["books"][book] = dict(
            n=len(z),
            m=sum(r["leg"] == "M" for r in z),
            **{
                k: sum(r[k] for r in z)
                for k in [
                    "cost",
                    "pnl",
                    "etf_mid",
                    "etf_op",
                    "mixed_mid",
                    "actual_bad",
                    "etf_bad",
                    "time_bad",
                    "old_bad",
                    "coupon",
                    "peer_coupon",
                ]
            },
        )
    return out, calendar


def main():
    result = {}
    dates = []
    trades = []
    demand = []
    for name, bb in read(ORIG / "books.json.gz").items():
        orders = []
        for book in BOOKS:
            volume = {}
            b = bb[book]
            filled = [r for r in b["orders"] if r["status"] == "fill"]
            assert sum(r["pnl"] for r in filled) == b["nav"][-1][-1] - 1000000 * UNIT
            orders.extend(detail(name, book, r, volume) for r in filled)
            for (k, d, t), v in volume.items():
                demand.append(
                    dict(
                        scenario=name,
                        book=book,
                        code=k,
                        day=d,
                        time=t,
                        **v,
                        participation=(v["buy"] + v["sell"]) / v["volume"],
                    )
                )
        result[name], month = summarize(name, orders)
        dates.extend(month)
        trades.extend(orders)
        s = result[name]
        print(
            name,
            *[
                round(s[k]["total"])
                for k in (
                    "raw",
                    "eto",
                    "etf",
                    "m_mix",
                    "other",
                    "mix",
                    "clean",
                    "low",
                    "high",
                )
            ],
            round(s["mix"]["trim3"]),
            round(s["mix"]["lo"]),
            round(s["mix"]["hi"]),
        )
    save("monthly.csv", dates)
    save("trades.csv", trades)
    save("demand.csv", demand)
    (HERE / "results.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main()
