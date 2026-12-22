"""只数信号个数（不看收益），生成 COUNTS.md。在 research-py 下：PYTHONPATH=. .venv/bin/python ../docs/research/short-term-theme-2026-12-23/chan/count_mid.py"""
import importlib.util
import sys
import time
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("signals_mid", HERE / "signals_mid.py")
m = sys.modules["signals_mid"] = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)


def table(df: pd.DataFrame, index: str = "年") -> str:
    head = f"| {index} | " + " | ".join(map(str, df.columns)) + " |\n|" + "---|" * (len(df.columns) + 1)
    return head + "\n" + "\n".join(f"| {i} | " + " | ".join(f"{v:g}" for v in r) + " |" for i, r in zip(df.index, df.to_numpy()))


d = m.base.load()
days = d["days"]
out = ["# 信号个数（只数个数，未算任何收益）", "",
       f"面板 {days[0].date()} 至 {days[-1].date()}（{m.base.SAMPLE} 之前只作预热，事件从该日起），{len(d['codes'])} 只代码，{len(days)} 个交易日；股票范围：上市满 120 日、非 ST、当日未停牌。",
       "由 `count_mid.py` 生成。b1/b2/b3 买点，s1/s2/s3 卖点，b1p/s1p 盘整背驰（只报告），bot/top 笔端分型（做 T 用）。", ""]
for freq, confirm, title in (("D", "fx", "日线（主规则：分型确认）"), ("W", "fx", "周线（主规则）"),
                             ("D", "lock", "日线，笔确认（只报告）"), ("W", "lock", "周线，笔确认（只报告）")):
    t = time.time()
    e = m.load(freq, confirm)
    print(freq, confirm, len(e), f"{time.time() - t:.1f}s")
    pos = lambda s: days.searchsorted(s)
    lag = pd.Series(pos(e["known_date"]) - pos(e["bar_date"]), index=e.index).groupby(e["kind"])
    y = e.groupby([e["known_date"].dt.year, "kind"]).size().unstack(fill_value=0)
    y = y[[k for k in m.chan.KINDS if k in y]]
    y.loc["合计"] = y.sum()
    summ = pd.DataFrame({"每日平均个数": (y.loc["合计"] / int((days >= m.base.SAMPLE).sum())).round(2),
                         "滞后中位数（交易日）": lag.median(), "滞后 90 分位": lag.quantile(0.9),
                         "有信号的股票数": e.groupby("kind")["code"].nunique()}).loc[list(y.columns)]
    out += [f"## {title}", "", table(y), "", table(summ, "种类"), ""]

U = m.t0_universe(d)
pool = pd.Series(m.trend_template(d).sum(axis=1), index=days).groupby(days.year).mean().round(0).loc[int(m.base.SAMPLE[:4]):]
yr = pd.DataFrame({"日均在池只数": pool, "进池段数": U.groupby(U["known_date"].dt.year).size()}).fillna(0).astype(int)
rows = {}
for v in m.VARIANTS:
    s = m.t0_signals(v, d)
    sell = s[s["action"] == "sell"]
    yr[f"卖出 {v}"] = sell.groupby(sell["known_date"].dt.year).size().reindex(yr.index).fillna(0).astype(int)
    x = s.sort_values(["code", "episode", "known_date"]).copy()
    x["pos"] = days.searchsorted(x["known_date"])
    gap = x.groupby(["code", "episode"])["pos"].diff()[x["action"] == "buy"]
    rows[v] = [len(sell), int((s["action"] == "buy").sum()), int((s["reason"] == "timeout").sum()),
               round(len(sell) / len(U), 2), round(len(sell[["code", "episode"]].drop_duplicates()) / len(U), 2),
               round(len(s) / int((days >= m.base.SAMPLE).sum()), 1), gap.median(), gap.quantile(0.9)]
summ = pd.DataFrame(rows, index=["卖出信号", "接回信号", "其中超时接回", "每段卖出次数", "有过卖出的段占比",
                                 "每日平均信号（卖+接）", "卖到接间隔中位（交易日）", "间隔 90 分位"]).T
out += ["## 做 T（M1）", "", f"进池共 {len(U)} 段，{U['code'].nunique()} 只股票。", "",
        table(yr), "", table(summ, "变体"), "",
        "滞后：周线的 bar 日期记该周最后一个有成交日，滞后指到确认周周末的交易日数。", ""]
(HERE / "COUNTS.md").write_text("\n".join(out), encoding="utf-8")
