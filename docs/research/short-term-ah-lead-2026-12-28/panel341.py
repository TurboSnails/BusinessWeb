"""Freeze the original Shanghai/Hong Kong universe and same-close endpoints."""

import gzip
import json
import sys

import numpy as np
import pandas as pd
from fetch341 import CHECK, HERE

sys.path.insert(0, str(HERE.parents[2] / "research-py"))
from factorlab import store

START = pd.Timestamp("2015-10-01")
END = pd.Timestamp("2023-07-31")
CUT = pd.Timestamp("2023-11-01")


def csv(df, name):
    df.to_csv(
        HERE / (name + ".csv.gz"),
        index=False,
        compression={"method": "gzip", "mtime": 0},
    )


def universe():
    u = pd.read_csv(HERE / "pairs.csv", dtype=str)
    assert len(u) == 50 and u.code.is_unique and u.hk.is_unique
    assert u.loc[u.code == "601299", "hk"].item() == "06199"
    return u[u.code != "601299"].copy()


def quotes(market, codes):
    assert END < store.lockbox_start(market) <= CUT
    f = [("date", ">=", START), ("date", "<=", END)]
    p = store.market_dir(market) / "prices.parquet"
    cal = pd.read_parquet(p, columns=["date"], filters=f).date
    days = pd.DatetimeIndex(cal.unique()).sort_values()
    x = pd.read_parquet(
        p,
        filters=f + [("code", "in", list(codes))],
        columns=["date", "code", "close", "close_adj", "volume", "is_suspended"],
    )
    assert not x.duplicated(["date", "code"]).any() and x.date.max() <= END
    return days, x


def supplement(h):
    blocks = json.loads(gzip.decompress((HERE / "check.json.gz").read_bytes()))
    assert len(blocks) == 36
    q = pd.DataFrame(
        [
            (b["hk"], pd.Timestamp(d), float(p), float(v))
            for b in blocks
            for d, p, v in b["rows"]
        ],
        columns=["code", "date", "other", "qty"],
    )
    assert (
        q.date.max() <= END
        and q.date.min() >= START
        and not q.duplicated(["date", "code"]).any()
    )
    z = q.merge(h, on=["code", "date"], how="outer", validate="one_to_one")
    stats = {}
    for hk in CHECK[1:]:
        g = z[z.code == hk]
        a = g[(g.volume > 0) & (g.qty > 0)]
        stats[hk] = {
            "both": len(a),
            "closeDiff": int((abs(a.close - a.other) > 0.0001).sum()),
            "volumeDiff": int((abs(a.volume - a.qty) > 0.1).sum()),
            "onlyQQ": int(((g.qty > 0) & ~(g.volume > 0)).sum()),
            "onlyLocal": int(((g.volume > 0) & ~(g.qty > 0)).sum()),
        }
    extra = q[q.code == "06837"].rename(columns={"other": "close", "qty": "volume"})
    assert not h.code.eq("06837").any()
    extra["is_suspended"] = extra.volume <= 0
    extra["close_adj"] = np.nan
    return pd.concat([h, extra], ignore_index=True), stats


def tabulate(x, days, codes, key):
    full = pd.MultiIndex.from_product([codes, days], names=["code", "date"])
    g = x.set_index(["code", "date"]).reindex(full)
    valid = (g.volume > 0) & (g.close > 0) & g.is_suspended.eq(False)
    v = g.volume.where(valid)
    med = v.groupby(level=0).transform(
        lambda a: a.shift(1).rolling(20, min_periods=10).median()
    )
    a = g.close.where(valid)
    b = g.close_adj.where(valid)
    z = pd.DataFrame(
        {
            "close": a,
            "volume": v,
            "med": med,
            "raw": a / a.groupby(level=0).shift() - 1,
            "adj": b / b.groupby(level=0).shift() - 1,
        }
    )
    return z.add_prefix(key).reset_index()


def build():
    u = universe()
    ca, a = quotes("cn", u.code)
    ch, h = quotes("hk", u.hk)
    h, stats = supplement(h)
    assert set(h.code) == set(u.hk) and set(a.code) == set(u.code)
    ta = tabulate(a, ca, u.code, "a")
    th = tabulate(h, ch, u.hk, "h").rename(columns={"code": "hk"})
    cal = pd.DataFrame(index=ca.union(ch))
    for k, days in [("a", ca), ("h", ch)]:
        cal[k] = pd.Series(days, index=days).shift()
    cal["common"] = cal.a.eq(cal.h) & cal.a.notna()
    both = ta.merge(u, on="code", validate="many_to_one").merge(
        th, on=["hk", "date"], validate="one_to_one"
    )
    both = (
        both[both.date.isin(cal.index[cal.common]) & (both.date >= "2016-01-01")]
        .dropna(subset=["araw", "hraw"])
        .sort_values(["date", "code"])
    )
    assert (both[["amed", "hmed"]].dropna() > 0).all().all()
    csv(cal.rename_axis("day").reset_index(), "calendar")
    csv(both, "pairs")
    stats.update(
        pairs=len(u),
        days=int((cal.common & (cal.index >= "2016-01-01")).sum()),
        datesBoth=int(
            (
                (cal.index >= "2016-01-01") & cal.index.isin(ca) & cal.index.isin(ch)
            ).sum()
        ),
        rows=len(both),
        counts=both.groupby("code").size().to_dict(),
    )
    (HERE / "coverage.json").write_text(json.dumps(stats, indent=2) + "\n")
    print({k: v for k, v in stats.items() if k != "counts"})


if __name__ == "__main__":
    build()
