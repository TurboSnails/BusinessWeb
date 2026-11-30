"""L-109 股息差大周期 + 影子择时防守五种写法（探索）。按本目录 SPEC.md 计算。

_base.py 是 L-064 run.py 的数据、股息率还原、MACD / 风格过滤与指标函数原样复制。
"""
from __future__ import annotations

import json

import numpy as np
import pandas as pd

from _base import (CAL, COST, DECISION, DS, FEE, HERE, INPUT_PATHS, N, POS, PX, RF, ROOT, TR, Y10M, DYM,
                   high_signal, metrics, run_cycle, run_hold, run_timing, sha)

END = str(CAL[-1].date())
MIN_HIST = 24
LOOKBACK = 60
R = TR.to_numpy(float)
ASSET_RET = np.concatenate([[0.0], R[1:] / R[:-1] - 1])

# ---------- 大周期月度序列 ----------
roll = DS.rolling(LOOKBACK, min_periods=MIN_HIST)
Q = {q: roll.quantile(q, interpolation="linear") for q in (0.30, 0.50, 0.70)}
RANK = roll.apply(lambda w: float((w <= w[-1]).mean()), raw=True)
EXP_Q50 = DS.expanding(min_periods=MIN_HIST).quantile(0.50, interpolation="linear")
HIGH = high_signal(DS, min_history=MIN_HIST)  # L-067 口径：DS < Q30 且 < MA12
valid = Q[0.30].notna()


def tiers() -> dict[str, pd.Series]:
    s1 = (~HIGH).astype(float)
    s2 = pd.Series(np.where(DS >= Q[0.70], 1.0, np.where(DS >= Q[0.30], 0.5, 0.0)), index=DS.index)[valid]
    s3 = (DS >= Q[0.50]).astype(float)[valid]
    s4 = RANK[valid]
    s5 = (DS >= EXP_Q50).astype(float)[EXP_Q50.notna()]
    return {"S1": s1, "S2": s2, "S3": s3, "S4": s4, "S5": s5}


BASES = tiers()
assert all(s.index[0] == HIGH.index[0] for s in BASES.values()), {k: str(v.index[0]) for k, v in BASES.items()}


def schedule(monthly: pd.Series) -> tuple[np.ndarray, int]:
    out = pd.Series(np.nan, index=CAL)
    first = None
    for month, value in monthly.items():
        i = POS[DECISION[month]] + 1
        if i < N:
            out.iloc[i] = float(value)
            first = i if first is None else first
    return out.ffill().to_numpy(float), first


TIMING = run_timing(TR, style=True)
T = TIMING["position"].astype(float)


def run_blend(base_monthly: pd.Series, cost: float = COST, shadow: np.ndarray = T) -> dict:
    b, first = schedule(base_monthly)
    w = np.where(np.isnan(b), 0.0, b + (1 - b) * shadow)
    w[:first] = 0.0
    nav = np.ones(N)
    turnover = np.zeros(N)
    for i in range(first, N):
        if i > first:
            nav[i] = nav[i - 1] * (1 + w[i - 1] * (ASSET_RET[i] - FEE) + (1 - w[i - 1]) * RF)
        turnover[i] = abs(w[i] - w[i - 1])
        nav[i] *= 1 - turnover[i] * cost
    return {"nav": nav, "position": w, "turnover": turnover, "events": [], "first": first, "base": b}


def run_blend_vector(base_monthly: pd.Series) -> np.ndarray:
    """独立写法：pandas 向量化，用于核对 run_blend。"""
    b, first = schedule(base_monthly)
    w = pd.Series(b, index=CAL).fillna(0.0) + (1 - pd.Series(b, index=CAL).fillna(0.0)) * pd.Series(T, index=CAL)
    w.iloc[:first] = 0.0
    r = pd.Series(ASSET_RET, index=CAL)
    prev = w.shift(1).fillna(0.0)
    gross = 1 + prev * (r - FEE) + (1 - prev) * RF
    gross.iloc[: first + 1] = 1.0
    cost = 1 - w.diff().abs().fillna(w.iloc[0]) * COST
    cost.iloc[:first] = 1.0
    return (gross * cost).cumprod().to_numpy()


