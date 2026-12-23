"""R2：公告日对齐、候选 1 与 cn_sue 的重叠、信号日数。只用公告当天及以前的量，不算信号之后的收益；行情到 2023-10-31。"""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[5]
sys.path.insert(0, str(ROOT / "research-py"))
from factorlab.fundamentals_cn import surprise_fields  # noqa: E402

D = ROOT / "research-py" / "factor-data" / "cn"
END, START = pd.Timestamp("2023-10-31"), pd.Timestamp("2010-01-01")

px = pd.read_parquet(D / "prices.parquet",
                     columns=["date", "code", "open", "close", "ref_close", "turnover", "mcap_float",
                              "is_st", "is_suspended", "limit_up_oneword"],
                     filters=[("date", ">=", pd.Timestamp("2009-01-01")), ("date", "<=", END)])
px = px.sort_values(["code", "date"]).reset_index(drop=True)
px["code"] = px.code.astype(str)
g = px.groupby("code", sort=False)
px["age"] = g.cumcount()
ok = (~px.is_st.fillna(False).astype(bool)) & (~px.is_suspended.fillna(False).astype(bool)) & (px.age >= 120)
px["gap"] = px.open / px.ref_close - 1
px["tr"] = px.turnover / g.turnover.transform(lambda s: s.shift(2).rolling(60, min_periods=40).mean())

fin = pd.read_parquet(D / "fin_pit.parquet", filters=[("item", "==", "net_income_parent"), ("avail_date", "<=", END)])
fin["code"] = fin.code.astype(str)
fin["item"] = fin.item.astype(str)
first = (fin.sort_values(["code", "report_period", "avail_date"]).drop_duplicates(["code", "report_period"]))
# 干净事件：首个版本是原值、定期报告、公告日是真实披露日（不是法定截止日回填）
clean = first[(~first.is_restated) & (first.doc_type.astype(str) == "periodic")
              & (first.announce_rule.astype(str) != "statutory_deadline")]
print("首版记录", len(first), "干净", len(clean))

cal = np.sort(px.date.unique())
cal = pd.DatetimeIndex(cal)
key = px.set_index(["code", "date"])

# ---- 1. 公告日对应哪天开盘：比较公告日前后三个交易日的 |跳空| 与换手倍数（不分方向） ----
e = clean[(clean.announce_date >= START) & clean.announce_date.isin(cal)][["code", "announce_date"]]
pos = cal.get_indexer(e.announce_date)
print("公告日是交易日的事件", len(e), "；公告日非交易日占比",
      round(1 - clean[clean.announce_date >= START].announce_date.isin(cal).mean(), 3))
for k in (-2, -1, 0, 1, 2):
    p = pos + k
    m = (p >= 0) & (p < len(cal))
    x = key.reindex(pd.MultiIndex.from_arrays([e.code[m], cal[p[m]]]))
    print(f"  相对公告日 {k:+d}: |跳空| 均值 {x.gap.abs().mean():.4f}  |跳空|≥3% 占比 {(x.gap.abs() >= 0.03).mean():.3f}"
          f"  换手倍数中位 {x.tr.median():.2f}")

