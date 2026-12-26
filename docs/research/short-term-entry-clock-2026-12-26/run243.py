"""Common starting clocks, fixed order denominators, paired timing decompositions."""

import gzip
import json
from collections import Counter

import numpy as np
import pandas as pd

from tape243 import BOOKS, HERE, MODES, entry, lib, prepare, proceeds


def safe(x):
    if isinstance(x, dict):
        return {str(k): safe(v) for k, v in x.items()}
    if isinstance(x, np.generic):
        return safe(x.item())
    return None if isinstance(x, float) and not np.isfinite(x) else x


def save(name, d):
    if name.endswith(".gz"):
        y = gzip.compress(d.to_csv(index=False).encode(), mtime=0)
    else:
        y = (json.dumps(safe(d), allow_nan=False, indent=2) + "\n").encode()
    (HERE / name).write_bytes(y)


def pnl(m, r, rule, mode):
    n, paid, units, status = entry(m, r, rule, 20000.0, mode)
    if not n:
        return 0, 0.0, status, False
    j = r.j
    due = r.t + 11
    i = m.next_sell[due, j]
    stuck = i > due + 20
    credit = (
        units * m.close_ff[due + 20, j] if stuck else proceeds(m, i, j, units, mode)
    )
    ret = (credit - paid) / 20000.0
    if status == "adverse" and ret > 0:
        return 0, 0.0, "adverse_zero", False
    return n, ret, status, bool(stuck)


def events(m, z):
    a = z.copy()
    values = {}
    for k in "ONSR":
        for mode in MODES:
            rows = [pnl(m, r, k, mode) for r in z.itertuples()]
            qty, net, state, stuck = zip(*rows, strict=True)
            values[k + "_" + mode] = net
            if mode == "main":
                values[k + "_qty"] = qty
                values[k + "_state"] = state
                values[k + "_stuck"] = stuck
    y = pd.concat([a, pd.DataFrame(values, index=a.index)], axis=1)
    i, j = y.t.to_numpy() + 1, y.j.to_numpy()
    end = np.minimum(m.next_sell[i + 10, j], i + 30)
    sold = m.next_sell[i + 10, j] <= i + 30
    sale = np.where(sold, m.o[end, j], m.close_ff[end, j])
    y["sale_ratio"] = np.where(
        m.o[i, j] > 0, sale / np.where(m.o[i, j] > 0, m.o[i, j], np.nan), np.nan
    )
    y["gap"] = y.op / y.ref - 1
    y["opening5"] = y.c5 / y.op - 1
    y["delay"] = y.x_vwap / y.op - 1
    y["day_rest"] = y.cls / y.x_vwap - 1
    y["rest"] = y.sale_ratio * y.op / y.cls - 1
    y["after"] = y.sale_ratio * y.op / y.x_vwap - 1
    return y


def path(m, x, rule):
    picks = {t + 1: list(g.sort_values("slot").itertuples()) for t, g in x.groupby("t")}
    cash = nav = 1_000_000.0
    pos = {}
    orders = []
    daily = []
    cnt = Counter()
    for i in range(m.days.searchsorted("2020-01-01"), m.last + 1):
        todo = picks.get(i, [])
        budget = min(0.02 * nav, cash / max(1, len(todo)))
        for r in todo:
            if r.j in pos:
                cnt["holding"] += 1
                continue
            n, paid, units, state = entry(m, r, rule, budget, "main")
            if not n:
                cnt[state if state != "opening" else "size"] += 1
                continue
            cnt["bought"] += 1
            cash -= paid
            pos[r.j] = (i, paid, units, n)
        for j, (start, paid, units, n) in list(pos.items()):
            if i < start + 10 or m.next_sell[i, j] != i:
                continue
            amount = proceeds(m, i, j, units, "main")
            orders.append([m.codes[j], m.days[start], m.days[i], n, paid, amount])
            cash += amount
            del pos[j]
        exposure = sum(units * m.close_ff[i, j] for j, (_, _, units, _) in pos.items())
        nav = cash + exposure
        assert nav > 0 and cash >= -1e-7
        daily.append([m.days[i], cash, exposure, nav])
    fills = pd.DataFrame(
        orders, columns=["code", "buy", "sell", "qty", "paid", "received"]
    )
    p = pd.DataFrame(daily, columns=["date", "cash", "exposure", "nav"])
    if not pos:
        assert abs((fills.received - fills.paid).sum() + 1e6 - nav) < 0.01
    assert sum(cnt.values()) == len(x)
    years = (p.date.iloc[-1] - p.date.iloc[0]).days / 365.25
    report = {
        "counts": dict(cnt),
        "nav": nav,
        "dd": (p.nav / p.nav.cummax() - 1).min(),
        "cagr": (nav / 1e6) ** (1 / years) - 1,
        "mean_position": (p.exposure / p.nav).mean(),
        "open": len(pos),
    }
    return report, fills, p