def cycle_turnover(run: dict) -> dict:
    pos = run["position"].astype(float)
    run["turnover"] = np.concatenate([[0.0], np.abs(np.diff(pos))])
    run["turnover"][run["first"]] = abs(pos[run["first"]])
    return run


def evaluate(run: dict, a: str, b: str) -> dict:
    out = metrics(run, TR, a, b)
    i0, i1 = POS[pd.Timestamp(a)], POS[pd.Timestamp(b)]
    years = (CAL[i1] - CAL[i0 - 1]).days / 365.25
    out["turnoverPerYear"] = float(run["turnover"][i0:i1 + 1].sum() / years)
    out.pop("trades", None)
    return out


def slim(m: dict) -> dict:
    return {k: v for k, v in m.items() if k not in ("static", "mddPeak", "mddTrough")}


# ---------- 运行 ----------
S0 = cycle_turnover(run_cycle(TR, HIGH))
START = str(CAL[S0["first"]].date())
assert START == "2008-01-02", START
HOLD = run_hold(TR)
HOLD["turnover"] = np.zeros(N)
TIMING["turnover"] = np.concatenate([[0.0], np.abs(np.diff(T))])
RUNS = {"S0": S0}
for name, base in BASES.items():
    RUNS[name] = run_blend(base)
    assert RUNS[name]["first"] == S0["first"]
const_half = pd.Series(0.5, index=BASES["S2"].index)
RUNS["MIX50"] = run_blend(const_half)
RUNS["TIMING"] = TIMING
RUNS["HOLD"] = HOLD

# 复现 L-067 与 L-064
s0_full = evaluate(S0, START, END)
assert abs(s0_full["annual"] - 0.01615) < 5e-5 and abs(s0_full["mdd"] + 0.6577) < 5e-5, s0_full
assert abs(evaluate(S0, "2011-01-04", END)["annual"] - 0.04585) < 5e-5
zero = run_blend(pd.Series(0.0, index=BASES["S2"].index))
VECTOR_CHECK = {}
for name in ("S1", "S2", "S3", "S4", "S5"):
    v = run_blend_vector(BASES[name])
    VECTOR_CHECK[name] = float(np.max(np.abs(v / RUNS[name]["nav"] - 1)))
    assert VECTOR_CHECK[name] < 1e-9, (name, VECTOR_CHECK[name])
# b ≡ 0 应与全程影子择时逐日收益一致（起点之后）
tz = zero["nav"][S0["first"] + 1:] / zero["nav"][S0["first"]:-1]
tt = TIMING["nav"][S0["first"] + 1:] / TIMING["nav"][S0["first"]:-1]
TIMING_CHECK = float(np.max(np.abs(tz - tt)))
assert TIMING_CHECK < 1e-12, TIMING_CHECK

mid = POS[pd.Timestamp(START)] + (N - 1 - POS[pd.Timestamp(START)]) // 2
WINDOWS = {
    "full": (START, END),
    "from2011": ("2011-01-04", END),
    "from2015": ("2015-01-05", END),
    "from2020": ("2020-01-02", END),
    "from2023": ("2023-01-03", END),
    "half1": (START, str(CAL[mid].date())),
    "half2": (str(CAL[mid + 1].date()), END),
}
CRASHES = {
    "2008": (START, "2008-11-04"),
    "2015–2016": ("2015-06-08", "2016-01-28"),
    "2018": ("2018-01-24", "2019-01-03"),
    "2021–2024": ("2021-02-10", "2024-02-02"),
}
RESULT = {name: {k: evaluate(run, *w) for k, w in WINDOWS.items()} for name, run in RUNS.items()}
CRASH = {name: {k: slim(evaluate(run, *w)) for k, w in CRASHES.items()} for name, run in RUNS.items()}


# ---------- 稳健性 ----------
def run_named(name: str, monthly: pd.Series, cost: float = COST) -> dict:
    if name == "S0":
        return cycle_turnover(run_cycle(TR, monthly.astype(bool), cost=cost))
    return run_blend(monthly, cost=cost)


