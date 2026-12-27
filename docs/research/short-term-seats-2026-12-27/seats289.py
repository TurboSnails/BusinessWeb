"""L-289. Historical board disclosures, never impute missing institutional rows."""

import gzip
import hashlib
import json
import sys
from datetime import date, timedelta

import numpy as np
import pandas as pd

from fetch289 import END, FIRST, ROOT, SOURCES

LAB = ROOT.parent
OLD = LAB / "short-term-block-2026-12-25"
sys.path.insert(0, str(OLD))
import l182 as base
from account182 import replay

RULES = ["PP", "PN", "NP", "NN"]
KEY = ["code", "day"]
TYPES = ["涨幅", "跌幅", "振幅", "换手率"]
PATHS = [
    ROOT / k for k in ["PLAN.md", "fetch289.py", "seats289.py", "lists.json.gz"]
] + [OLD / "l182.py", OLD / "account182.py", *base.PATHS[4:]]


def digest():
    return hashlib.sha256(b"".join(p.read_bytes() for p in PATHS)).hexdigest()


def validate(pages):
    rows = []
    for k in SOURCES:
        start = FIRST
        for y in range(FIRST.year, END.year + 1):
            group = [g for g in pages if g["kind"] == k and int(g["a"][:4]) == y]
            first = group[0]
            assert date.fromisoformat(first["a"]) == start
            assert date.fromisoformat(first["b"]) == min(END, date(y, 12, 31))
            assert [r["page"] for r in group] == list(range(1, first["pages"] + 1))
            assert sum(len(r["rows"]) for r in group) == first["count"]
            for r in group:
                assert all(r[h] == first[h] for h in ["a", "b", "count", "pages"])
                assert all(r["a"] <= x[1] <= r["b"] for x in r["rows"])
                rows.extend([k, *v] for v in r["rows"])
            start = date.fromisoformat(first["b"]) + timedelta(days=1)
        assert start == END + timedelta(days=1)
    assert len(rows) == sum(len(r["rows"]) for r in pages)
    f = pd.DataFrame(
        rows,
        columns=["kind", "code", "day", "why", "close", "amount", "buy", "sell", "net"],
    )
    assert not f.duplicated(["kind", *KEY, "why"]).any()
    return f


def reason(s):
    if not isinstance(s, str) or any(
        t in s
        for t in [
            "连续",
            "累计",
            "交易日内",
            "无价格涨跌幅",
            "退市",
            "异常期间",
            "首日",
            "可转债",
        ]
    ):
        return -1
    return next((i for i, v in enumerate(TYPES) if v in s and "日" in s), -1)


def combine(raw):
    f = raw.loc[raw.code.str.match(r"^(00|30|60|68)\d{4}$")].copy()
    f["type"] = f.why.map(reason)
    a = {
        "source": raw.groupby("kind").size().to_dict(),
        "mainland": f.groupby("kind").size().to_dict(),
    }
    # Save the full set of board days before filtering controls.
    listed = f[KEY].drop_duplicates()
    f = f[f.type >= 0].copy()
    f["invalid"] = ~(
        (f.close > 0)
        & (f.amount > 0)
        & (f.buy >= 0)
        & (f.sell >= 0)
        & ((f.buy - f.sell - f.net).abs() <= 0.020001)
    )
    cols = ["close", "amount", "buy", "sell", "net"]
    conflict = f.groupby(["kind", *KEY])[cols].transform("nunique").max(axis=1) > 1
    f["bad"] = (conflict | f.invalid).groupby([f.code, f.day]).transform("max")
    a.update(
        single=f.groupby("kind").size().to_dict(),
        invalid=int(f.invalid.sum()),
        conflict=int(conflict.sum()),
        listed=len(listed),
    )
    both = f[(f.kind == "all") & ~f.bad].merge(
        f[(f.kind == "org") & ~f.bad],
        on=[*KEY, "why", "type"],
        suffixes=("", "_org"),
        validate="1:1",
    )
    both = both.sort_values([*KEY, "type", "why"]).drop_duplicates(KEY).copy()
    a["paired"] = len(both)
    clean = both[
        (abs(both.amount_org / both.amount - 1) <= 0.01)
        & (abs(both.close - both.close_org) <= 0.0050001)
    ].copy()
    a["consistent"] = len(clean)
    clean = clean[
        (clean.net.abs() > 0.010001) & (clean.net_org.abs() > 0.010001)
    ].copy()
    a["directional"] = len(clean)
    z = clean[KEY + ["type", "why", "amount", "close", "net", "net_org"]].rename(
        columns={"net": "boardNet", "net_org": "orgNet"}
    )
    return listed, z, a


