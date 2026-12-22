"""只数信号个数，不看收益。"""
import numpy as np, pandas as pd
from signals import SAMPLE, Signals
S = Signals()
s0 = np.asarray(S.days >= SAMPLE)
yr = lambda m: pd.Series(m[s0], S.days[s0]).groupby(S.days[s0].year).sum().to_dict()
print("首次冰点", int(S.ice_first[s0].sum()), yr(S.ice_first)); print("只看分位的首次冰点", int(S.ice_raw_first[s0].sum()))
L = S.cycle_leaders(); print("周期总龙头", int((L["end"] >= s0.argmax()).sum()), "峰值中位", L.peak.median())
for k in (1, 2, 3):
    e = S.leader_events(k); print("倒数第", k, "轮龙头", len(e), e[["days_since", "peak", "from_peak"]].median().round(3).to_dict())
e = S.leader_events(2, cycle=False); print("旧写法上上个", len(e), e[["days_since", "peak", "from_peak"]].median().round(3).to_dict())
b = S.board_events(); print("首板", len(b), "筹码未知", round(1 - (b.clean | b.dirty).mean(), 3))
for q in ["ignite", "new_theme", "old_theme", "near_ice&new_theme", "near_ice&old_theme", "near_ice&new_theme&clean", "near_ice&new_theme&dirty", "new_theme&clean", "new_theme&dirty", "clean", "~ignite"]:
    x = b[b.eval(q)]; print(f"{q:28s} 首板 {len(x):6d} 天 {x.known_date.nunique():5d} 行业启动 {x.groupby(['i', 'ind']).ngroups if 'ignite' in q or 'theme' in q else 0:5d}  <2017 {(x.known_date < '2017').sum()}")
n = S.popular()[s0].sum(1); print("人气股数 中位", np.median(n), "冰点日中位", np.median(S.popular()[S.ice_first & s0].sum(1)))
