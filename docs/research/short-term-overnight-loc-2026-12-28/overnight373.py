"""Pre-priced closing orders. Cash and receivables are integer microdollars."""

import csv
import gzip
import hashlib
import io
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "short-term-option-week-2026-12-28"
sys.path.insert(0, str(BASE))
from study347 import CAL, load, tape

SYMS = ("SPY", "QQQ", "IWM", "OEF")
INITIAL = 100_000 * 10**6
BUY, SELL = 10005, 9995


def save(name, obj):
    (HERE / name).write_text(
        json.dumps(obj, ensure_ascii=False, allow_nan=False, indent=2) + "\n"
    )


def quotes(x, unit):
    c = x * unit * 100
    assert np.max(abs(c - c.round())) < 0.01
    return c.round().astype(int)


def order(op, cl):
    limit = op * 99 // 100
    return limit, cl < limit


def bp(entry, exit, div, fee):
    return ((exit * (10000 - fee) + div) / (entry * (10000 + fee)) - 1) * 10000


def holm(ps):
    ordered = np.argsort(ps)
    adjusted = np.empty(len(ps))
    adjusted[ordered] = np.minimum(
        1, np.maximum.accumulate(np.array(ps)[ordered] * np.arange(len(ps), 0, -1))
    )
    return adjusted.tolist()


def infer(net, gross, hit, seed):
    n = len(net)
    a, b = net[hit], gross[~hit]
    diff = a.mean() - b.mean()
    influence = np.where(
        hit, (net - a.mean()) / hit.mean(), -(gross - b.mean()) / (~hit).mean()
    )
    var = influence @ influence + 2 * sum(
        (1 - k / 26) * (influence[k:] @ influence[:-k]) for k in range(1, 26)
    )
    rng = np.random.default_rng(seed)

    def blocks(size):
        cs = np.cumsum(np.r_[0.0, influence, influence[: size - 1]])
        return cs[size:] - cs[:-size]

    count, rem = divmod(n, 26)
    boot = blocks(26)[rng.integers(n, size=(9999, count))].sum(axis=1)
    if rem:
        boot += blocks(rem)[rng.integers(n, size=9999)]
    return {
        "diff": diff,
        "t": diff * n / np.sqrt(var),
        "p": float((1 + (boot >= diff * n).sum()) / 10000),
    }


def account(dates, op, cl, limit, hit, exit, div):
    # One row per order date. Exit/dividend are amounts per original share.
    cash = INITIAL
    due = [0] * (len(hit) + 70)
    pending = shares = 0
    peak = INITIAL
    dd = 0.0
    out = []
    for i in range(len(hit) + 1):
        cash += due[i]
        pending -= due[i]
        if shares:
            proceeds = shares * int(exit[i - 1]) * SELL
            dist = shares * int(div[i - 1])
            due[i + 3] += proceeds
            due[dates.searchsorted(dates[i] + np.timedelta64(60, "D"))] += dist
            pending += proceeds + dist
        nav = cash + pending
        peak = max(nav, peak)
        dd = min(dd, nav / peak - 1)
        if i == len(hit):
            break
        budget = cash
        qty = cash // (int(limit[i]) * BUY)
        shares = qty if hit[i] else 0
        cash -= shares * int(cl[i]) * BUY
        assert cash >= 0
        mark = cash + pending + shares * int(cl[i]) * 10000
        peak = max(peak, mark)
        dd = min(dd, mark / peak - 1)
        out.append(
            (
                budget,
                qty,
                shares,
                cash,
                pending,
                mark,
                nav + shares * (int(exit[i]) * SELL + int(div[i]) - int(cl[i]) * BUY),
            )
        )
    years = (dates[len(hit)] - dates[0]).days / 365.2425
    return out, {
        "trades": sum(r[2] > 0 for r in out),
        "end": nav / 1e6,
        "pending": pending / 1e6,
        "cagr": 100 * ((nav / INITIAL) ** (1 / years) - 1),
        "drawdown": 100 * dd,
    }


def summarize(hit, gross, modes, mask):
    h = hit & mask
    n = int(h.sum())
    base = float(gross[mask & ~hit].mean())
    return dict(
        n=n,
        days=int(mask.sum()),
        base=base,
        gross=float(gross[h].mean()) if n else None,
        **{k: float(v[h].mean()) if n else None for k, v in modes.items()},
    )


