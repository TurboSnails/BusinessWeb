"""新浪转债日线 vs L-093 快照收盘：一致率、缺日、零成交。只比同一天同一价格，不算收益。截到 2023-10-31。"""
import gzip, json
from pathlib import Path
import numpy as np, pandas as pd

ROOT = Path.cwd()
CB = ROOT / "research-py/factor-data/cn/cb"
f = CB / "sina_daily.parquet"
df = pd.read_parquet(f) if f.exists() else pd.concat([pd.read_parquet(p) for p in sorted((CB / "sina_parts").glob("*.parquet"))])
assert df.date.max() <= "2023-10-31"
s = json.load(gzip.open(ROOT / "docs/research/cbond-double-low-2026-11-30/inputs.json.gz"))
info = {r["SECURITY_CODE"]: r for r in s["cb_list"]}
dates = s["dates"]
rows = []
for c, x in s["cb_daily_cols"].items():
    pos = np.cumsum(np.array(x["d"], int)); acc = 0
    ls = (info.get(c, {}).get("LISTING_DATE") or "9999")[:10]
    for p, v in zip(pos, x["c"]):
        if v is None: continue
        acc += v
        if ls <= dates[p] <= "2023-10-31": rows.append((c, dates[p], acc / 1000))
L = pd.DataFrame(rows, columns=["code", "date", "snap"])
have = set(df.code)
L = L[L.code.isin(have)]
# 快照在摘牌后沿用旧价：每券只保留到最后一次变价日
last = L[L.groupby("code").snap.diff() != 0].groupby("code").date.max()
L = L[L.date <= L.code.map(last)]
S = df[(df.date >= "2017-06-01")]
m = L.merge(S, on=["code", "date"], how="outer", indicator=True)
both = m[m._merge == "both"]
rel = (both.close / both.snap - 1).abs()
print("券数", len(have), "新浪行", len(df), "日期", df.date.min(), df.date.max())
print("2017-06 起共同 券·日", len(both), "收盘一致(≤0.01元) %", round(100 * ((both.close - both.snap).abs() <= 0.0101).mean(), 3),
      "相对差>0.5% 的占比 %", round(100 * (rel > .005).mean(), 3), "涉及券", both.code[rel > .005].nunique())
only_l = m[m._merge == "left_only"]; only_s = m[(m._merge == "right_only") & (m.code.isin(L.code))]
print("快照有、新浪缺", len(only_l), "券", only_l.code.nunique(), "（占快照 %", round(100 * len(only_l) / len(L), 3), "）")
print("新浪有、快照没有", len(only_s), "券", only_s.code.nunique())
g = only_l.code.value_counts(); print("缺日最多", g.head(5).to_dict())
print("成交量为 0 的券·日", int((df.volume == 0).sum()), "占 %", round(100 * (df.volume == 0).mean(), 3), "2018 起", int(((df.volume == 0) & (df.date >= "2018-01-01")).sum()))
print("开盘/收盘 ≤0 或缺", int((~(df.open > 0) | ~(df.close > 0)).sum()), "高<低", int((df.high < df.low).sum()))

# 缺日是什么；转股价值是否与「100 / 当时转股价 × 正股不复权收盘」一致（时点性核对）
ol = only_l.merge(L.assign(prev=L.groupby("code").snap.shift(1))[["code", "date", "prev"]], on=["code", "date"], how="left")
print("缺日中快照价与前一日相同（停牌沿用）%", round(100 * ((ol.snap - ol.prev).abs() < 1e-9).mean(), 1), "2018 起缺日", int((ol.date >= "2018-01-01").sum()))
import sys
sys.path.insert(0, str(ROOT / "docs/research/short-term-scan-2026-12-23"))
import cb_signal as B
p = B.load()
implied = 100 / p.conv_price * p.stock_close_raw
r = (p.conv_value / implied - 1).abs().loc["2018":]
v = r.to_numpy(); v = v[np.isfinite(v) & (p.volume.loc["2018":].to_numpy() > 0)]
print("转股价值核对 券·日", len(v), "差 ≤0.5% 的占比 %", round(100 * (v <= .005).mean(), 3), "差 >2% %", round(100 * (v > .02).mean(), 3))
