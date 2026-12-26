"""L-264. Northbound shareholder changes and price response, historical only."""

import gzip
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-north-holdings-2026-12-26"))
import hold263 as old
from account import fee, lots

base = old.base
H = 5
RULES = ["S+", "S-", "B+", "B-"]
START = "2017-07-03"
END = "2023-08-11"


def save(d, key):
    (HERE / (key + ".csv.gz")).write_bytes(
        gzip.compress(d.to_csv(index=False).encode(), mtime=0)
    )


def masks(q):
    q = q.copy()
    q["delta"] = q.hold - q.prev
    live = q.live & q.live0
    seen = live & q.hold.notna() & q.prev.notna()
    clean = seen & ((q.ref_close - q.close0).abs() < 0.005)
    verified = clean & ((q.repair - q.delta).abs() <= 0.5) & (q.delta.abs() <= q.volume)
    return q.assign(
        live_pair=live,
        seen=seen,
        clean=clean,
        verified=verified,
        f=(q.delta / q.volume).where(verified),
    )


def inputs(m):
    d, sel = old.read()
    codes = sorted(sel.code.tolist())
    days = m.days[(m.days >= "2017-06-01") & (m.days <= m.days[m.last])]
    assert days[-1] < base.CUT <= pd.Timestamp("2023-11-01")
    prices = pd.read_parquet(
        base.store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "open",
            "close",
            "volume",
            "ref_close",
            "is_suspended",
        ],
        filters=[
            ("date", ">=", days[0]),
            ("date", "<", base.CUT),
            ("code", "in", codes),
        ],
    )
    q = pd.MultiIndex.from_product([days, codes], names=["day", "code"]).to_frame(
        index=False
    )
    q = q.merge(
        prices.rename(columns={"date": "day"}),
        on=["day", "code"],
        how="left",
        validate="one_to_one",
    )
    q = q.merge(
        d[["day", "code", "hold", "repair"]],
        on=["day", "code"],
        how="left",
        validate="one_to_one",
    )
    q["live"] = q.is_suspended.eq(False) & (q.volume > 0) & (q.open > 0) & (q.close > 0)
    q[["prev", "live0", "close0"]] = q.groupby("code")[["hold", "live", "close"]].shift(
        1
    )
    q.live0 = q.live0.eq(True)
    q["t"] = m.days.get_indexer(q.day)
    q["j"] = m.codes.get_indexer(q.code)
    assert q.j.min() >= 0 and q.t.min() > 20
    q["pool"] = m.pool[q.t, q.j]
    q = masks(q)
    ref = q.set_index(["t", "j"])[["ref_close", "open"]].to_dict("index")
    q = q[q.day.between(START, END)].copy()
    counts = {
        k: int((q.pool & q[k]).sum())
        for k in ["pool", "live_pair", "seen", "clean", "verified"]
    }
    return q[q.pool & q.verified].copy(), ref, counts


def label(f, strong):
    side = np.select([f <= -0.1, f >= 0.1], ["S", "B"], default="")
    return np.where(side == "", "", np.char.add(side, np.where(strong, "+", "-")))


def strength(r, industry):
    n = np.bincount(industry)[industry] - 1
    total = np.bincount(industry, weights=r)[industry] - r
    return total / np.where(n >= 10, n, np.nan)


def flow_panel(m, q):
    days = []
    for t, x in q.groupby("t"):
        ids = np.flatnonzero(m.pool[t] & (m.c[t - 1] > 0))
        j = x.j.to_numpy()
        r = m.c[t, ids] / m.c[t - 1, ids] - 1
        ix = np.searchsorted(ids, j)
        assert np.array_equal(ids[ix], j)
        x = x.assign(
            ret=r[ix],
            sector=strength(r, m.ind[t, ids])[ix],
            industry=m.ind[t, j],
            cap=m.cap[t, j],
            trend=m.c[t, j] / m.c[t - 20, j] - 1,
            turn=m.amt[t, j] / m.adv[t, j],
            adv=m.adv[t, j],
        )
        x = x.dropna(subset=["sector"]).copy()
        x["strong"] = x.ret > x.sector
        x["rule"] = label(x.f.to_numpy(), x.strong.to_numpy())
        assert np.isfinite(x[["cap", "trend", "turn", "adv", "ret", "f"]]).all().all()
        days.append(x)
    return pd.concat(days, ignore_index=True)


def peer_ids(g):
    keys = ["cap", "trend", "ret", "turn"]
    rank = g[keys].rank(method="average").to_numpy()
    flag = g.rule.ne("").to_numpy()
    row = np.flatnonzero(flag)
    sign = g.strong.to_numpy()
    idx = np.full((len(row), 5), -1, dtype=int)
    for k, i in enumerate(row):
        ok = np.flatnonzero(~flag & (sign == sign[i]))
        if len(ok) >= 5:
            ds = ((rank[ok] - rank[i]) ** 2).sum(axis=1)
            idx[k] = ok[np.lexsort((g.j.to_numpy()[ok], ds))[:5]]
    return row, idx


