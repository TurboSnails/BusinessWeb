"""Convert four pinned ETF tapes to causal pre-trade aggregates and execution slices."""

import hashlib
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "short-term-cny-minute-2026-12-25"
STATS = HERE.parent / "short-term-etf-intraday-2026-12-25"
sys.path[:0] = [str(PREV), str(STATS)]
import data203
import stats200

read = data203.read
write = data203.write
hac = stats200.hac
resample = stats200.resample
SHA = {
    **data203.SHA,
    "159915": "4906bc8a070c398e5dfb140ea82ce9b4c56927eade3ce4853a94eb691a085fff",
    "588000": "0b561c3bff829cc00de504f936d58134b43d793815b6033979a25abcf3d9c555",
}
CODES = list(SHA)
START = "2015-05-04"
END = "2026-08-20"
HOURS = [f"{m // 60:02d}:{m % 60:02d}" for m in (*range(570, 691), *range(781, 901))]
SLICE = [HOURS.index(f"14:{m}") for m in [*range(16, 26), *range(36, 56)]]
TAPE = HERE / "tape.npz"
PANEL = HERE / "signals.csv.gz"


def daily():
    raw = read(data203.DAILY)
    days = [d for d, *_ in raw["kline"]["510300_fqt0"] if START <= d <= END]
    assert days == sorted(set(days))
    px = {
        k: {d: tuple(round(1000 * v) for v in a) for d, *a in raw["kline"][k + "_fqt0"]}
        for k in CODES
    }
    cash = {
        k: {
            x["ex"]: (round(100 * x["per10"]), x["pay"])
            for x in raw["fhsp"][k]["dividends"]
        }
        for k in CODES
    }
    assert [
        (k, s["date"])
        for k in CODES
        for s in raw["fhsp"][k]["splits"]
        if max(START, min(px[k])) <= s["date"] <= END
    ] == [("510500", "2022-08-26")]
    return days, px, cash


def raw_path(k):
    cache = data203.CACHE
    cache.mkdir(exist_ok=True)
    p = cache / (k + ".parquet")
    if not p.exists():
        exchange = "SZ" if k.startswith("1") else "SH"
        url = f"https://huggingface.co/datasets/neigezhu/china-etf-1min-ohlcv/resolve/{data203.VERSION}/data/etf_1m/{exchange}/{k}.parquet"
        subprocess.run(
            ["curl", "--max-time", "120", "--retry", "2", "-fsSL", url, "-o", str(p)],
            check=True,
        )
    assert hashlib.sha256(p.read_bytes()).hexdigest() == SHA[k]
    return p


def source(k, days):
    x = pd.read_parquet(raw_path(k))
    assert (
        x.symbol.eq(k).all()
        and x.timestamp.is_monotonic_increasing
        and x.timestamp.is_unique
    )
    x = x.loc[x.timestamp >= START]
    start = days.index(x.timestamp.iloc[0].date().isoformat())
    n = len(days) - start
    assert len(x) == n * 241
    t = x.timestamp.to_numpy(dtype="datetime64[m]").reshape(n, 241)
    assert (
        t[:, 0].astype("datetime64[D]") == np.array(days[start:], dtype="datetime64[D]")
    ).all()
    assert np.array_equal(
        t,
        t[:, 0].astype("datetime64[D]")[:, None]
        + np.array(
            [int(h[:2]) * 60 + int(h[3:]) for h in HOURS], dtype="timedelta64[m]"
        ),
    )
    mat = x[["open", "high", "low", "close", "volume", "turnover"]].to_numpy()
    assert np.isfinite(mat).all()
    a = np.zeros((len(days), 241, 6), dtype=np.int64)
    a[start:] = (
        np.rint(mat * [1000, 1000, 1000, 1000, 1, 100])
        .astype(np.int64)
        .reshape(n, 241, 6)
    )
    return start, a


def good(a):
    o, h, l, c, v, z = a.transpose(2, 0, 1)
    return (
        (v > 0)
        & (l > 0)
        & (l <= o)
        & (l <= c)
        & (h >= o)
        & (h >= c)
        & (z * 10 >= (l - 1) * v)
        & (z * 10 <= (h + 1) * v)
    )


def features(a):
    assert a.shape[1:] == (206, 6)
    ok = good(a)
    chg = np.diff(a[:, :, 3], axis=1)
    paired = ok[:, 1:] & ok[:, :-1]
    up = paired & (chg > 0)
    down = paired & (chg < 0)
    money = a[:, 1:, 5]
    return pd.DataFrame(
        {
            "p0": a[:, 0, 3],
            "p1": a[:, -1, 3],
            "valid": ok[:, 0] & ok[:, -1],
            "pairs": paired.sum(1),
            "nu": up.sum(1),
            "nd": down.sum(1),
            "u": (chg * up).sum(1),
            "d": -(chg * down).sum(1),
            "vu": (money * up).sum(1),
            "vd": (money * down).sum(1),
            "amount": (money * ok[:, 1:]).sum(1),
        }
    )


def classify(k, x, ds):
    x = x.copy()
    x["median"] = (
        x.amount.where(x.amount > 0).shift(1).rolling(20, min_periods=18).median()
    )
    x["eligible"] = (
        x.valid & (x.pairs >= 150) & (x.nd >= 10) & (x.nu >= 10) & x["median"].notna()
    )
    x.loc[x.index[:20], "eligible"] = False
    if k == "510500":
        x.loc[np.array(ds) == "2022-08-26", "eligible"] = False

    # Products may exceed int64. Compare with Python integers.
    def label(r):
        if r.eligible and r.p1 < r.p0 and r.amount >= r.median:
            diff = int(r.d) * int(r.vu) - int(r.u) * int(r.vd)
            if diff:
                return "L" if diff < 0 else "H"
        return "-"

    x["signal"] = [label(r) for r in x.itertuples()]
    x["asset"] = k
    x["date"] = ds
    return x


def capture():
    ds, px, _ = daily()
    saved = {}
    frames = []
    audit = {}
    for k in CODES:
        start, a = source(k, ds)
        saved[k] = a[:, SLICE]
        x = classify(k, features(a[start:, 5:211]), ds[start:])
        frames.append(x)
        ok = good(a)
        empty = []
        outside = []
        opening = []
        for i, d in enumerate(ds[start:], start):
            if not ok[i].any():
                empty.append(d)
                assert not x.iloc[i - start].eligible
                continue
            o, _c, h, l = px[k][d]
            z = a[i, ok[i]]
            if z[:, 1].max() > h + 1 or z[:, 2].min() < l - 1:
                outside.append(d)
            if abs(z[0, 0] - o) > 1:
                opening.append(d)
        audit[k] = {
            "first": ds[start],
            "days": len(x),
            "bars": len(x) * 241,
            "empty": empty,
            "outside": outside,
            "opening": opening,
            "invalid_positive": int((~ok & (a[:, :, 4] > 0)).sum()),
            "eligible": int(x.eligible.iloc[:-5].sum()),
        }
        print(
            k,
            {f: v if not isinstance(v, list) else len(v) for f, v in audit[k].items()},
            x.iloc[:-5].signal.value_counts().to_dict(),
        )
    pd.concat(frames).to_csv(
        PANEL, index=False, compression={"method": "gzip", "mtime": 0}
    )
    np.savez_compressed(TAPE, **saved)
    write(HERE / "audit.json", audit)


if __name__ == "__main__":
    capture()
