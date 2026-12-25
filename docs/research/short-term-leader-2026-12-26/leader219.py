"""L-219. Prior-session industry leaders, trailing correlations, then frozen trading."""

import gzip
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
PEER = HERE.parent / "short-term-peer-2026-12-25"
BASE = HERE.parent / "short-term-retest-2026-12-25"
VOL = HERE.parent / "short-term-volume-2026-12-25"
BLOCK = HERE.parent / "short-term-block-2026-12-25"
sys.path[:0] = list(map(str, [PEER, BASE, VOL, BLOCK]))
from l173 import patterns, raw_tape
from l182 import matrix
from peers193 import CUT, SWITCH, Market, industry, peer_mean
from retest190 import account
from stats190 import holm, summarize

EPS = 1e-10
RULES = ["LH", "LB", "FH", "FB"]
WIDTH = np.array([0.02, 0.1, np.log(5), np.log(3)])


def save(name, data):
    b = (
        json.dumps(
            data,
            ensure_ascii=False,
            indent=None if name.endswith(".gz") else 2,
            allow_nan=False,
            default=float,
        )
        + "\n"
    ).encode()
    (HERE / name).write_bytes(gzip.compress(b, mtime=0) if name.endswith(".gz") else b)


def csv(name, x):
    x.to_csv(
        HERE / (name + ".csv.gz"),
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )


def grid(m):
    mask = (
        (m.days >= "2010-01-04")
        & (m.days <= "2023-08-15")
        & ((m.days < SWITCH) | (m.days > "2021-08-06"))
    )
    ts = np.flatnonzero(mask)
    levels, _, labels, audit = industry(m, np.union1d(ts, ts - 1))
    return ts, levels, labels, audit


def prices(m, v):
    prior = m.c[:-1]
    good = np.isfinite(v[1:]) & np.isfinite(v[:-1]) & (prior > 0) & (m.c[1:] > 0)
    r = np.full_like(m.c, np.nan)
    np.divide(m.c[1:], prior, out=r[1:], where=good)
    r -= 1
    keep = np.isfinite(r) & m.pool
    n = keep.sum(axis=1)
    market = np.where(keep, r, 0).sum(axis=1) / np.where(n > 0, n, np.nan)
    return r, market, r - market[:, None]


def lagged(res, t, k, j):
    a = res[t - 61 : t - 1, k, None]
    b = res[t - 60 : t, j]
    valid = np.isfinite(a) & np.isfinite(b)
    n = valid.sum(axis=0)

    def center(x):
        mid = np.where(valid, x, 0).sum(axis=0) / np.maximum(n, 1)
        return np.where(valid, x - mid, 0)

    x, y = center(a), center(b)
    norm = np.sqrt((x * x).sum(axis=0) * (y * y).sum(axis=0))
    return np.divide(
        (x * y).sum(axis=0),
        norm,
        out=np.full(len(j), np.nan),
        where=(norm > 0)
        & (n >= 45)
        & (
            np.where(valid, a, -np.inf).max(axis=0)
            > np.where(valid, a, np.inf).min(axis=0)
        )
        & (
            np.where(valid, b, -np.inf).max(axis=0)
            > np.where(valid, b, np.inf).min(axis=0)
        ),
    ), n


def rank(j, score):
    return np.lexsort((j, -np.round(score, 12)))


def top(level, cap, members):
    sort = members[np.lexsort((members, -cap[members], level[members]))]
    return sort[np.r_[True, np.diff(level[sort]) != 0]] if len(sort) else sort


def qualify(m, t, levels, r):
    prior = levels[t - 1]
    lead = top(prior, m.cap[t - 1], np.flatnonzero(m.pool[t - 1] & (prior >= 0)))
    good = (
        m.pool[t - 1]
        & m.pool[t]
        & (prior >= 0)
        & (prior == levels[t])
        & (m.amt[t - 1] > 0)
        & (m.amt[t] > 0)
        & np.isfinite(r)
    )
    members = good.copy()
    members[lead] = False
    heads = lead[
        good[lead]
        & (np.abs(r[lead]) >= 0.05 - EPS)
        & (m.amt[t, lead] / m.adv[t, lead] >= 1.5 - EPS)
    ]
    groups = []
    for k in heads:
        j = np.flatnonzero(members & (prior == prior[k]))
        if len(j) < 8:
            continue
        direction = 1 if r[k] > 0 else -1
        if direction * (r[k] - r[j].mean()) >= 0.03 - EPS:
            groups.append((direction, k, j))
    return members, groups


def select(res, t, k, j, sign, r, market):
    eligible = j[(r[k] - r[j]) * sign >= 0.02 - EPS]
    if len(eligible) < 3:
        return
    score, n = lagged(res, t, k, eligible)
    l = r[eligible] <= market + EPS
    for label, mask in [("L", l), ("F", ~l)]:
        a = np.flatnonzero(mask & np.isfinite(score))
        if len(a) < 3:
            continue
        b = a[rank(eligible[a], score[a])]
        for end, i, other in [("H", b[0], b[-1]), ("B", b[-1], b[0])]:
            yield label + end, eligible[i], eligible[other], score[i], n[i], len(b)


def controls(x, j, candidates):
    dist = np.abs(x[candidates] - x[j]) / WIDTH
    ix = np.flatnonzero((dist <= 1 + 1e-8).all(axis=1))
    return candidates[ix[np.argsort(dist[ix].sum(axis=1), kind="stable")[:3]]]


def future(m, v, t, j):
    if not np.isfinite(v[t + 1, j]):
        return [np.nan] * 3
    return [
        m.o[t + 1, j] / m.c[t, j] - 1,
        m.c[t + 1, j] / m.o[t + 1, j] - 1,
        m.c[t + 1, j] / m.c[t, j] - 1,
    ]


