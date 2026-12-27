"""Five-day ETF investments using the two nearest standard VX settlements."""

import gzip
import json
import sys
from bisect import bisect_right
from datetime import date
from statistics import mean

import numpy as np

from fetch307 import CAP, DAYS, ROOT, save

sys.path.insert(0, str(ROOT.parent / "short-term-vvix-2026-12-27"))
# isort: split
from run291 import holm, select, uncertainty

RULES = [s + z for s in ["S", "V"] for z in ["", "agree", "oppose"]]
CAL = [s for s in DAYS if "2014" <= s <= CAP]
CHANGE = "2018-02-28"
CUT = "2023-01-01"


def read(name):
    return json.load(gzip.open(ROOT / (name + ".json.gz")))


def curve(ds):
    vx = read("vx")
    v = read("spot")
    expiries = sorted(vx)
    tape = []
    for d in ds:
        j = bisect_right(expiries, d)
        front, next_month = expiries[j : j + 2]
        a, b = [vx[k]["settle"][d] for k in [front, next_month]]
        assert min(a, b, v[d]) > 0
        tape.append(
            {
                "date": d,
                "spot": v[d],
                "front": front,
                "next": next_month,
                "f1": a,
                "f2": b,
                "days": (date.fromisoformat(front) - date.fromisoformat(d)).days,
            }
        )
    return tape


def state(row):
    a, b, v = row["f1"], row["f2"], row["spot"]
    if b == a:
        return set()
    tag = "S" if b > a else "V"
    same = (b - a) * (a - v)
    return {tag} if same == 0 else {tag, tag + ("agree" if same > 0 else "oppose")}


def invest(buy, sell, cost=0.001):
    return sell * (1 - cost) / (buy * (1 + cost)) - 1


def build(ds):
    tape = curve(ds)
    raw = read("funds")
    prices = {}
    for k, r in raw.items():
        bars = np.array([r["ohlcv"][d] for d in ds])
        a, h, l, b, v = bars.T
        assert ((v > 0) & (l > 0) & (l <= a) & (l <= b) & (b <= h) & (a <= h)).all()
        prices[k[0]] = (a, b)
    # Skip first row of the old stress period, whose preceding close was not captured.
    v = np.array([x["spot"] for x in tape])
    feats = np.column_stack(
        [v / 5, np.r_[0, (v[1:] / v[:-1] - 1) * 20], [x["days"] / 10 for x in tape]]
    )
    flags = [state(r) for r in tape]
    blocks = {"old": [], "early": [], "late": []}
    for i in range(1, len(ds) - 6):

        def segment(t):
            return "old" if t < CHANGE else ("early" if t < CUT else "late")

        if segment(ds[i]) == segment(ds[i + 6]):
            blocks[segment(ds[i])].append(i)
    all_events = {k: [] for k in RULES}
    for side in ["S", "V"]:
        a, b = prices[side]
        gross = b[5:] / a[1:-4] - 1
        net = invest(a[1:-4], b[5:])
        for seg, indices in blocks.items():
            pool = np.array(
                [i for i in indices if ("V" if side == "S" else "S") in flags[i]], int
            )
            for i in indices:
                if side not in flags[i]:
                    continue
                match, prior = select(i, pool, feats)
                r = {
                    "i": i,
                    "segment": seg,
                    "signal": ds[i],
                    "buy": ds[i + 1],
                    "sell": ds[i + 5],
                    "gross": gross[i],
                    "net": net[i],
                    "gap": a[i + 1] / b[i] - 1,
                    "match": match,
                    "past": prior,
                }
                if len(match) == 3:
                    ref = float(np.mean(gross[match]))
                    r.update(
                        diff=net[i] - ref,
                        ref=ref,
                        equal=net[i] - np.mean(net[match]),
                        double=invest(a[i + 1], b[i + 5], 0.002) - ref,
                        delay=net[i + 1] - np.mean(gross[np.array(match) + 1]),
                        close=bool(np.max(abs(feats[match] - feats[i])) <= 1),
                    )
                if len(prior) == 3:
                    r["prior"] = net[i] - np.mean(gross[prior])
                for tag in flags[i]:
                    all_events[tag].append(dict(r))
    return tape, prices, all_events


def account(rows, price):
    a, b = price
    free = 0
    peak = nav = 1.0
    dd = 0.0
    orders = []
    for r in rows:
        i = r["i"]
        if i < free:
            continue
        free = i + 5
        shares = nav * 0.1 / (a[i + 1] * 1.001)
        cash = nav * 0.9
        path = []
        for j in range(i + 1, i + 6):
            nav = cash + shares * b[j] * 0.999
            peak = max(peak, nav)
            dd = min(dd, nav / peak - 1)
            path.append(nav)
        orders.append([i, path])
    return {"n": len(orders), "gain": nav - 1, "dd": dd, "orders": orders}


