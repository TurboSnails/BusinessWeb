"""往返成本与次日开盘能否成交。只算费率与可成交比例，不算任何收益。数据经 factorlab 默认截掉锁箱，另裁到 2010-01-01~2023-10-31。"""
import sys
from pathlib import Path
import numpy as np, pandas as pd

ROOT = Path.cwd()
sys.path[:0] = [str(ROOT / "docs/research/short-term-theme-2026-12-23"), str(ROOT / "research-py")]
from engine import Engine

E = Engine("all")
P = E.P
days = E.days
assert days[-1] < pd.Timestamp("2023-11-01")
T = len(days)
i0 = days.searchsorted(pd.Timestamp("2010-01-01"))
el = P.elig.copy(); el[:i0] = False; el[-1] = False

# 往返成本：t+1 买、t+1 日费率与成交额档（与引擎一致：(1-rs-s)/(1+rb+s)）
c = np.full(E.slip.shape, np.nan); s_ = np.full(E.slip.shape, np.nan); c2 = c.copy()
for m, out in ((1, c), (2, c2)):
    out[:-1] = 1 - (1 - E.rs[1:, None] - m * E.slip[1:]) / (1 + E.rb[1:, None] + m * E.slip[1:])
s_[:-1] = E.slip[1:]
fee = np.full(T, np.nan); fee[:-1] = (E.rb + E.rs)[1:]
segs = [("2010-01-01", "2014-12-31"), ("2015-01-01", "2016-12-31"), ("2017-01-01", "2020-12-31"),
        ("2021-01-01", "2023-08-27"), ("2023-08-28", "2023-10-31"), ("2010-01-01", "2023-10-31")]
size = {"小(1-2)": (P.size_q == 1) | (P.size_q == 2), "中(3)": P.size_q == 3, "大(4-5)": P.size_q >= 4, "全部": el}
rows = []
for a, b in segs:
    d = (days >= a) & (days <= b)
    for name, m in size.items():
        mm = el & m & d[:, None]
        x = c[mm]; x = x[np.isfinite(x)]
        sl = s_[mm]
        rows.append((a[:7] + "~" + b[:7], name, round(1e4 * np.nanmean(x), 1), round(1e4 * np.nanmean(c2[mm]), 1),
                     round(1e4 * np.nanmean(np.broadcast_to(fee[:, None], c.shape)[mm]), 1),
                     round(float(np.nanmedian(P.adv[mm]) / 1e8), 2),
                     *[round(100 * float((sl == v).mean()), 1) for v in (0.0005, 0.001, 0.002, 0.004)]))
t = pd.DataFrame(rows, columns=["段", "市值", "往返bp", "滑点翻倍bp", "其中税费佣金bp", "成交额中位亿", "滑点5bp%", "10bp%", "20bp%", "40bp%"])
print(t.to_string(index=False))
print("\n年化回本门槛（往返成本 c，每年 244/H 个来回；单利 / 复利 (1-c)^-n-1）")
for _, r in t[t["段"] == "2010-01~2023-10"].iterrows():
    cc = r["往返bp"] / 1e4
    print(r["市值"], {H: f"{100*cc*244/H:.1f}% / {100*((1-cc)**(-244/H)-1):.1f}%" for H in (1, 3, 5, 10)})

# 能否成交
cl = P.close_adj
r1 = np.full(cl.shape, np.nan); r1[1:] = cl[1:] / cl[:-1] - 1
lu = P.close_limit_up
close_dn = np.zeros_like(lu); 
raw = P.open / 1  # 占位
from factorlab import store
x = store.load_panel("cn", ["close"])["close"].reindex(index=P.days, columns=P.codes).to_numpy(float)
close_dn = x <= E.dn + 0.0049
prev_lu = np.zeros_like(lu); prev_lu[1:] = lu[:-1]
traded = np.isfinite(P.open_adj) & np.isfinite(P.close_adj)
one_up = np.zeros_like(lu); one_dn = np.zeros_like(lu)
hi = E.high / E.adj
low = store.load_panel("cn", ["low"])["low"].reindex(index=P.days, columns=P.codes).to_numpy(float)
one_up = P.open >= E.up - 0.0049; one_up &= low >= E.up - 0.0049
one_dn = (P.open <= E.dn + 0.0049) & (hi <= E.dn + 0.0049)
nxt = lambda a: np.vstack([a[1:], np.zeros((1, a.shape[1]), bool)])
nbuy_fail, nsell_fail = nxt(~E.buy), nxt(~E.sell)
nsusp, nup, ndn = nxt(~traded), nxt(traded & (P.open >= E.up - 0.0049)), nxt(traded & (P.open <= E.dn + 0.0049))
n1u, n1d = nxt(one_up), nxt(one_dn)
groups = {
    "全部合格": el,
    "当日收盘涨停·首板": el & lu & ~prev_lu,
    "当日收盘涨停·2连板以上": el & lu & prev_lu,
    "当日收盘跌停": el & close_dn & ~lu,
    "当日跌≥7%未封跌停": el & ~close_dn & (r1 <= -0.07),
    "普通（其余）": el & ~lu & ~close_dn & ~(r1 <= -0.07),
}
out = []
for seg, d in [("2010~2016", (days < "2017-01-01")), ("2017~2023-10", (days >= "2017-01-01")), ("全段", np.ones(T, bool))]:
    for g, m in groups.items():
        mm = m & d[:, None]; n = int(mm.sum())
        f = lambda a: round(100 * float(a[mm].mean()), 2) if n else None
        out.append((seg, g, n, f(nbuy_fail), f(nup), f(n1u), f(nsell_fail), f(ndn), f(n1d), f(nsusp)))
print(pd.DataFrame(out, columns=["段", "t日分组", "股日数", "t+1买不进%", "开盘涨停%", "一字涨停%", "t+1卖不出%", "开盘跌停%", "一字跌停%", "停牌%"]).to_string(index=False))

# 卖不出连续天数：t 日收盘跌停后，次日起第几天才能卖
for g in ("当日收盘跌停", "全部合格"):
    tt, jj = np.where(groups[g][: T - 25])
    wait = E.next_sell[tt + 1, jj] - (tt + 1)
    print(g, "需顺延≥1天%", round(100 * (wait >= 1).mean(), 2), "≥3天%", round(100 * (wait >= 3).mean(), 2), ">20天%", round(100 * (wait > 20).mean(), 2))

# 数据缺失率（合格股票日）
fields = ["amount", "turnover", "mcap_float", "mcap_total", "industry", "ref_close", "high", "low"]
pan = store.load_panel("cn", fields)
for f in fields:
    a = pan[f].reindex(index=P.days, columns=P.codes).to_numpy()
    print("缺失", f, round(100 * float(pd.isna(a[el]).mean()), 2), "%")