def prepare(m, raw):
    listed, f, a = combine(raw)
    z = listed.merge(f, on=KEY, how="left", validate="1:1")
    z["t"] = m.days.get_indexer(pd.to_datetime(z.day))
    z["j"] = m.codes.get_indexer(z.code)
    z = z[(z.t >= 0) & (z.j >= 0)].copy()
    mask = z.orgNet.notna()
    local = base.matrix(m, "close")[z.t, z.j]
    exact = np.isfinite(local) & (abs(local - z.close) <= 0.0050001)
    a["priceMismatch"] = int((mask & ~exact).sum())
    z["usable"] = mask & exact & m.pool[z.t, z.j]
    a["eligible"] = int(z.usable.sum())
    a["priceLast"] = str(m.days[-1].date())
    a["lastExit"] = str(m.days[m.last].date())
    return z, a


def price(m, z):
    pieces = []
    for t, rows in z.groupby("t"):
        x = rows[rows.usable].copy()
        if x.empty:
            continue
        stocks = np.flatnonzero(m.pool[t])
        local = np.searchsorted(stocks, x.j)
        other = ~np.isin(stocks, rows.j)
        r = m.c[t, stocks] / m.close_ff[t - 1, stocks] - 1
        scale = m.amt[t, stocks] / m.adv[t, stocks]
        assert np.isfinite(r + scale).all()

        def rank(a):
            return np.argsort(np.argsort(a, kind="stable"), kind="stable") * 5 // len(a)

        groups = [m.group[t, stocks], m.ind[t, stocks], rank(r) * 5 + rank(scale)]
        x["ret1"] = r[local]
        x["ret10"] = m.c[t, x.j] / m.close_ff[t - 10, x.j] - 1
        x["adv"] = m.adv[t, x.j]
        x["amtRatio"] = m.amt[t, x.j] / x.amount
        for lag in (0, 1):
            i = t + lag
            gross, net, stress, status = m.legs(i, stocks, i + 1 + base.H)
            assert np.isfinite(gross + net + stress).all() and max(status) < 3
            if not lag:
                x["gross"] = gross[local]
                x["net"] = net[local]
                x["stress"] = stress[local]
                x["status"] = status[local]
            for ref, label in zip(base.REFS, groups, strict=True):
                x[ref + ("_late" if lag else "")] = (
                    net - base.benchmark(label, other, gross)
                )[local]
        pieces.append(x)
    e = pd.concat(pieces).sort_values(KEY[::-1]).reset_index(drop=True)
    e.day = pd.to_datetime(e.day)
    e["explore"] = m.explore[e.j]
    e["board"] = e.boardNet > 0
    e["inst"] = e.orgNet > 0
    e["rule"] = np.char.add(np.where(e.board, "P", "N"), np.where(e.inst, "P", "N"))
    e["diverge"] = e.board & ~e.inst
    e["venue"] = np.where(e.code.str.startswith("6"), "SH", "SZ")
    e["year"] = e.day.dt.year
    e["month"] = e.day.dt.strftime("%Y-%m")
    e["sign"] = np.sign(e.ret1)
    e["kind"] = e.type.astype(int)
    v, s = base.raw_tape(m)
    e["candle"] = s[e.t, e.j]
    for lag in (0, 1):
        tt = e.t.to_numpy() - lag
        j = e.j.to_numpy()
        window = tt[None, :] + np.arange(-10, 1)[:, None]
        tests, bases = base.patterns(
            v[window, j], s[window, j], m.c[tt[None, :] + np.arange(-59, 1)[:, None], j]
        )
        for i in (0, 2):
            suffix = f"{i}" + ("_prev" if lag else "")
            e["P" + suffix] = tests[i]
            e["base" + suffix] = bases[i]
    return e.drop(columns=["usable", "type"])


MEAS = ["inst", "board", "diverge"]


