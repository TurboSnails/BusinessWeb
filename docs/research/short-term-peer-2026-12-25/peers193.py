"""Peer events based on publicly dated reports, not an ex-post reporting calendar."""

import gzip
import json
import sys
from collections import Counter
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
BASE = HERE.parent / "short-term-gap-calendar-2026-12-25"
sys.path.insert(0, str(BASE))
from calendar192 import CUT, Market, prices, raw_reports, store
from replay192 import account
from scan import peer_mean

RULES = ["1L", "1F", "2L", "2F"]
START = "2014-04-01"
END = "2023-08-15"
SWITCH = pd.Timestamp("2021-07-30")


def save(name, x):
    (HERE / name).write_text(json.dumps(x, indent=2, ensure_ascii=False, allow_nan=False) + "\n")


def industry(m, dates):
    iv = pd.read_parquet(
        store.market_dir("cn") / "industry_pit.parquet",
        columns=["system", "avail_date", "end_date", "code", "level1_name", "level2_name", "backfilled"],
        filters=[("avail_date", "<", CUT), ("system", "in", ["sw_old", "sw2021"])],
    )
    daily = pd.read_parquet(
        store.market_dir("cn") / "prices.parquet",
        columns=["code", "date", "industry"],
        filters=[("date", "in", list(m.days[dates])), ("date", "<", CUT)],
    )
    daily = daily.dropna(subset=["industry"])
    assert daily.date.max() < CUT
    ii = m.days.get_indexer(daily.date)
    jj = m.codes.get_indexer(daily.code)
    assert min(ii) >= 0 and min(jj) >= 0
    names = pd.Index(daily.industry.unique())
    lookup = np.full(m.pool.shape, -1, np.int16)
    lookup[ii, jj] = names.get_indexer(daily.industry)
    iv = iv.dropna(subset=["level1_name", "level2_name"]).copy()
    iv["j"] = m.codes.get_indexer(iv.code)
    iv = iv[iv.j >= 0]
    iv["l1"] = names.get_indexer(iv.level1_name)
    iv["l2"], labels = pd.factorize(iv.system + "|" + iv.level1_name + "|" + iv.level2_name, sort=True)
    level = np.full(m.pool.shape, -1, np.int16)
    back = np.zeros(m.pool.shape, bool)
    for r in iv.itertuples():
        left = max(r.avail_date, SWITCH) if r.system == "sw2021" else r.avail_date
        a = m.days.searchsorted(left)
        b = len(m.days) if pd.isna(r.end_date) else m.days.searchsorted(r.end_date, side="right")
        if r.system == "sw_old":
            b = min(b, m.days.searchsorted(SWITCH))
        if a >= b:
            continue
        assert np.all(level[a:b, r.j] < 0)
        level[a:b, r.j] = r.l2
        back[a:b, r.j] = r.backfilled
    parent = iv.drop_duplicates("l2").set_index("l2").l1.reindex(range(len(labels))).to_numpy()
    ok = (level >= 0) & (lookup >= 0)
    mismatch = ok & (lookup != parent[level])
    detail = {
        "daily_observations": int(ok.sum()),
        "level1_conflict": int(mismatch.sum()),
        "backfilled_after_availability": int((ok & back).sum()),
        "pool_missing": int((m.pool[dates] & (level[dates] < 0)).sum()),
    }
    level[(~ok) | mismatch] = -1
    return level, lookup, labels, detail


def quarter(series):
    return series.dt.year * 4 + series.dt.quarter - 1