def parts(x, k):
    valid = x.sig_ok & x.day_ok & x.open_ok & (x.O_qty > 0) & (x[k + "_qty"] > 0)
    a = x[valid]
    assert np.allclose(
        (1 + a.delay) * (1 + a.day_rest) * (1 + a.rest), a.sale_ratio, rtol=1e-11
    )
    assert np.allclose((1 + a.day_rest) * (1 + a.rest), 1 + a.after, rtol=1e-11)
    fields = ["tail", "gap", "opening5", "delay", "day_rest", "rest", "after"]
    return {
        "pairs": len(a),
        "days": a.day.nunique(),
        "gross_at_open": a.sale_ratio.mean() - 1,
        "price_delta": (a.after - a.sale_ratio + 1).mean(),
        **a[fields].mean().to_dict(),
    }


def score(m, x, k):
    ref = "O" if k == "N" else "N"
    y = x.copy()
    y["d"] = y[k + "_main"] - y[ref + "_main"]
    diff = y.groupby("day").d.mean()
    z = lib.boot(diff, pd.Series(1.0, index=diff.index), m.days, 10)
    paid = y[y[k + "_qty"] > 0]
    checks = {
        "early": diff[diff.index.year < 2022].mean(),
        "recent": diff[diff.index.year >= 2022].mean(),
        "trim": diff.drop(diff.nlargest(10).index).mean(),
        "splitA": y[y.split].groupby("day").d.mean().mean(),
        "splitB": y[~y.split].groupby("day").d.mean().mean(),
    }
    for f in MODES[1:]:
        checks[f] = (y[k + "_" + f] - y[ref + "_" + f]).groupby(y.day).mean().mean()
    z.update(
        orders=len(y),
        coverage=y.N.mean(),
        signals=y[k].sum(),
        fills=len(paid),
        filldays=paid.day.nunique(),
        stuck=y[k + "_stuck"].sum(),
        states=y[k + "_state"].value_counts().to_dict(),
        net=y.groupby("day")[k + "_main"].mean().mean(),
        ref=y.groupby("day")[ref + "_main"].mean().mean(),
        filled_avg=paid[k + "_main"].mean(),
        positive=(paid[k + "_main"] > 0).mean(),
        p=z["p_boot"] or 1.0,
        checks=checks,
        parts=parts(x, k),
        years=diff.groupby(diff.index.year).mean().to_dict(),
    )
    return z


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    m = lib.Market()
    assert m.days[-1] < lib.CUT
    raw = prepare(m)
    z = events(m, raw)
    save("events.csv.gz", z)
    z["day"] = pd.to_datetime(z.day)
    tests, books, paths, fills = {}, {}, [], []
    audit = {}
    for k in BOOKS:
        x = z[z.book == k]
        audit[k] = {
            "orders": len(x),
            "dates": x.day.nunique(),
            "both": (x.S & x.R).sum(),
            "opennet": x.groupby("day").O_main.mean().mean(),
            **x[["sig_ok", "day_ok", "open_ok", "x_ok", "y_ok"]].sum().to_dict(),
        }
        for signal in "ONSR":
            key = k + signal
            a, b, c = path(m, x, signal)
            books[key] = a
            paths.append(c.assign(rule=key))
            fills.append(b.assign(rule=key))
            if signal != "O":
                tests[key] = score(m, x, signal)
            print(key, a["counts"].get("bought"), a["nav"], flush=True)
    for key, p in lib.holm({k: v["p"] for k, v in tests.items()}).items():
        r = tests[key]
        a, b = books[key], books[key[0] + ("O" if key[1] == "N" else "N")]
        r.update(
            holm=p,
            watch=bool(
                r["n_days"] >= 100
                and r["filldays"] >= 50
                and r["coverage"] >= 0.95
                and r["net"] > 0
                and r["mean"] >= 0.001
                and (r["t_hac"] or 0) >= 3
                and p <= 0.05
                and min(r["checks"].values()) > 0
                and a["nav"] > max(1e6, b["nav"])
                and a["dd"] >= b["dd"]
                and not a["open"]
            ),
        )
    save("paths.csv.gz", pd.concat(paths))
    save("fills.csv.gz", pd.concat(fills))
    save("results.json", {"audit": audit, "tests": tests, "accounts": books})


if __name__ == "__main__":
    main()