def avg(rows, k):
    v = [r[k] for r in rows if k in r]
    return mean(v) if v else None


def describe(rows, price):
    matched = [r for r in rows if "diff" in r]
    supported = [r for r in matched if r["close"]]
    worst = sorted(rows, key=lambda r: r["net"])
    account_summary = account(rows, price)
    return {
        "n": len(rows),
        "matched": len(matched),
        "supported": len(supported),
        "past": sum("prior" in r for r in rows),
        **{
            k: avg(rows, k)
            for k in [
                "gross",
                "net",
                "gap",
                "diff",
                "equal",
                "double",
                "delay",
                "prior",
            ]
        },
        "supportDiff": avg(supported, "diff"),
        "drop": avg(sorted(matched, key=lambda r: r["diff"])[:-5], "diff"),
        "win": sum(r["net"] > 0 for r in rows) / len(rows),
        "tail": avg(worst[:5], "net"),
        "worst": worst[0]["net"],
        "date": worst[0]["buy"],
        "median": float(np.median([r["net"] for r in rows])),
        **{k: account_summary[k] for k in ["gain", "dd"]},
        "trades": account_summary["n"],
    }


def inference(rows, price, ds):
    a, b = price
    offset = next(i for i, d in enumerate(ds) if d >= CHANGE)
    n = len(ds) - offset
    hits = [r for r in rows if "diff" in r]
    raw = np.zeros(n)
    diff = np.zeros(n)
    mu = avg(rows, "net")
    mid = avg(hits, "net")
    base = avg(hits, "ref")
    for r in rows:
        raw[r["i"] - offset] += r["net"] - mu
    for r in hits:
        diff[r["i"] - offset] += r["net"] - mid
        for j in r["match"]:
            diff[j - offset] -= (b[j + 5] / a[j + 1] - 1 - base) / 3
    return {
        "raw": uncertainty(raw, mu, len(rows)),
        "relative": uncertainty(diff, mid - base, len(hits)),
    }


def screen(r):
    return bool(
        all(
            r[s]["matched"] >= 50 and min(r[s]["net"], r[s]["diff"], r[s]["gain"]) > 0
            for s in ("early", "late")
        )
        and r["past"] >= 100
        and r["supported"] >= 50
        and min(r["net"], r["diff"]) >= 0.003
        and min(r["raw"]["t"], r["relative"]["t"]) >= 3
        and r["holm"] <= 0.05
        and min(r[k] for k in ("double", "delay", "drop", "prior", "supportDiff")) > 0
        and r["dd"] >= -0.10
    )


def main(full):
    ds = [s for s in CAL if full or s < CUT]
    tape, prices, events = build(ds)
    early = {
        k: describe([r for r in rows if r["segment"] == "early"], prices[k[0]])
        for k, rows in events.items()
    }
    path = ROOT / "early.json"
    if not full:
        path.write_text(json.dumps(early, indent=2, allow_nan=False) + "\n")
        for k, z in early.items():
            print(k, z["n"], z["net"], z["diff"], z["dd"])
        return
    assert early == json.loads(path.read_text())
    books = {}
    stats = {}
    for k, all_rows in events.items():
        rows = [r for r in all_rows if r["segment"] != "old"]
        price = prices[k[0]]
        books[k] = account(rows, price)
        stats[k] = {
            **describe(rows, price),
            **inference(rows, price, ds),
            **{
                s: describe([r for r in all_rows if r["segment"] == s], price)
                for s in ["old", "early", "late"]
            },
        }
    for k, p in zip(
        RULES,
        holm([max(r["raw"]["p"], r["relative"]["p"]) for r in stats.values()]),
        strict=True,
    ):
        z = stats[k]
        z["holm"] = p
        z["watch"] = screen(z)
        print(
            k,
            z["n"],
            z["matched"],
            z["supported"],
            *(round(100 * z[u], 3) for u in ["net", "diff", "gain", "dd", "worst"]),
            z["holm"],
            z["watch"],
        )
    save("events.json.gz", events)
    save("books.json.gz", books)
    save("curve.json.gz", tape)
    (ROOT / "results.json").write_text(
        json.dumps(stats, indent=2, allow_nan=False) + "\n"
    )


if __name__ == "__main__":
    main("--full" in sys.argv)
