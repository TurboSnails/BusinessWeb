"""Verify the news snapshot, dates, selection, 10-day candles and both execution legs."""

import json
from hashlib import sha256
from pathlib import Path

import numpy as np
import pandas as pd
import requests
from bs4 import BeautifulSoup

from mechanism241 import match, summary
from panel241 import HERE, base, lib, read, save

ARTICLE = "https://www.stcn.com/article/detail/927443.html"


def news():
    p = Path("/tmp/L241/stcn.html")
    if not p.exists():
        p.parent.mkdir(exist_ok=True, parents=True)
        r = requests.get(ARTICLE, timeout=30)
        r.raise_for_status()
        p.write_bytes(r.content)
    soup = BeautifulSoup(p.read_bytes(), "html.parser")
    rows = []
    for tr in soup.select("tr"):
        cells = [x.get_text(strip=True) for x in tr.select("td")[:4]]
        if cells:
            rows.append((cells[0], int(cells[2]), float(cells[3])))
    tab = pd.DataFrame(rows, columns=["security_code", "count", "change"])
    assert len(tab) == 114 and tab.security_code.is_unique
    a = pd.read_csv(HERE / "counts.csv.gz", dtype={"security_code": str})
    for d, k in [("2023-07-10", "base"), ("2023-07-20", "last")]:
        s = a.loc[a.end_date == d, ["security_code", "holder_num", "hold_notice_date"]]
        tab = tab.merge(
            s.rename(columns={"holder_num": k, "hold_notice_date": k + "_ann"}),
            on="security_code",
            how="left",
            validate="1:1",
        )

    def codes(mask):
        return sorted(tab.loc[mask, "security_code"].tolist())

    gap = (100 * (tab["last"] / tab.base - 1) - tab.change).abs()
    return {
        "url": ARTICLE,
        "rows": len(tab),
        "match_count": (tab["last"] == tab["count"]).sum(),
        "missing": codes(tab["last"].isna()),
        "count_mismatch": codes(tab["last"].notna() & (tab["last"] != tab["count"])),
        "after_news": codes(tab.last_ann > "2023-07-21"),
        "by_decision": (tab.last_ann <= "2023-07-27").sum(),
        "comparable": gap.notna().sum(),
        "change_mismatch": codes(gap > 0.00500001),
        "table_digest": sha256(json.dumps(rows).encode()).hexdigest(),
    }


def alternative(x):
    x["period"] = pd.to_datetime(x.period)
    z = x[
        ~pd.to_datetime(x.end).dt.is_quarter_end
        & ~pd.to_datetime(x.b_end).dt.is_quarter_end
    ]
    return {
        tag: {edge: summary(match(g, edge)) for edge in "sb"}
        for tag, g in (
            ("nonquarter", z),
            ("visible", z[(z.ann <= z.day) & (z.b_ann <= z.day)]),
        )
    }


def classify(g):
    # Reconstruct peers with scalar sorting. Count half ties without average-rank library.
    rows = list(g.itertuples())
    shocks = []
    r = np.median([x.ret for x in rows])
    for x in rows:
        peers = sorted(
            (abs(x.ret - y.ret), y.code, y.growth) for y in rows if y.code != x.code
        )[:10]
        expected = np.median(np.log1p([y[2] for y in peers]))
        shock = np.log1p(x.growth) - expected
        assert abs(shock - x.surprise) < 1e-14
        shocks.append(shock)
    scores = np.asarray(shocks)
    for row, y in zip(rows, scores, strict=True):
        rank = ((scores < y).sum() + 0.5 * (scores == y).sum()) / len(rows)
        c, f = rank <= 0.25, rank >= 0.75
        assert (
            c,
            f,
            c and row.ret > r,
            c and row.ret <= r,
            c and row.s_p2,
            f and row.s_p2,
        ) == (row.sel_C, row.sel_F, row.sel_W, row.sel_L, row.sel_P, row.sel_Q)


def candles(v, sign, t, j):
    if not np.isfinite(v[t - 10 : t + 1, j]).all():
        return False
    pos = neg = good_pos = good_neg = u = d = 0
    prev = round(v[t - 10, j])
    for i in range(t - 9, t + 1):
        n = round(v[i, j])
        if sign[i, j] > 0:
            pos += 1
            good_pos += int(n > prev)
            u += n
        if sign[i, j] < 0:
            neg += 1
            good_neg += int(n < prev)
            d += n
        prev = n
    return (
        min(pos, neg) >= 3
        and good_pos * 3 >= pos * 2
        and good_neg * 3 >= neg * 2
        and 10 * u * neg >= 13 * d * pos
    )


def leg(m, i, j):
    if not m.buy[i, j]:
        return 0.0, 0.0, 1
    for k in range(i + 10, i + 31):
        if m.next_sell[k, j] == k:
            status = 0
            end = m.o[k, j]
            net = end * (1 - m.rs[k] - m.slip[k, j])
            break
    else:
        end = net = m.close_ff[k, j]
        status = 2
    return (
        end / m.o[i, j] - 1,
        net / (m.o[i, j] * (1 + m.rb[i] + m.slip[i, j])) - 1,
        status,
    )


def coverage(m, e, x):
    path = lib.store.market_dir("cn")
    sec = pd.read_parquet(
        path / "securities.parquet", columns=["code", "exchange", "delist_date"]
    )
    codes = pd.read_csv(
        HERE / "counts.csv.gz", usecols=["security_code"], dtype=str
    ).security_code
    mainland = sec.exchange.isin(["SSE", "SZSE"])
    traded = m.codes[
        (m.c[(m.days >= "2015-01-01") & (m.days <= "2023-08-11")] > 0).any(axis=0)
    ]
    active = sec[mainland & sec.code.isin(traded)]
    gone = active[active.delist_date.between("2015-01-01", "2023-08-11")]
    return {
        tag: {
            "codes": len(g),
            "any_report": g.code.isin(codes).sum(),
            "intervals": g.code.isin(x.code).sum(),
            "cohorts": g.code.isin(e.code).sum(),
        }
        for tag, g in (("active", active), ("gone", gone))
    }


def replay(m, e, x):
    v, sgn = base.raw_tape(m)
    for _, g in e.groupby("day"):
        classify(g)
    for r in e.itertuples():
        i = m.days.searchsorted(pd.Timestamp(r.day), side="right")
        assert (
            m.days[i].strftime("%F") == r.buy
            and i == r.s + 6
            and r.j == m.codes.get_loc(r.code)
        )
        raw, net, status = leg(m, i, r.j)
        assert (
            abs(net - r.net) < 1e-12
            and abs(raw - r.gross) < 1e-12
            and status == r.status
        )
        assert abs(leg(m, i + 1, r.j)[1] - r.late_net) < 1e-12
    all_rows = pd.concat([x, e], ignore_index=True)
    unique = all_rows.drop_duplicates(["code", "s", "b"])
    for r in unique.itertuples():
        assert (
            candles(v, sgn, r.s, r.j) == r.s_p2 and candles(v, sgn, r.b, r.j) == r.b_p2
        )
    return {"legs": 2 * len(e), "batches": e.day.nunique(), "patterns": 2 * len(unique)}


if __name__ == "__main__":
    assert lib.CUT <= pd.Timestamp("2023-11-01")
    x = read("intervals")
    m = lib.Market()
    e = read("events")
    save(
        "audit.json",
        {
            "news": news(),
            "robustness": alternative(x),
            "coverage": coverage(m, e, x),
            "replay": replay(m, e, x),
        },
    )
