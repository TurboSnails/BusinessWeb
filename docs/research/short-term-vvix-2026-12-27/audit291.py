"""Separate pandas reproduction of matches and portfolios. Pass a directory with Cboe *_History exports renamed VIX.csv and VVIX.csv for source checks."""

import gzip
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
LAB = HERE.parent
SRC = LAB / "short-term-bond-end-2026-12-25/data"


def read(k):
    return json.loads(gzip.decompress((SRC / (k + ".json.gz")).read_bytes()))


def panel():
    days = pd.Index(read("calendar")["days"]["XNYS"])
    days = days[(days >= "2012-03-14") & (days <= "2026-11-27")]
    df = pd.read_csv(HERE / "vol.csv", index_col=0).reindex(days)
    for k in ("SPY", "TLT"):
        q = pd.DataFrame(read(k)["rows"]).T.reindex(days)
        cash = (
            json.loads(
                (LAB / "short-term-mix-rebalance-2026-12-26/spy.json").read_bytes()
            )["cash"]
            if k == "SPY"
            else read("cash")[k]["div"]
        )
        df[k + "a"] = q[0]
        df[k + "b"] = q[1]
        df[k + "c"] = pd.Series(cash).reindex(days, fill_value=0)
        df[k] = (q[1] + df[k + "c"] - q[1].shift()) / q[1].shift() * 100
    df["dv"] = df.VIX.pct_change(fill_method=None) * 20
    df["dw"] = df.VVIX.diff()
    df["level"] = df.VIX * 0.2
    return df


def verify(df, path):
    out = {}
    for ticker in ["VIX", "VVIX"]:
        f = path / (ticker + ".csv")
        s = pd.read_csv(f, index_col=0).iloc[:, -1]
        s.index = pd.to_datetime(s.index, format="%m/%d/%Y").strftime("%Y-%m-%d")
        assert s.index.is_unique
        v = s.reindex(df.index)
        mismatch = df.index[~np.isclose(v, df[ticker], equal_nan=True)].tolist()
        out[ticker] = {
            "sha256": hashlib.sha256(f.read_bytes()).hexdigest(),
            "quotes": int(v.count()),
            "different": mismatch,
        }
    (HERE / "source.json").write_text(json.dumps(out, indent=2) + "\n")
    print(out)


def describe(part):
    ordered = part.sort_values("net")
    return {
        "n": len(part),
        "net": part.net.mean(),
        "delta": part["diff"].mean(),
        "worst": ordered.head(5)[["signal", "net"]].to_dict("records"),
        "best": ordered.tail(5)[["signal", "net"]].to_dict("records"),
    }


def close(x, y):
    np.testing.assert_allclose(x, y, rtol=1e-10, atol=1e-7)


def check(df, rows, stats, key):
    k = key[-3:]
    sg = 1 if key.startswith("up") else -1
    x = df.iloc[:-6]
    days = x.index[(x.dv * sg > 0) & (x.dw * sg < 0)]
    cand = np.flatnonzero((x.dv * sg > 0) & (x.dw * sg > 0))
    frame = pd.DataFrame(rows)
    assert days.tolist() == frame.signal.tolist()
    f = x[["level", "dv", "SPY", "TLT"]].to_numpy()
    o, b, c = (df[k + j] for j in "abc")

    def forward(delay, fee):
        div = c.rolling(4).sum().shift(-5 - delay)
        factor = (
            ((1 - fee) * b.shift(-5 - delay) + div) / o.shift(-1 - delay) / (1 + fee)
        )
        return (factor.to_numpy() - 1) * 10000

    gross = forward(0, 0)
    net = forward(0, 0.0005)
    late = forward(1, 0.0005)
    late0 = forward(1, 0)
    heavy = forward(0, 0.001)
    ids = df.index.get_indexer(days)
    close(frame.net, net[ids])
    close(frame.gross, gross[ids])
    close(frame.gap, (((o + c) / b.shift() - 1).shift(-1) * 10000).loc[days])
    for i, r in zip(ids, rows, strict=True):
        assert (
            r["i"] == i and r["buy"] == df.index[i + 1] and r["sell"] == df.index[i + 5]
        )
        choices = cand[
            (cand >= i - 252) & (cand <= i + 252) & ((cand < i - 5) | (cand > i + 5))
        ]
        dist = np.linalg.norm(f[choices] - f[i], axis=1)
        ranking = choices[np.argsort(dist, kind="stable")]
        for col in ["peers", "past"]:
            left = ranking if col == "peers" else ranking[ranking < i]
            chosen = []
            while len(left) and len(chosen) < 3:
                j = left[0]
                chosen.append(j)
                left = left[abs(left - j) > 5]
            assert r[col] == chosen
        if "prior" in r:
            close(r["prior"], net[i] - gross[r["past"]].mean())
    peers = np.array(frame.peers.tolist())
    ref = gross[peers].mean(1)
    close(frame.control, ref)
    close(frame["diff"], net[ids] - ref)
    close(frame.delayed, late[ids] - late0[peers].mean(1))
    close(frame.double, heavy[ids] - ref)
    close(frame.equal, net[ids] - net[peers].mean(1))
    scores = np.zeros(len(df))
    scores[ids] = net[ids] - net[ids].mean()
    times = np.bincount(peers.ravel(), minlength=len(df))
    scores -= np.nan_to_num(gross - ref.mean()) * times / 3
    sums = np.convolve(scores, np.ones(21))
    se = np.linalg.norm(sums) / np.sqrt(21) / len(days)
    close([stats["se"], stats["t"]], [se, (net[ids] - ref).mean() / se])
    nav = [1.0]
    invested = 0
    for i, r in zip(ids, rows, strict=True):
        if i < invested:
            assert "equity" not in r
            continue
        invested = i + 5
        idx = slice(i + 1, i + 6)
        val = (b.iloc[idx] * 0.9995 + c.iloc[idx].cumsum() - c.iloc[i + 1]) / (
            o.iloc[i + 1] * 1.0005
        )
        nav.extend(nav[-1] * val.to_numpy())
        close(nav[-1], r["equity"])
    close(stats["account"]["end"], nav[-1])
    close(stats["account"]["drawdown"], np.min(nav / np.maximum.accumulate(nav) - 1))
    used = frame.equity.notna()
    assert used.sum() == stats["account"]["n"]
    byyear = []
    for yr, part in frame.groupby(frame.signal.str[:4]):
        include = part.equity.notna()
        byyear.append(
            {
                "year": yr,
                "used": int(include.sum()),
                "skipped": int((~include).sum()),
                "accountReturn": float((1 + part.net[include] / 10000).prod() - 1),
            }
        )
    return {
        "verified": len(frame),
        "taken": describe(frame[used]),
        "skipped": describe(frame[~used]),
        "years": byyear,
    }


if __name__ == "__main__":
    df = panel()
    if len(sys.argv) > 1:
        verify(df, Path(sys.argv[1]))
    stats = json.loads((HERE / "results.json").read_bytes())["rules"]
    orders = json.loads(gzip.decompress((HERE / "trades.json.gz").read_bytes()))
    assert df.index.tolist() == orders["days"]
    result = {k: check(df, v, stats[k], k) for k, v in orders["events"].items()}
    for k, v in result.items():
        print(
            k,
            *[
                (v[p]["n"], round(v[p]["net"], 3), round(v[p]["delta"], 3))
                for p in ["taken", "skipped"]
            ],
        )
    (HERE / "audit.json").write_text(
        json.dumps(result, indent=2, allow_nan=False) + "\n"
    )
