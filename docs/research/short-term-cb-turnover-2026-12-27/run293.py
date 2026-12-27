"""L-293. An inventory action triggered by the bond's own volume."""

import itertools
import sys
from collections import Counter
from decimal import Decimal
from pathlib import Path
from statistics import mean

import numpy as np

HERE = Path(__file__).resolve().parent
OLD = HERE.parent / "short-term-cb-exit-2026-12-27"
sys.path.insert(0, str(OLD))

import exit283 as e
from exit283 import DS, IX, m

MONTHS = [
    i
    for i, d in enumerate(DS)
    if "2018-02" <= d[:7] <= "2026-11" and DS[i - 1][:7] != d[:7]
]
assert len(MONTHS) == 106 and MONTHS[:69] == e.ROLL
RULES = "PDB"


def issuance():
    out = {}
    for row in m.read(m.SNAP)["cb_list"]:
        k = row["SECURITY_CODE"]
        if k.startswith("404") or not row["LISTING_DATE"]:
            continue
        assert row["PAR_VALUE"] == 100 and row["ACTUAL_ISSUE_SCALE"] > 0
        out[k] = round(Decimal(str(row["ACTUAL_ISSUE_SCALE"])) * 1000000)
    return out


def pools():
    # The original builder uses ROLL both for the last coupon and the investment months.
    previous = e.ROLL
    try:
        e.ROLL = MONTHS
        return e.pools()
    finally:
        e.ROLL = previous


def signal_map(base, q, shares, i, j):
    signals = {}
    for k in base:
        for s in range(i, j - 1):
            signal = DS[s]
            quote = q[k].get(signal)
            if quote and quote[2] >= shares[k]:
                signals[DS[s + 1], k] = ("volume", quote[1])
    return signals


def enrich(trades, base, q, sigs, sizes):
    active = set(base)
    for x in trades:
        d, k = x["day"], x["code"]
        assert k in active
        idx = IX[d]
        s = DS[idx - 1]
        row = q[k][s]
        x.update(
            signal=s,
            vol=row[2],
            issued=sizes[k],
            prior=q[k].get(DS[idx - 2], (0, None))[1],
        )
        if "sell" not in x:
            continue
        x["gap"] = x["sell"] / row[1] - 1
        x["decline"] = 1 - x["close"] / x["sell"]
        x["intraday"] = x["n"] * (x["sell"] * (1 - e.F) - x["close"] * (1 + e.F))
        # A concurrent sale is a signal and therefore cannot enter another order's peers.
        other = sorted(u for u in active if (d, u) not in sigs and d in q[u])
        x["peers"] = other
        if other:
            x["control"] = mean(1 - q[u][d][1] / q[u][d][0] for u in other)
            x["diff"] = x["pnl"] / (x["n"] * x["sell"]) - x["control"]
        if x["action"] != "rebuy":
            active.remove(k)


def calculate():
    candidates, coupons = pools()
    _, q, _, _ = e.market()
    sizes = issuance()
    prev = m.read(OLD / "books.json.gz")
    events = {k: [] for k in RULES}
    for g in RULES:
        for ix, (i, j) in enumerate(itertools.pairwise(MONTHS)):
            base, status = e.inventory(candidates[i], g, i, q)
            if ix < 68:
                old = prev[g][ix]
                assert old["status"] == status and old["base"] == {
                    k: list(v) for k, v in base.items()
                }
            sigs = signal_map(base, q, sizes, i, j)
            ops = {
                label: e.execute(base, i, j, "A", q, sigs, coupons, fee, lag)
                for label, fee, lag in [
                    ("trades", e.F, 0),
                    ("double", 2 * e.F, 0),
                    ("late", e.F, 1),
                ]
            }
            enrich(ops["trades"], base, q, sigs, sizes)
            events[g].append(
                dict(start=DS[i], end=DS[j], base=base, status=status, **ops)
            )
    m.write(HERE / "events.json.gz", events)
    return events


def total(rows):
    return sum(r["pnl"] for r in rows)


def daily(rows, key="day"):
    sums = Counter()
    for r in rows:
        sums[r[key]] += r["pnl"]
    return sums


def minus(rows, n, key="day"):
    return total(rows) - sum(sorted(daily(rows, key).values(), reverse=True)[:n])