def benchmark(y, groups, valid, query):
    n = np.bincount(groups[valid], minlength=groups.max() + 1)
    total = np.bincount(groups[valid], weights=y[valid], minlength=len(n))
    return (total / np.where(n >= 10, n, np.nan))[query]


def price(m, panel):
    pieces = []
    for t, g in panel.groupby("t"):
        ids = np.flatnonzero(m.pool[t] & (m.c[t - 1] > 0))
        sec = m.ind[t, ids]
        j = g.j.to_numpy()
        ix = np.searchsorted(ids, j)
        row, peers = peer_ids(g)
        other = ~np.isin(ids, j[row])
        x = g.copy()
        x["buy_day"] = m.days[t + 2]
        x["planned"] = m.days[t + 7]
        x["before"] = m.o[t + 2, j] / m.c[t, j] - 1
        for delay in [0, 1]:
            gross, net, stress, st = m.legs(t + 1 + delay, ids, t + 7 + delay)
            assert (st < 3).all() and np.isfinite(net + gross + stress).all()
            fields = (
                {"late": net, "late_gross": gross}
                if delay
                else {"gross": gross, "net": net, "stress": stress, "status": st}
            )
            for field, y in fields.items():
                x[field] = y[ix]
                if field in ["status", "stress"]:
                    continue
                x["A_" + field] = benchmark(y, sec, other, x.industry.to_numpy())
                z = np.full(len(g), np.nan)
                valid = peers[:, 0] >= 0
                z[row[valid]] = y[ix[peers[valid]]].mean(axis=1)
                x["B_" + field] = z
        for k in range(5):
            ref = np.full(len(g), -1, dtype=int)
            ref[row] = np.where(peers[:, k] < 0, -1, j[peers[:, k]])
            x["peer" + str(k + 1)] = ref
        pieces.append(x)
    z = pd.concat(pieces, ignore_index=True)
    assert not z.duplicated(["t", "j"]).any()
    z["year"] = z.day.dt.year
    z["next_f"] = (
        z.set_index(["t", "j"])
        .f.reindex(pd.MultiIndex.from_arrays([z.t + 1, z.j]))
        .to_numpy()
    )
    z["persist"] = ((z.f * z.next_f) > 0).astype(float).where(z.next_f.notna())
    z["venue"] = np.where(z.code.str.startswith("6"), "SH", "SZ")
    keys = ["code", "year", "strong"]
    same = z[z.rule == ""].groupby(keys).net.agg(["size", "mean"])
    z = z.join(same["mean"].where(same["size"] >= 5).rename("same"), on=keys)
    for k in ["A", "B"]:
        z[k] = z.net - z[k + "_gross"]
        z[k + "_paid"] = z.net - z[k + "_net"]
        z[k + "_stress"] = z.stress - z[k + "_gross"]
        z[k + "_late"] = z.late - z[k + "_late_gross"]
    return z


def spaced(g):
    prev = {}
    rows = []
    for i in g.sort_values("t").itertuples():
        if i.t - prev.get(i.code, -100) >= 6:
            prev[i.code] = i.t
            rows.append(i.Index)
    return g.loc[rows]


def account(m, g, ref):
    orders = {
        t + 2: x.sort_values(["adv", "code"], ascending=[False, True]).j.tolist()[:5]
        for t, x in g.groupby("t")
    }
    cash = nav = 1e6
    book = {}
    curve = []
    trail = []
    count = Counter()
    for t in range(m.days.searchsorted(START), m.last + 1):
        picks = orders.get(t, [])
        budget = min(0.02 * nav, cash / max(1, len(picks)))
        for j in picks:
            code = m.codes[j]
            row = {
                "code": code,
                "signal": m.days[t - 2],
                "buy": m.days[t],
                "budget": budget,
            }
            trail.append(row)
            quote = ref[t, j]
            ceiling = np.floor(quote["ref_close"] * 1.05 * 100) / 100
            op = quote["open"]
            row.update(ceiling=ceiling, opening=op)
            reason = (
                "held"
                if j in book
                else "unavailable"
                if not m.buy[t, j]
                else "limit"
                if op > ceiling
                else ""
            )
            if not reason:
                qty = lots(budget, ceiling, code)
                if qty < 100:
                    reason = "small"
            row["reason"] = reason or "bought"
            count[row["reason"]] += 1
            if reason:
                continue
            value = qty * op
            paid = value * (1 + m.slip[t, j]) + fee(value, m.rb[t])
            assert paid <= budget and paid <= cash
            cash -= paid
            row.update(qty=qty, paid=paid, plan=m.days[t + H])
            book[j] = (t + H, value / m.o[t, j], row)
        for j, (due, units, row) in list(book.items()):
            if t < due or m.next_sell[t, j] != t:
                continue
            value = units * m.o[t, j]
            received = value * (1 - m.slip[t, j]) - fee(value, m.rs[t])
            row.update(
                sell=m.days[t],
                delay=t - due,
                received=received,
                pnl=received - row["paid"],
            )
            cash += received
            del book[j]
        exposure = sum(units * m.close_ff[t, j] for j, (_, units, _) in book.items())
        nav = cash + exposure
        assert nav > 0 and cash >= 0
        curve.append([m.days[t], nav, exposure / nav, cash, len(book)])
    d = pd.DataFrame(curve, columns=["day", "nav", "fraction", "cash", "positions"])
    orders = pd.DataFrame(trail)
    if not book:
        assert abs(nav - 1e6 - orders.pnl.sum()) < 0.01
    years = (d.day.iloc[-1] - d.day.iloc[0]).days / 365.25
    return (
        orders,
        d,
        {
            "counts": dict(count),
            "end": d.day.iloc[-1].strftime("%F"),
            "open": len(book),
            "profit": nav - 1e6,
            "without10": nav - 1e6 - orders.pnl.nlargest(10).sum(),
            "cagr": (nav / 1e6) ** (1 / years) - 1,
            "drawdown": (d.nav / d.nav.cummax() - 1).min(),
            "exposure": d.fraction.mean(),
            "peak": d.fraction.max(),
            "delayed": (orders.delay > 0).sum(),
            "win": (orders.pnl.dropna() > 0).mean(),
        },
    )


