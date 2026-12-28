"""Fixed January inventory. Only incremental cash flows against holding count."""

import gzip
import json
import math
import sys
from hashlib import sha256
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
PREV = HERE.parent / "short-term-merger-vote-2026-12-28"
ETF = HERE.parent / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz"
sys.path.insert(0, str(PREV))
import study345 as prev

base, lib = prev.base, prev.lib
TESTS = ["C", "E"]
MODES = {"normal": (0, 1), "late": (1, 1), "double": (0, 2)}
YEARS = range(2013, 2024)
BUDGET = 35_000_000


def digest():
    h = sha256(prev.digest().encode())
    for p in [
        HERE / "PLAN.md",
        HERE / "study346.py",
        PREV / "events.csv.gz",
        ETF,
        Path(lib.l182.__file__),
    ]:
        h.update(p.read_bytes())
    return h.hexdigest()


def csv(d, name):
    (HERE / (name + ".csv.gz")).write_bytes(
        gzip.compress(d.to_csv(index=False).encode(), mtime=0)
    )


def etf(days):
    d = json.loads(gzip.decompress(ETF.read_bytes()))
    k = pd.DataFrame(
        d["kline"]["510300_fqt0"], columns=["day", "open", "close", "high", "low"]
    )
    k.index = pd.to_datetime(k.day)
    k = k.reindex(days)
    assert k.loc["2012-12":].open.gt(0).all() and k.loc["2012-12":].close.gt(0).all()
    f = d["fhsp"]["510300"]
    assert all(r["date"] < "2013" for r in f["splits"])
    div = [
        (days.get_loc(r["ex"]), days.searchsorted(r["pay"]), r["per10"] / 10)
        for r in f["dividends"]
        if "2013" <= r["ex"] < str(lib.CUT.date())
    ]
    return k.open.to_numpy(), k.close.to_numpy(), div


def inventory(m, op, ref):
    rows = []
    for y in YEARS:
        i = m.days.searchsorted(str(y))
        js = np.flatnonzero(m.pool[i - 1])
        for j in js[np.argsort(-m.cap[i - 1, js], kind="stable")[:1500]]:
            code = m.codes[j]
            lim = ref[i, j]
            cap = math.floor(lim * 105 + 1e-6) / 100 if lim > 0 else 0
            lots = base.lots(20000, cap, code) if cap > 0 else 0
            price = op[i, j]
            q = lots if m.buy[i, j] and price <= cap + 1e-8 else 0
            value = q * price if q else 0
            cost = value * (1 + m.slip[i, j]) + base.fee(value, m.rb[i]) if q else 0
            assert 0 <= cost <= 20000
            rows.append(
                {
                    "year": y,
                    "i": i,
                    "entry": m.days[i],
                    "code": code,
                    "j": j,
                    "cap": cap,
                    "price": price,
                    "lots": lots,
                    "q": q,
                    "cost": cost,
                    "units": value / m.o[i, j] if q else 0,
                }
            )
    return pd.DataFrame(rows)


def select(m, inv):
    z = pd.read_csv(
        PREV / "events.csv.gz",
        dtype={"code": str, "id": str},
        parse_dates=["day", "date"],
        usecols=["code", "id", "date", "day", "j", "t", "A"],
    )
    assert (m.days[z.t] == z.day).all() and (m.codes[z.j] == z.code).all()
    z["year"] = z.day.dt.year
    active = (
        z[z.A]
        .merge(inv, on=["year", "j", "code"], how="left", validate="many_to_one")
        .sort_values(["t", "code"])
    )
    active["reason"] = np.select(
        [
            ~active.year.isin(YEARS),
            active.i.isna(),
            active.q.eq(0),
            active.date <= active.entry,
        ],
        ["prior", "outside", "unfilled", "early"],
        "use",
    )
    use = active[active.reason.eq("use")]
    active.loc[use[use.duplicated(["year", "code"])].index, "reason"] = "repeat"
    csv(active, "eligibility")
    held = inv[inv.q > 0].set_index(["year", "j"])
    signals = []
    for r in active[active.reason.eq("use")].itertuples():
        y, t, j = r.year, r.t, r.j
        avail = held.loc[y].index.to_numpy()
        js = avail[
            m.pool[t, avail]
            & (m.ind[t, avail] == m.ind[t, j])
            & ~np.isin(avail, z.loc[z.t == t, "j"])
        ]
        distance = np.abs(m.c[t, js] / m.c[t - 20, js] - m.c[t, j] / m.c[t - 20, j])
        assert np.isfinite(distance).all()
        peers = list(js[np.lexsort((js, distance))[:3]]) if len(js) >= 3 else []
        for n, k in enumerate([j, *peers]):
            a = held.loc[(y, k)]
            signals.append(
                {
                    "id": r.id,
                    "year": y,
                    "t": t,
                    "day": r.day,
                    "rank": n,
                    "j": k,
                    "code": a.code,
                    "units": a.units,
                    "i": a.i,
                    "q": a.q,
                    "split": m.explore[k],
                    "baseValue": a.units * m.c[t, k],
                }
            )
    return pd.DataFrame(signals), active.reason.value_counts().to_dict()


