"""L-238. Turnover ranking is public. Net flow never enters a signal."""

import gzip
import json
import sys

import pandas as pd

from fetch238 import HERE

PREV = HERE.parent / "short-term-stake-2026-12-25"
sys.path.insert(0, str(PREV))
import stake215 as lib

base = lib.base
REFS = lib.REFS
RULES = "AFSTVG"
KEY = ["day", "venue", "code"]


def save(name, df):
    (HERE / (name + ".csv.gz")).write_bytes(
        gzip.compress(df.to_csv(index=False).encode(), mtime=0)
    )


def write(name, r):
    (HERE / name).write_text(
        json.dumps(
            r, ensure_ascii=False, indent=2, allow_nan=False, default=lambda x: x.item()
        )
        + "\n"
    )


def source():
    blobs = json.loads(gzip.decompress((HERE / "stockconnect.json.gz").read_bytes()))
    assert [b["year"] for b in blobs] == list(range(2014, 2024))
    assert all(sum(p["count"] for p in b["source"]) == len(b["rows"]) for b in blobs)
    f = pd.DataFrame([r for b in blobs for r in b["rows"]]).rename(
        columns={
            "TRADE_DATE": "day",
            "MUTUAL_TYPE": "venue",
            "SECURITY_CODE": "code",
            "RANK": "place",
        }
    )
    f["day"] = pd.to_datetime(f.day)
    assert f.day.min() >= pd.Timestamp("2014-11-17") and f.day.max() <= pd.Timestamp(
        "2023-08-11"
    )
    return f.sort_values(["day", "venue", "place"]).reset_index(drop=True)


def rank_only(f):
    z = f[KEY + ["place"]].copy()
    g = z.groupby(["venue", "day"])
    ok = (
        (g.code.transform("size") == 10)
        & (g.code.transform("nunique") == 10)
        & (g.place.transform("nunique") == 10)
        & g.place.transform("min").eq(1)
        & g.place.transform("max").eq(10)
    )
    z = z[ok].sort_values(["day", "venue", "place"]).reset_index(drop=True)
    z["session"] = z.groupby("venue").day.rank(method="dense").astype(int)
    stock = z.groupby(["venue", "code"]).session
    z["ready"] = (z.session > 20) & (z.day >= pd.Timestamp("2015-01-01"))
    z["F"] = stock.diff().fillna(100) > 20
    z["S"] = stock.diff(4).eq(4)
    z["T"] = z.place.eq(1)
    assert (
        z.venue.isin(["001", "003"]).all() and not z.duplicated(["day", "code"]).any()
    )
    return z


def align(raw, m):
    f = rank_only(raw)
    z = f[f.code.str.fullmatch(r"(?:60|68|00|30)\d{4}")].copy()
    z["t"] = m.days.get_indexer(z.day)
    z["j"] = m.codes.get_indexer(z.code)
    assert z.t.min() >= 0 and z.t.max() + 32 <= m.last
    z["buy"] = m.days[z.t + 1]
    z["weekend"] = False
    audit = {
        "rows": len(raw),
        "complete": len(f),
        "channels": f.groupby("venue").day.nunique().to_dict(),
        "stocks": len(z),
        "missing": int((z.j < 0).sum()),
        "ready": int(z.ready.sum()),
    }
    return z[z.j >= 0], audit


def cooldown(z):
    last = {}
    take = []
    for r in z.sort_values(["t", "j"]).itertuples():
        if r.t >= last.get(r.code, -100) + 20:
            last[r.code] = r.t
            take.append(r.Index)
    return z.loc[take]


def direction(raw):
    b = raw.BUY_AMT
    s = raw.SELL_AMT
    tot = raw.DEAL_AMT
    net = raw.NET_BUY_AMT
    b0 = b.fillna(0)
    s0 = s.fillna(0)
    ok = (
        (tot > 0)
        & (b0 >= 0)
        & (s0 >= 0)
        & ((b0 + s0 - tot).abs() < 0.01)
        & ((b0 - s0 - net).abs() < 0.01)
    )
    f = raw[KEY].copy()
    f["signed"] = net.where(ok)
    f["fraction"] = (net / tot).where(ok)
    f["one_side"] = ok & (b.isna() | s.isna())
    return f


def main():
    assert lib.CUT <= pd.Timestamp("2023-11-01") and lib.H == 10
    raw = source()
    m = lib.Market()
    z, audit = align(raw, m)
    print(audit, flush=True)
    e = lib.price(m, z)
    e = e[e.ready].reset_index(drop=True)
    e["G"] = e.F & e.V
    assert (e.A & (~e.V | e.pattern_valid)).all()
    audit.update(
        eligible=len(e),
        eligible_codes=e.code.nunique(),
        last=str(m.days[m.last].date()),
    )
    save("events", e)
    print(e[list(RULES)].sum(), flush=True)
    ref, op = lib.matrix(m)
    tests = {}
    orders = []
    curves = []
    for k in RULES:
        x = e[e[k]].copy()
        r = base.evaluate(m, x)
        matched = x.dropna(subset=REFS)
        days = matched.groupby("day")
        first = cooldown(x).dropna(subset=REFS)
        r.update(
            median=days.net.mean().median(),
            stress=days.stress.mean().mean(),
            pre=days.net.mean().loc[lambda a: a.index.year < 2021].mean(),
            post=days.net.mean().loc[lambda a: a.index.year >= 2021].mean(),
            thin={
                "n": len(first),
                "dates": first.day.nunique(),
                "net": first.groupby("day").net.mean().mean(),
                **{a: first.groupby("day")[a].mean().mean() for a in REFS},
            },
        )
        for delay, account in enumerate(["account", "delayed_account"]):
            fills, nav, r[account] = lib.account(m, x, ref, op, delay)
            audit2 = lib.simulate(m, x, ref, op, delay)
            assert (
                r[account]["counts"] == audit2["counts"]
                and abs(r[account]["nav"] - audit2["nav"]) < 1e-6
            )
            assert r[account]["end_positions"] == 0
            orders.append(fills.assign(rule=k, delay=delay))
            curves.append(nav.reset_index(names="day").assign(rule=k, delay=delay))
        tests[k] = r
        print(k, r["n"], r["dates"], r["net"], r["p"], r["account"]["cagr"], flush=True)
    for k, p in lib.holm({k: r["p"] for k, r in tests.items()}).items():
        tests[k].update(holm=p, watch=bool(tests[k]["screen"] and p <= 0.05))
    save("orders", pd.concat(orders))
    save("curves", pd.concat(curves))
    write("results.json", {"audit": audit, "tests": tests})


if __name__ == "__main__":
    main()
