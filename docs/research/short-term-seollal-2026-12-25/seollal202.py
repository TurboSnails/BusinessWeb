"""Matched local trading sessions for the Korean holiday and US placebo."""

import itertools
from bisect import bisect_left
from math import comb
from statistics import mean, median

import numpy as np

from data202 import CAL, HERE, PAIRS, PREV, TAPE, read, write

RATE = {"KR": 0.001, "US": 0.0005}
SPECIAL = {"2016-03-23": 1.118233}


def valid(x):
    o, h, l, c, v = x
    return bool(v and v > 0 and 0 < l <= min(o, c) <= max(o, c) <= h)


def prepare(tape, market, repair=True):
    raw = tape[market]
    days = raw["days"]
    assert sorted(set(days)) == days
    records = {}
    qa = {}
    for k in PAIRS[market]:
        z = raw[k]
        q = z.get("raw", z["yahoo"])
        assert set(q) == set(days)
        div = z["div"].copy()
        if k == "IVV" and repair:
            assert not SPECIAL.keys() & div.keys()
            div.update(SPECIAL)
        if k == "069500":
            assert div == {
                days[bisect_left(days, f"{y}-02-01") - 2]: cash
                for y, cash in enumerate([50, 50, 60, 75, 95, 110, 80], 2020)
            }
        if k == "277650":
            assert not div
        if k != "IJH":
            assert not z["splits"]
        else:
            assert z["splits"] == {"2005-06-09": "2:1", "2024-02-22": "5:1"}
        qa[k] = {
            "n": len(days),
            "bad": [d for d in days if not valid(q[d])],
            "div": div,
        }
        if market == "KR":
            good = {
                d: v for d, v in z["yahoo"].items() if v[3] and v[4] and valid(q[d])
            }
            qa[k].update(
                common=len(good),
                chart_vol_diff=sum(q[d][-1] != z["chart_volume"][d] for d in days),
                differences={
                    label: [d for d, x in good.items() if x[i] != q[d][i]]
                    for i, label in enumerate(
                        ["open", "high", "low", "close", "volume"]
                    )
                },
            )
        records[k] = {
            d: {
                "o": q[d][0],
                "c": q[d][3],
                "v": q[d][4],
                "ok": valid(q[d]),
                "cash": div.get(d, 0),
            }
            for d in days
        }
    return days, list(records.values()), qa


def edge(base, mid, fee):
    # Convert one unit of the benchmark into target units and then back.
    ratio = (1 - fee) / (1 + fee)
    return (
        (mid["end"] * ratio * ratio + mid["div"] * ratio / (1 + fee)) / mid["start"]
        - 1
        - base["gross"]
    )


def breakeven(base, mid):
    lo, hi = -0.5, 0.5
    assert edge(base, mid, lo) > 0 > edge(base, mid, hi)
    for _ in range(60):
        f = (lo + hi) / 2
        if edge(base, mid, f) > 0:
            lo = f
        else:
            hi = f
    return (lo + hi) / 2


def trade(pair, ds, j, fee, at="c", endpoints=False):
    dates = ds[j : j + 7]
    if len(dates) != 7 or j < 0:
        return None
    required = dates[::6] if endpoints else dates
    if any(not q[d]["ok"] for q in pair for d in required):
        return None

    def leg(q):
        a, e = dates[0], dates[-1]
        start, end = q[a][at], q[e][at]
        cash = sum(q[d]["cash"] for d in dates[1:])
        sell = end * (1 - fee) + cash
        r = {
            "start": start,
            "end": end,
            "div": cash,
            "vol": [q[a]["v"], q[e]["v"]],
            "gross": (end + cash) / start - 1,
            "net": sell / (start * (1 + fee)) - 1,
        }
        if not endpoints and at == "c":
            path = [1]
            cum = 0
            for d in dates[:-1]:
                if d != a:
                    cum += q[d]["cash"]
                path.append((q[d]["c"] + cum) / (start * (1 + fee)))
            path.append(1 + r["net"])
            r["dd"] = min(x / max(path[: i + 1]) - 1 for i, x in enumerate(path))
            v = [
                start,
                q[dates[3]]["c"] + sum(q[d]["cash"] for d in dates[1:4]),
                q[dates[4]]["o"] + sum(q[d]["cash"] for d in dates[1:5]),
                end + cash,
            ]
            r["segments"] = [y / x - 1 for x, y in itertools.pairwise(v)]
        return r

    b, m = map(leg, pair)
    row = {
        "start": dates[0],
        "end": dates[-1],
        "base": b,
        "mid": m,
        "gross": m["gross"] - b["gross"],
        "net": edge(b, m, fee),
    }
    if not endpoints and at == "c":
        row["segments"] = [
            x - y for x, y in zip(m["segments"], b["segments"], strict=True)
        ]
    return row


