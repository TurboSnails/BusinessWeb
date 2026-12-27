"""Independent ledger replay, exact tests and second-synchronized fill diagnostic."""

import json
from itertools import product

import numpy as np
import pandas as pd

from fetch304 import HERE


def exact(values):
    z = np.array(values)
    count = sum(
        np.dot(s, z) >= z.sum() - 1e-12 for s in product((-1, 1), repeat=len(z))
    )
    return {
        "n": len(z),
        "exact": count / 2 ** len(z),
        "mean": float(z.mean()),
        "bound": float((z - z.mean()).max()),
    }


def reconcile(ticks, bars):
    data = ticks.copy()
    data["minute"] = data.sec // 60
    cols = ["coin", "expiry", "days", "leg", "minute"]
    by = ["volume", "amount"]
    x = (
        data.groupby(cols)[by]
        .sum()
        .join(data[~data.maker].groupby(cols)[by].sum(), rsuffix="Buy")
        .fillna(0)
    )
    q = bars.reset_index().rename(columns={"kind": "leg"})
    sample = q.merge(data[cols[:-1]].drop_duplicates(), on=cols[:-1])
    sample = sample[
        (sample.minute >= 360) & (sample.minute < np.where(sample.days == 0, 460, 420))
    ]
    sample = sample.set_index(cols)[["volume", "amount", "buyVolume", "buyAmount"]]
    diff = np.abs(x.reindex(sample.index, fill_value=0).to_numpy() - sample.to_numpy())
    return {
        "rows": len(diff),
        "volError": float(diff[:, ::2].max()),
        "amtError": float(diff[:, 1::2].max()),
        "mismatch": int(
            (
                (diff[:, ::2] > 0.0000001).any(axis=1)
                | (diff[:, 1::2] > 0.001).any(axis=1)
            ).sum()
        ),
    }


def trade(q, enter, size, step):
    def leg(kind, maker):
        a = q[(q.leg == kind) & (q.maker == maker)].set_index("sec")
        return pd.DataFrame({kind: a.amount / a.volume, kind + "Qty": a.volume})

    z = leg("spot", not enter).join(leg("delivery", enter), how="inner").sort_index()
    z["capacity"] = np.floor(
        z[["spotQty", "deliveryQty"]].min(axis=1) * 0.01 / step + 1e-10
    )
    held = z.capacity.cumsum().clip(upper=round(size / step))
    z["qty"] = (held - held.shift(fill_value=0)) * step
    z["entry"] = enter
    return z[z.qty > 0].reset_index()[["sec", "spot", "delivery", "qty", "entry"]]


def measure(o, bars, ticks):
    coin = o.rule[:3]
    h = int(o.rule[3:-5])
    step = 0.001 if coin == "BTC" else 0.01
    z = ticks[(ticks.coin == coin) & (ticks.expiry == o.expiry)]
    a = trade(z[z.days == h], True, o.target, step)
    b = trade(z[z.days == 0], False, a.qty.sum(), step)
    q = pd.concat([a, b], ignore_index=True)
    q["forced"] = False
    rem = round(a.qty.sum() - b.qty.sum(), 7)
    if rem > 0:
        r = bars.loc[(coin, o.expiry, 0)]
        r = r[r.minute.between(460, 469)].groupby("kind")[["amount", "volume"]].sum()
        assert (r.volume > 0).all()
        p = r.amount / r.volume
        q.loc[len(q)] = [469 * 60, p.spot, p.delivery, rem, False, True]
    q["pnl"] = q.qty * (
        (q.delivery - q.spot) * np.where(q.entry, 1, -1)
        - 0.00115 * q.spot
        - 0.00065 * q.delivery
    )
    q["rule"], q["expiry"] = o.rule, o.expiry
    return q, {
        "rule": o.rule,
        "expiry": o.expiry,
        "target": o.target,
        "minuteQty": o.quantity,
        "secondQty": float(a.qty.sum()),
        "exitQty": float(b.qty.sum()),
        "forced": float(rem),
        "minutePnl": o.pnl,
        "secondPnl": float(q.pnl.sum()),
    }


