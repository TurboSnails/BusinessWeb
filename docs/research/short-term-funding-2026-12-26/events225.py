"""Funding regime transitions and calendar-matched five-session ETF returns."""

import gzip
import json
import math
from collections import defaultdict
from datetime import date
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
R = HERE.parent / "short-term-repo-2026-12-25"
D = HERE.parent / "short-term-bond-end-2026-12-25/data"
X = HERE.parent / "short-term-newcb-timing-2026-12-26"
C = HERE.parent / "short-term-newcb-cash-2026-12-26"
FUNDS = ["511010", "511260"]
START = "2017-09-01"
STOP = "2026-11-13"
LAST = "2026-11-27"
ACCOUNT = "2020-04-07"


def read(p):
    return json.loads(gzip.decompress(p.read_bytes()))


def save(name, doc):
    (HERE / name).write_text(
        json.dumps(doc, allow_nan=False, indent=2, default=lambda v: v.item()) + "\n"
    )


def table(name, f):
    (HERE / name).write_bytes(gzip.compress(f.to_csv(index=False).encode(), mtime=0))


def tick(v):
    n = float(v) * 1000
    assert abs(n - round(n)) < 1e-5
    return round(n)


def rate_data():
    data = read(R / "rates.json.gz")
    fields = {k: {d: tick(c) for d, _, c, *_ in x["rows"]} for k, x in data.items()}
    days = sorted(d for d in fields["em_H1"] if d <= LAST)
    assert all(set(days) <= q.keys() for q in fields.values())
    return days, fields


def transition(prev, now):
    return ("S" if now else "R") if now != prev else "-"


def signals(days, rates, src):
    out = []
    prev = False
    for d in days:
        h, s = [
            rates[src + "_" + k + "1"][d] - rates[src + "_" + k + "7"][d] for k in "HS"
        ]
        now = h > 0 and s > 0
        out.append((transition(prev, now), h, s))
        prev = now
    return out


def match(days, s):
    calendar = defaultdict(list)
    for i, d in enumerate(days):
        calendar[d[:7]].append(i)
    loc = {}
    by = defaultdict(list)
    for i, d in enumerate(days):
        if not START <= d <= STOP:
            continue
        month = calendar[d[:7]]
        part = "head" if i < month[0] + 5 else "tail" if i > month[-1] - 5 else "middle"
        loc[i] = (date.fromisoformat(d).weekday(), part)
        if s[i][0] == "-":
            by[loc[i]].append(i)
    out = {}
    for i, x in loc.items():
        if s[i][0] == "-":
            continue
        near = by[x]
        pairs = [
            max((j for j in near if 7 <= i - j <= 126), default=None),
            min((j for j in near if 7 <= j - i <= 126), default=None),
        ]
        out[i] = [p for p in pairs if p is not None]
    return out


def carry(days, rates):
    ds = list(map(date.fromisoformat, days))
    return [
        (rates["em_H1"][d] * (ds[i + 2] - ds[i + 1]).days * 100 + 182) // 365 - 100
        for i, d in enumerate(days[:-2])
    ]


def tapes(code):
    return read(D / (code + ".json.gz"))["rows"], read(D / "cash.json.gz")[code]["div"]


def cap_price(previous, dividend):
    return math.floor((previous - dividend) * 1020 + 1e-7) / 1000


def trade(days, q, div, i, fee):
    def ref(j):
        while days[j - 1] not in q:
            j -= 1
        return q[days[j - 1]][1]

    cap = cap_price(ref(i), div.get(days[i], 0))
    first = q.get(days[i])
    record = {
        "entry": days[i],
        "cap": cap,
        "end": days[i + 5],
        "gross": 0.0,
        "net": 0.0,
        "div": 0.0,
        "filled": False,
    }
    if not first or first[4] <= 0 or not 0 < first[3] <= first[0] <= min(first[2], cap):
        return record
    buy = first[0]
    marks = []
    payout = 0.0
    last = buy
    for j in range(i, len(days)):
        d = days[j]
        x = q.get(d)
        ex = div.get(d, 0) if j > i else 0
        payout += ex
        if (
            j >= i + 5
            and x
            and x[4] > 0
            and 0 < x[3] <= x[0] <= x[2]
            and x[0] > (last - ex) * 0.905 + 1e-10
        ):
            sale = x[0]
            return dict(
                record,
                filled=True,
                end=d,
                buy=buy,
                sell=sale,
                div=payout,
                marks=marks,
                gross=(sale + payout) / buy - 1,
                net=(sale * (1 - fee) + payout) / (buy * (1 + fee)) - 1,
            )
        last = x[1] if x and x[4] > 0 and 0 < x[3] <= x[1] <= x[2] else last - ex
        marks.append(last + payout)
    raise ValueError(days[i])