def disclosures(m):
    r = raw_reports()
    r = r[
        (r.doc_type == "periodic")
        & (r.announce_rule != "statutory_deadline")
        & r.report_period.dt.is_quarter_end
        & (r.report_period < r.announce_date)
    ]
    t = m.days.searchsorted(r.announce_date)
    j = m.codes.get_indexer(r.code)
    seen = np.maximum(t, m.days.searchsorted(r.avail_date) - 1)
    q = quarter(r.report_period).to_numpy()
    ok = (j >= 0) & (seen < len(m.days)) & (t < len(m.days))
    known = np.full(m.pool.shape, -1, np.int16)
    np.maximum.at(known, (seen[ok], j[ok]), q[ok])
    np.maximum.accumulate(known, axis=0, out=known)
    mapped = np.full(m.pool.shape, -1, np.int16)
    np.maximum.at(mapped, (t[ok], j[ok]), q[ok])
    today = np.zeros_like(known, dtype=bool)
    # A later version of a past filing must not veto a trade before it is visible.
    live = ok & (seen == t)
    today[t[live], j[live]] = True
    return known, today, mapped


def sources(m):
    r = pd.read_csv(BASE / "timing.csv", dtype={"code": str}, parse_dates=["day", "report_period"])
    r = r[r.eligible].copy()
    assert (m.codes[r.j] == r.code).all() and (m.days[r.t] == r.day).all()
    r["q"] = quarter(r.report_period)
    return r.groupby(["t", "j"], as_index=False).q.max()


def triggers(s, t, sector):
    w = s[(s.t >= t - 4) & (s.t <= t)].copy()
    ids = w.j.to_numpy()
    w["industry"] = sector[t, ids]
    valid = w[(w.industry >= 0) & (w.industry == sector[w.t, ids])]
    newest = valid[valid.t == t].groupby("industry").q.max()
    groups = []
    for idx, q in newest.items():
        stocks = np.unique(valid.loc[(valid.industry == idx) & (valid.q == q), "j"])
        groups.append((int(idx), int(q), stocks))
    return ids, np.unique(w.industry), groups


def nearest(x, candidates, j):
    dist = (np.abs(x[candidates] - x[j]) / [1.0, 0.1, 0.02]).sum(axis=1)
    return candidates[np.lexsort((candidates, dist))[:5]]


