"""One household, 1,000 subscription lots per submitted issue. Only preceding listings inform decisions."""

import csv
import gzip
import json
from datetime import date
from hashlib import sha256
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ARCH = HERE.parent
MID = ARCH / "short-term-cb-history-2026-12-28/issues.csv"
LATE = ARCH / "short-term-cb-lottery-2026-12-28/issues.csv"
BARS = ARCH / "short-term-newcb-2026-12-25/quotes.json.gz"
MONTHS = pd.period_range("2017-09", "2026-11", freq="M").astype(str)
FILES = [
    MID,
    LATE,
    BARS,
    *[
        HERE / p
        for p in [
            "PLAN.md",
            "study383.py",
            "proof.json",
            "register.json.gz",
            "summer.json.gz",
            "bars.json.gz",
            "summerBars.json.gz",
        ]
    ],
]


def read(f):
    with gzip.open(f) as handle:
        return json.load(handle)


def supplemental():
    proof = json.loads((HERE / "proof.json").read_text())
    items = (
        read(HERE / "register.json.gz")["items"]
        | read(HERE / "summer.json.gz")["items"]
    )
    qq = read(HERE / "bars.json.gz") | read(HERE / "summerBars.json.gz")
    prices = read(BARS)
    assert items.keys() == proof.keys() == qq.keys() and len(items) == 127
    for k, r in items.items():
        info = proof[k]
        hits = [(v["path"], x) for v in info["notices"] for x in v["values"]]
        assert len({x for _, x in hits}) == 1
        path, rate = hits[0]
        assert abs(float(rate) - r["ONLINE_GENERAL_LWR"]) <= 1e-8
        assert r["ISSUE_PRICE"] == 100 and r["ONLINE_GENERAL_AAU"] >= 1000
        day = r["LISTING_DATE"][:10]
        assert info["sub"] == r["PUBLIC_START_DATE"][:10] < info["pay"] < day
        ((_, op, _, vol),) = [v for v in prices[k] if v[0] == day]
        alt = (
            next((float(v[1]) for v in qq[k][1] if v[0] == day), None)
            if qq[k]
            else None
        )
        if alt is not None:
            assert abs(op - alt) < 0.0011
        yield [
            k,
            r["SECURITY_NAME_ABBR"],
            info["sub"],
            info["pay"],
            day,
            op if vol > 0 else 0,
            10 * float(rate),
            path,
            alt,
        ]


def panel():
    rows = list(supplemental())
    old = {}
    for f in [MID, LATE]:
        with f.open() as data:
            for r in csv.DictReader(data):
                k = r["code"]
                old[k] = float(r["expected"])
                hands = (
                    float(r["hands"])
                    if f == MID
                    else 1000 * int(r["wins"]) / int(r["units"])
                )
                rows.append(
                    [
                        k,
                        r["name"],
                        r["sub"],
                        r["pay"],
                        r["listing"],
                        float(r["opening" if f == MID else "open"]),
                        hands,
                        r["notice" if f == MID else "path"],
                        None,
                    ]
                )
    z = (
        pd.DataFrame(
            rows,
            columns=[
                "code",
                "name",
                "sub",
                "pay",
                "listing",
                "opening",
                "hands",
                "notice",
                "qq",
            ],
        )
        .sort_values(["sub", "code"])
        .reset_index(drop=True)
    )
    assert len(z) == z.code.nunique() == 968 and (z.opening > 0).all()
    z["market"] = np.where(z.code.str.startswith("11"), "SH", "SZ")
    z["days"] = [
        (date.fromisoformat(b) - date.fromisoformat(a)).days
        for a, b in zip(z.pay, z.listing, strict=True)
    ]
    z["gain"] = 10 * z.opening * 0.9985 - 1000 - 20 * z.days / 365
    z["expected"] = z.gain * z.hands
    assert (z.expected - z.code.map(old)).abs().max() < 1e-7 and len(old) == 841
    z["stress"] = z.hands * (10 * z.opening * 0.9935 - 1000 - 40 * z.days / 365)
    z["time"] = z.expected - 1
    z["period"] = np.select(
        [z["sub"] < "2019", z["sub"] < "2022-06", z["sub"] < "2022-08"],
        ["early", "mid", "bridge"],
        "late",
    )
    return z


def signal(z):
    z = z.copy()
    tape = z.sort_values(["listing", "code"])
    for rule, col in [("A", "gain"), ("B", "expected")]:
        averages = tape[col].rolling(10).mean()
        # searchsorted(left) excludes the entire application day, even multiple listings.
        ix = tape.listing.searchsorted(z["sub"], side="left")
        z["avg" + rule] = np.where(ix >= 10, averages.to_numpy()[ix - 1], np.nan)
        z[rule] = (ix < 10) | (z["avg" + rule] > 0)
    z["seen"] = ix
    z["last"] = np.where(ix == 0, "", tape.listing.to_numpy()[ix - 1])
    assert (z["last"] < z["sub"]).all()
    return z