MONTHLY = {"S0": HIGH, **BASES}
CANDS = ["S0", "S1", "S2", "S3", "S4", "S5"]
hold_full = RESULT["HOLD"]["full"]


def lagged(series: pd.Series) -> pd.Series:
    out = series.shift(1).dropna()
    return out.astype(series.dtype)


ROBUST = {}
for name in CANDS:
    full = RESULT[name]["full"]
    lag_run = run_named(name, lagged(MONTHLY[name]))
    lag_start = str(CAL[lag_run["first"]].date())
    lag = evaluate(lag_run, lag_start, END)
    hold_lag = evaluate(HOLD, lag_start, END)
    c2 = evaluate(run_named(name, MONTHLY[name], cost=0.002), START, END)
    shifts = []
    values = MONTHLY[name].to_numpy()
    n = len(values)
    for k in range(24, n - 23):
        shifted = pd.Series(np.roll(values, k), index=MONTHLY[name].index)
        shifts.append(evaluate(run_named(name, shifted), START, END)["mdd"])
    shifts = np.array(shifts)
    p_r3 = float((shifts >= full["mdd"] - 1e-12).mean())
    static = full["static"]
    mix = RESULT["MIX50"]["full"]
    h1, h2 = RESULT[name]["half1"], RESULT[name]["half2"]
    f15 = RESULT[name]["from2015"]
    ROBUST[name] = {
        "user_goal": full["annual"] > hold_full["annual"] and full["mdd"] > hold_full["mdd"],
        "D1": full["mdd"] - hold_full["mdd"] >= 0.10,
        "D1_pp": (full["mdd"] - hold_full["mdd"]) * 100,
        "D2": full["annual"] >= hold_full["annual"] - 0.01,
        "D2_pp": (full["annual"] - hold_full["annual"]) * 100,
        "D3": full["annual"] >= static["annual"],
        "D3_pp": (full["annual"] - static["annual"]) * 100,
        "beatsMIX50": full["annual"] >= mix["annual"] and full["mdd"] >= mix["mdd"],
        "R1": all(h[0]["mdd"] - h[1]["mdd"] > 0 and h[0]["annual"] - h[1]["annual"] >= -0.02
                  for h in ((h1, RESULT["HOLD"]["half1"]), (h2, RESULT["HOLD"]["half2"]))),
        "R2": lag["mdd"] - hold_lag["mdd"] >= 0.10 and lag["annual"] >= hold_lag["annual"] - 0.01,
        "R2_detail": {"annual": lag["annual"], "mdd": lag["mdd"], "holdAnnual": hold_lag["annual"], "holdMdd": hold_lag["mdd"]},
        "R3_p": p_r3,
        "R3": p_r3 <= 0.10,
        "R3_shifts": int(len(shifts)),
        "R5": c2["mdd"] - hold_full["mdd"] >= 0.10 and c2["annual"] >= hold_full["annual"] - 0.01,
        "R5_detail": {"annual": c2["annual"], "mdd": c2["mdd"]},
        "R6": f15["mdd"] - RESULT["HOLD"]["from2015"]["mdd"] > 0 and f15["annual"] - RESULT["HOLD"]["from2015"]["annual"] >= -0.02,
    }
    gates = ["D1", "D2", "D3", "R1", "R2", "R3", "R5", "R6"]
    ROBUST[name]["allDescriptive"] = all(ROBUST[name][g] for g in gates)

# ---------- 档位占比与最新快照 ----------
SHARE = {}
for name in CANDS:
    m = MONTHLY[name].astype(float)
    if name == "S0":
        m = (~HIGH).astype(float)
    SHARE[name] = {"months": int(len(m)), "full": float((m >= 0.999).mean()), "zero": float((m <= 0.001).mean()),
                   "mid": float(((m > 0.001) & (m < 0.999)).mean()), "avgBase": float(m.mean())}