def collect(m):
    s = sources(m)
    ts = np.unique(s.t)
    ts = ts[
        (m.days[ts] >= START)
        & (m.days[ts] <= END)
        & ((m.days[ts] < SWITCH) | (m.days[ts] > pd.Timestamp("2021-08-06")))
    ]
    key_dates = np.unique((ts[:, None] - np.arange(5)).ravel())
    sectors, l1, labels, audit = industry(m, key_dates)
    known, today, mapped = disclosures(m)
    signals = []
    pairs = []
    events = []
    count = Counter()
    for t in ts:
        leaders, active, groups = triggers(s, t, sectors)
        pool = np.flatnonzero(m.pool[t])
        with np.errstate(invalid="ignore", divide="ignore"):
            ret = m.c[t] / m.c[t - 1] - 1
            factors = np.column_stack([np.log(m.cap[t]), m.c[t] / m.c[t - 20] - 1, ret])
        avg = ret[pool][np.isfinite(ret[pool])].mean()
        firm = ret > avg
        candidates = m.pool[t] & (sectors[t] >= 0) & ~today[t] & np.isfinite(factors).all(axis=1)
        candidates[leaders] = False
        p = np.flatnonzero(candidates)
        broad = l1[t]
        code = sectors[t]
        unaffected = ~np.isin(code[p], active)
        g, n, d, st = m.legs(t, pool, t + 11)
        late_g, late_n, _, late_st = m.legs(t + 1, pool, t + 12)
        assert np.isfinite(g + n + d + late_n + late_g).all() and max(st.max(), late_st.max()) < 3
        anchor = np.column_stack([peer_mean(m.group[t, pool], r) for r in [g, late_g]])
        gross, net, stress, status, late, lg = np.full((6, len(m.codes)), np.nan)
        gross[pool], net[pool], stress[pool], status[pool], late[pool], lg[pool] = (
            g,
            n,
            d,
            st,
            late_n,
            late_g,
        )
        future = mapped[t + 1 : t + 11].max(axis=0)
        for sec, q, src in groups:
            pending = (known[t, p] >= q - 2) & (known[t, p] < q)
            peers = p[pending & (code[p] == sec)]
            count["groups"] += 1
            count["without_recipient"] += int(not len(peers))
            events.append([str(m.days[t].date()), t, q, labels[sec], "|".join(m.codes[src]), len(peers)])
            if not len(peers):
                continue
            other = p[pending & unaffected & (broad[p] == broad[peers[0]])]
            for j in peers:
                rule = ("2" if len(src) > 1 else "1") + ("F" if firm[j] else "L")
                a = anchor[np.searchsorted(pool, j)]
                k = len(signals)
                match = nearest(factors, other[firm[other] == firm[j]], j)
                for b in match:
                    pairs.append(
                        [
                            k,
                            t,
                            b,
                            m.codes[b],
                            labels[code[b]],
                            known[t, b],
                            *factors[b],
                            gross[b],
                            net[b],
                            lg[b],
                            int(status[b]),
                            future[b] >= q,
                        ]
                    )
                signals.append(
                    [
                        k,
                        t,
                        str(m.days[t].date()),
                        j,
                        m.codes[j],
                        rule,
                        labels[sec],
                        len(src),
                        q,
                        known[t, j],
                        *factors[j],
                        avg,
                        gross[j],
                        net[j],
                        stress[j],
                        late[j],
                        int(status[j]),
                        *a,
                        len(match),
                        future[j] >= q,
                    ]
                )
    f = pd.DataFrame(
        signals,
        columns=[
            "key",
            "t",
            "day",
            "j",
            "code",
            "rule",
            "industry",
            "leaders",
            "q",
            "known",
            "logcap",
            "mom",
            "ret",
            "avg",
            "gross",
            "net",
            "stress",
            "late",
            "status",
            "a",
            "a_late",
            "n",
            "future",
        ],
    )
    u = pd.DataFrame(
        pairs,
        columns=[
            "key",
            "t",
            "j",
            "code",
            "industry",
            "known",
            "logcap",
            "mom",
            "ret",
            "gross",
            "net",
            "late_gross",
            "status",
            "future",
        ],
    )
    assert f.key.is_unique and not f.duplicated(["t", "j"]).any()
    ev = pd.DataFrame(events, columns=["day", "t", "q", "industry", "codes", "n"])
    for name, x in [("triggers", ev), ("events", f), ("pairs", u)]:
        (HERE / (name + ".csv.gz")).write_bytes(gzip.compress(x.to_csv(index=False).encode(), mtime=0))
    audit.update(count)
    audit.update(eligible_anchors=len(s[s.t.isin(ts)]), anchor_days=len(ts), rows=len(f), slots=len(u))
    save("audit.json", audit)
    print(audit, flush=True)
    return f


def main():
    m = Market()
    print("market ready", flush=True)
    f = collect(m)
    print(f.groupby("rule").size(), flush=True)
    raw = prices(m)
    by_key = raw.set_index(["date", "code"])[["open", "ref_close"]]
    t = f.t.to_numpy() + 1
    j = f.j.to_numpy()
    quote = dict(
        zip(zip(t, j), by_key.reindex(pd.MultiIndex.from_arrays([m.days[t], m.codes[j]])).to_numpy())
    )
    output = {}
    paths = {}
    for k in RULES:
        output[k], paths[k] = account(m, f[f.rule == k], quote)
        z = paths[k]["path"]
        years = (pd.Timestamp(z[-1][0]) - pd.Timestamp(START)).days / 365.25
        output[k]["since_start"] = (output[k]["end"] / 1e6) ** (1 / years) - 1
        print(k, output[k]["since_start"], output[k]["dd"], flush=True)
    save("accounts.json", output)
    (HERE / "paths.json.gz").write_bytes(
        gzip.compress(json.dumps(paths, separators=(",", ":"), allow_nan=False).encode(), mtime=0)
    )


if __name__ == "__main__":
    main()