def compare(e, k, fix=False):
    cols = ["year", "venue", "kind", "candle", "sign"] + (["board"] if fix else [])
    out = []
    for _, g in e[e["base" + k]].groupby(cols):
        c = g[~g["P" + k]].sort_values(["day", "code"])
        if len(c) < 5:
            continue
        r1 = c.ret1.to_numpy()
        r10 = c.ret10.to_numpy()
        for ix, r in g[g["P" + k]].iterrows():
            a = abs(r1 - r.ret1) / 0.02
            b = abs(r10 - r.ret10) / 0.05
            dist = np.where((a <= 1) & (b <= 1), a * a + b * b, np.inf)
            take = np.argsort(dist, kind="stable")[:5]
            if np.isfinite(dist[take[-1]]):
                out.append([ix, *c.index[take]])
    return np.array(out, dtype=int).reshape(-1, 6)


def describe(e, pairs):
    values = e[MEAS].to_numpy(float)
    y = values[pairs[:, 0]]
    ref = values[pairs[:, 1:]].mean(axis=1)
    diff = y - ref
    assert len(y) > 0
    month, names = pd.factorize(e.month.iloc[pairs[:, 0]], sort=True)
    weights = np.random.default_rng(289).multinomial(
        len(names), np.full(len(names), 1 / len(names)), size=4999
    )
    sums = np.column_stack([np.bincount(month, weights=d) for d in diff.T])
    avg = (weights @ sums) / (weights @ np.bincount(month))[:, None]
    out = {
        "n": len(y),
        "months": len(names),
        "uniquePeers": len(np.unique(pairs[:, 1:])),
    }
    for i, name in enumerate(MEAS):
        out[name] = {
            "hit": y[:, i].mean(),
            "control": ref[:, i].mean(),
            "delta": diff[:, i].mean(),
            "ci": np.quantile(avg[:, i], [0.025, 0.975]).tolist(),
        }
    return out


def direction(e):
    allpairs = []
    summary = {}
    for i in ["0", "2"]:
        group = e[e["base" + i]]
        by = group.groupby("P" + i)
        z = {
            "hit": int(group["P" + i].sum()),
            "base": len(group),
            "raw": by[MEAS].mean().to_dict("records"),
        }
        for label, k, fix in [
            ("main", i, False),
            ("sameBoard", i, True),
            ("previous", i + "_prev", False),
        ]:
            pairs = compare(e, k, fix)
            allpairs.append(
                pd.DataFrame(pairs, columns=["row", "a", "b", "c", "d", "e"]).assign(
                    rule="P" + i, mode=label
                )
            )
            z[label] = describe(e, pairs)
            if label == "main":
                for name, cond in [
                    ("SH", e.venue == "SH"),
                    ("SZ", e.venue == "SZ"),
                    ("before", e.year < 2017),
                    ("after", e.year >= 2017),
                ]:
                    z[name] = describe(e, pairs[cond.to_numpy()[pairs[:, 0]]])
        summary["P" + i] = z
    return summary, pd.concat(allpairs, ignore_index=True)


def save(name, data):
    (ROOT / (name + ".csv.gz")).write_bytes(
        gzip.compress(data.to_csv(index=False).encode(), mtime=0)
    )


def run():
    raw = validate(json.loads(gzip.decompress((ROOT / "lists.json.gz").read_bytes())))
    m = base.Market()
    assert m.days[-1] < base.CUT <= pd.Timestamp("2023-11-01") and base.H == 10
    z, a = prepare(m, raw)
    print(a, flush=True)
    e = price(m, z)
    assert len(e) == a["eligible"]
    d, p = direction(e)
    save("events", e)
    save("pairs", p)
    ref = base.matrix(m, "ref_close")
    op = base.matrix(m, "open")
    out = {}
    for key in RULES:
        f = e[e.rule == key]
        r = base.evaluate(f, m.days)
        r["account"] = base.simulate(m, f, ref, op)
        r["doubleAccount"] = base.simulate(m, f, ref, op, slip=2)
        r["lateAccount"] = base.simulate(m, f, ref, op, delay=1)
        if not r["account"]["end_positions"]:
            r["reconcile"] = replay(m, ref, op, f, r)
        out[key] = r
        print(key, len(f), r["days"], r["net"], r["account"]["net_profit"], flush=True)
    for k, q in base.holm({k: r["p"] for k, r in out.items()}).items():
        r = out[k]
        r.update(
            holm=q,
            watch=bool(
                r["screen"]
                and q <= 0.05
                and r["account"]["nav"] > 1e6
                and not r["account"]["end_positions"]
            ),
        )
    return {"hash": digest(), "audit": a, "directions": d, "results": out}


if __name__ == "__main__":
    (ROOT / "results.json").write_text(
        json.dumps(run(), indent=2, allow_nan=False, default=float) + "\n"
    )