def replay(bars, periods, orders, results):
    events = {}
    discrepancies = []
    for (rule, mode), rows in periods.groupby(["rule", "mode"]):
        bal = 10000.0
        coin = rule[:3]
        h = int(rule[3:].split("_")[0])
        units = 1000 if coin == "BTC" else 100
        for r in rows.sort_values("expiry").itertuples():
            assert abs(bal - r.balance) < 1e-7
            x = bars.loc[(coin, r.expiry, h)]
            sig = (
                x[x.minute.between(330, 354)]
                .groupby("kind")[["volume", "amount"]]
                .sum()
            )
            ref = sig.amount / sig.volume
            basis = ref.delivery / ref.spot - 1
            assert abs(basis - r.premium) < 1e-10
            if not rule.endswith("all"):
                assert (basis > 0.0036) == rule.endswith("high")
            assert np.floor(bal * 0.35 * units / ref.spot) == round(r.target * units)
            part = orders[
                (orders.rule == rule)
                & (orders.expiry == r.expiry)
                & (orders["mode"] == mode)
            ]
            costs = gross = 0.0
            amounts = []
            for entry, days, target in [(True, h, r.target), (False, 0, r.quantity)]:
                block = bars.loc[(coin, r.expiry, days)]
                start = 375 if mode == "late" else 360
                stop = start + 60 if entry else 460
                idx = range(start, stop)
                leg = []
                for kind, buy in [("spot", entry), ("delivery", not entry)]:
                    z = block[block.kind == kind].set_index("minute").loc[idx]
                    v = z.buyVolume if buy else z.volume - z.buyVolume
                    price = (z.buyAmount if buy else z.amount - z.buyAmount) / v
                    leg.append((v, price))
                lots = np.floor(np.minimum(leg[0][0], leg[1][0]) * units / 100 + 1e-10)
                done = lots.cumsum().clip(upper=round(target * units))
                qty = (done - done.shift(fill_value=0)) / units
                trades = part[(part.entry == entry) & ~part.forced].set_index("minute")
                assert np.allclose(qty, trades.qty.reindex(idx, fill_value=0))
                for label, (_, price) in zip(["spot", "future"], leg, strict=True):
                    assert np.allclose(
                        trades[label], price.loc[trades.index], rtol=1e-10
                    )
                if entry:
                    assert abs(qty.sum() - r.quantity) < 1e-9
                else:
                    assert abs(target - qty.sum() - r.forced) < 1e-9
                    if r.forced:
                        final = (
                            block[block.minute.between(460, 469)]
                            .groupby("kind")[["amount", "volume"]]
                            .sum()
                        )
                        z = part[part.forced].iloc[0]
                        assert np.allclose(
                            [z.future, z.spot], (final.amount / final.volume).values
                        )
                z = part[part.entry == entry]
                assert abs(z.qty.sum() - r.quantity) < 1e-9
                sp, ft = z.qty @ z.spot, z.qty @ z.future
                amounts.append((ft - sp) / sp if sp else None)
                gross += (ft - sp) * (1 if entry else -1)
                costs += (sp * 11.5 + ft * 6.5) / 1e4 * (2 if mode == "double" else 1)
            interest = (
                bal * np.expm1(np.log(1.04) * h / 365)
                if mode == "cash" and r.quantity
                else 0.0
            )
            net = gross - costs - interest
            discrepancies.append(abs(r.pnl - net))
            assert abs(r.net - net / bal) < 1e-10 and abs(r.cost - costs / bal) < 1e-10
            bal += net
            if mode == "base" and rule.endswith("high"):
                events[rule + "_" + r.expiry] = {
                    "signal": basis,
                    "open": amounts[0],
                    "exit": amounts[1],
                    "net": r.net,
                }
        if rule in results:
            assert abs(bal - 10000 - results[rule]["profit"][mode]) < 1e-6
    assert max(discrepancies) < 1e-6
    return {
        "maxError": max(discrepancies),
        "periods": len(periods),
        "orders": len(orders),
        "events": events,
    }


def main():
    def load(name):
        return pd.read_csv(HERE / (name + ".csv.gz"))

    p = load("periods")
    bars = load("windows").set_index(["coin", "expiry", "days"]).sort_index()
    ticks = load("seconds")
    results = json.loads((HERE / "results.json").read_text())
    out = {"prints": reconcile(ticks, bars)}
    print(out, flush=True)
    high = p[(p["mode"] == "base") & p.rule.str.endswith("_high")]
    trades = []
    out["seconds"] = []
    for r in high.itertuples():
        q, z = measure(r, bars, ticks)
        trades.append(q)
        out["seconds"].append(z)
    pd.concat(trades).to_csv(
        HERE / "pairs.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )
    ten = high[high.rule.str.contains("10")]
    out["sign"] = {k: exact(v.net) for k, v in ten.groupby("rule")}
    out["sign"]["sameQuarter"] = exact(ten.groupby("expiry").net.mean())
    print(out["sign"], flush=True)
    for k, r in results.items():
        x = p[(p["mode"] == "base") & (p.rule == k)].set_index("expiry").net
        assert abs(x.mean() - r["net"]) < 1e-10 and len(x) == r["n"]
        if len(x) > 1:
            z = (x - x.mean()).reindex(sorted(p.expiry.unique()), fill_value=0)
            sigma = np.linalg.norm(np.convolve(z, np.ones(3))) / np.sqrt(3)
            assert abs(x.sum() / sigma - r["t"]) < 1e-8
        for year, m in r["annual"].items():
            avg = x[x.index.str.startswith(year)].mean()
            assert (pd.isna(avg) and m is None) or abs(avg - m) < 1e-10
    out["audit"] = replay(bars, p, load("fills"), results)
    (HERE / "audit.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
