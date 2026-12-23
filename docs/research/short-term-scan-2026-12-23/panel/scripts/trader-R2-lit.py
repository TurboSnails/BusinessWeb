"""trader-R2：文献员候选 1、2 的信号日数（它的脚本只报了总笔数）。沿用 literature-counts.py 的信号，不算收益。"""
import contextlib, io, runpy, sys
from pathlib import Path
import pandas as pd
H = Path(__file__).parent; ROOT = H.parents[4]; sys.path.insert(0, str(ROOT / "research-py"))
from factorlab.guard import split_codes
src = (H / "literature-counts.py").read_text().split("# ---- C3")[0]          # 只跑前两条，省掉逐组滚动
g = {"__file__": str(H / "literature-counts.py"), "__name__": "x"}
with contextlib.redirect_stdout(io.StringIO()): exec(compile(src, "lit", "exec"), g)
px, a = g["px"], g["a"]; ex = set(split_codes(sorted(px.code.unique()), "explore"))
def row(n, code, date):
    d = pd.DataFrame({"c": code.to_numpy(), "d": pd.to_datetime(date).to_numpy()}); e = d[d.c.isin(ex)]
    f = lambda x: (x.d.nunique(), x[x.d < "2017"].d.nunique(), x[x.d >= "2017"].d.nunique())
    top = d.groupby("d").size().nlargest(10).sum() / len(d); m = d.d.dt.month.value_counts(normalize=True).nlargest(4).round(2).to_dict()
    print(f"{n}：全部 {len(d)} 笔 天(总/前/后) {f(d)}；探索 {len(e)} 笔 天 {f(e)}；最挤 10 天占 {top:.0%}；月份 {m}")
for k in (.02, .03):
    m = g["base"] & (g["sue"] > 1) & (g["gap"] >= k) & (px.close >= px.open) & (px.date >= g["START"])
    row(f"L1 SUE>1 且跳空≥{k:.0%} 且收阳", px.code[m], px.date[m])
lu = px.close >= px.ref_close * 1.095
m2 = m = g["base"] & (g["sue"] > 1) & (g["gap"] >= .02) & (px.close >= px.open) & (px.date >= g["START"])
print("  其中信号日收盘涨 ≥9.5% 的占", f"{(lu & m).sum() / m.sum():.0%}")
row("L2 股权激励首次草案", a.code, a.ann_date)
