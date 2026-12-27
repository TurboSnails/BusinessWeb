"""A fully cash-reserved single short put held to the exchange's final settlement."""

from datetime import date
from itertools import groupby
from math import ceil, floor

import numpy as np

from extract285 import PAIR, dump, read

RULES = [kind + h for kind in PAIR for h in "WZ"]
SCENARIOS = ["main", "double", "vwap", "low"]


def select(book, kind, ym):
    prefix = kind + ym + "-P-"
    puts = [k for k in book if k.startswith(prefix)]
    if not puts:
        return None
    ref = book[PAIR[kind] + ym][7]
    return min(puts, key=lambda k: (abs(int(k[9:]) - ref), int(k[9:])))


def payoff(px, settle, K, fo, fs, delta, scale=1):
    # cents avoid numerical noise around the minimum ticket
    cents = round(100 * px) - 40 * scale
    a = -delta * (fs - fo) / K
    b = 0.5 * (fs - fo) / K
    fill = cents >= 20
    credit = cents if fill else 0
    paid = round(100 * settle) if fill else 0
    fee = (30 + 4 * int(paid > 0)) * scale if fill else 0
    net = (credit - paid - fee) / (K * 100)
    return {
        "fill": fill,
        "credit": credit,
        "paid": paid,
        "fee": fee,
        "r": [net, net - a, net - b],
    }


def row(rule, ym, b):
    kind = rule[:2]
    days = list(b)
    i = 0 if rule[2] == "W" else 4
    s, d, e = days[i], days[i + 1], days[-1]
    k = select(b[s], kind, ym)
    if not k:
        assert not any(key.startswith(kind) for key in b[e])
        return None
    K = int(k[9:])
    f = PAIR[kind] + ym
    old = b[s][k]
    delta = old[-1]
    assert old[3] > 0 and old[5] > 0 and -1 <= delta <= 0
    fo = b[d][f][0]
    fs = b[e][f][7]
    op, hi, lo, vol, amt, *_ = b[d][k]
    assert (
        vol > 0
        and lo <= op <= hi
        and all(abs(x * 5 - round(5 * x)) < 1e-6 for x in (op, hi, lo))
    )
    avg = amt * 100 / vol
    assert lo - 0.01 <= avg <= hi + 0.01
    settle = b[e][k][7]
    assert abs(settle - max(K - fs, 0)) < 1e-6
    z = {
        "ym": ym,
        "id": k,
        "signal": s,
        "day": d,
        "expiry": e,
        "K": K,
        "prevF": b[s][f][7],
        "fo": fo,
        "fs": fs,
        "delta": delta,
        "prevVol": old[3],
        "prevOI": old[5],
        "op": op,
        "avg": avg,
        "lo": lo,
        "high": hi,
        "volume": vol,
        "settle": settle,
        "marks": {t: b[t][k][7] for t in days[i + 1 :]},
    }
    for name, px in zip(
        SCENARIOS, [op, op, min(op, floor(5 * avg + 1e-9) / 5), lo], strict=True
    ):
        z[name] = payoff(px, settle, K, fo, fs, delta, 2 if name == "double" else 1)
    p = z["main"]
    if p["fill"]:
        # Put = (abs(S-K)+K-S)/2. Subtract half a future.
        z["absolute"] = 0.5 * abs(fs - K) / K
        z["gap"] = 0.5 * (fo - K) / K
        assert (
            abs(
                p["r"][2]
                - ((p["credit"] - p["fee"]) / (100 * K) - z["absolute"] + z["gap"])
            )
            < 1e-10
        )
    return z


def account(t):
    value = peak = 1000000
    nav = {t[0]["signal"]: value}
    dd = skips = 0
    for x in t:
        p = x["main"]
        if value < x["K"] * 100 + 34 or not p["fill"]:
            skips += 1
            nav[x["expiry"]] = value
            continue
        for day, mark in x["marks"].items():
            nav[day] = (
                value
                + p["credit"]
                - 30
                - round(mark * 100)
                - (p["fee"] - 30 if day == x["expiry"] else 0)
            )
            peak = max(peak, nav[day])
            dd = min(dd, nav[day] / peak - 1)
        value += p["credit"] - p["fee"] - p["paid"]
        assert nav[x["expiry"]] == value
    elapsed = (
        date.fromisoformat(t[-1]["expiry"]) - date.fromisoformat(t[0]["signal"])
    ).days
    return {
        "final": value,
        "skips": skips,
        "dd": dd,
        "annual": (value / 1e6) ** (365.25 / elapsed) - 1,
    }, nav


