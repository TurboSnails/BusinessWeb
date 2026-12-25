"""Separate the preplanned PDF review from ex-post duplicate-news diagnostics."""

import hashlib
import re
from collections import Counter

import pandas as pd

from fetch218 import HERE, cache, read, write
from source218 import clean, records
from study218 import RULES, Market, arrange, avg, base


def external(title):
    return bool(
        re.search(
            "受托管理|关于关注|关注公告|中诚信|中证鹏元|东方金诚|联合资信|联合信用评级|新世纪评级",
            title,
        )
    )


def make_pdf():
    out = []
    for i, r in sorted(records().items()):
        p = cache / (i + ".pdf")
        f = p.with_suffix(".txt")
        s = clean(f.read_text()) if f.exists() else ""
        assert p.exists() or r["path"].endswith(".js")
        out.append(
            {
                "id": i,
                "sha": hashlib.sha256(p.read_bytes()).hexdigest()
                if p.exists()
                else None,
                "chars": len(s),
                "readable": len(s) >= 70,
                "disclosure": ("信息披露" in s) if len(s) >= 70 else None,
                "external": external(r["title"]),
                "assist": "协助调查" in r["title"],
            }
        )
    write("pdf.json.gz", out)


def events():
    return pd.read_csv(
        HERE / "events.csv.gz",
        dtype={"code": str, "id": str},
        float_precision="round_trip",
    )


def note(e):
    z = records()
    p = read("pdf.json.gz")
    sample = sorted(z, key=lambda i: hashlib.sha256(i.encode()).hexdigest())[:30]
    review = pd.read_csv(HERE / "manual.csv", dtype={"id": str})
    assert review.id.tolist()[:30] == sample and review.id.is_unique
    g = e[e.G]
    tails = pd.concat([g.nlargest(3, "net"), g.nsmallest(3, "net")])
    assert set(tails.id) <= set(review.id)
    review["date"] = pd.to_datetime(review.id.map(lambda i: z[i]["date"]))
    review["delay"] = (review.date - pd.to_datetime(review.receipt)).dt.days
    a = review.iloc[:30]
    assert (a.delay.dropna() >= 0).all()
    checks = {
        "pdf": sum(bool(r["sha"]) for r in p),
        "readable": sum(r["readable"] for r in p),
        "disclosure": sum(bool(r["disclosure"]) for r in p),
        "external": sum(r["external"] for r in p),
        "assist": sum(r["assist"] for r in p),
        "targets": Counter(a.subject),
        "known": int(a.delay.count()),
        "delays": Counter(int(i) for i in a.delay.dropna()),
        "G_extremes": tails.id.tolist(),
    }
    e["external"] = e.title.map(external)
    data = {}
    for k in RULES:
        x = e[e[k]]
        d = x.groupby("day").net.mean()
        data[k] = {
            "raw": avg(x),
            "external": avg(x[x.external]),
            "without": avg(x[~x.external]),
            "without_big_two": avg(x[~x.code.isin(["002210", "002310"])]),
            "drop3": d.sort_values().iloc[:-3].mean(),
            "drop10": d.sort_values().iloc[:-10].mean(),
            "median": x.net.median(),
            "assist": int(x.title.str.contains("协助调查").sum()),
        }
        r = data[k]
        print(
            k,
            [
                (f, r[f]["n"], round(100 * r[f]["net"], 3) if r[f]["n"] else None)
                for f in ["raw", "external", "without", "without_big_two"]
            ],
            "median",
            round(r["median"] * 100, 3),
        )
    return checks, data


def coverage(e):
    m = Market()
    z, _ = arrange(m)
    assert m.days[-1] < pd.Timestamp("2023-11-01")
    raw = pd.read_parquet(
        base.store.market_dir("cn") / "prices.parquet",
        columns=[
            "date",
            "code",
            "open",
            "close",
            "is_st",
            "is_suspended",
            "volume",
            "ref_close",
        ],
        filters=[
            ("date", ">=", m.days[0]),
            ("date", "<", base.CUT),
            ("code", "in", z.code.unique().tolist()),
        ],
    )
    raw = raw.set_index(["date", "code"]).sort_index()
    stat = pd.Series("入选", index=z.index)
    t = z.t.to_numpy()
    j = z.j.to_numpy()
    a = raw.reindex(pd.MultiIndex.from_arrays([z.day, z.code])).reset_index(drop=True)
    prev = raw.reindex(pd.MultiIndex.from_arrays([m.days[t - 1], z.code])).reset_index(
        drop=True
    )

    def missing(r):
        return (
            r.is_suspended.ne(False) | ~(r.volume > 0) | ~(r.open > 0) | ~(r.close > 0)
        ).fillna(True)

    for field, mask in [
        ("当日无效", missing(a)),
        ("风险警示", a.is_st.eq(True)),
        ("历史成交额不足", ~(m.adv[t, j] >= 3e6)),
        ("其他池限制", ~m.pool[t, j]),
        ("前日无效", missing(prev)),
    ]:
        stat.loc[(stat == "入选") & mask] = field
    assert set(z.loc[stat == "入选", "id"]) == set(e.id)
    z["reason"] = stat
    z[["id", "code", "date", "day", "reason"]].to_csv(
        HERE / "coverage.csv", index=False
    )
    top = e[e.F].nlargest(1, "net").iloc[0]
    code = top.code
    buy = m.days[top.t + 1]
    sell = m.days[top.t + 11]
    start = raw.loc[(buy, code), "open"]
    end = raw.loc[(sell, code), "open"]
    assert abs(end / start - 1 - top.gross) < 1e-6
    return {
        "reasons": Counter(stat),
        "top": {
            "code": code,
            "buy": str(buy.date()),
            "sell": str(sell.date()),
            "start": start,
            "end": end,
            "gross": top.gross,
            "net": top.net,
        },
    }


def main():
    e = events()
    c, r = note(e)
    print(c, flush=True)
    c.update(coverage(e))
    print(c["reasons"], c["top"], flush=True)
    write("audit.json", {"checks": c, "rules": r})


if __name__ == "__main__":
    import sys

    if "--pdf" in sys.argv:
        make_pdf()
    main()
