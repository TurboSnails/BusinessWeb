"""Reconcile the saved fills against raw quotes. Post-result explanatory splits."""

import json

import numpy as np
import pandas as pd
from absorb264 import HERE, base, old
from scipy.stats import rankdata


def load(name):
    return pd.read_csv(
        HERE / (name + ".csv.gz"),
        dtype={"code": str},
        keep_default_na=False,
        na_values=[""],
        float_precision="round_trip",
    )


def reconcile(o, c, tape, stats):
    z = o[o.reason == "bought"].copy()
    assert z.sell.notna().all()
    assert (
        (z.qty % 100 == 0).all()
        and (z.qty > 0).all()
        and (z.opening <= z.ceiling).all()
    )
    days = pd.Index(c.day)
    assert days.is_unique and days.is_monotonic_increasing
    for col, shift in [("buy", 2), ("plan", 7), ("sell", 7 + z.delay)]:
        assert z[col].isin(days).all()
        np.testing.assert_array_equal(
            days.get_indexer(z[col]) - days.get_indexer(z.signal), shift
        )

    def vals(day, col):
        return tape[col].reindex(pd.MultiIndex.from_arrays([z[day], z.code])).to_numpy()

    np.testing.assert_allclose(z.opening, vals("buy", "open"))
    buy = z.qty * z.opening
    sell = buy * vals("sell", "open_adj") / vals("buy", "open_adj")
    sb = buy * vals("buy", "slip")
    ss = sell * vals("sell", "slip")
    fee_b = buy * 0.00001 + np.maximum(buy * 0.00025, 5.0)
    fee_s = sell * (
        0.00001 + np.where(z.sell < "2023-08-28", 0.001, 0.0005)
    ) + np.maximum(sell * 0.00025, 5.0)
    np.testing.assert_allclose(z.paid, buy + sb + fee_b, rtol=1e-12)
    np.testing.assert_allclose(z.received, sell - ss - fee_s, rtol=1e-12)
    np.testing.assert_allclose(z.pnl, sell - buy - ss - sb - fee_b - fee_s, atol=1e-7)
    movements = z.groupby("sell").received.sum().reindex(
        days, fill_value=0
    ) - z.groupby("buy").paid.sum().reindex(days, fill_value=0)
    np.testing.assert_allclose(c.cash, 1e6 + movements.cumsum(), atol=0.001, rtol=0)
    assert abs(stats["profit"] - z.pnl.sum()) < 0.001
    return {
        "n": len(z),
        "gross": float((sell - buy).sum()),
        "slip": float((ss + sb).sum()),
        "fee": float((fee_b + fee_s).sum()),
        "profit": z.pnl.sum(),
        "bought": float(buy.sum()),
    }


def match_check(panel, e):
    ids = []
    for t, g in panel.groupby("t", sort=False):
        pos = np.flatnonzero(g.rule.notna())
        if not len(pos):
            continue
        rank = rankdata(g[["cap", "trend", "ret", "turn"]].to_numpy(), axis=0)
        j = g.j.to_numpy()
        strong = g.strong.to_numpy()
        ctrl = g.rule.isna().to_numpy()
        for i in pos:
            candidates = sorted(
                (sum((rank[i] - rank[q]) ** 2), j[q])
                for q in np.flatnonzero(ctrl & (strong == strong[i]))
            )
            ids.append(
                [t, j[i]]
                + ([p[1] for p in candidates[:5]] if len(candidates) >= 5 else [-1] * 5)
            )
    np.testing.assert_array_equal(
        e[["t", "j", "peer1", "peer2", "peer3", "peer4", "peer5"]], ids
    )
    ref = panel.set_index(["t", "j"])
    for key in ["gross", "net", "late_gross"]:
        stats = [
            ref[key]
            .reindex(pd.MultiIndex.from_arrays([e.t, e["peer" + str(i)]]))
            .to_numpy()
            for i in range(1, 6)
        ]
        np.testing.assert_allclose(e["B_" + key], np.mean(stats, axis=0), atol=1e-12)