def size(x, buy=False, star=False):
    lots = (math.ceil(x / 100 - 1e-7) if buy else math.floor(x / 100 + 1e-7)) * 100
    return max(200 if star and buy else 0, lots)


def fund(f, s, b, cash, factor):
    op, cl, div = f
    u = s + 1
    cap = cl[s] * 1.05
    fee = lambda v: factor * max(5, v * 0.0008)
    q = size(max(0, cash - 5 * factor) / (1 + 0.0008 * factor) / cap)
    if not q or not (0 < op[u] <= cap and op[u] < 1.095 * cl[s]):
        return {
            "fundQ": 0,
            "fundPnL": 0.0,
            "dividend": 0.0,
            "invested": 0.0,
            "returned": 0.0,
            "fundEnd": -1,
            "fundOpen": False,
        }
    v = q * op[u]
    cost = v + fee(v)
    assert cost <= cash and u < b
    h = next((i for i in range(b, b + 21) if op[i] > 0.905 * cl[i - 1]), None)
    end = b + 20 if h is None else h
    gross = q * (cl[end] if h is None else op[h])
    pay = sum(q * amt for ex, _, amt in div if u < ex <= end)
    out = gross - fee(gross)
    return {
        "fundQ": q,
        "fundPnL": out + pay - cost,
        "dividend": pay,
        "invested": cost,
        "returned": out,
        "fundEnd": end,
        "fundOpen": h is None,
    }


def trade(m, op, f, r, delay, factor):
    j = r.j
    s = r.t + 1 + delay
    b = s + 10
    assert b + 20 < len(m.days) and r.i < r.t
    can = m.next_sell[s, j] == s
    q = size(r.units * m.o[s, j] / op[s, j]) if can else 0
    info = {
        "s": s,
        "b": b,
        "sold": q,
        "reason": "sold" if q else ("small" if can else "blocked"),
    }
    empty = {
        "rebuy": -1,
        "bought": 0,
        "sale": 0.0,
        "paid": 0.0,
        "extra": 0.0,
        "unrestored": False,
        "increment": 0.0,
        "stable": False,
    }
    if not q:
        return info | empty | fund(f, s, b, 0.0, factor)
    sold = q * op[s, j]
    units = sold / m.o[s, j]
    assert units <= r.units * 1.000001
    sale = sold * (1 - factor * m.slip[s, j]) - base.fee(sold, m.rs[s])
    a = np.flatnonzero(m.buy[b : b + 21, j])
    buy = b + a[0] if len(a) else b + 20
    if len(a):
        due = units * m.o[buy, j] / op[buy, j]
        lots = size(due, True, r.code.startswith(("688", "689")))
        gross = lots * op[buy, j]
        paid = gross * (1 + factor * m.slip[buy, j]) + base.fee(gross, m.rb[buy])
        extra = (lots - due) * op[buy, j]
    else:
        lots, paid, extra = 0, 0.0, -units * m.close_ff[buy, j]
    scales = m.o[r.i : buy + 1, j] / op[r.i : buy + 1, j]
    stable = np.nanmax(scales) / np.nanmin(scales) < 1.0000001
    return (
        info
        | {
            "rebuy": buy,
            "bought": lots,
            "sale": sale,
            "paid": paid,
            "extra": extra,
            "unrestored": not len(a),
            "increment": sale - paid + extra,
            "stable": stable,
        }
        | fund(f, s, b, sale, factor)
    )


def account(z, k, f):
    flows = {}

    def add(i, amount):
        flows[i] = flows.get(i, 0.0) + amount

    for r in z[z.sold > 0].itertuples():
        add(r.s + 1, r.sale)
        add(r.rebuy, -r.paid)
        if k == "E" and r.fundQ:
            add(r.s + 1, -r.invested)
            if not r.fundOpen:
                add(r.fundEnd + 1, r.returned)
            for ex, pay, amt in f[2]:
                if r.s + 1 < ex <= r.fundEnd:
                    add(pay, r.fundQ * amt)
    moves = np.cumsum([0.0] + [flows[i] for i in sorted(flows)])
    pending = z.unrestored | (z.fundOpen if k == "E" else False)
    if not pending.any():
        assert abs(moves[-1] + z.extra.sum() - z.pnl.sum()) < 1e-5
    return {
        "n": len(z),
        "sold": int(z.sold.gt(0).sum()),
        "pnl": z.pnl.sum(),
        "available": 5e6 + moves.min(),
        "pending": int(pending.sum()),
        "cash": moves[-1],
        "mark": z.extra.sum(),
    }


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    op = lib.l182.matrix(m, "open")
    inv = inventory(m, op, lib.l182.matrix(m, "ref_close"))
    csv(inv, "initial")
    signals, stats = select(m, inv)
    f = etf(m.days)
    tables = {}
    for mode, (delay, factor) in MODES.items():
        rows = [trade(m, op, f, r, delay, factor) for r in signals.itertuples()]
        z = pd.concat([signals, pd.DataFrame(rows)], axis=1)
        for key in ["s", "b", "rebuy", "fundEnd"]:
            z[key + "Date"] = pd.Series(m.days[z[key].clip(lower=0)]).where(z[key] >= 0)
        tables[mode] = z
    orders = pd.concat(tables, names=["mode", "row"]).reset_index()
    csv(orders, "orders")
    run(m, orders, f, stats, inv)


