"""Rebuild calendar, settlements and accounts directly from V5 responses."""

import gzip
import hashlib
import json
from datetime import date, timedelta
from decimal import Decimal

import numpy as np
import pandas as pd

from fetch301 import CACHE, DAY, FIRST, HERE, STOP, tasks

COUNT = (STOP - FIRST) // DAY


EXPECTED = {
    "BTC": "71c2fda2737b627418caf2731e88afab0d17d1398a4acf1c55066df804e67221",
    "ETH": "7be1b2fe1b77ed841bbe3af1dba9e3240ea5980e4f15f19154189671f87b0457",
}


def records(content, digest):
    # Response time changes on every request. Pin the returned market records too.
    data = json.loads(content)["result"]["list"]
    digest.update(json.dumps(data, sort_keys=True, separators=(",", ":")).encode())
    digest.update(b"\n")
    return data


def raw(c, manifest):
    digest = hashlib.sha256()
    funding = np.full(COUNT * 3, np.nan)
    mark = np.full(COUNT * 24, np.nan)
    bars = {k: np.full((COUNT * 288, 7), np.nan) for k in ("spot", "linear")}
    for (coin, k, l, r), m in zip(tasks(), manifest, strict=True):
        if coin != c:
            continue
        content = gzip.decompress((CACHE / f"{c}-{k}-{l}.json.gz").read_bytes())
        assert hashlib.sha256(content).hexdigest() == m["sha256"]
        for z in records(content, digest):
            t = int(z["fundingRateTimestamp"] if k == "fund" else z[0])
            if not l <= t < r:
                continue
            if k == "fund":
                funding[(t - FIRST) // 28800000] = int(
                    Decimal(z["fundingRate"]) * 100000000
                )
            elif k == "mark":
                mark[(t - FIRST) // 3600000] = float(z[1])
            else:
                bars[k][(t - FIRST) // 300000, :6] = z[1:]
    for chunk in json.loads(gzip.decompress((HERE / "patch.json.gz").read_bytes())):
        rows = chunk["rows"]
        if rows[0][0] != c:
            continue
        l = rows[0][2]
        body = gzip.decompress((CACHE / f"{c}-spot-1m-{l}.gz").read_bytes())
        assert hashlib.sha256(body).hexdigest() == chunk["sha256"]
        a = records(body, digest)
        d = {int(t[0]): t[1:] for t in a}
        for _, k, t, *expected in rows:
            v = np.array([d[t + i * 60000] for i in range(5)], dtype=float)
            b = bars[k][(t - FIRST) // 300000]
            assert np.isnan(b).all()
            b[:6] = (
                v[0, 0],
                v[:, 1].max(),
                v[:, 2].min(),
                v[-1, 3],
                v[:, 4].sum(),
                v[:, 5].sum(),
            )
            np.testing.assert_allclose(b[:6], np.array(expected, float), rtol=1e-10)
    quality = {}
    for k, b in bars.items():
        assert np.isfinite(b[:, :6]).all()
        o, h, l, cl, v, w, p = b.T
        p[:] = np.divide(w, v, where=v > 0, out=np.full(len(v), np.nan))
        tol = np.maximum(h * 1e-6, 0.05 if c == "BTC" else 0.005)
        miss = (
            (v <= 0)
            | (p > h + tol)
            | (p < l - tol)
            | (cl > h)
            | (cl < l)
            | (o > h)
            | (o < l)
        )
        quality[k] = {
            "zero": int((v <= 0).sum()),
            "conflict": int(((v > 0) & miss).sum()),
        }
        b[miss, 3:] = np.nan
    assert np.isfinite(mark).all() and np.isfinite(funding).all()
    assert digest.hexdigest() == EXPECTED[c], f"{c} market records changed"
    return bars["spot"], bars["linear"], funding, mark, quality


def audit(c, manifest, book, obs):
    s, p, f, m, quality = raw(c, manifest)
    assert len(f) == COUNT * 3
    fee = f * m[::8] * 1e-8
    sig = f.reshape(-1, 3).sum(axis=1) > 36000
    logs = []
    out = []
    path = [np.array([10000.0])]
    err = 0.0
    evt_error = 0.0
    for mode, h in [("normal", 17), ("delay", 18), ("double", 17), ("local", 17)]:
        capital = 10000.0
        blocked = -1
        orders = book[book["mode"] == mode]
        frames = obs[obs.hour == h]
        assert len(frames) == COUNT - 10
        j = 0
        for n, x in enumerate(frames.itertuples()):
            a, b = n * 288 + h * 12, (n + 10) * 288 + h * 12
            day = date(2021, 8, 1) + timedelta(days=n)
            assert x.day == str(day) and x.active == sig[n]
            if not np.isfinite(s[a, 6] + p[a, 6]):
                assert x.missIn
                continue
            if not np.isfinite(s[b, 6] + p[b, 6]):
                assert x.missOut
                b += 12
            assert np.isfinite(s[b, 6] + p[b, 6])
            mult = 2 if mode == "double" else 1
            spot = 0.00115 * mult
            perp = (0.0007 if mode == "local" else 0.00065) * mult
            carry = sum(fee[3 * (n + 1) : 3 * (n + 11)])
            # Post each cash movement separately.
            unit = (
                -s[a, 6] * (1 + spot)
                + s[b, 6] * (1 - spot)
                + p[a, 6] * (1 - perp)
                - p[b, 6] * (1 + perp)
                + carry
            )
            if mode != "local":
                evt_error = max(
                    evt_error,
                    abs(
                        unit * 0.35 / m[n * 24 + 16]
                        - (x.double if mode == "double" else x.net)
                    ),
                )
            if n <= blocked or not sig[n]:
                continue
            scale = 100 if mode == "local" and c == "ETH" else 1000
            q = int(capital * 0.35 / m[n * 24 + 16] * scale) / scale
            order = orders.iloc[j]
            assert (
                order.date == str(day)
                and order.quantity == q
                and order.exit == str(day + timedelta(days=10))
            )
            err = max(
                err, abs(order.pnl - q * unit), abs(order.nav - (capital + q * unit))
            )
            if mode == "normal":
                times = np.arange(a, b)
                accrued = np.where(times % 96 == 0, fee[times // 96], 0.0).cumsum()
                values = capital + q * (
                    s[times, 3]
                    - s[a, 6] * (1 + spot)
                    + p[a, 6] * (1 - perp)
                    - p[times, 3]
                    + accrued
                )
                present = np.isfinite(values)
                path.extend([values[present], np.array([capital + q * unit])])
                delayed = q * (
                    unit
                    + (p[a + 1, 6] - p[a, 6]) * (1 - perp)
                    - (p[b + 1, 6] - p[b, 6]) * (1 + perp)
                )
                logs.append(
                    [
                        c,
                        order.date,
                        order.exit,
                        q,
                        carry,
                        q * unit,
                        delayed,
                        int(sum(~present)),
                        order.volumeShare,
                    ]
                )
                for side, start, length in [("buy", a, 12), ("sell", b, 84)]:
                    for i in range(start, start + length):
                        out.append(
                            [
                                c,
                                order.date,
                                side,
                                i - start,
                                s[i, 6],
                                p[i, 6],
                                s[i, 4],
                                p[i, 4],
                            ]
                        )
            capital += q * unit
            j += 1
            blocked = n + 10
        assert len(orders) == j
    assert evt_error < 1e-11 and err < 1e-6
    curve = np.concatenate(path)
    log = pd.DataFrame(
        logs,
        columns=[
            "coin",
            "date",
            "exit",
            "quantity",
            "unitFunding",
            "pnl",
            "lag",
            "missing",
            "share",
        ],
    )
    diag = {
        "quality": quality,
        "maxReturnError": evt_error,
        "maxPnlError": err,
        "missing": int(log.missing.sum()),
        "dd": float((curve / np.maximum.accumulate(curve) - 1).min()),
        "latePnl": log.lag.sum(),
        "lateN": int(log.lag.count()),
        "overOne": int(sum(log.share > 0.01)),
        "overFull": int(sum(log.share > 1)),
    }
    return diag, log, out


def run():
    manifest = json.loads((HERE / "sources.json").read_text())
    book = pd.read_csv(HERE / "orders.csv.gz")
    obs = pd.read_csv(HERE / "events.csv.gz")
    output = {}
    logs = []
    rows = []
    for c in ["BTC", "ETH"]:
        output[c], l, q = audit(c, manifest, book[book.coin == c], obs[obs.coin == c])
        logs.append(l)
        rows.extend(q)
        print(c, output[c], flush=True)
    (HERE / "audit.json").write_text(
        json.dumps(output, indent=2, allow_nan=False) + "\n"
    )
    pd.concat(logs).to_csv(HERE / "audit.csv", index=False)
    pd.DataFrame(
        rows, columns=["coin", "date", "side", "offset", "spot", "perp", "volS", "volP"]
    ).to_csv(
        HERE / "windows.csv.gz", index=False, compression={"method": "gzip", "mtime": 0}
    )


if __name__ == "__main__":
    run()
