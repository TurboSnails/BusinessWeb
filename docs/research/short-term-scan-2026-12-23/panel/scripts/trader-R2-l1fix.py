"""trader-R2：文献候选 1 改正后的信号个数。信号日 t = 公告日当天或之后第一个交易日（原脚本用的是再往后一天）；剔除 t 日收盘封涨停。不算收益。"""
import contextlib, io, sys
from pathlib import Path
import numpy as np, pandas as pd
H = Path(__file__).parent; sys.path.insert(0, str(H.parents[4] / "research-py"))
from factorlab.guard import split_codes
src = (H / "literature-counts.py").read_text().split("gap = px.open")[0]
src = src.replace('ev = f[["code", "avail_date", "sue"]].dropna().copy()', 'ev = f[["code", "avail_date", "announce_date", "sue"]].dropna().copy(); late = ev.copy(); ev["avail_date"] = ev.announce_date')
assert "late = ev.copy()" in src
g = {"__file__": str(H / "literature-counts.py"), "__name__": "x"}
with contextlib.redirect_stdout(io.StringIO()): exec(compile(src, "lit", "exec"), g)
px, sue, ok = g["px"], g["sue"], g["ok"]
gap = px.open / px.ref_close - 1; r = px.close / px.ref_close - 1
hot20 = px.code.str.startswith(("688", "689")) | (px.code.str.startswith(("300", "301")) & (px.date >= "2020-08-24"))
lu = r >= np.where(hot20, .195, .095)
base = ok & (px.date >= "2010-01-01") & ~px.limit_up_oneword.fillna(False).astype(bool)
ex = px.code.isin(split_codes(sorted(px.code.unique()), "explore")); post = px.date >= "2017-01-01"
for n, m in {"SUE>1、跳空≥2%、收阳": (sue > 1) & (gap >= .02) & (px.close >= px.open), "同上且没封涨停": (sue > 1) & (gap >= .02) & (px.close >= px.open) & ~lu,
             "SUE>1、跳空≥2%、没封涨停（不要求收阳）": (sue > 1) & (gap >= .02) & ~lu, "SUE>1 全部公告": sue > 1}.items():
    m = m & base; e = px[m & ex]; d = lambda x: x.date.nunique()
    print(f"{n}：全部 {m.sum()} 笔 {d(px[m])} 天；探索 {len(e)} 笔 {d(e)} 天（前 {d(e[e.date < '2017'])} 后 {d(e[e.date >= '2017'])}）；最挤 10 天占 {px[m].groupby('date').size().nlargest(10).sum() / m.sum():.0%}")