def describe(g):
    loss = g.opening.lt(100)
    out = {
        "n": len(g),
        "lots": g.hands.sum(),
        "below": loss.sum(),
        "belowLots": g.hands[loss].sum(),
        "belowNet": g.expected[loss].sum(),
        "perLot": g.gain.mean(),
        "weighted": g.expected.sum() / g.hands.sum(),
        "F": g.expected.sum(),
        "Fmean": g.expected.mean(),
        "min": g.code[g.expected.idxmin()],
        "max": g.code[g.expected.idxmax()],
    }
    for k in ["A", "B"]:
        keep = g[k]
        out[k] = {
            "paused": (~keep).sum(),
            "dates": g.loc[~keep, "sub"].nunique(),
            "net": g.expected[keep].sum(),
            "saved": -g.expected[~keep].sum(),
            "lossAvoided": -g.expected[~keep & g.expected.lt(0)].sum(),
            "missed": g.expected[~keep & g.expected.gt(0)].sum(),
        }
    return out


def inference(z, delta, ix):
    m = (
        pd.DataFrame({"m": z["sub"].str[:7], "y": delta})
        .groupby("m")
        .y.agg(["sum", "size"])
        .reindex(MONTHS, fill_value=0)
    )
    x, n = m["sum"].to_numpy(), m["size"].to_numpy()
    mean = x.sum() / n.sum()
    residual = x - mean * n
    v = residual @ residual + 2 * sum(
        (1 - i / 3) * (residual[i:] @ residual[:-i]) for i in (1, 2)
    )
    boot = residual[ix].sum(axis=1) / n[ix].sum(axis=1)
    return {
        "mean": mean,
        "t": x.sum() / np.sqrt(v),
        "p": (1 + int((boot >= mean).sum())) / 50000,
        "ci": (mean - np.quantile(boot, [0.975, 0.025])).tolist(),
    }


def compare(z, k, ref, ix):
    pick = z[k].astype(int) - ref
    delta = pick * z.expected
    checks = {
        "SH": delta[z.market == "SH"].sum(),
        "SZ": delta[z.market == "SZ"].sum(),
        "post": delta[z["sub"] >= "2019"].sum(),
        "late": delta[z.period == "late"].sum(),
        "drop": delta.sum() - delta.nlargest(5).sum(),
        "stress": (pick * z.stress).sum(),
        "time": (pick * z.time).sum(),
    }
    test = inference(z, delta, ix)
    return {
        **test,
        "checks": checks,
        "pass": bool(test["mean"] >= 1 and test["t"] >= 3 and min(checks.values()) > 0),
    }


def main():
    z = signal(panel())
    z.to_csv(HERE / "issues.csv", index=False)
    n = len(MONTHS)
    start = np.random.default_rng(383).integers(n, size=(49999, (n + 2) // 3))
    ix = (start[:, :, None] + np.arange(3)).reshape(len(start), -1)[:, :n] % n
    groups = {"all": describe(z)}
    for by in [z["sub"].str[:4], z.period, z.market]:
        groups.update({k: describe(g) for k, g in z.groupby(by)})
    tests = {}
    for k in ["A", "B"]:
        r = {"zero": compare(z, k, 0, ix), "full": compare(z, k, 1, ix)}
        r["p"] = max(r["zero"]["p"], r["full"]["p"])
        tests[k] = r
    prev = 0
    for i, k in enumerate(sorted(tests, key=lambda k: tests[k]["p"])):
        r = tests[k]
        prev = r["holm"] = max(prev, min(1.0, (2 - i) * r["p"]))
        r["watch"] = bool(
            groups["all"][k]["dates"] >= 30
            and groups["late"][k]["dates"] >= 10
            and r["holm"] <= 0.05
            and r["full"]["pass"]
            and r["zero"]["pass"]
        )
    obj = {
        "groups": groups,
        "tests": tests,
        "inputs": {
            str(p.relative_to(ARCH)): sha256(p.read_bytes()).hexdigest() for p in FILES
        },
    }
    (HERE / "results.json").write_text(
        json.dumps(obj, default=lambda x: x.item(), allow_nan=False, indent=2) + "\n"
    )
    for k, r in groups.items():
        print(
            k,
            r["n"],
            *[
                round(x, 2)
                for x in [
                    r["F"],
                    r["perLot"],
                    r["weighted"],
                    r["A"]["saved"],
                    r["B"]["saved"],
                ]
            ],
            r["A"]["paused"],
            r["B"]["paused"],
        )
    print(tests)


if __name__ == "__main__":
    main()
