"""冻结前查硬错（实战派）：hold() 与限价取整用合成数据测；其余只数笔数与停牌，不算任何信号后的收益。"""
import sys
from pathlib import Path
from types import SimpleNamespace as NS
import numpy as np, pandas as pd
R = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(R), str(R.parent / "short-term-theme-2026-12-23")]
import run_stock as Q
from factorlab import store
# 1 hold()：与逐日手写循环逐一比对
rng = np.random.default_rng(0)
lu = rng.random((60, 40)) < .6
t, j = (x.ravel() for x in np.meshgrid(np.arange(50), np.arange(40)))
def slow(a, b):
    for h in range(1, 6):
        if not lu[a + h, b]: return h
    return 5
print("hold 不一致", int((Q.Ctx.hold(NS(lu=lu, T=60), t, j) != [slow(a, b) for a, b in zip(t, j)]).sum()), "/", len(t))
# 2 限价取整：与整数分运算比对，参考价 1.00–300.00 全部
c = np.arange(100, 30001); ref = c / 100
for q, k in ((.02, 98), (.03, 97)):
    print("限价不一致", q, int((np.round(np.floor(ref * (1 - q) * 100 + 1e-6)) != c * k // 100).sum()), "/", len(c))
C = Q.Ctx(); E, P, S = C.E, C.E.P, C.S
off = int(E.pos([S.days[0]])[0])
print("日历连续一致", bool((E.days[off:off + len(S.days)] == S.days).all()), "首板里引擎不认涨停的", int((C.fb & ~C.lu)[C.seg[:, 0]].sum()), "/", int((C.fb & C.seg).sum()))
tr = np.isfinite(E.o) & np.isfinite(P.close_adj)
print("停牌日被标涨停", int((C.lu & ~tr).sum()))
base = C.fb & P.elig & C.seg
low = base & C.low[.02]
t, j = np.where(low)
print("T1 笔数", len(t), "天数", len(np.unique(t)), "t+1 买不进", int((~E.buy[t + 1, j]).sum()), "t+2..t+5 内有停牌的笔数（上限）", int((~np.stack([tr[t + k, j] for k in (2, 3, 4, 5)])).any(0).sum()))
gap = E.o[t + 1, j] / E.close_ff[t, j] - 1
print("gap 与原价低开对不上（> -1.9%）", int((gap > -.019).sum()), "gap 缺", int(np.isnan(gap).sum()))
nl = base & ~C.low[.02]; a, b = np.where(nl)
print("没低开参照：总", len(a), "t+1 停牌", int((~np.isfinite(E.o[a + 1, b])).sum()), "开盘涨停买不进", int((np.isfinite(E.o[a + 1, b]) & ~E.buy[a + 1, b]).sum()))
hi = C.touch & C.high & P.elig & C.seg; a, b = np.where(hi)
print("炸板高开：总", len(a), "开盘涨停买不进", int((~E.buy[a + 1, b]).sum()))
# 3 财报：前值 / 去年同期 / 滚动窗口用到的首版，公告日是否晚于本期
f = pd.read_parquet(store.market_dir("cn") / "fin_pit.parquet", filters=[("item", "==", "net_income_parent"), ("avail_date", "<", store.lockbox_start("cn"))])
for k in ("report_period", "announce_date", "avail_date"): f[k] = pd.to_datetime(f[k])
f = f[f.report_period.dt.is_quarter_end].sort_values(["code", "report_period", "avail_date", "version"]).drop_duplicates(["code", "report_period"])
f["y"], f["q"] = f.report_period.dt.year, f.report_period.dt.quarter
at = lambda c, dy, dq: f.set_index(["code", "y", "q"])[c].reindex(pd.MultiIndex.from_arrays([f.code, f.y + dy, f.q + dq])).to_numpy()
f["single"] = np.where(f.q == 1, f.value, f.value - at("value", 0, -1))
f["diff"] = f.single - at("single", -1, 0)
f["sue"] = f["diff"] / f.groupby("code")["diff"].transform(lambda s: s.rolling(8, min_periods=6).std())
used = np.fmax.reduce([f.announce_date.astype("int64").to_numpy(float)] + [np.where(pd.isna(x), np.nan, pd.to_datetime(x).astype("int64").astype(float)) for x in (at("announce_date", 0, -1), at("announce_date", -1, 0), at("announce_date", -1, -1))])
f["used"] = used
f["used8"] = f.groupby("code")["used"].transform(lambda s: s.rolling(8, min_periods=1).max())
clean = ~f.is_restated.astype(bool) & (f.doc_type.astype(str) == "periodic") & (f.announce_rule.astype(str) != "statutory_deadline")
x = f[clean & (f.sue > 1) & f.code.isin(P.col)].copy()
i = E.days.searchsorted(pd.DatetimeIndex(x.announce_date)); ok = i < C.T; x, i = x[ok], i[ok]
jj = x.code.map(P.col).to_numpy(int)
sig = ((C.jump >= .02) & (C.body >= 0) & ~C.lu & P.elig & C.seg)[i, jj]
late = (x.used8 > x.announce_date.astype("int64").to_numpy(float)).to_numpy()
print("财报信号", int(sig.sum()), "其中用到晚于公告日的前值", int((sig & late).sum()), "｜单位", f.announce_date.dtype, "｜avail 晚于 announce 的天数中位", float((x.avail_date - x.announce_date).dt.days.median()))
# 4 B：之后再没成交而被丢掉的行
dn = P.elig & (P.adv >= 2e8) & C.seg & (C.r1 <= -.01) & ~C.ld
s = pd.DataFrame(tr[:E.last + 1])[::-1].cummax()[::-1].to_numpy()
a, b = np.where(dn); print("B 收跌行", len(a), "之后到样本末再没成交", int((~s[a + 1, b]).sum()))