def annual(pair, ds, anchor, market):
    j = bisect_left(ds, anchor) - 4
    assert 0 <= j and j + 7 < len(ds) and ds[j + 3] < anchor <= ds[j + 4]
    fee = RATE[market]
    main = trade(pair, ds, j, fee)
    ends = trade(pair, ds, j, fee, endpoints=True)
    alt = trade(pair, ds, j + 1, fee, "o")
    record = {
        "anchor": anchor,
        "days": ds[j : j + 7],
        "invalid": [d for d in ds[j : j + 7] if any(not q[d]["ok"] for q in pair)],
        "ends": ends,
        "full": main,
        "next_open": alt and alt["net"],
    }
    if market == "KR" and ends:
        record["participation"] = {
            k: [
                1e6 / (leg[v] * vol)
                for v, vol in zip(["start", "end"], leg["vol"], strict=True)
            ]
            for k, leg in [("mid", ends["mid"]), ("base", ends["base"])]
        }
    if main:
        controls = {
            str(i - j): x["net"]
            for i in range(len(ds) - 6)
            if abs(i - j) > 6 and (x := trade(pair, ds, i, fee))
        }
        near = (
            mean([controls["-7"], controls["7"]])
            if {"-7", "7"} <= controls.keys()
            else None
        )
        main.update(
            controls=controls,
            nearby=near,
            quarter=mean(controls.values()),
            double=edge(main["base"], main["mid"], 2 * fee),
            fee_limit=breakeven(main["base"], main["mid"]),
        )
    return record


def describe(xs):
    a = [v for v in xs if v is not None]
    return (
        {
            "n": len(a),
            "mean": mean(a),
            "median": median(a),
            "wins": sum(x > 0 for x in a),
            "worst": min(a),
        }
        if a
        else {"n": 0, "mean": None}
    )


def summary(rows, market):
    full = [x for x in rows if x["full"]]
    a = [x["full"] for x in full]
    net = [x["net"] for x in a]
    n = len(a)
    wins = sum(x > 0 for x in net)
    split = "2022" if market == "KR" else "2014"
    rng = np.random.default_rng(202)
    ci = np.quantile(rng.choice(net, (100000, n)).mean(axis=1), [0.025, 0.975]).tolist()
    null = np.mean(
        [rng.choice(list(x["controls"].values()), 100000) for x in a], axis=0
    )
    return {
        k: describe(x[k] for x in a) for k in ("gross", "net", "double", "fee_limit")
    } | {
        "endpoints": describe(x["ends"] and x["ends"]["net"] for x in rows),
        "hold": describe(x["ends"]["net"] if x["ends"] else 0.0 for x in rows),
        "early": describe(x["full"]["net"] for x in full if x["anchor"] < split),
        "later": describe(x["full"]["net"] for x in full if x["anchor"] >= split),
        "delayed": describe(x["next_open"] for x in full),
        "trim": describe(sorted(net)[:-2]),
        "dd": describe(x["mid"]["dd"] for x in a),
        "cash": describe(x["mid"]["net"] for x in a),
        "segments": [describe(x["segments"][i] for x in a) for i in range(3)],
        "quarter": describe(x["net"] - x["quarter"] for x in a),
        "nearby": describe(
            x["net"] - x["nearby"] for x in a if x["nearby"] is not None
        ),
        "sign": sum(comb(n, i) for i in range(wins, n + 1)) / 2**n,
        "ci": ci,
        "random_q": (1 + int((null >= mean(net)).sum())) / 100001,
    }


def matched(results):
    prior = read(PREV)
    data = {
        m: {r["anchor"][:4]: r["full"]["gross"] for r in rows if r["full"]}
        for m, rows in results.items()
    }
    for k, m in [("510500", "CN"), ("0051", "TW")]:
        data[m] = {r["cny"][:4]: r["gross"] for r in prior[k]["rows"]}
    out = {}
    for labels in [("CN", "TW", "US"), ("CN", "TW", "KR", "US")]:
        years = sorted(set.intersection(*(set(data[k]) for k in labels)))
        out["-".join(labels)] = {
            "years": years,
            "gross": {k: describe(data[k][y] for y in years) for k in labels},
            "less_us": {
                k: describe(data[k][y] - data["US"][y] for y in years)
                for k in labels[:-1]
            },
        }
    return out


def run():
    tape = read(TAPE)
    anchors = read(CAL)["cny"]["dates"]
    rows = {}
    stats = {}
    qa = {}
    for m in PAIRS:
        ds, pair, qa[m] = prepare(tape, m)
        rows[m] = [
            annual(pair, [d for d in ds if d[:4] == a[:4]], a, m)
            for a in anchors
            if ds[0][:4] <= a[:4] <= ds[-1][:4]
        ]
        stats[m] = summary(rows[m], m)
    prior = 0
    for i, x in enumerate(sorted(stats.values(), key=lambda r: r["sign"])):
        prior = max(prior, min(1.0, x["sign"] * (2 - i)))
        x["holm"] = prior
        x["gate"] = bool(
            x["net"]["n"] >= 12
            and prior <= 0.05
            and x["ci"][0] > 0
            and all(
                x[k]["n"] and x[k]["mean"] > 0
                for k in ["early", "later", "double", "delayed", "trim", "nearby"]
            )
        )
    dates, p, _ = prepare(tape, "US", False)
    raw = annual(
        p,
        [d for d in dates if d.startswith("2016")],
        next(a for a in anchors if a[:4] == "2016"),
        "US",
    )
    fixed = next(r for r in rows["US"] if r["anchor"][:4] == "2016")
    qa["IVV_fix"] = {
        k: fixed["full"][k] - raw["full"][k] for k in ["net", "quarter", "nearby"]
    }
    write(HERE / "events.json", rows)
    write(
        HERE / "results.json", {"stats": stats, "matched": matched(rows), "audit": qa}
    )
    for m in PAIRS:
        print(m, stats[m]["net"], stats[m]["holm"], stats[m]["ci"])
        for r in rows[m]:
            if m == "KR":
                print(
                    r["anchor"],
                    r["invalid"],
                    r["ends"] and r["ends"]["net"],
                    r.get("participation", {}).get("mid"),
                )


if __name__ == "__main__":
    run()