def persistence(panel, used):
    p = panel.copy()
    p["direction"] = np.sign(p.f)
    p["year"] = p.day.str[:4]
    nxt = (
        p.set_index(["t", "j"])
        .direction.reindex(pd.MultiIndex.from_arrays([p.t + 1, p.j]))
        .to_numpy()
    )
    p["positive"] = (p.direction == nxt).astype(float).where(np.isfinite(nxt))
    keys = ["code", "year", "strong", "direction"]
    pool = (
        p[(p.f.abs() < 0.10) & (p.f != 0)].groupby(keys).positive.agg(["mean", "count"])
    )
    p = p.merge(used[["t", "j", "persist"]], on=["t", "j"], validate="one_to_one")
    np.testing.assert_allclose(p.positive, p.persist)
    p = p.join(pool["mean"].where(pool["count"] >= 5).rename("control"), on=keys)
    out = {}
    for name, g in p.groupby("rule"):
        h = g.dropna(subset=["control", "positive"])
        v = h.groupby("day")[["positive", "control"]].mean()
        out[name] = {
            "raw_n": int(g.positive.count()),
            "raw_yes": int(g.positive.sum()),
            "matched": len(h),
            "days": len(v),
            "hit": v.positive.mean(),
            "control": v.control.mean(),
            "diff": (v.positive - v.control).mean(),
        }
    return out


def main():
    panel, e, o, c = map(load, ["panel", "events", "orders", "curves"])
    d, sel = old.read()
    x = pd.read_parquet(
        base.store.market_dir("cn") / "prices.parquet",
        filters=[
            ("code", "in", sel.code.tolist()),
            ("date", ">=", pd.Timestamp("2017-05-01")),
            ("date", "<", base.CUT),
        ],
        columns=["date", "code", "open", "open_adj", "amount", "volume"],
    )
    assert x.date.max() < pd.Timestamp("2023-11-01")
    days = pd.DatetimeIndex(x.date.unique()).sort_values()
    amt = x.pivot(index="date", columns="code", values="amount")
    adv = amt.shift().rolling(20, min_periods=10).median()
    x["slip"] = np.select(
        [
            adv.to_numpy()[days.get_indexer(x.date), amt.columns.get_indexer(x.code)]
            >= t
            for t in [1e9, 2e8, 5e7]
        ],
        [0.0005, 0.001, 0.002],
        default=0.004,
    )
    holdings = d.pivot(index="day", columns="code", values="hold").reindex(days)
    delta = holdings.diff()
    x["flow"] = (
        delta.to_numpy()[days.get_indexer(x.date), delta.columns.get_indexer(x.code)]
        / x.volume
    )
    x["day"] = x.date.dt.strftime("%Y-%m-%d")
    tape = x.set_index(["day", "code"])
    np.testing.assert_allclose(
        panel.f, tape.flow.reindex(pd.MultiIndex.from_frame(panel[["day", "code"]]))
    )
    q = panel[panel.f.abs() >= 0.1]
    assert len(e) == len(q) and (q.code.to_numpy() == e.code).all()
    assert (e.rule.str[0].eq("S") == (e.f < 0)).all() and (
        e.rule.str[1].eq("+") == (e.ret > e.sector)
    ).all()
    match_check(panel, e)
    raw = json.loads((HERE / "results.json").read_text())
    z = e.dropna(subset=["A", "B"])
    out = {"direction": persistence(panel, z), "fills": {}, "vsB": {}}
    for name, g in z.groupby("rule"):
        h = g.groupby("day").mean(numeric_only=True)
        r = raw["rules"][name]
        out["fills"][name] = reconcile(
            o[o.rule == name], c[c.rule == name], tape, r["account"]
        )
        gross = (h.gross - h.B_gross).mean()
        saving = (h.B_gross - h.B_net - h.gross + h.net).mean()
        assert abs(gross + saving - r["B"]["paid"]) < 1e-12
        out["vsB"][name] = {"gross": gross, "saving": saving, "net": gross + saving}
    (HERE / "check.json").write_text(json.dumps(out, indent=2, allow_nan=False) + "\n")


if __name__ == "__main__":
    main()
