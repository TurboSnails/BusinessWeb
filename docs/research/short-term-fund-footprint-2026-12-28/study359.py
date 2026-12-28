"""Half-year cross-sections of reported fund stakes. No reported stakes in the P&L sample."""

import gzip
import json

import numpy as np
import pandas as pd

from fetch359 import DATES, HERE


def read(name):
    return pd.read_csv(HERE / name, dtype={"code": str}, float_precision="round_trip")


def funds():
    docs = json.loads(gzip.decompress((HERE / "funds.json.gz").read_bytes()))
    assert [d["period"] for d in docs] == DATES
    rows = []
    for d in docs:
        assert len(d["rows"]) == d["n"] and len(d["hashes"]) == (d["n"] + 499) // 500
        for r in d["rows"]:
            k = r["SECURITY_CODE"]
            assert r["REPORT_DATE"][:10] == d["period"] and r["ORG_TYPE"] == "01"
            if (
                len(k) == 6
                and k.startswith(("00", "30", "60", "68"))
                and r["SECUCODE"] == k + (".SH" if k[0] == "6" else ".SZ")
            ):
                rows.append(
                    [
                        d["period"],
                        k,
                        r["TOTAL_SHARES"],
                        r["HOULD_NUM"],
                        r["TOTALSHARES_RATIO"],
                        r["HOLD_VALUE"],
                    ]
                )
    df = pd.DataFrame(
        rows, columns=["period", "code", "shares", "count", "stake", "value"]
    )
    assert not df.duplicated(["period", "code"]).any()
    df["ok"] = (df.shares > 0) & (df["count"] > 0) & (df.stake > 0) & (df.stake <= 100)
    return df, sum(d["n"] for d in docs)


def assemble():
    f, total = funds()
    gone = read("delisted.csv").code
    trades = read("trades.csv.gz")
    assert not trades.duplicated(["period", "code"]).any()
    cases = []
    for i, ds in enumerate(DATES[1:], 1):
        w = trades[trades.period == ds].copy()
        for name, num in [("begin", i - 1), ("end", i), ("next", i + 1)]:
            block = (
                f[f.period == DATES[num]].drop(columns="period")
                if num < len(DATES)
                else f.iloc[:0].drop(columns="period")
            )
            w = w.merge(
                block.set_index("code").add_prefix(name + "_"),
                left_on="code",
                right_index=True,
                validate="1:1",
                how="left",
            )
        cases.append(w)
    df = pd.concat(cases, ignore_index=True)
    covered = df.end_ok.eq(True)
    nav = df.end_value / df.end_shares
    mismatch = covered & ((nav - df.raw).abs().gt(0.0100001) | nav.isna())
    df.loc[
        mismatch, ["code", "period", "raw", "end_value", "end_shares", "end_stake"]
    ].to_csv(HERE / "exceptions.csv", index=False)
    return df, {
        "source": total,
        "cn": len(f),
        "valid": int(f.ok.sum()),
        "missing": len(df) - int(covered.sum()),
        "priceDiff": int(mismatch.sum()),
        "delisted": len(gone),
        "sourceGone": int(gone.isin(f.code).sum()),
        "poolGone": int(gone.isin(df.code).sum()),
        "currentGone": int(gone.isin(df.loc[covered, "code"]).sum()),
        "coverage": int(covered.sum()),
        "pool": len(df),
        "fromDate": df.day.min(),
        "toDate": df.day.max(),
    }


def sample(w, mode):
    a, b = ("end", "next") if mode == "next" else ("begin", "end")
    y = w[w.early.notna()].copy()
    for s, prefix in [("a", a), ("b", b)]:
        ok = y[prefix + "_ok"]
        y = y[ok.eq(True) | (ok.isna() & (mode == "zero"))].copy()
        for k in ("count", "stake", "shares"):
            y[s + k] = y[prefix + "_" + k].fillna(0)
    if mode == "stable":
        y = y[
            ((y.bshares * y.astake) / (y.ashares * y.bstake) - 1).abs() <= 0.01
        ].copy()
    y["change"] = y.bstake - y.astake
    y["increase"] = (y.change > 0).astype(float) * 100
    y["large"] = ((y.bstake.round(10) - y.astake.round(10)).round(10) > 0.1).astype(
        float
    ) * 100
    y["breadth"] = (y.bcount > y.acount).astype(float) * 100
    return y