def mean(v):
    return float(v.mean()) if len(v) else None


def evaluate(m, orders, f, k):
    frames = {}
    summaries = {}
    for mode in MODES:
        data = orders[orders["mode"] == mode].copy()
        data["pnl"] = data.increment + (data.fundPnL if k == "E" else 0.0)
        data["direct"] = data.pnl / data.baseValue
        assert np.isfinite(data.direct).all()
        z = data[data["rank"] == 0].copy()
        peers = data[data["rank"] > 0].groupby("id").direct
        assert (peers.size() == 3).all()
        z["relative"] = z.direct - z.id.map(peers.mean())
        matched = z.dropna(subset=["relative"])
        frames[mode] = matched

        def describe(a):
            daily = a.groupby("day")[["direct", "relative"]].mean().dropna()
            v = account(a, k, f)
            return v | {
                "days": len(daily),
                "direct": mean(daily.direct),
                "relative": mean(daily.relative),
                "delayed": int((a.rebuy > a.b).sum() - a.unrestored.sum()),
                "fund": int(a.fundQ.gt(0).sum()) if k == "E" else 0,
                "complete": a.loc[~a.unrestored, "pnl"].sum(),
                "stable": a.loc[a.stable, "pnl"].sum(),
                "stableN": int(a.stable.sum()),
                "wins": int((a.pnl > 0).sum()),
            }

        summaries[mode] = {
            "all": describe(z),
            "annual": {y: describe(z[z.year == y]) for y in YEARS},
            "before": describe(z[z.year < 2021]),
            "after": describe(z[z.year >= 2021]),
            "no2015": describe(z[z.year != 2015]),
        }
    a = frames["normal"]
    daily = a.groupby("day")[["direct", "relative"]].mean()
    out = {"matched": len(a), "dates": len(daily), "cases": summaries, "p": 0.0}
    screen = len(daily) >= 100 and len(a) >= 0.9 * len(z)
    for metric in ["direct", "relative"]:
        y = daily[metric]
        stats = base.boot(y, pd.Series(1.0, index=y.index), m.days, 10)
        checks = dict(
            pre=mean(y[y.index.year < 2021]),
            post=mean(y[y.index.year >= 2021]),
            no2015=mean(y[y.index.year != 2015]),
            drop10=mean(y.drop(y.nlargest(10).index)),
            explore=mean(a[a.split].groupby("day")[metric].mean()),
            validate=mean(a[~a.split].groupby("day")[metric].mean()),
            **{
                name: mean(rows.groupby("day")[metric].mean())
                for name, rows in frames.items()
                if name != "normal"
            },
        )
        out[metric] = stats | checks
        out["p"] = max(out["p"], stats["p_boot"] or 1.0)
        screen &= bool(
            stats["mean"] >= 0.0025
            and (stats["t_hac"] or 0) >= 3
            and all((v or 0) > 0 for v in checks.values())
        )
    out["screen"] = bool(
        screen
        and all(
            s["all"]["pending"] == 0
            and s["all"]["pnl"] > 0
            and s["all"]["available"] >= 0
            for s in summaries.values()
        )
    )
    return out


def run(m, orders, f, stats, inv):
    res = {k: evaluate(m, orders, f, k) for k in TESTS}
    for k, p in lib.holm({k: r["p"] for k, r in res.items()}).items():
        r = res[k]
        r.update(holm=p, watch=bool(r["screen"] and p <= 0.05))
        print(
            k,
            r["dates"],
            r["direct"],
            r["relative"],
            r["cases"]["normal"]["all"],
            r["holm"],
            r["watch"],
        )
    init = {
        y: {"selected": len(d), "held": int((d.q > 0).sum()), "cost": d.cost.sum()}
        for y, d in inv.groupby("year")
    }
    assert all(i["cost"] <= BUDGET - 5e6 for i in init.values())
    (HERE / "results.json").write_text(
        json.dumps(
            {"hash": digest(), "eligibility": stats, "inventory": init, "tests": res},
            indent=2,
            default=float,
            allow_nan=False,
        )
        + "\n"
    )


if __name__ == "__main__":
    main()
