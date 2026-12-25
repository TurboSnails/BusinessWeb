"""Cash replay on a precomputed roster. Reuse the same accounting and event windows."""

import gzip
from collections import Counter

import numpy as np

from calendar192 import (
    GAP,
    HERE,
    Market,
    json,
    pd,
    prices,
    raw_reports,
    write,
)

# isort: split
from account import fee, lots
from audit183 import features, nearest
from scan import boot


def account(m, z, quote, delay=0, slip=1):
    orders = {}
    for t, g in z.groupby("t"):
        j = g.j.to_numpy()
        orders[t + 1 + delay] = j[np.lexsort((j, -m.adv[t, j]))[:5]]
    cash = nav = 1e6
    book = {}
    trades = []
    path = []
    cnt = Counter()
    for i in range(m.days.searchsorted("2010-01-04"), m.last + 1):
        day = str(m.days[i].date())
        picks = orders.get(i, [])
        budget = min(0.02 * nav, cash / max(len(picks), 1))
        for j in picks:
            cnt["orders"] += 1
            if j in book or not m.buy[i, j]:
                cnt["unfilled"] += 1
                continue
            op, ref = quote[i, j]
            limit = np.floor(ref * 1.05 * 100) / 100
            if op > limit:
                cnt["above_limit"] += 1
                continue
            qty = lots(budget, limit, m.codes[j])
            if not qty:
                cnt["too_small"] += 1
                continue
            value = qty * op
            paid = value * (1 + slip * m.slip[i, j]) + fee(value, m.rb[i])
            assert 0 < paid <= budget <= cash
            cash -= paid
            book[j] = (i, value / m.o[i, j], paid, day, qty)
            cnt["buys"] += 1
        for j, (entry, units, paid, start, qty) in list(book.items()):
            if i < entry + 10 or m.next_sell[i, j] != i:
                continue
            if i > entry + 10:
                cnt["delayed_sells"] += 1
            value = units * m.o[i, j]
            rec = value * (1 - slip * m.slip[i, j]) - fee(value, m.rs[i])
            cash += rec
            trades.append(
                [str(m.days[entry - 1 - delay].date()), m.codes[j], start, day, qty, paid, rec]
            )
            del book[j]
        exposure = sum(r[1] * m.close_ff[i, j] for j, r in book.items())
        nav = cash + exposure
        assert cash >= 0 and nav > 0
        path.append([day, cash, exposure, nav])
    v = pd.Series([r[-1] for r in path], index=pd.DatetimeIndex([r[0] for r in path]))
    annual = v.groupby(v.index.year).last()
    years = (v.index[-1] - v.index[0]).days / 365.25
    pnl = np.array([r[-1] - r[-2] for r in trades])
    if not book:
        assert abs(cash - 1e6 - pnl.sum()) < 0.01
    return {
        "counts": dict(cnt),
        "open": len(book),
        "end": nav,
        "cagr": (nav / 1e6) ** (1 / years) - 1,
        "dd": (v / v.cummax() - 1).min(),
        "exposure": np.mean([r[2] / r[3] for r in path]),
        "peak": max(r[2] / r[3] for r in path),
        "win": np.mean(pnl > 0),
        "top10": np.sort(pnl)[-10:].sum(),
        "annual": (annual / annual.shift(fill_value=1e6) - 1).to_dict(),
    }, {"trades": trades, "path": path}


def controls(m, z, up):
    f = raw_reports()
    f = f[f.doc_type == "periodic"]
    filings = f.groupby(m.days.searchsorted(f.announce_date)).code.agg(set).to_dict()
    pairs = []
    for t, g in z.groupby("t"):
        exclude = filings[t] | up.get(m.days[t], set())
        assert set(g.code) <= exclude
        j = np.flatnonzero(m.pool[t] & ~m.codes.isin(exclude))
        v = features(m, t, j)
        ok = (v[:, 0] >= 0.02) & (v[:, 1] >= 0) & np.isfinite(v).all(axis=1)
        v, j = v[ok], j[ok]
        for key, a in zip(g.index, features(m, t, g.j.to_numpy()), strict=True):
            for q in [-1, *nearest(a, v, j)]:
                pairs.append(
                    [key, t, z.at[key, "j"] if q == -1 else j[q], q == -1, *(a if q == -1 else v[q])]
                )
    u = pd.DataFrame(pairs, columns=["key", "t", "j", "signal", "gap", "intra", "mom", "logcap"])
    u["code"] = m.codes[u.j]
    for d in [0, 1]:
        t = u.t.to_numpy() + d
        legs = m.legs(t, u.j.to_numpy(), t + 11)
        assert np.isfinite(legs).all() and not (legs[-1] == 3).any()
        for col, a in zip(["gross", "net", "stress", "status"], legs, strict=True):
            u[col + str(d)] = a
    u.to_csv(HERE / "pairs.csv.gz", index=False, compression={"method": "gzip", "mtime": 0})
    a = u[u.signal].set_index("key").drop(columns=["code", "signal", "t", "j"])
    b = u[~u.signal].groupby("key")
    x = z.join(a).join(b.mean(numeric_only=True).add_prefix("ctrl_"))
    x["n"] = b.size().reindex(x.index, fill_value=0)
    x["edge"] = x.net0 - x.ctrl_gross0
    x["both"] = x.net0 - x.ctrl_net0
    x["stress"] = x.stress0 - x.ctrl_stress0
    x["late"] = x.net1 - x.ctrl_net1
    return x


