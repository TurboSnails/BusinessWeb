"""只数信号个数与覆盖率，不计算任何信号之后的收益；行情只读到 2023-10-31。
运行：research-py/.venv/bin/python docs/research/short-term-scan-2026-12-23/panel/scripts/literature-counts.py
"""
from pathlib import Path

import numpy as np
import pandas as pd

D = Path(__file__).resolve().parents[5] / "research-py" / "factor-data" / "cn"
END, START = pd.Timestamp("2023-10-31"), pd.Timestamp("2010-01-01")
N_YEARS = (END - START).days / 365.25

px = pd.read_parquet(D / "prices.parquet",
                     columns=["date", "code", "open", "close", "close_adj", "ref_close", "turnover",
                              "is_st", "is_suspended", "limit_up_oneword", "industry"],
                     filters=[("date", ">=", pd.Timestamp("2009-01-01")), ("date", "<=", END)])
px["date"] = pd.to_datetime(px.date)
px = px.sort_values(["code", "date"]).reset_index(drop=True)
g = px.groupby("code", sort=False)
px["age"] = g.cumcount()   # 2009 年起计，够滤掉新股
ok = (~px.is_st.fillna(False).astype(bool)) & (~px.is_suspended.fillna(False).astype(bool)) & (px.age >= 120)


def report(name, m):
    s = px[m & (px.date >= START)]
    by = s.groupby(s.date.dt.year).size()
    print(f"{name}: 共 {len(s)}，每年 {len(s) / N_YEARS:.0f}，有信号的交易日 {s.date.nunique()}，"
          f"2017 起每年 {by[by.index >= 2017].mean():.0f}")


# ---- C1 财报盈余惊喜 + 跳空 ----
f = pd.read_parquet(D / "fin_pit.parquet", filters=[("item", "==", "net_income_parent"), ("avail_date", "<=", END)])
f = (f.sort_values(["code", "report_period", "avail_date", "version"])
      .drop_duplicates(["code", "report_period"]))          # 每期取最早可得版本
f["report_period"] = pd.to_datetime(f.report_period)
f = f[f.report_period.dt.is_quarter_end]
f["y"], f["q"] = f.report_period.dt.year, f.report_period.dt.quarter
cum = f.set_index(["code", "y", "q"]).value


def shifted(dy, dq):
    idx = pd.MultiIndex.from_arrays([f.code, f.y + dy, f.q + dq])
    return cum.reindex(idx).to_numpy()


f["single"] = np.where(f.q == 1, f.value, f.value - shifted(0, -1))
single = f.set_index(["code", "y", "q"]).single
f["diff"] = f.single - single.reindex(pd.MultiIndex.from_arrays([f.code, f.y - 1, f.q])).to_numpy()
f = f.sort_values(["code", "report_period"])
f["sue"] = f["diff"] / f.groupby("code")["diff"].transform(lambda s: s.rolling(8, min_periods=6).std())
ev = f[["code", "avail_date", "sue"]].dropna().copy()
ev["avail_date"] = pd.to_datetime(ev.avail_date).astype("datetime64[ns]")
days = px[["date", "code"]].assign(row=px.index).sort_values("date")
days["date"] = days.date.astype("datetime64[ns]")
ev = pd.merge_asof(ev.sort_values("avail_date"), days, left_on="avail_date", right_on="date", by="code",
                   direction="forward", tolerance=pd.Timedelta("10D")).dropna(subset=["row"])
sue = pd.Series(np.nan, index=px.index)
sue.loc[ev.row.astype(int).to_numpy()] = ev.sue.to_numpy()
gap = px.open / px.ref_close - 1
base = ok & ~px.limit_up_oneword.fillna(False).astype(bool)
report("C1 公告日（SUE 可算）", base & sue.notna())
report("C1 SUE>1", base & (sue > 1))
for k in (0.02, 0.03):
    report(f"C1 SUE>1 且跳空≥{k:.0%} 且收盘≥开盘", base & (sue > 1) & (gap >= k) & (px.close >= px.open))

# ---- C2 股权激励草案 ----
a = pd.read_parquet(D / "incentive_ann.parquet")
a = a[(a.kind.isin(["draft", "draft_summary"])) & (a.ann_date <= END)].sort_values(["code", "ann_date"])
a = a[a.groupby("code").ann_date.diff().fillna(pd.Timedelta("999D")) > pd.Timedelta("180D")]
a = a[a.ann_date >= START]
print(f"C2 股权激励首次草案（同股 180 天去重）: 共 {len(a)}，每年 {len(a) / N_YEARS:.0f}，"
      f"2017 起每年 {a[a.ann_date >= '2017-01-01'].shape[0] / ((END - pd.Timestamp('2017-01-01')).days / 365.25):.0f}")

# ---- C3 缩量 / 放量急跌（行业内超跌） ----
r5 = g.close_adj.transform(lambda s: s / s.shift(5) - 1)
ex = r5 - r5.where(ok).groupby([px.date, px.industry]).transform("median")
v5 = g.turnover.transform(lambda s: s.rolling(5).mean())
v60 = g.turnover.transform(lambda s: s.shift(5).rolling(60, min_periods=40).mean())
vr = v5 / v60
for name, m in (("缩量 ≤0.7", vr <= 0.7), ("放量 ≥1.5", vr >= 1.5)):
    s = ok & (ex <= -0.10) & m
    first = s & (s.astype(int).groupby(px.code, sort=False).transform(lambda x: x.shift().rolling(10, min_periods=1).sum()).fillna(0) == 0)
    report(f"C3 行业内 5 日超跌≥10% 且{name}（10 日去重）", first)

# ---- C4 长假 ----
cal = pd.Series(np.sort(px.date.unique()))
hol = cal[(cal.shift(-1) - cal >= pd.Timedelta("7D")) & (cal >= START)]
print(f"C4 休市≥7 天的长假：共 {len(hol)} 次，每年 {len(hol) / N_YEARS:.1f}；其中 1–2 月（春节） {hol.dt.month.isin([1, 2]).sum()} 次")
