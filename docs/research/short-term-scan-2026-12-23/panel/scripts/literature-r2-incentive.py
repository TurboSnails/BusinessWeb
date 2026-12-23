"""R2：股权激励首次草案的信号个数与信号日（只用公告日及以前的量）；行情到 2023-10-31。"""
from pathlib import Path

import numpy as np
import pandas as pd

D = Path(__file__).resolve().parents[5] / "research-py" / "factor-data" / "cn"
END, START = pd.Timestamp("2023-10-31"), pd.Timestamp("2010-01-01")
px = pd.read_parquet(D / "prices.parquet", columns=["date", "code", "close_adj", "is_st", "is_suspended", "industry", "mcap_float"],
                     filters=[("date", ">=", pd.Timestamp("2009-01-01")), ("date", "<=", END)])
px = px.sort_values(["code", "date"]).reset_index(drop=True)
px["code"] = px.code.astype(str)
g = px.groupby("code", sort=False)
px["age"] = g.cumcount()
ok = (~px.is_st.fillna(False).astype(bool)) & (~px.is_suspended.fillna(False).astype(bool)) & (px.age >= 120)
r20 = g.close_adj.transform(lambda s: s / s.shift(20) - 1)
px["ex20"] = r20 - r20.where(ok).groupby([px.date, px.industry]).transform("median")
px["ok"] = ok
px["big"] = ok & (px.mcap_float.where(ok).groupby(px.date).rank(pct=True) > 0.3)

a = pd.read_parquet(D / "incentive_ann.parquet")
a["code"] = a.code.astype(str)
a = a[a.kind.isin(["draft", "draft_summary"]) & (a.ann_date <= END)]
a = a[~a.title.str.contains("修订|名单|意见|报告|核查|调整|终止|决议|考核|管理办法|自查|说明")]
a = a.sort_values(["code", "ann_date"])
a = a[a.groupby("code").ann_date.diff().fillna(pd.Timedelta(days=999)) > pd.Timedelta(days=180)]
a = a[a.ann_date >= START]
cal = pd.DatetimeIndex(np.sort(px.date.unique()))
i = cal.searchsorted(a.ann_date)          # t = 公告日当天或之后第一个交易日
a = a[i < len(cal)].assign(t=cal[i[i < len(cal)]])
prev = cal[np.maximum(cal.searchsorted(a.t) - 1, 0)]   # 前 20 日表现截到 t−1
x = px.set_index(["code", "date"])
now = x.reindex(pd.MultiIndex.from_arrays([a.code, a.t]))
a["ok"] = now.ok.astype("boolean").fillna(False).to_numpy(bool)
a["big"] = now.big.astype("boolean").fillna(False).to_numpy(bool)
a["ex20"] = x.ex20.reindex(pd.MultiIndex.from_arrays([a.code, prev])).to_numpy()
for name, s in (("首次草案", a[a.ok]), ("且公告前 20 日不强于行业中位", a[a.ok & (a.ex20 <= 0)]), ("同上且剔小 30%", a[a.big & (a.ex20 <= 0)])):
    print(f"{name}: 笔 {len(s)}，信号日 {s.t.nunique()}（2017 前 {s[s.t < '2017-01-01'].t.nunique()}，之后 "
          f"{s[s.t >= '2017-01-01'].t.nunique()}），每年 {len(s) / 13.83:.0f} 笔，最挤 10 天占 "
          f"{s.t.value_counts().head(10).sum() / len(s):.0%}")