def design(y):
    return pd.concat(
        [
            pd.get_dummies(y.industry, dtype=float),
            y[["cap", "recent", "early", "astake"]].rank(pct=True),
            y[["pos", "neg"]],
        ],
        axis=1,
    ).to_numpy(float)


def fit(y):
    controls = design(y)
    h = y.hit.to_numpy(float)
    w = h - controls @ np.linalg.lstsq(controls, h, rcond=None)[0]
    assert w @ h > 1 and abs(w.sum()) < 1e-7
    w /= w @ h
    assert abs(w[h == 1].sum() - 1) < 1e-8
    v = y.groupby("hit").increase.mean()
    return dict(
        n=len(y),
        hits=int(h.sum()),
        yes=v[True],
        no=v[False],
        raw=v[True] - v[False],
        **{k: float(w @ y[k]) for k in ("increase", "change", "large", "breadth")},
    )


def inference(x):
    x = np.array(x, float)
    n = len(x)
    e = x - x.mean()
    se = (
        np.sqrt(max(0, e @ e + 2 * sum((1 - j / 3) * (e[j:] @ e[:-j]) for j in (1, 2))))
        / n
    )
    idx = np.random.default_rng(359).integers(0, n, size=(49999, (n + 2) // 3))
    ids = (idx[:, :, None] + np.arange(3)).reshape(len(idx), -1)[:, :n] % n
    lim = np.quantile(x[ids].mean(axis=1), [0.025, 0.975])
    leave = (x.sum() - x) / (n - 1)
    return {
        "low": lim[0],
        "high": lim[1],
        "se": se,
        "hac": [x.mean() - 1.96 * se, x.mean() + 1.96 * se],
        "omit": [min(leave), max(leave)],
        "positive": int(sum(x > 0)),
    }


def trade(w):
    a = w[w.hit]
    b = w[~w.hit]
    return {
        "n": len(w),
        "hits": len(a),
        "yes": a.net.mean() * 100,
        "no": b.net.mean() * 100,
        "raw": (a.net.mean() - b.net.mean()) * 100,
        "gross": a.gross.mean() * 100,
        "double": a.stress.mean() * 100,
        "otherDouble": b.stress.mean() * 100,
        "missed": int((a.status == 1).sum()),
        "stuck": int((a.status == 2).sum()),
    }


def summary(seq):
    d = pd.DataFrame(seq)
    stats = {
        k: int(d[k].sum()) if k in ("n", "hits", "missed", "stuck") else d[k].mean()
        for k in d
    }
    return dict(
        **stats,
        periods=len(d),
        **inference(d["increase" if "increase" in d else "raw"]),
    )


def run():
    panel, checks = assemble()
    rows = []
    for key, g in panel.groupby("period"):
        row = {
            "period": key,
            "day": g.day.iloc[0],
            "trade": trade(g),
            "covered": int(g.end_ok.eq(True).sum()),
        }
        for mode in ("current", "next", "stable", "zero"):
            if mode == "next" and key == DATES[-1]:
                continue
            row[mode] = fit(sample(g, mode))
        rows.append(row)
    assert len(rows) == 25
    totals = {
        key: summary([r[key] for r in rows if key in r])
        for key in ("current", "next", "stable", "zero", "trade")
    }
    for key, subset in [("early", rows[:14]), ("later", rows[14:])]:
        totals[key] = summary([r["current"] for r in subset])
    assert rows[13]["period"] == "2017-12-31"
    main = totals["current"]
    consistent = bool(
        main["low"] > 0
        and main["breadth"] > 0
        and min(totals[k]["increase"] for k in ["early", "later", "next", "stable"]) > 0
    )
    return {"checks": checks, "totals": totals, "rows": rows, "consistent": consistent}


if __name__ == "__main__":
    out = run()
    (HERE / "results.json").write_text(
        json.dumps(out, allow_nan=False, indent=2) + "\n"
    )
    print(out["checks"])
    for k, r in out["totals"].items():
        print(k, r["hits"], r["raw"], r.get("increase"), r["low"], r["high"])