last = DS.index[-1]
LATEST = {
    "month": str(last), "ds": float(DS.iloc[-1]), "dy": float(DYM.loc[last]), "y10": float(Y10M.loc[last]),
    "q30": float(Q[0.30].iloc[-1]), "q50": float(Q[0.50].iloc[-1]), "q70": float(Q[0.70].iloc[-1]),
    "rank": float(RANK.iloc[-1]), "expQ50": float(EXP_Q50.iloc[-1]), "shadowPositionAtClose": int(T[-1]),
    "shadowDate": END,
    "base": {name: float(MONTHLY[name].astype(float).iloc[-1]) if name != "S0" else float(not HIGH.iloc[-1]) for name in CANDS},
}

daily = pd.DataFrame({"date": CAL.strftime("%Y-%m-%d"), "tr300": R, "shadow": T.astype(int)})
for name in ["S0", "S1", "S2", "S3", "S4", "S5", "MIX50", "TIMING", "HOLD"]:
    daily[f"{name}_w"] = RUNS[name]["position"].astype(float)
    daily[f"{name}_nav"] = RUNS[name]["nav"]
daily.iloc[S0["first"]:].to_csv(HERE / "daily.csv", index=False, float_format="%.10g")
monthly = pd.DataFrame({"ds": DS, "q30": Q[0.30], "q50": Q[0.50], "q70": Q[0.70], "rank": RANK, "expQ50": EXP_Q50,
                        "S0_high": HIGH.reindex(DS.index)}).dropna(subset=["q30"])
for name in BASES:
    monthly[f"{name}_base"] = BASES[name]
monthly.index = monthly.index.astype(str)
monthly.to_csv(HERE / "monthly.csv", float_format="%.6g")

results = {
    "study": "L-109",
    "status": "探索，不判定",
    "inputs": {str(p.relative_to(ROOT)): sha(p) for p in INPUT_PATHS},
    "start": START,
    "end": END,
    "checks": {"reproduceL067": slim(s0_full), "vectorMaxRelErr": VECTOR_CHECK, "zeroBaseVsTimingMaxAbs": TIMING_CHECK},
    "windows": {k: list(v) for k, v in WINDOWS.items()},
    "strategies": RESULT,
    "crashes": CRASH,
    "robust": ROBUST,
    "share": SHARE,
    "latest": LATEST,
}


def default(o):
    if isinstance(o, (np.bool_,)):
        return bool(o)
    if isinstance(o, (np.floating,)):
        return float(o)
    if isinstance(o, (np.integer,)):
        return int(o)
    raise TypeError(type(o))


(HERE / "results.json").write_text(json.dumps(results, ensure_ascii=False, indent=2, default=default) + "\n", encoding="utf-8")

order = ["HOLD", "TIMING", "MIX50", "S0", "S1", "S2", "S3", "S4", "S5"]
print(f"{'':7}{'年化':>8}{'回撤':>9}{'波动':>8}{'夏普':>7}{'仓位':>7}{'换手':>7}{'静态年化':>9}")
for k in ["full", "from2011", "from2015", "from2020", "from2023", "half1", "half2"]:
    print("==", k, WINDOWS[k])
    for name in order:
        m = RESULT[name][k]
        print(f"{name:7}{m['annual']*100:8.2f}{m['mdd']*100:9.2f}{m['vol']*100:8.2f}{m['sharpe']:7.2f}{m['avgPosition']*100:7.1f}{m['turnoverPerYear']:7.2f}{m['static']['annual']*100:9.2f}")
print("== crashes (累计 / 回撤)")
for name in order:
    print(f"{name:7}" + "  ".join(f"{k}: {CRASH[name][k]['total']*100:6.1f}/{CRASH[name][k]['mdd']*100:6.1f}" for k in CRASHES))
print("== robust")
for name in CANDS:
    r = ROBUST[name]
    print(name, {k: (round(v, 3) if isinstance(v, float) else v) for k, v in r.items() if not k.endswith("detail")})
print("== share", json.dumps(SHARE, ensure_ascii=False))
print("== latest", json.dumps(LATEST, ensure_ascii=False))
print("== checks", VECTOR_CHECK, TIMING_CHECK)
