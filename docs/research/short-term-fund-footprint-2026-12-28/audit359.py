"""Cross-check holdings direction via raw records and ordinary least squares.
Recompute the morphology and returns from daily bars without the research engine."""

import gzip
import hashlib
import json
import sys

import numpy as np
import pandas as pd

from fetch359 import DATES, HERE

sys.path.insert(0, str(HERE.parents[2] / "research-py"))
from factorlab import store


def rates(x):
    enough = np.isfinite(x).sum(1) >= 10
    amt = np.zeros(len(x))
    amt[enough] = np.nanmedian(x[enough], axis=1)
    return np.select(
        [amt >= 1e9, amt >= 2e8, amt >= 5e7], [0.0005, 0.001, 0.002], default=0.004
    )


def check_prices(df):
    path = store.market_dir("cn") / "prices.parquet"
    end = min(store.lockbox_start("cn"), pd.Timestamp("2023-11-01"))
    bounds = [("date", ">=", pd.Timestamp("2010-11-01")), ("date", "<", end)]
    dates = pd.DatetimeIndex(
        pd.read_parquet(path, columns=["date"], filters=bounds).date.unique()
    ).sort_values()
    t = dates.searchsorted(pd.to_datetime(DATES), side="right") - 1
    keep = dates[np.unique(np.r_[t, (t[1:, None] + np.arange(-20, 27)).ravel()])]
    data = pd.read_parquet(
        path,
        columns=[
            "code",
            "date",
            "ref_close",
            "open",
            "close",
            "open_adj",
            "close_adj",
            "volume",
            "amount",
            "is_st",
            "is_suspended",
        ],
        filters=bounds + [("date", "in", keep)],
    )
    assert data.date.max() < end and not data.duplicated(["date", "code"]).any()
    dateset = data.set_index(["code", "date"])
    totals = []
    for q, p in enumerate(DATES[1:], 1):
        x = df[df.period == p]
        times = dates[t[q] + np.arange(-20, 27)]
        assert x.day.eq(times[20].date().isoformat()).all()
        b = dateset.reindex(pd.MultiIndex.from_product([x.code, times]))

        def mat(name, b=b, x=x, times=times):
            return b[name].to_numpy(float).reshape(len(x), len(times))

        o = mat("open")
        c = mat("close")
        v = mat("volume")
        live = (v > 0) & (mat("is_suspended") == 0) & (o > 0) & (c > 0)
        assert live[:, 10:21].all()
        pos = neg = rise = fall = up = down = 0
        for k in range(11, 21):
            a = c[:, k] > o[:, k]
            d = c[:, k] < o[:, k]
            pos = pos + a
            neg = neg + d
            rise = rise + (a & (v[:, k] > v[:, k - 1]))
            fall = fall + (d & (v[:, k] < v[:, k - 1]))
            up = up + a * v[:, k]
            down = down + d * v[:, k]
        assert (pos == x.pos).all() and (neg == x.neg).all()
        assert (pos >= 3).all() and (neg >= 3).all()
        signal = (
            (3 * rise >= 2 * pos)
            & (3 * fall >= 2 * neg)
            & (10 * up * neg >= 13 * down * pos)
        )
        np.testing.assert_array_equal(signal, x.hit)
        prev = (
            dateset["close_adj"]
            .reindex(pd.MultiIndex.from_product([x.code, [dates[t[q - 1]]]]))
            .to_numpy(float)
        )
        adj = mat("close_adj")
        np.testing.assert_allclose(
            adj[:, 10] / np.where(prev > 0, prev, np.nan) - 1, x.early
        )
        np.testing.assert_allclose(adj[:, 20] / adj[:, 10] - 1, x.recent)
        np.testing.assert_allclose(c[:, 20], x.raw)
        main = np.where(mat("is_st") == 1, 0.05, 0.10)
        main[x.code.str.startswith("68").to_numpy()] = 0.20
        main[
            np.ix_(
                x.code.str.startswith("30").to_numpy(),
                times >= pd.Timestamp("2020-08-24"),
            )
        ] = 0.20
        ref = mat("ref_close")
        buy = live[:, 21] & (
            o[:, 21]
            < np.floor(100 * ref[:, 21] * (1 + main[:, 21]) + 0.500001) / 100 - 0.0049
        )
        valid = live & (o > np.floor(100 * ref * (1 - main) + 0.500001) / 100 + 0.0049)
        due = valid[:, 26:]
        stuck = ~due.any(1)
        k = np.where(stuck, 46, 26 + due.argmax(1))
        st = np.where(~buy, 1, np.where(stuck, 2, 0))
        np.testing.assert_array_equal(st, x.status)
        i = np.arange(len(x))
        a = mat("amount")
        op = mat("open_adj")
        out = np.where(
            stuck, pd.DataFrame(adj).ffill(axis=1).to_numpy()[:, -1], op[i, k]
        )
        y = out / np.where(buy, op[:, 21], np.nan)
        np.testing.assert_allclose(np.where(buy, y - 1, 0), x.gross, atol=1e-12)
        s0 = rates(a[:, 1:21])
        s1 = rates(a[i[:, None], k[:, None] + np.arange(-20, 0)])
        for slip, name in [(1, "net"), (2, "stress")]:
            pnl = (
                y
                * np.where(stuck, 1, 1 - 0.00126 - slip * s1)
                / (1 + 0.00026 + slip * s0)
                - 1
            )
            np.testing.assert_allclose(np.where(buy, pnl, 0), x[name], atol=1e-12)
        totals.append(len(x))
    return sum(totals)


