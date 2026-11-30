"""L-109 附录（探索，已见）：站内「股债息差」页通道（沪深 300 盈利收益率 − 10 年国债，750 日 ±2σ）做仓位。

L-057 PREREG 7.6 已写明不把站内展示规则改写成仓位规则另作检验；本文件只回答用户「能不能拿这张图做策略」，
结论固定为探索，不登记候选、不改仓位。框架同 run.py：目标仓位 = 底仓 + (1 − 底仓) × 影子择时持仓。
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd

from _base import CAL, COST, FEE, HERE, N, POS, RF, ROOT, TR, metrics, run_timing

PAGE = json.loads((ROOT / "public/data/equity-bond-spread.json").read_text(encoding="utf-8"))
rows = PAGE["rows"]
WIN, K = PAGE["window"], PAGE["k"]
erp = pd.Series([r[1] for r in rows], index=pd.to_datetime([r[0] for r in rows]))
erp = erp[~erp.index.duplicated(keep="last")]
roll = erp.rolling(WIN, min_periods=WIN // 2)
mid = roll.mean()
sd = roll.std(ddof=0)  # 与页面 buildChannel 相同（总体标准差）
z = (erp - mid) / sd
upper, lower = mid + K * sd, mid - K * sd

# 映射到交易日历：用 t 日及以前最近一个读数；t 日收盘看到信号，t+1 日收盘调仓
zc = z.reindex(CAL, method="ffill")
ec, mc, lc = (s.reindex(CAL, method="ffill") for s in (erp, mid, lower))

R = TR.to_numpy(float)
RET = np.concatenate([[0.0], R[1:] / R[:-1] - 1])
TIMING = run_timing(TR, style=True)
T = TIMING["position"].astype(float)
START = "2008-01-02"
FIRST = POS[pd.Timestamp(START)]


def base_mid() -> np.ndarray:
    return np.where(ec >= mc, 1.0, 0.0)


def base_sigma() -> np.ndarray:
    v = zc.to_numpy()
    return np.where(v >= 1, 1.0, np.where(v > -1, 0.5, 0.0))


def base_touch_lower() -> np.ndarray:
    out = np.ones(N)
    defend = False
    e, m, lo = ec.to_numpy(), mc.to_numpy(), lc.to_numpy()
    for i in range(N):
        if np.isnan(m[i]):
            continue
        if e[i] <= lo[i]:
            defend = True
        elif e[i] >= m[i]:
            defend = False
        out[i] = 0.0 if defend else 1.0
    return out


def run(base_signal: np.ndarray, shadow: np.ndarray | float = T, defend_weight: float | None = None, cost: float = COST) -> dict:
    b = np.concatenate([[np.nan], base_signal[:-1]])  # 晚一天生效
    if defend_weight is None:
        w = b + (1 - b) * shadow
    else:
        w = b + (1 - b) * defend_weight
    w = np.nan_to_num(w, nan=0.0)
    w[:FIRST] = 0.0
    nav = np.ones(N)
    turnover = np.zeros(N)
    for i in range(FIRST, N):
        if i > FIRST:
            nav[i] = nav[i - 1] * (1 + w[i - 1] * (RET[i] - FEE) + (1 - w[i - 1]) * RF)
        turnover[i] = abs(w[i] - w[i - 1])
        nav[i] *= 1 - turnover[i] * cost
    return {"nav": nav, "position": w, "turnover": turnover, "events": [], "first": FIRST}


ones = np.ones(N)
RUNS = {
    "HOLD": run(ones),
    "TIMING": run(np.zeros(N)),
    "MIX50": run(np.full(N, 0.5)),
    "P1 中轨上满仓/下跟影子": run(base_mid()),
    "P2 ±1σ 三档": run(base_sigma()),
    "P3 触下轨防守至回中轨": run(base_touch_lower()),
    "Q1 中轨下半仓（不用影子）": run(base_mid(), defend_weight=0.5),
    "Q3 触下轨半仓（不用影子）": run(base_touch_lower(), defend_weight=0.5),
}
END = str(CAL[-1].date())
WINDOWS = {"2008 起": (START, END), "2011 起": ("2011-01-04", END), "2015 起": ("2015-01-05", END),
           "2020 起": ("2020-01-02", END), "2023 起": ("2023-01-03", END)}
CRASHES = {"2008": (START, "2008-11-04"), "2015–16": ("2015-06-08", "2016-01-28"),
           "2018": ("2018-01-24", "2019-01-03"), "2021–24": ("2021-02-10", "2024-02-02")}


def ev(r, a, b):
    m = metrics(r, TR, a, b)
    return {"annual": m["annual"], "mdd": m["mdd"], "avgPosition": m["avgPosition"], "static": m["static"]["annual"], "total": m["total"]}


out = {name: {k: ev(r, *w) for k, w in WINDOWS.items()} for name, r in RUNS.items()}
crash = {name: {k: ev(r, *w) for k, w in CRASHES.items()} for name, r in RUNS.items()}

# 触轨事件之后沪深 300 价格涨跌（与页面 EventTable 同口径：连续 20 日内算一次）
px = pd.Series([r[2] for r in rows], index=erp.index)


def touches(zone: str) -> list[int]:
    res, last = [], -10**9
    for i in range(len(erp)):
        if np.isnan(mid.iloc[i]):
            continue
        hit = erp.iloc[i] >= upper.iloc[i] if zone == "upper" else erp.iloc[i] <= lower.iloc[i]
        if hit:
            if i - last >= 20:
                res.append(i)
            last = i
    return res


events = {}
for zone in ("upper", "lower"):
    lst = []
    for i in touches(zone):
        f = {h: (float(px.iloc[i + h] / px.iloc[i] - 1) if i + h < len(px) else None) for h in (60, 120, 250)}
        lst.append({"date": str(erp.index[i].date()), "erp": float(erp.iloc[i]), **{f"r{h}": v for h, v in f.items()}})
    events[zone] = lst
valid = ~mid.isna()
base_rate = {h: float((px.shift(-h) / px - 1)[valid].dropna().mean()) for h in (60, 120, 250)}

(HERE / "erp-channel-results.json").write_text(json.dumps(
    {"status": "探索（已见：L-057 E4 / 站内展示规则）", "window": WIN, "k": K, "windows": out, "crashes": crash,
     "events": events, "baseRate": base_rate, "latest": {"date": str(erp.index[-1].date()), "erp": float(erp.iloc[-1]),
     "mid": float(mid.iloc[-1]), "upper": float(upper.iloc[-1]), "lower": float(lower.iloc[-1]), "z": float(z.iloc[-1]),
     "shadow": int(T[-1])}}, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

for k in WINDOWS:
    print("==", k)
    for name in RUNS:
        m = out[name][k]
        print(f"  {name:22} {m['annual']*100:6.2f}% {m['mdd']*100:7.2f}%  仓位 {m['avgPosition']*100:5.1f}%  同仓位静态 {m['static']*100:5.2f}%")
print("== 危机段 段内累计")
for name in RUNS:
    print(f"  {name:22} " + "  ".join(f"{k} {crash[name][k]['total']*100:6.1f}%" for k in CRASHES))
print("== 基准：任意一天后平均涨跌", {h: round(v * 100, 1) for h, v in base_rate.items()})
for zone in ("upper", "lower"):
    print("==", zone)
    for e in events[zone]:
        print("  ", e["date"], round(e["erp"], 2), *[None if e[f"r{h}"] is None else round(e[f"r{h}"] * 100, 1) for h in (60, 120, 250)])
