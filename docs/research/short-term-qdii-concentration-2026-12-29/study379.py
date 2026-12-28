"""L-379. Same-index transfer and overlapping-window influence diagnostics."""

import gzip
import hashlib
import json
import sys
from pathlib import Path
from statistics import mean
from types import SimpleNamespace

import numpy as np

HERE = Path(__file__).resolve().parent
PREV = HERE.with_name("short-term-qdii-stale-2026-12-29")
sys.path.insert(0, str(PREV))
import study378 as prior
import timing378

lib = prior.lib
base = prior.base
OLD = ("513520", "513000")
NEW = ("513880", "159866")


def build():
    assert (
        hashlib.sha256((PREV / "events.json.gz").read_bytes()).hexdigest()
        == "b3960a56059e212563e3cdfbda23f9603fd9bf44f1e6ad75e90498d44a61bc15"
    )
    archive = lib.read(PREV, "events")
    out = {c: archive[c] for c in OLD}
    raw = lib.read(HERE, "prices")
    raw["510300"] = lib.read(lib.OLD, "prices")["510300"]
    m = SimpleNamespace(
        days=[r[0] for r in raw["510300"]["rows"] if r[0] >= "2022-05-31"],
        p={},
        limits={},
    )
    for c in NEW:
        assert not raw[c]["actions"]["splits"] and not raw[c]["actions"]["dividends"]
        bars = [r for r in raw[c]["rows"] if r[0] >= m.days[0]]
        assert [r[0] for r in bars] == m.days and all(float(r[5]) > 0 for r in bars)
        m.p[c] = [(None, lib.milli(r[2])) for r in bars]
        m.limits[c] = [None] + [
            ((p * 9 + 5) // 10, (p * 11 + 5) // 10) for _, p in m.p[c][:-1]
        ]
    start = m.days.index("2022-06-01")
    ev = lib.read(HERE, "evidence")
    details = json.loads((HERE / "halts.json").read_text())
    assert all(x["tag"] == "morning" for x in details.values())
    normal, strict = base.dates(ev, details)
    for c in NEW:
        ids = base.signals(m.days, ev[c]["notices"])
        close = {r[0]: r[2] for r in raw[c]["rows"]}

        def signal(i, c=c, close=close):
            d = m.days[i]
            return prior.signal(c, d, close.get(d), ev[c]["nav"].get(d))

        rows = []
        for i in range(start + 3, len(m.days) - 6):
            m.closed = normal
            v = base.trade(m, c, i)
            m.closed = strict
            stress = base.trade(m, c, i)
            prem, high = signal(i - 3)
            v.update(
                date=m.days[i],
                warning=i in ids,
                source=m.days[i - 3],
                premium=prem,
                high=high,
                older=signal(i - 5)[1] if i >= start + 5 else None,
                strict=stress["gain"],
                strictStatus=stress["status"],
            )
            rows.append(v)
        out[c] = rows
    days = m.days[start + 3 :]
    assert all([r["date"] for r in rows] == days[:-6] for rows in out.values())
    return days, out


def episodes(rows):
    runs = []
    last = -10
    for i, r in enumerate(rows):
        if not r["high"]:
            continue
        if i - last > 5:
            runs.append([])
        runs[-1].append(r)
        last = i
    segments = [
        {
            "first": v[0]["date"],
            "last": v[-1]["date"],
            "n": len(v),
            "gain": mean(r["gain"] for r in v),
        }
        for v in runs
    ]
    return {
        "rows": segments,
        "average": mean(v["gain"] for v in segments),
        "longest": max(segments, key=lambda x: x["n"]),
    }


def peer_sample(data, c):
    peers = []
    for i, r in enumerate(data[c]):
        if not r["high"]:
            continue
        group = [v[i] for v in data.values()]
        if all(x["status"] == "sold" and x["late"] == 0 for x in group):
            assert len({(x["entry"], x["exit"]) for x in group}) == 1
            avg = mean(v[i]["free"] for k, v in data.items() if k != c)
            peers.append([r["free"], avg, r["free"] - avg])
    return {
        "n": len(peers),
        "own": mean(x[0] for x in peers),
        "other": mean(x[1] for x in peers),
        "relative": mean(x[2] for x in peers),
    }


def exposed(entry, end, a, b):
    return (entry < b) & (end >= a)


def accounts(rows, drop):
    # A removed trade still occupies the original slot, even after a delayed exit.
    return prior.phases(
        [dict(r, gain=0.0) if cut else r for r, cut in zip(rows, drop, strict=True)]
    )


def scan(rows, days, width):
    idx = {d: i for i, d in enumerate(days)}
    entry = np.array([idx[r["entry"]] for r in rows])
    end = np.array(
        [idx[r["exit"]] if "exit" in r else i + 6 for i, r in enumerate(rows)]
    )
    high = np.array([bool(r["high"]) for r in rows])
    low = np.array([r["high"] is False for r in rows])
    gain = np.array([r["gain"] for r in rows])
    free = np.array([r["free"] for r in rows])
    curve = []
    for a in range(2, len(days) - width + 1):
        b = a + width - 1
        keep = ~exposed(entry, end, a, b)
        selected = keep & high
        avg = float(gain[selected].mean())
        curve.append(
            {
                "start": days[a],
                "end": days[b],
                "n": int(selected.sum()),
                "gain": avg,
                "free": float(free[selected].mean()),
                "diff": avg - float(gain[keep & low].mean()),
            }
        )
    minima = {k: min(curve, key=lambda x: x[k]) for k in ["gain", "free", "diff"]}
    worst = minima["gain"]
    cut = exposed(entry, end, idx[worst["start"]], idx[worst["end"]])
    return {"minima": minima, "phases": accounts(rows, cut), "curve": curve}


def run():
    days, data = build()
    tests = json.loads((PREV / "results.json").read_text())
    for c in NEW:
        tests[c] = prior.assessment(c, data[c])
    base.holm(tests)
    joint = [
        r[0]["date"]
        for r in zip(*data.values(), strict=True)
        if all(x["high"] for x in r)
    ]
    out = {
        "joint": joint,
        "holm": {c: [v["p"], v["holm"]] for c, v in tests.items()},
        "funds": {},
    }
    for c, rows in data.items():
        s = tests[c]
        check = {str(w): scan(rows, days, w) for w in (1, 20)}
        robust = all(v[k] > 0 for k, v in check["20"]["minima"].items())
        out["funds"][c] = {
            "test": s,
            "timing": timing378.decompose(rows, s["phases"], c),
            "legacyCriteria": prior.passed(s),
            "robust": robust,
            "newWatch": c in NEW and prior.passed(s) and robust,
            "episodes": episodes(rows),
            "peers": peer_sample(data, c),
            "stress": check,
        }
        print(c, s["high"], s["t"], s["holm"], prior.passed(s), robust)
    (HERE / "events.json.gz").write_bytes(
        gzip.compress(
            json.dumps(
                {c: data[c] for c in NEW}, separators=(",", ":"), allow_nan=False
            ).encode(),
            mtime=0,
        )
    )
    (HERE / "results.json").write_text(
        json.dumps(out, allow_nan=False, separators=(",", ":")) + "\n"
    )


if __name__ == "__main__":
    run()