# ---- 2. SUE（与 cn_sue 同一函数） ----
month_end = pd.Series(cal, index=cal).groupby(cal.to_period("M")).last()
month_end = pd.DatetimeIndex(month_end[month_end >= "2009-12-01"])
ev = clean[clean.announce_date >= START][["code", "announce_date", "report_period"]].copy()
# 反应日 t = 公告日当天或之后第一个交易日（公告在前一晚发布，日期记为次日）
i = cal.searchsorted(ev.announce_date)
ev = ev[i < len(cal)].assign(t=cal[i[i < len(cal)]])
tdays = pd.DatetimeIndex(np.sort(ev.t.unique()))
codes = sorted(fin.code.unique())
# surprise_fields 用 avail_date ≤ d；把查询日放到公告日之后第一个交易日即可含当期
nxt = cal[np.minimum(cal.searchsorted(tdays, side="right"), len(cal) - 1)]
sue_ev = surprise_fields(fin, nxt, codes)["fin_ni_sue"]
sue_ev.index = tdays
ci = sue_ev.columns.get_indexer(ev.code)
ev["sue"] = sue_ev.to_numpy()[sue_ev.index.get_indexer(ev.t), ci]
ev = ev.dropna(subset=["sue"]).drop_duplicates(["code", "t"])
x = key.reindex(pd.MultiIndex.from_arrays([ev.code, ev.t]))
okk = pd.Series(ok.to_numpy(), index=key.index).reindex(x.index).fillna(False).to_numpy()
ev["gap"], ev["up"] = x.gap.to_numpy(), (x.close >= x.open).to_numpy()
ev["onew"] = x.limit_up_oneword.fillna(False).astype(bool).to_numpy()
ev = ev[okk & ~ev.onew]

# cn_sue 月末前 20%：主口径 = 剔除流通市值最小 30%
s_m = surprise_fields(fin, month_end, codes)["fin_ni_sue"]
m = px[px.date.isin(month_end) & ok][["date", "code", "mcap_float"]]
m = m.assign(sue=s_m.to_numpy()[s_m.index.get_indexer(m.date), s_m.columns.get_indexer(m.code)])
m = m[m.mcap_float.groupby(m.date).rank(pct=True) > 0.3].dropna(subset=["sue"])
top = m[m.sue.groupby(m.date).rank(pct=True) > 0.8]
top_set = set(zip(top.date, top.code))
pool_set = set(zip(m.date, m.code))


def summary(name, s):
    by_year = s.t.dt.year.value_counts()
    print(f"{name}: 笔 {len(s)}，信号日 {s.t.nunique()}（2017 前 {s[s.t < '2017-01-01'].t.nunique()}，"
          f"之后 {s[s.t >= '2017-01-01'].t.nunique()}），每年 {len(s) / 13.83:.0f} 笔，"
          f"最挤 10 天占 {s.t.value_counts().head(10).sum() / len(s):.0%}，2015 年 {by_year.get(2015, 0)} 笔")
    for lab, side in (("前一个月末", "left"), ("下一个月末", "right")):
        j = month_end.searchsorted(s.t, side="left") - (1 if side == "left" else 0)
        keep = (j >= 0) & (j < len(month_end))
        pairs = list(zip(month_end[j[keep]], s.code[keep]))
        inpool = [p for p in pairs if p in pool_set]
        print(f"    {lab}在 cn_sue 主口径股票池 {len(inpool) / len(pairs):.0%}；其中位于 SUE 前 20% 的占 "
              f"{np.mean([p in top_set for p in inpool]):.0%}（随机 20%）")
    wait = [(month_end[month_end.searchsorted(t)] - t).days for t in s.t if month_end.searchsorted(t) < len(month_end)]
    print(f"    信号日到下一个月末调仓中位 {np.median(wait):.0f} 天")


for k in (0.02, 0.03):
    summary(f"C1 SUE>1 跳空≥{k:.0%} 收≥开", ev[(ev.sue > 1) & (ev.gap >= k) & ev.up])
summary("C1 SUE>1（不要跳空）", ev[ev.sue > 1])
# 剔除流通市值最小 30%（engine.py 默认 drop_small=0.3 的近似）
big = px.mcap_float.where(ok).groupby(px.date).rank(pct=True) > 0.3
big.index = key.index
for k in (0.02, 0.03):
    s = ev[(ev.sue > 1) & (ev.gap >= k) & ev.up]
    s = s[big.reindex(pd.MultiIndex.from_arrays([s.code, s.t])).fillna(False).to_numpy(bool)]
    summary(f"C1 冻结口径（剔小 30%）跳空≥{k:.0%}", s)
print("第二对照 跳空≥2% 收≥开 但 SUE≤0:", len(ev[(ev.sue <= 0) & (ev.gap >= 0.02) & ev.up]))
