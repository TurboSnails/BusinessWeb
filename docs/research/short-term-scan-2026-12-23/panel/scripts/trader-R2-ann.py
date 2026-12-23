"""trader-R2：财报的价格反应落在公告日当天开盘，还是 avail_date（公告日后第一个交易日）开盘？
只比开盘跳空的绝对值（不看方向），两个日子都在候选信号确认之前；不算信号之后的收益。数据止于 2023-10-31。"""
from pathlib import Path
import numpy as np, pandas as pd, pyarrow.parquet as pq
D = Path(__file__).resolve().parents[5] / "research-py/factor-data/cn"; END = pd.Timestamp("2023-10-31")
print([c for c in pq.ParquetFile(D / "fin_pit.parquet").schema.names])
f = pd.read_parquet(D / "fin_pit.parquet", columns=["code", "report_period", "announce_date", "avail_date"], filters=[("item", "==", "net_income_parent"), ("avail_date", "<=", END), ("avail_date", ">=", pd.Timestamp("2010-01-01"))])
f = f.sort_values("avail_date").drop_duplicates(["code", "report_period"])
p = pd.read_parquet(D / "prices.parquet", columns=["date", "code", "open", "ref_close"], filters=[("date", ">=", pd.Timestamp("2009-12-01")), ("date", "<=", END)])
p["g"] = (p.open / p.ref_close - 1).abs(); p = p.sort_values(["code", "date"]); p["prev"] = p.groupby("code").g.shift(1); p["next"] = p.groupby("code").g.shift(-1)
p["date"] = pd.to_datetime(p.date).astype("datetime64[ns]")
for k in ("announce_date", "avail_date"):
    x = f[["code", k]].rename(columns={k: "date"}); x["date"] = pd.to_datetime(x.date).astype("datetime64[ns]"); m = x.merge(p, on=["code", "date"])
    print(f"{k}: 匹配 {len(m)} 笔，当日开盘 |跳空| 均值 {m.g.mean():.2%}、≥2% 的占 {(m.g >= .02).mean():.1%}；公告日落在周六日的占 {(x.date.dt.dayofweek >= 5).mean():.0%}")
print(f"平常日：|跳空| 均值 {p.g.mean():.2%}、≥2% 的占 {(p.g >= .02).mean():.1%}")