def regress(df):
    # Deliberately reconstruct the cross-sections without using study359's join or projection.
    raw = json.loads(gzip.decompress((HERE / "funds.json.gz").read_bytes()))
    book = []
    for d in raw:
        m = {}
        for r in d["rows"]:
            a = r["TOTALSHARES_RATIO"]
            if (
                a
                and 0 < a <= 100
                and (r["TOTAL_SHARES"] or 0) > 0
                and (r["HOULD_NUM"] or 0) > 0
            ):
                m[r["SECUCODE"]] = a
        book.append(m)
    stats = json.loads((HERE / "results.json").read_text())
    coeff = []
    for i, s in enumerate(stats["rows"], 1):
        d = df[df.period == s["period"]].dropna(subset=["early"]).copy()
        symbols = d.code + np.where(d.code.str.startswith("6"), ".SH", ".SZ")
        d["a"] = symbols.map(book[i - 1])
        d["b"] = symbols.map(book[i])
        d = d.dropna()
        assert len(d) == s["current"]["n"] and d.hit.sum() == s["current"]["hits"]
        rank = d[["early", "recent", "cap", "a"]].rank()
        design = np.column_stack(
            [
                d.hit.astype(float),
                np.ones(len(d)),
                d.pos,
                d.neg,
                rank / len(d),
                pd.get_dummies(d.industry, drop_first=True, dtype=float),
            ]
        )
        beta = np.linalg.pinv(design) @ ((d.b > d.a) * 100).to_numpy()
        np.testing.assert_allclose(beta[0], s["current"]["increase"], atol=1e-9)
        coeff.append(float(beta[0]))
    np.testing.assert_allclose(
        np.mean(coeff), stats["totals"]["current"]["increase"], atol=1e-9
    )
    return coeff


if __name__ == "__main__":
    rows = pd.read_csv(
        HERE / "trades.csv.gz", dtype={"code": str}, float_precision="round_trip"
    )
    if "stakes" not in sys.argv:
        n = check_prices(rows)
        print("daily validated", n, flush=True)
        (HERE / "daily.json").write_text(
            json.dumps(
                {
                    "rows": n,
                    "hits": int(rows.hit.sum()),
                    "sha256": hashlib.sha256(
                        (HERE / "trades.csv.gz").read_bytes()
                    ).hexdigest(),
                },
                indent=2,
            )
            + "\n"
        )
    if "quotes" not in sys.argv:
        z = regress(rows)
        print("average beta", np.mean(z))
        (HERE / "betas.json").write_text(json.dumps(z, indent=2) + "\n")
