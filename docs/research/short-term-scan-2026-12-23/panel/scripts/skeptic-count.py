"""数信号个数和重合度。只用信号日收盘前已知的量；不计算任何信号之后的价格或收益；数据止于锁箱前（2023-10-31）。
用法：cd research-py && .venv/bin/python -B ../docs/research/short-term-scan-2026-12-23/panel/scripts/skeptic-count.py
"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

R = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(R / "short-term-theme-2026-12-23"), str(R.parents[1] / "research-py")]
from factorlab import store  # noqa: E402
import signals  # noqa: E402


def q_hi(s, w, q):
    """s[t] 是否高于截至当日 w 天的 q 分位。"""
    return (s >= s.rolling(w, min_periods=w).quantile(q)).to_numpy()


def main():
    assert signals.CACHE.exists(), "没有现成缓存就不跑，免得和别人抢内存"
    z = np.load(signals.CACHE)
    days = pd.DatetimeIndex(z["days"])
    assert days[-1] < store.lockbox_start("cn")
    a = days.searchsorted(pd.Timestamp("2008-06-01"))
    days, codes = days[a:], z["codes"]
    g = lambda k: z[k][a:]
    c, amt, tov = (pd.DataFrame(g(k)) for k in ("close_adj", "amount", "turnover"))
    st, sus, lu, ld, one = (g(k) for k in ("is_st", "is_suspended", "limit_up", "limit_down", "limit_up_oneword"))
    ind = g("ind2")
    has = np.isfinite(c.to_numpy())
    ok = (np.cumsum(has, 0) >= 120) & has & ~st & ~sus
    adv = amt.rolling(20, min_periods=10).median().to_numpy()
    pool = ok & (np.nan_to_num(adv) >= 3e6)
    ff = c.ffill()
    ret = lambda n: (ff / ff.shift(n) - 1).to_numpy()
    r1, r5, r20 = ret(1), ret(5), ret(20)
    s = days >= "2010-01-01"
    yrs = s.sum() / 242
    say = lambda n, m, extra="": print(f"{n:34s} 笔 {int(m[s].sum()):7d}  信号日 {int(m[s].any(1).sum()):5d}  每年 {m[s].sum()/yrs:7.0f} 笔 / {m[s].any(1).sum()/yrs:5.0f} 天 {extra}")
    print(f"样本 {days[s][0].date()} 至 {days[s][-1].date()}，{yrs:.1f} 年")

    # 候选一：压力日 × 高成交额 × 相对行业超跌
    drop = pd.Series((pool & (r1 <= -0.05)).sum(1) / np.maximum(pool.sum(1), 1))
    stress = q_hi(drop, 250, 0.90) & (drop.to_numpy() >= 0.05)
    big = pool & (np.nan_to_num(adv) >= 2e8)
    exc = np.full(r5.shape, np.nan, np.float32)
    for i in np.where(s)[0]:
        m = pool[i] & (ind[i] != "") & np.isfinite(r5[i])
        exc[i, m] = r5[i, m] - pd.Series(r5[i, m]).groupby(ind[i, m]).transform("median").to_numpy()
    e = pd.DataFrame(np.where(big, exc, np.nan))
    low = (e.rank(axis=1, pct=True) <= 0.10).to_numpy() & big & ~ld & ~lu
    k1 = low & stress[:, None]
    say("压力日·大成交额·相对行业超跌", k1, f"每个信号日中位 {np.median(k1[s].sum(1)[k1[s].any(1)]):.0f} 只")
    first = stress & ~pd.Series(stress).shift(1, fill_value=False).rolling(5, min_periods=1).max().astype(bool).to_numpy()
    say("  其中前 5 日没有压力日的", low & first[:, None])
    yy = pd.Series(stress[s], days[s]).groupby(days[s].year).sum()
    print("   压力日逐年", yy.to_dict())
    n_big = big[s].sum(1)
    print("   20 日成交额中位数 ≥2 亿的合格股票数：2010 / 2014 / 2018 / 2022 年均值",
          [int(n_big[days[s].year == y].mean()) for y in (2010, 2014, 2018, 2022)])

    # 候选三与回避清单：过热股
    abn = (tov / tov.rolling(60, min_periods=30).mean()).to_numpy()
    hi60 = (c >= c.rolling(60, min_periods=60).max()).to_numpy()
    top5 = (pd.DataFrame(np.where(pool, r5, np.nan)).rank(axis=1, pct=True) > 0.90).to_numpy()
    prev = np.vstack([np.zeros((1, lu.shape[1]), bool), lu[:-1]])
    fb = pool & lu & ~prev & ~one
    hot = pool & ((top5 & (abn >= 2)) | lu)
    d = pd.Series(days)
    month1 = (d.dt.to_period("M") != d.shift(1).dt.to_period("M")).to_numpy()
    orders = pool & month1[:, None] & (np.nan_to_num(adv) >= 5e7)
    say("每月第一天的模拟买单", orders)
    say("  其中当时过热、要等一等的", orders & hot, f"占 {(orders & hot)[s].sum()/orders[s].sum():.1%}")

    # 三类「热」信号是不是同一批股票
    lhb = pd.read_parquet(store.market_dir("cn") / "lhb_detail.parquet", columns=["code", "list_date"])
    lhb["list_date"] = pd.to_datetime(lhb["list_date"])
    lhb = lhb[(lhb["list_date"] < store.lockbox_start("cn")) & lhb["code"].isin(codes)].drop_duplicates()
    L = np.zeros(pool.shape, bool)
    i = days.get_indexer(lhb["list_date"])
    j = pd.Index(codes).get_indexer(lhb["code"])
    L[i[i >= 0], j[i >= 0]] = True
    L &= pool
    brk = pool & hi60 & (abn >= 2)
    amt20 = pd.DataFrame(np.where(ok, np.nan_to_num(amt.to_numpy()), np.nan)).rolling(20, min_periods=10).mean()
    pop = pool & (amt20.rank(axis=1, pct=True).to_numpy() > 0.9) & (pd.DataFrame(lu.astype(np.float32)).rolling(20, min_periods=1).max().to_numpy() > 0) & ~ld
    r20q = pd.DataFrame(np.where(pool, r20, np.nan)).rank(axis=1, pct=True).to_numpy()
    tq = pd.DataFrame(np.where(pool, tov.to_numpy(), np.nan)).rank(axis=1, pct=True).to_numpy()
    sets = {"非一字首板": fb, "龙虎榜上榜": L, "人气股": pop, "放量创 60 日新高": brk}
    any_hot = np.zeros(pool.shape, bool)
    for n, m in sets.items():
        any_hot |= m
        say(n, m, f"过去 20 日涨幅前 20% 的占 {np.nanmean(r20q[s][m[s]] > .8):.0%}，当日换手前 20% 的占 {np.nanmean(tq[s][m[s]] > .8):.0%}，当日涨停的占 {lu[s][m[s]].mean():.0%}")
    near = {n: pd.DataFrame(m.astype(np.float32)).rolling(5, min_periods=1).max().to_numpy() > 0 for n, m in sets.items()}
    print("行里的信号，前 5 个交易日内（含当天）同一只股票也有列里信号的比例")
    print(" " * 18 + "".join(f"{n:>12s}" for n in sets))
    for n, m in sets.items():
        print(f"{n:18s}" + "".join(f"{near[o][s][m[s]].mean():12.0%}" for o in sets))
    rare = any_hot[s].sum() / pool[s].sum()
    say("回避清单（四类并集）", any_hot, f"占全部股票日 {rare:.1%}")


if __name__ == "__main__":
    main()