def infer(v, n):
    a = np.asarray(v, dtype=float)
    length = len(a)
    width = 21
    starts = np.random.default_rng(225).integers(
        length, size=(9999, math.ceil(length / width))
    )
    spans = np.full(starts.shape[1], width)
    spans[-1] -= spans.sum() - length
    cs = np.r_[0.0, np.cumsum(np.tile(a, 2))]
    sims = (cs[starts + spans] - cs[starts]).sum(axis=1) / n
    actual = a.sum() / n
    return {
        "mean": actual,
        "interval": np.quantile(sims, [0.025, 0.975]).tolist(),
        "p": (1 + int((sims - actual >= actual - 1e-12).sum())) / 10000,
    }


def holm(raw):
    best = 0
    out = {}
    for i, k in enumerate(sorted(raw, key=raw.get)):
        best = max(best, min(1, raw[k] * (len(raw) - i)))
        out[k] = best
    return out


def summarize(a, days, events, lookup):
    full = a.dropna(subset=["B"])
    n = len(full)
    out = {
        "events": len(a),
        "n": n,
        "single": int((full.controls == 1).sum()),
        "filled": int(full.filled.sum()),
        "gross": full.gross.mean(),
        "net": full.net.mean(),
        "wins": int((full.net > 0).sum()),
        "same": (full.net - full.B_net).mean(),
        "paid_div": int((full["div"] > 0).sum()),
        "calendar": {},
    }
    start = days.index(START)
    end = days.index(STOP)
    for key in ["A", "B"]:
        diff = full.net - full[key]
        vec = np.zeros(end - start + 1)
        for t in full.itertuples():
            vec[t.i - start] += t.net
            if key == "A":
                vec[t.i - start] -= t.A
            else:
                for j in events[t.i]:
                    vec[j - start] -= lookup[j]["gross"] / t.controls
        result = infer(vec, n)
        assert abs(diff.mean() - result["mean"]) < 1e-11
        result.update(
            early=diff[full.signal < "2022"].mean(),
            late=diff[full.signal >= "2022"].mean(),
            trim=diff.sort_values().iloc[:-10].mean(),
            wins=int((diff > 0).sum()),
        )
        out[key] = result
    out["p"] = max(out[k]["p"] for k in ["A", "B"])
    out["calendar"] = {
        "controls": sum(full.controls),
        "unique": len({j for i in full.i for j in events[i]}),
    }
    return out


def scenarios():
    days, rates = rate_data()
    sig = {s: signals(days, rates, s) for s in ["em", "sina"]}
    cash = carry(days, rates)
    pos = {d: i for i, d in enumerate(days)}
    frames = []
    tests = {}
    for source, case, fee, lag in [
        ("em", "base", 0.0003, 0),
        ("em", "double", 0.0006, 0),
        ("em", "late", 0.0003, 1),
        ("sina", "sina", 0.0003, 0),
    ]:
        signals_now = sig[source]
        events = match(days, signals_now)
        for code in FUNDS:
            q, div = tapes(code)
            idx = set(events) | {j for v in events.values() for j in v}
            lookup = {i: trade(days, q, div, i + 1 + lag, fee) for i in idx}
            for state in ["S", "R"]:
                key = state + code
                rows = []
                for i, peers in events.items():
                    label, h, s = signals_now[i]
                    if label != state:
                        continue
                    t = lookup[i]
                    rec = {k: v for k, v in t.items() if k != "marks"}
                    a = sum(cash[i + 1 + lag : pos[t["end"]]]) / 1e7
                    controls = [lookup[j] for j in peers]
                    rec.update(
                        rule=key,
                        case=case,
                        i=i,
                        signal=days[i],
                        H=h,
                        S=s,
                        controls=len(peers),
                        dates="|".join(days[j] for j in peers),
                        A=a,
                        B=np.mean([p["gross"] for p in controls]) if peers else None,
                        B_net=np.mean([p["net"] for p in controls]) if peers else None,
                    )
                    rows.append(rec)
                f = pd.DataFrame(rows)
                frames.append(f)
                tests.setdefault(key, {})[case] = summarize(f, days, events, lookup)
    for k, p in holm({k: z["base"]["p"] for k, z in tests.items()}).items():
        a = tests[k]
        b = a["base"]
        b["holm"] = p
        b["pass_event"] = bool(
            b["n"] >= 80
            and b["net"] > 0
            and p <= 0.05
            and all(
                b[x]["mean"] >= 0.0005
                and min(
                    b[x]["early"],
                    b[x]["late"],
                    b[x]["trim"],
                    *(a[case][x]["mean"] for case in ("double", "late", "sina")),
                )
                > 0
                for x in "AB"
            )
        )
        print(k, b)
    f = pd.concat(frames, ignore_index=True)
    table("events.csv.gz", f)
    comparison = source_overlap(days, sig)
    save("tests.json", {"signals": comparison, "tests": tests})


def source_overlap(days, sig):
    out = {}
    for state in "SR":
        a, b = [
            {
                d
                for i, d in enumerate(days)
                if START <= d <= STOP and signal[i][0] == state
            }
            for signal in sig.values()
        ]
        out[state] = {
            "both": len(a & b),
            "primary": len(a),
            "secondary": len(b),
            "only_primary": sorted(a - b),
            "only_secondary": sorted(b - a),
        }
    return out


if __name__ == "__main__":
    scenarios()