def evaluate(q, seed):
    dates = q.index
    n = int(dates.searchsorted("2026-11-01"))
    unit = q.unit.to_numpy(dtype=int)
    op, cl = (quotes(q[k].to_numpy(), unit) for k in ("op", "cl"))
    split = unit[:n] // unit[1 : n + 1]
    assert (split >= 1).all()
    exit = op[1 : n + 1] * split
    day = 10000 * (cl[1 : n + 1] * split / exit - 1)
    div = np.rint(q["div"].to_numpy()[1 : n + 1] * unit[:n] * 1e6).astype(int)
    op, cl = op[:n], cl[:n]
    limit, h = order(op, cl)
    gross = bp(cl, exit, div, 0)
    net = bp(cl, exit, div, 5)
    modes = {
        "net": net,
        "double": bp(cl, exit, div, 10),
        "atLimit": bp(limit, exit, div, 5),
    }
    years = dates[:n].year.to_numpy()
    keep = np.ones(n, bool)
    best = np.flatnonzero(h)[np.argsort(net[h])[-10:]]
    keep[best] = False
    scopes = {
        "full": years > 0,
        "early": years < 2014,
        "late": years >= 2014,
        "recent": years >= 2020,
        "since22": years >= 2022,
        "trim": keep,
    }
    periods = {k: summarize(h, gross, modes, v) for k, v in scopes.items()}
    annual = {str(y): summarize(h, gross, modes, years == y) for y in np.unique(years)}
    rows, acct = account(dates, op, cl, limit, h, exit, div)
    stats = dict(
        periods=periods,
        annual=annual,
        account=acct,
        touch=int((limit == cl).sum()),
        win=100 * float((net[h] > 0).mean()),
        budget=float(np.where(h, net, 0.0).mean()),
        nextDay=float(day[h].mean()),
        **infer(net, gross, h, seed),
    )
    data = zip(
        dates[:n].strftime("%Y-%m-%d"),
        dates[1 : n + 1].strftime("%Y-%m-%d"),
        op,
        cl,
        limit,
        h.astype(int),
        split,
        exit,
        div,
        gross,
        net,
        modes["double"],
        modes["atLimit"],
        day,
        keep.astype(int),
        rows,
    )
    return stats, data


def passes(s):
    a = s["periods"]
    f = a["full"]
    return bool(
        f["n"] >= 100
        and min(a["early"]["n"], a["late"]["n"]) >= 30
        and s["diff"] >= 10
        and s["t"] >= 3
        and s["holm"] <= 0.05
        and s["account"]["end"] > 100000
        and all(p["net"] > max(0, p["base"]) for p in a.values())
        and min(f["double"], f["atLimit"]) > max(0, f["base"])
    )


def main():
    dates, funds = load()
    files = [CAL, BASE / "funds.json.gz", BASE / "study347.py", BASE / "capture347.py"]
    save(
        "inputs.json",
        {
            str(p.relative_to(HERE.parent)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in files
        },
    )
    csvbuf = io.StringIO()
    writer = csv.writer(csvbuf, lineterminator="\n")
    writer.writerow(
        [
            "symbol",
            "date",
            "sellDate",
            "openCent",
            "closeCent",
            "limitCent",
            "filled",
            "split",
            "exitCent",
            "divMicro",
            "grossBp",
            "netBp",
            "doubleBp",
            "atLimitBp",
            "nextDayBp",
            "keepTrim",
            "availableMicro",
            "orderQty",
            "shares",
            "cashMicro",
            "dueMicro",
            "closeNavMicro",
            "exitNavMicro",
        ]
    )
    results = {}
    for i, s in enumerate(SYMS):
        st, data = evaluate(tape(dates, s, funds[s]), 373 + i)
        results[s] = st
        for *fields, acct in data:
            writer.writerow([s, *fields, *acct])
    for s, p in zip(results, holm([v["p"] for v in results.values()])):
        st = results[s]
        st["holm"] = p
        st["watch"] = passes(st)
        print(s, st["periods"]["full"], st["account"], st["t"], p)
    save("results.json", results)
    (HERE / "daily.csv.gz").write_bytes(
        gzip.compress(csvbuf.getvalue().encode(), mtime=0)
    )


if __name__ == "__main__":
    main()