def test(X):
    n = len(X)
    mu = X.mean(0)
    Z = X - mu
    var = np.sum(Z * Z, axis=0) + 2 * sum(
        (1 - j / 4) * np.sum(Z[j:] * Z[:-j], axis=0) for j in range(1, 4)
    )
    assert np.all(var > 0)
    draws = np.random.default_rng(285).integers(n, size=(19999, ceil(n / 4), 1))
    ids = ((draws + np.arange(4)) % n).reshape(19999, -1)[:, :n]
    means = Z[ids].mean(1)
    p = (1 + (means >= mu).sum(0)) / 20000
    return {
        "mean": mu.tolist(),
        "t": (mu * n / np.sqrt(var)).tolist(),
        "p": p.tolist(),
        "ci": (np.quantile(means, [0.025, 0.975], axis=0) + mu).T.tolist(),
    }


def summarize(t):
    def arr(k):
        return np.array([x[k]["r"] for x in t])

    X = arr("main")
    n = len(t)
    v = X[:, 0]
    datecut = np.array([x["ym"] < "2501" for x in t])
    paid = np.array([x["main"]["paid"] for x in t])
    fee = np.array([x["main"]["fee"] for x in t])
    credit = np.array([x["main"]["credit"] for x in t])
    Ks = np.array([x["K"] * 100 for x in t])
    filled = np.array([x["main"]["fill"] for x in t])
    z = test(X)
    z.update(
        n=n,
        filled=int(filled.sum()),
        pay_count=int((paid > 0).sum()),
        win=int((v > 0).sum()),
        worst=float(v.min()),
        worst_id=t[v.argmin()]["id"],
        es=float(np.sort(v)[: ceil(n * 0.05)].mean()),
        losing=max((len(list(g)) for loss, g in groupby(v < 0) if loss), default=0),
        credit=int(credit.sum()),
        paid=int(paid.sum()),
        fee=int(fee.sum()),
        net=int((credit - fee - paid).sum()),
        credit_rate=float((credit / Ks).mean()),
        paid_rate=float((paid / Ks).mean()),
        fee_rate=float((fee / Ks).mean()),
        max_paid=int(paid.max()),
        max_paid_id=t[paid.argmax()]["id"],
        no_worst=int(np.delete(credit - fee - paid, paid.argmax()).sum()),
        absolute=float(np.mean([x["absolute"] for x in t if x["main"]["fill"]])),
        gap=float(np.mean([x["gap"] for x in t if x["main"]["fill"]])),
        sum_r=float(v.sum()),
        shock=float(v.sum() + ((credit[filled] - 34) / Ks[filled]).mean() - 0.1),
        volume_min=min(x["volume"] for x in t),
        volume_med=float(np.median([x["volume"] for x in t])),
        vwap_med=float(np.median([x["op"] - x["avg"] for x in t])),
        max_K=int(Ks.max()),
    )
    z["stress"] = {k: arr(k).mean(0).tolist() for k in SCENARIOS[1:]}
    z["stress"].update(
        pre=X[datecut].mean(0).tolist(),
        post=X[~datecut].mean(0).tolist(),
        drop=np.sort(X, axis=0)[:-3].mean(0).tolist(),
    )
    z["account"], nav = account(t)
    return z, nav


def adjust(results):
    prev = 0.0
    for i, key in enumerate(sorted(results, key=lambda k: max(results[k]["p"]))):
        r = results[key]
        prev = min(1.0, max(prev, (len(results) - i) * max(r["p"])))
        r["holm"] = prev
        acct = r["account"]
        r["observe"] = (
            r["n"] >= 45
            and r["filled"] >= 0.95 * r["n"]
            and min(r["mean"]) >= 0.0005
            and min(r["t"]) >= 3
            and prev <= 0.05
            and min(min(v) for k, v in r["stress"].items() if k != "low") > 0
            and acct["final"] > 1e6
            and acct["dd"] >= -0.10
        )


def main():
    raw = read("chains.json.gz")
    results = {}
    deals = {}
    nav = {}
    for k in RULES:
        t = [x for ym, b in raw.items() if (x := row(k, ym, b)) is not None]
        results[k], nav[k] = summarize(t)
        deals[k] = t
    adjust(results)
    for k, z in results.items():
        print(
            k,
            z["n"],
            z["win"],
            np.round(np.array(z["mean"]) * 10000, 2),
            np.round(z["t"], 2),
            z["holm"],
            z["net"],
            z["worst_id"],
            z["account"],
        )
    dump("trades.json.gz", deals)
    dump("results.json", results)
    dump("nav.json.gz", nav)


if __name__ == "__main__":
    main()
