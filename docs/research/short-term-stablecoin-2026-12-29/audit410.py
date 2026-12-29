"""Aggregate the exchange's one-minute file and replay decisions in a sequential loop."""

import hashlib
import json
import sys
from datetime import UTC, datetime
from pathlib import Path

import numpy as np
import pandas as pd
from source410 import ROOT


def rebuild(work, s):
    path = work / s["name"]
    with path.open("rb") as f:
        assert hashlib.file_digest(f, "sha256").hexdigest() == s["sha256"]
    parts = []
    for d in pd.read_csv(
        path,
        names=["t", "o", "h", "l", "c", "v", "n"],
        chunksize=300000,
        float_precision="round_trip",
    ):
        assert (d.t % 60 == 0).all()
        parts.append(aggregate(d))
    x = aggregate(pd.concat(parts, ignore_index=True))
    y = pd.read_csv(
        work / s["name"].replace("_1.csv", "_5.csv"),
        names=x.columns,
        float_precision="round_trip",
    )
    assert np.array_equal(x.t, y.t)
    assert np.array_equal(x[["o", "h", "l", "c", "n"]], y[["o", "h", "l", "c", "n"]])
    np.testing.assert_allclose(x.v, y.v, atol=1e-7, rtol=1e-9)
    return x[x.t >= 1514764800]


def aggregate(d):
    return (
        d.groupby((d.t // 300 * 300).rename("t"))
        .agg(
            {"o": "first", "h": "max", "l": "min", "c": "last", "v": "sum", "n": "sum"}
        )
        .reset_index()
    )


def stamp(t):
    return datetime.fromtimestamp(t, UTC).strftime("%Y-%m-%d %H:%M")


def replay(d, orders, threshold):
    stop = int(d.t.iloc[-1]) + 300 - 97 * 3600
    state = "arm"
    cursor = 0
    signal = 0
    rec = {}
    for t, op, hi, lo, close, _, _ in d.itertuples(index=False, name=None):
        if state == "wait":
            if t < signal + 600:
                continue
            if t == signal + 600:
                assert op == rec["buy"] and rec["entry"] == stamp(t)
                state = "hold"
                expiry = t + 72 * 3600
                paid = op * 1.002 * 1.0005
                floor = lo
                continue
            assert t > signal + 600 and rec["reason"] == "miss"
            state = "arm"
        if state == "hold":
            if t < expiry:
                floor = min(floor, lo)
                if hi <= threshold:
                    continue
                assert rec["reason"] == "target"
                out = 0.998
            else:
                assert rec["reason"] == "timeout" and t <= expiry + 86400
                out = op * 0.998 * 0.9995
            assert (
                stamp(t) == rec["exit"]
                and abs(out / paid - 1 - rec["net"]) < 1e-12
                and rec["low"] == floor
            )
            state = "arm"
            continue
        if state == "arm" and close >= 0.999:
            state = "ready"
        if state == "ready" and t <= stop and close < 0.99:
            signal = t
            rec = orders[cursor]
            cursor += 1
            assert rec["signal"] == stamp(t) and rec["price"] == close
            state = "wait"
    assert cursor == len(orders) and state in ("arm", "ready")


def main(work):
    r = json.loads((ROOT / "results.json").read_text())
    for s in json.loads((ROOT / "minutes.json").read_text())["files"]:
        k = s["name"].split("USD_")[0]
        d = rebuild(work, s)
        assert len(d) == r[k]["summary"]["bars"]
        replay(d, r[k]["orders"], 1.0)
        replay(d, r[k]["strict"], 1.001)
        print(k, len(d), len(r[k]["orders"]), flush=True)


if __name__ == "__main__":
    main(Path(sys.argv[1]))