def collect(m, ts, levels, labels, v, sgn):
    returns, markets, res = prices(m, v)
    triggers, events, refs = [], [], []
    cal = m.days.strftime("%F")
    for t in ts:
        r = returns[t]
        market = markets[t]
        members, groups = qualify(m, t, levels, r)
        if not groups:
            continue
        active = [levels[t, k] for sign, k, _ in groups if sign == 1]
        other = members & ~np.isin(levels[t], active)
        with np.errstate(invalid="ignore", divide="ignore"):
            x = np.column_stack(
                [
                    r,
                    m.c[t] / m.c[t - 20] - 1,
                    np.log(m.cap[t]),
                    np.log(m.amt[t] / m.adv[t]),
                ]
            )
        other &= np.isfinite(x).all(axis=1)
        pool = np.flatnonzero(m.pool[t])
        g, n, s, st = m.legs(t, pool, t + 6)
        _, late, _, ls = m.legs(t + 1, pool, t + 7)
        assert np.isfinite(g + n + s + late).all() and max(st.max(), ls.max()) < 3
        gross, net, anchor = np.full((3, len(m.codes)), np.nan)
        gross[pool], net[pool], anchor[pool] = g, n, peer_mean(m.group[t, pool], g)
        for sign, k, peers in groups:
            sector = levels[t, k]
            selected = list(select(res, t, k, peers, sign, r, market))
            triggers.append(
                {
                    "t": t,
                    "date": cal[t],
                    "sector": labels[sector],
                    "leader": m.codes[k],
                    "side": sign,
                    "change": r[k],
                    "ratio": m.amt[t, k] / m.adv[t, k],
                    "count": len(peers),
                    "industry_move": r[peers].mean(),
                    "market": market,
                    "picks": len(selected),
                }
            )
            for key, j, partner, corr, pairs, count in selected:
                info = {
                    "t": t,
                    "j": j,
                    "date": cal[t],
                    "sector": labels[sector],
                    "leader": m.codes[k],
                    "code": m.codes[j],
                    "rule": key,
                    "side": sign,
                    "partner": m.codes[partner],
                    "score": corr,
                    "obs": pairs,
                    "count": count,
                    "ret": r[j],
                    "logcap": x[j, 2],
                    "gap": None,
                    "intraday": None,
                    "nextday": None,
                }
                info["gap"], info["intraday"], info["nextday"] = future(m, v, t, j)
                if sign < 0:
                    events.append(info)
                    continue
                pos = np.searchsorted(pool, j)
                ids = np.flatnonzero(
                    other
                    & (m.ind[t] == m.ind[t, j])
                    & ((r <= market + EPS) == (key[0] == "L"))
                )
                adj = controls(x, j, ids)
                p2 = bool(
                    patterns(
                        v[t - 10 : t + 1, [j]],
                        sgn[t - 10 : t + 1, [j]],
                        m.c[t - 59 : t + 1, [j]],
                    )[0][2][0]
                )
                info.update(
                    gross=g[pos],
                    net=n[pos],
                    stress=s[pos],
                    late=late[pos],
                    status=st[pos],
                    late_status=ls[pos],
                    A=anchor[j],
                    B=gross[partner],
                    B_net=net[partner],
                    C=gross[adj].mean() if len(adj) else np.nan,
                    C_net=net[adj].mean() if len(adj) else np.nan,
                    sector_net=net[peers].mean(),
                    sector_gross=gross[peers].mean(),
                    full=np.isfinite(v[t - 10 : t + 1, j]).all(),
                    P2=p2,
                    split=m.explore[j],
                    mom=x[j, 1],
                    logvol=x[j, 3],
                )
                events.append(info)
                for h in adj:
                    refs.append(
                        {
                            "t": t,
                            "code": m.codes[j],
                            "ref": m.codes[h],
                            "sector": labels[levels[t, h]],
                            "ret": r[h],
                            "mom": x[h, 1],
                            "logcap": x[h, 2],
                            "logvol": x[h, 3],
                            "gross": gross[h],
                            "net": net[h],
                        }
                    )
    return pd.DataFrame(triggers), pd.DataFrame(events), pd.DataFrame(refs)


def main():
    assert CUT <= pd.Timestamp("2023-11-01")
    m = Market()
    assert m.days[-1] < CUT
    ts, levels, labels, audit = grid(m)
    print("grid", audit, flush=True)
    v, s = raw_tape(m)
    z, f, refs = collect(m, ts, levels, labels, v, s)
    del v, s
    csv("triggers", z)
    csv("events", f)
    csv("controls", refs)
    print(z.groupby("side").size(), f.groupby(["side", "rule"]).size(), flush=True)
    audit.update(
        first=str(m.days[ts[0]].date()),
        last=str(m.days[ts[-1]].date()),
        account_end=str(m.days[m.last].date()),
    )
    m.open = matrix(m, "open")
    m.ref_close = matrix(m, "ref_close")
    f.date = pd.to_datetime(f.date)
    accounts, paths, results = {}, {}, {}
    for k in RULES:
        a = f[(f.rule == k) & (f.side == 1)]
        accounts[k], paths[k] = account(m, a)
        results[k] = summarize(a, accounts[k], m.days)
        print(
            k,
            results[k]["n"],
            results[k]["net"],
            results[k]["tests"]["C_net"]["mean"],
            accounts[k]["nav"],
            flush=True,
        )
    for k, p in holm({k: r["p"] for k, r in results.items()}).items():
        results[k].update(holm=p, watch=bool(p <= 0.05 and results[k]["screen"]))
    save("results.json", {"audit": audit, "tests": results})
    save("accounts.json", accounts)
    save("paths.json.gz", paths)


if __name__ == "__main__":
    main()