def summarize(x, cal):
    cols = [
        "gross0",
        "net0",
        "net1",
        "stress0",
        "ctrl_gross0",
        "ctrl_net0",
        "ctrl_net1",
        "ctrl_stress0",
        "edge",
        "both",
        "late",
        "stress",
    ]
    f = x.groupby("day")[cols].mean()
    r = {
        "n": len(x),
        "days": len(f),
        "avg": f.mean().to_dict(),
        "pre": f[f.index.year < 2017].mean().to_dict(),
        "post": f[f.index.year >= 2017].mean().to_dict(),
        "trim": f.drop(f.both.nlargest(10).index).mean().to_dict(),
        "years": f.groupby(f.index.year).mean().to_dict(),
    }
    for col in ["edge", "both", "stress", "late"]:
        r[col] = boot(f[col], pd.Series(1.0, index=f.index), cal, 10)
    return r


def main():
    roster = pd.read_csv(HERE / "roster.csv", dtype={"code": str}, parse_dates=["day"])
    z = roster[roster.eligible].reset_index(drop=True)
    m = Market()
    assert (m.days[z.t] == z.day).all() and (m.codes[z.j] == z.code).all()
    raw = prices(m)
    up = raw[raw.limit_up.fillna(False)].groupby("date").code.agg(set).to_dict()
    old = pd.read_csv(GAP / "events.csv", dtype={"code": str}, parse_dates=["day"])
    assert len(old) == 1063
    union = pd.concat([z[["t", "j"]], old[["t", "j"]]]).drop_duplicates()
    quote = {}
    by_key = raw.set_index(["date", "code"])[["open", "ref_close"]]
    for delay in [0, 1]:
        t = union.t.to_numpy() + 1 + delay
        j = union.j.to_numpy()
        vals = by_key.reindex(pd.MultiIndex.from_arrays([m.days[t], m.codes[j]])).to_numpy()
        quote.update(zip(zip(t, j), vals))
    del raw, by_key
    paths = {}
    accts = {}
    for name, basket, delay, slip in [
        ("main", z, 0, 1),
        ("late", z, 1, 1),
        ("stress", z, 0, 2),
        ("old", old, 0, 1),
        ("old_dated", old[old.dated], 0, 1),
    ]:
        accts[name], paths[name] = account(m, basket, quote, delay, slip)
        print(name, accts[name]["counts"], accts[name]["end"], flush=True)
    ref = json.loads((HERE.parent / "short-term-events-2026-12-25/account.json").read_text())[
        "delay0_slip1"
    ]
    assert accts["old"]["counts"] == ref["counts"] and abs(accts["old"]["end"] - ref["nav"]) < 1e-6
    (HERE / "accounts.json.gz").write_bytes(
        gzip.compress(json.dumps(paths, allow_nan=False, separators=(",", ":")).encode(), mtime=0)
    )
    x = controls(m, z, up)
    x["new_day"] = ~x.day.isin(old.day)
    x["old_signal"] = pd.MultiIndex.from_frame(x[["t", "j"]]).isin(
        pd.MultiIndex.from_frame(old[["t", "j"]])
    )
    x.to_csv(HERE / "events.csv", index=False)
    y = x[x.n > 0]
    full = summarize(y, m.days)
    novel = summarize(y[y.new_day], m.days)
    kept = (
        full["days"] >= 200
        and full["edge"]["mean"] >= 0.005
        and full["edge"]["t_hac"] >= 3
        and full["edge"]["p_boot"] <= 0.01
        and min(
            full["pre"]["edge"],
            full["post"]["edge"],
            novel["edge"]["mean"],
            full["avg"]["stress"],
            full["avg"]["late"],
            full["trim"]["both"],
        )
        > 0
        and all(accts[n]["end"] > 1e6 and not accts[n]["open"] for n in ["main", "late", "stress"])
    )
    result = {
        "all": x.groupby("day")[["net0", "gross0", "net1", "stress0"]].mean().mean().to_dict(),
        "n": len(x),
        "dates": x.day.nunique(),
        "old_overlap": int(x.old_signal.sum()),
        "new_dates": x[x.new_day].day.nunique(),
        "matched": full,
        "new": novel,
        "accounts": accts,
        "watch": bool(kept),
    }
    print("matched", full["edge"], "new dates", novel["edge"], "watch", bool(kept))
    write("results.json", result)


if __name__ == "__main__":
    main()