def infer(series):
    n = len(series)
    mu = series.mean()
    v = series - mu
    se = np.linalg.norm(np.convolve(v, np.ones(4))) / 2 / n
    rng = np.random.default_rng(293)
    start = rng.integers(n, size=(19999, (n + 3) // 4, 1))
    idx = ((start + np.arange(4)) % n).reshape(19999, -1)[:, :n]
    boot = v[idx].mean(axis=1)
    return {
        "annual": mu * 12 / 1e6,
        "se": se,
        "t": mu / se if se else None,
        "p": (1 + int((boot >= mu).sum())) / 20000,
        "annualCI": list((mu - np.quantile(boot, [0.975, 0.025])) * 12 / 1e6),
    }


def split(rows):
    return {
        "n": len(rows),
        "days": len(daily(rows)),
        "value": total(rows),
        "drop5": minus(rows, 5),
    }


def group(rows):
    return {
        "n": len(rows),
        "pnl": total(rows),
        **{
            k: mean(r[k] for r in rows) if rows else None
            for k in ("gap", "decline", "share")
        },
    }


def summary(months, old):
    ts = [r for mo in months for r in mo["trades"]]
    sold = [r for r in ts if "sell" in r]
    new = [z for z in sold if z["day"] >= m.CHANGE]
    series = np.array([total(mo["trades"]) for mo in months], float)
    nav = np.r_[0, series.cumsum()]
    matched = [r["diff"] for r in sold if "diff" in r]
    modern = [r for r in sold if r["day"] >= "2023-10"]
    shared = lambda z: (z["day"], z["code"])
    early = {shared(z): z for z in sold if z["day"] < "2023-10"}
    original = {shared(z): z for row in old for z in row["trades"] if "sell" in z}
    both = set(early) & set(original)

    def bundle(tbl, keys):
        return split([tbl[k] for k in sorted(keys)])

    overlap = {
        "shared": bundle(early, both),
        "oldShared": bundle(original, both),
        "newOnly": bundle(early, set(early) - both),
        "oldOnly": bundle(original, set(original) - both),
    }
    stress = {
        "drop10": minus(sold, 10),
        "dropBond": minus(sold, 1, "code"),
        "double": sum(total(mo["double"]) for mo in months),
        "late": sum(total(mo["late"]) for mo in months),
        "newDrop5": minus(new, 5),
        "peer": mean(matched) if matched else 0.0,
        "sh": total(r for r in sold if r["code"].startswith("11")),
        "sz": total(r for r in sold if r["code"].startswith("12")),
        "oldRegime": total(sold) - total(new),
        "newRegime": total(new),
        "first68": total(sold) - total(modern),
        "recent": total(modern),
    }
    return dict(
        **infer(series),
        **split(sold),
        signals=len(ts),
        active=sum(bool(mo["trades"]) for mo in months),
        codes=len(daily(sold, "code")),
        statuses=dict(Counter(z["action"] for z in ts)),
        monthlyDrawdown=float((nav - np.maximum.accumulate(nav)).min()),
        stale=sum(
            x.get("stale", False)
            for mo in months
            for k in ["trades", "double", "late"]
            for x in mo[k]
        ),
        peerN=len(matched),
        stress=stress,
        overlap=overlap,
        new=split(new),
        recent=split(modern),
        all=group(sold),
        up=group([z for z in sold if z["prior"] and z["ref"] > z["prior"]]),
        rest=group([z for z in sold if z["prior"] and z["ref"] <= z["prior"]]),
        missingPrior=sum(z["prior"] is None for z in sold),
        blocked=group([z for z in sold if z["action"] != "rebuy"]),
        closePnl=sum(r["intraday"] for r in sold),
        maxShare=max((r["share"] for r in sold), default=None),
    )


def eligible(r):
    return bool(
        r["days"] >= 100
        and r["active"] >= 30
        and r["n"] >= 0.9 * r["signals"]
        and not r["stale"]
        and r["annual"] >= 0.005
        and r["t"] >= 3
        and r["holm"] <= 0.05
        and min(r["stress"].values()) > 0
        and r["new"]["days"] >= 30
    )


def run():
    events = calculate()
    old = m.read(OLD / "events.json.gz")
    out = {k: summary(v, old[k + "A"]) for k, v in events.items()}
    p = 0
    for j, r in enumerate(sorted(out.values(), key=lambda z: z["p"])):
        p = min(1, max(p, (3 - j) * r["p"]))
        r["holm"] = p
        r["observe"] = eligible(r)
    m.write(HERE / "results.json", out)
    for k, r in out.items():
        print(
            k,
            r["n"],
            r["days"],
            r["statuses"],
            round(r["value"]),
            r["annual"],
            r["t"],
            r["holm"],
            r["observe"],
        )


if __name__ == "__main__":
    run()