def average(g, k):
    return g.groupby("day")[k].mean().mean()


def stats(m, g, acct):
    z = g.dropna(subset=["A", "B"])
    d = z.groupby("day").mean(numeric_only=True)
    out = {
        "n": len(g),
        "match": len(z),
        "codes": z.code.nunique(),
        "dates": len(d),
        "no_buy": int((z.status == 1).sum()),
        "stuck": int((z.status == 2).sum()),
        "account": acct,
        "n_next": int(z.next_f.count()),
        "n_before": int(z.before.count()),
        "n_same": int(z.same.count()),
        "same_paid": average(z.assign(diff=z.net - z.same), "diff"),
        "annual": d.groupby(d.index.year)[["net", "A", "B"]].mean().to_dict("index"),
        "p": 0.0,
        "gate": len(d) >= 100
        and len(z) >= 0.9 * len(g)
        and (z.status != 1).mean() >= 0.9
        and d.net.mean() > 0
        and acct["profit"] > 0
        and not acct["open"],
    }
    for k in [
        "gross",
        "net",
        "before",
        "persist",
        "late",
        "stress",
        "ret",
        "sector",
        "f",
        "next_f",
        "A_gross",
        "B_gross",
        "A_net",
        "B_net",
    ]:
        out[k] = d[k].mean()
    for k in ["A", "B"]:
        y = d[k]
        q = base.boot(y, pd.Series(1.0, index=y.index), m.days, H)
        extra = {
            "early": y[y.index.year < 2021].mean(),
            "late_period": y[y.index.year >= 2021].mean(),
            "SH": average(z[z.venue == "SH"], k),
            "SZ": average(z[z.venue == "SZ"], k),
            "drop10": y.drop(y.nlargest(10).index).mean(),
            "spaced": average(spaced(z), k),
            **{c: d[k + "_" + c].mean() for c in ["paid", "late", "stress"]},
        }
        out[k] = {**q, **extra}
        out["p"] = max(out["p"], q["p_boot"] or 1.0)
        out["gate"] = bool(
            out["gate"]
            and q["mean"] >= 0.0025
            and (q["t_hac"] or 0) >= 3
            and all(v > 0 for v in extra.values())
        )
    return out


def main():
    m = base.Market()
    q, ref, counts = inputs(m)
    panel = flow_panel(m, q)
    z = price(m, panel)
    save(
        z[
            [
                "t",
                "j",
                "day",
                "code",
                "ret",
                "sector",
                "cap",
                "trend",
                "turn",
                "f",
                "strong",
                "rule",
                "gross",
                "net",
                "status",
                "late",
                "late_gross",
            ]
        ],
        "panel",
    )
    e = z[z.rule != ""].copy()
    save(e, "events")
    stats_by_rule = {}
    orders = []
    curves = []
    for k in RULES:
        g = e[e.rule == k]
        o, d, acct = account(m, g, ref)
        orders.append(o.assign(rule=k))
        curves.append(d.assign(rule=k))
        stats_by_rule[k] = stats(m, g, acct)
    save(pd.concat(orders, ignore_index=True), "orders")
    save(pd.concat(curves, ignore_index=True), "curves")
    for k, p in base.holm({k: v["p"] for k, v in stats_by_rule.items()}).items():
        s = stats_by_rule[k]
        s["holm"] = p
        s["watch"] = bool(s["gate"] and p <= 0.05)
    result = {
        "counts": counts,
        "eligible": len(z),
        "events": len(e),
        "days": z.day.nunique(),
        "rules": stats_by_rule,
    }
    (HERE / "results.json").write_text(
        json.dumps(result, indent=2, allow_nan=False, default=lambda x: x.item()) + "\n"
    )


if __name__ == "__main__":
    main()
