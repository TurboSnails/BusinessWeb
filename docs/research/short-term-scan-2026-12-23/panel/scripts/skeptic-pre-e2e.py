"""非 blind 路径的端到端演练：信号位置是真的，价格全部换成随机游走（隔夜固定 −0.10%、日内 +0.05%），不含任何真实收益。不写结果文件。"""
import json, sys
from pathlib import Path
import numpy as np, pandas as pd
S = Path("../docs/research/short-term-scan-2026-12-23").resolve(); sys.path[:0] = [str(S), str(S.parent / "short-term-theme-2026-12-23"), "."]
import run_stock as R, judge as J
assert not R.BLIND
C = R.Ctx(); E, P = C.E, C.E.P; rng = np.random.default_rng(11); T, N = C.T, C.N
fin = np.isfinite(E.o) & np.isfinite(P.close_adj)
mk = rng.normal(0, .005, (T, 1))
ov, dy = -.001 + rng.normal(0, .01, (T, N)) + mk, .0005 + rng.normal(0, .015, (T, N))
ov, dy = np.where(fin, ov, 0), np.where(fin, dy, 0)
lc = np.cumsum(ov + dy, 0); lo_ = lc - dy
E.o = np.where(fin, np.exp(lo_), np.nan); P.close_adj = np.where(fin, np.exp(lc), np.nan); P.open_adj = E.o
E.close_ff = pd.DataFrame(P.close_adj).ffill().to_numpy()
cal = E.days[np.where(C.seg[:, 0])[0]]
a, ra = R.t1(C, cal); b, rb = R.timing(C, cal); er = R.earnings(C, cal)
st = {"T1": a, "B": b, "report": ra | rb | {"财报": er}}
st = json.loads(json.dumps(st, default=float))
sh = lambda s: {k: round(s[k], 5) if s.get(k) is not None else None for k in ("mean", "t_hac", "p_boot", "n_days", "slip2", "before", "after", "exp", "val")}
print("T1 net %.5f gross %.5f" % (a["net"], a["gross"]), "\n near", sh(a["near"]), "\n low", sh(a["low"]), "\n near_on_low", round(a["near_on_low_days"]["mean"], 5), a["account"])
print("B save", sh(b["save"]), "\n diff", sh(b["diff"]), "\n control", b["control"], {k: b[k] for k in ("2010–2016", "探索代码", "验证代码")})
for k, v in st["report"].items():
    q = v.get("save", v.get("near")); print(k, "|", q if not isinstance(q, dict) else {i: q.get(i) for i in ("mean", "t_hac", "n_days", "before", "after")})
from test_run import good
_, g = J.gates(st, good()[1]); print({k: J.verdict(k, g[k]) for k in ("T1", "B")}, g["B"])
# 账户口径自算
t, j = np.where(C.fb & C.low[.02] & P.elig & C.seg); nb = (C.fb & P.elig & C.seg).sum(1)
f = pd.Series(1.0, t).groupby(level=0).sum() / nb[np.unique(t)]; print("deployed 自算", f.sum() / (nb > 0).sum(), "有首板的天", int((nb > 0).sum()), "全部天", len(cal))
