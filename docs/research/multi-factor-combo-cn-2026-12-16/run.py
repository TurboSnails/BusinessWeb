#!/usr/bin/env python3
"""L-147 主实现：按 SPEC.md 计算 A 股三维多因子组合 C1 / C2 的门槛、30 格网格与报告项。

用法：research-py/.venv/bin/python -I docs/research/multi-factor-combo-cn-2026-12-16/run.py
输出：同目录 results.json（原预注册口径）。加 --execution 单独生成延后卖出并计漂移成本的执行对照。
"""
import datetime as dt
import gzip
import itertools
import json
import math
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
R = HERE.parent
EXECUTION = sys.argv[1:] == ["--execution"]
if sys.argv[1:] and not EXECUTION:
    raise SystemExit("usage: run.py [--execution]")
END = "2026-11-27"
SPEC_SHA = "f97413f47f2e50432f683dda528cc2e909cbcceeb063e1c35bdd1e30bf469967"

L092 = json.loads(gzip.decompress((R / "etf-rotation-cn-2026-11-30/inputs.json.gz").read_bytes()))
L145 = json.loads(gzip.decompress((R / "shibor-rotation-cn-2026-12-14/inputs.json.gz").read_bytes()))
L082 = json.loads((R / "money-credit-cn-2026-11-30/inputs.json").read_text())

# ---------------------------------------------------------------- 日历与序列
H_RAW = {d: float(v) for d, v, *_ in L092["csi_H00300"] if d <= END}
CAL = [d for d in sorted(H_RAW) if d != "2018-06-18"]
N = len(CAL)
POS = {d: i for i, d in enumerate(CAL)}


def on_cal(rows):
    src = sorted((str(d), float(v)) for d, v, *_ in rows)
    out, j, last = [], 0, None
    for d in CAL:
        while j < len(src) and src[j][0] <= d:
            last = src[j][1]
            j += 1
        out.append(last)
    return out


def rets(px):
    return [0.0] + [(px[i] / px[i - 1] - 1) if (px[i] is not None and px[i - 1] is not None) else None for i in range(1, N)]


PX = {"H": [H_RAW[d] for d in CAL], "LV": on_cal(L145["csi_H20269"]), "BOND": on_cal(L092["em_000012"]),
      "GOLD": on_cal(L092["em_au9999"])}
RT = {k: rets(v) for k, v in PX.items()}

shib = sorted((d, float(v)) for d, v in L082["series"]["shibor_3m"]["rows"])
CASH, j, last = [0.0], 0, None
for i in range(1, N):
    d = CAL[i]
    while j < len(shib) and shib[j][0] < d:
        last = shib[j][1]
        j += 1
    rate = last if last is not None else (1.71 if d <= "2006-08-18" else 1.80)
    CASH.append(rate / 100 / 252)
RT["CASH"] = CASH

# 可转债双低（L-093 C1）日净值
sys.path.insert(0, str(R / "cbond-double-low-2026-11-30"))
import run as CB  # noqa: E402

_cb_nav, _ = CB.backtest(CB.selections_for(CB.rule_c1))
_cb_stats = CB.stats(_cb_nav)
CB_RECON = {"cagr": float(_cb_stats["cagr"]), "mdd": float(_cb_stats["mdd"])}
PX["CB"] = on_cal([(str(t.date()), float(v)) for t, v in _cb_nav.items()])
for i, d in enumerate(CAL):
    if d < "2018-01-02":
        PX["CB"][i] = None
RT["CB"] = rets(PX["CB"])


# ---------------------------------------------------------------- 择时 + 只认金叉（strategies.mjs timingGold，fill = close）
def macd_cross(closes):
    gold, dead = [], []
    f = s = closes[0]
    dea, prev = 0.0, None
    for i, c in enumerate(closes):
        if i:
            f += 2 / 13 * (c - f)
            s += 2 / 27 * (c - s)
        dif = f - s
        dea += 0.2 * (dif - dea)
        gold.append(prev is not None and prev[0] <= prev[1] and dif > dea)
        dead.append(prev is not None and prev[0] >= prev[1] and dif < dea)
        prev = (dif, dea)
    return gold, dead


def ratio_bull():
    a = {d: float(v) for d, v, *_ in L092["csi_000300"]}
    out, q = {}, []
    for d, v, *_ in L092["csi_000922"]:
        if d not in a:
            continue
        q.append(a[d] / float(v))
        if len(q) > 20:
            q.pop(0)
        if len(q) == 20:
            out[d] = q[-1] > sum(q) / 20
    return out


def timing_pos(closes, bull, warmup=120):
    gold, dead = macd_cross(closes)
    pos, units, pend, buy_idx, last_bull = [], 0, None, -1, None
    for i, d in enumerate(CAL):
        t = bull.get(d)
        if t is not None:
            last_bull = t
        is_bull = last_bull is not False
        if pend == "buy":
            units, buy_idx = 1, i
        elif pend == "sell":
            units = 0
        pend = None
        if i >= warmup:
            if not units and gold[i] and is_bull:
                pend = "buy"
            elif units and dead[i]:
                if EXECUTION or buy_idx == i:
                    pend = "sell"
                else:
                    units = 0
        pos.append(units)
    return pos


G_POS = timing_pos(PX["H"], ratio_bull())


# ---------------------------------------------------------------- 股票比例（收盘 i 决定、作用于收益日 i+1）
def e_decided(kind, i):
    if kind == "FULL":
        return 1.0
    if kind == "M":
        return 0.5 if i + 1 < N and 5 <= int(CAL[i + 1][5:7]) <= 10 else 1.0
    if kind == "G":
        return float(G_POS[i])
    if kind == "G50":
        return 0.5 + 0.5 * G_POS[i]
    raise ValueError(kind)


EQ = {"MKT": {"H": 1.0}, "LV": {"LV": 1.0}, "MIX": {"H": 0.5, "LV": 0.5},
      "MIX3": {"H": 1 / 3, "LV": 1 / 3, "CB": 1 / 3}, "CBONLY": {"CB": 1.0}}
KAPPA = {"H": 0.001, "LV": 0.001, "GOLD": 0.001, "BOND": 0.0005, "CB": 0.001, "CASH": 0.0}
FEE = {"H": 0.005, "LV": 0.005, "GOLD": 0.005, "BOND": 0.002, "CB": 0.0, "CASH": 0.0}


def weights(exp, eq, ne, i, lag):
    e = e_decided(exp, i - lag) if i - lag >= 0 else 1.0
    w = {k: e * x for k, x in EQ[eq].items()}
    rest = 1 - e
    if ne == "CASH":
        w["CASH"] = rest
    elif ne == "BOND":
        w["BOND"] = rest
    elif ne == "GB":
        g = min(0.15, rest)
        w["GOLD"], w["BOND"] = g, rest - g
    return {k: v for k, v in w.items() if v > 1e-15}


def simulate(exp, eq, ne, a, b, lag=0, mult=1.0, fees=True):
    """收益日 a..b（日期字符串，含两端）；返回 {日期: 日收益}。"""
    ia, ib = POS[a], POS[b]
    out = {}
    prev = {"H": 1.0}
    for i in range(ia, ib + 1):
        w = weights(exp, eq, ne, i - 1, lag)
        r = sum(w[k] * RT[k][i] for k in w)
        if fees:
            r -= sum(w[k] * FEE[k] * mult for k in w) / 252
        keys = set(w) | set(prev)
        r -= sum(KAPPA[k] * mult * abs(w.get(k, 0) - prev.get(k, 0)) for k in keys)
        out[CAL[i]] = r
        if EXECUTION:
            # 成交前的实际权重随各腿毛收益漂移，费用从组合净值扣除。
            gross = sum(w[k] * (1 + RT[k][i]) for k in w)
            prev = {k: v * (1 + RT[k][i]) / gross for k, v in w.items()}
        else:
            prev = w
    return out


def hold(a, b, key="H"):
    return {CAL[i]: RT[key][i] for i in range(POS[a], POS[b] + 1)}


def st(series, a=None, b=None):
    ds = [d for d in series if (a is None or d >= a) and (b is None or d <= b)]
    nav, pk, mdd = 1.0, 1.0, 0.0
    ex = []
    for d in ds:
        nav *= 1 + series[d]
        pk = max(pk, nav)
        mdd = min(mdd, nav / pk - 1)
        ex.append(series[d] - CASH[POS[d]])
    d0 = dt.date.fromisoformat(CAL[POS[ds[0]] - 1])
    D = (dt.date.fromisoformat(ds[-1]) - d0).days
    mu = sum(ex) / len(ex)
    sd = math.sqrt(sum((x - mu) ** 2 for x in ex) / (len(ex) - 1))
    return {"cagr": nav ** (365.25 / D) - 1, "mdd": mdd, "sharpe": mu / sd * math.sqrt(252), "days": len(ds)}


def cum(series, a, b):
    v = 1.0
    for d in series:
        if a <= d <= b:
            v *= 1 + series[d]
    return v - 1


def obj(c, h):
    dc = (c["cagr"] - h["cagr"]) * 100
    dm = (abs(c["mdd"]) - abs(h["mdd"])) * 100
    return {"dCagr": dc, "dMdd": dm, "pass": dc > dm}


def guard(c, h):
    return c["cagr"] >= h["cagr"] - 0.01


def avg_e(exp, a, b, lag=0):
    xs = [e_decided(exp, i - 1 - lag) if i - 1 - lag >= 0 else 1.0 for i in range(POS[a], POS[b] + 1)]
    return sum(xs) / len(xs)


# ---------------------------------------------------------------- 窗口
A0, B0 = "2006-02-06", END
H1, H2 = (A0, "2016-06-30"), ("2016-07-01", B0)
W14 = ("2014-01-02", B0)
W20 = ("2020-01-02", B0)

# ---------------------------------------------------------------- 复现核对
recon = {"cbond_L093": CB_RECON, "cbond_pub": {"cagr": 0.12397, "mdd": -0.22525}}
m_l096 = st(simulate("M", "MKT", "CASH", "2005-01-04", B0, fees=False))
recon["L096_C1"] = {"mine": m_l096, "pub": {"cagr": 0.0976, "mdd": -0.5524}, "H": st(hold("2005-01-04", B0))}
g_l075 = st(simulate("G", "MKT", "CASH", A0, "2023-10-31", fees=False))
recon["L075_R2"] = {"mine": g_l075, "pub": {"cagr": 0.096, "mdd": -0.273, "avgPos": 0.29},
                    "avgPos": avg_e("G", A0, "2023-10-31")}

# ---------------------------------------------------------------- 主数字与门槛
CANDS = {"C1": ("G50", "MIX", "GB"), "C2": ("M", "MIX", "GB")}
REF = {"R4": ("G", "MKT", "CASH")}
H = hold(A0, B0)
ser = {"H": H, **{k: simulate(*v, A0, B0) for k, v in {**CANDS, **REF}.items()}}
if EXECUTION:
    snapshot = {k: st(v) for k, v in ser.items()}
    reference = snapshot["R4"]
    rows = []
    for k in ("R4", "C1", "C2"):
        stat = snapshot[k]
        row = {"key": k, "cagr": round(stat["cagr"] * 100, 2), "mdd": round(stat["mdd"] * 100, 2)}
        if k != "R4":
            row["beatsCurrent"] = obj(stat, reference)["pass"] and guard(stat, reference)
        rows.append(row)
    target = HERE.parents[2] / "src/features/strategy-lab/data/multi-factor-execution-cn.json"
    target.write_text(json.dumps({"window": [A0, B0], "rows": rows}, indent=2) + "\n")
    sys.exit(0)

ser["MIXHOLD"] = simulate("FULL", "MIX", "CASH", A0, B0)
ser["LVHOLD"] = simulate("FULL", "LV", "CASH", A0, B0)
main = {k: st(v) for k, v in ser.items()}

ref_lag = st(simulate(*REF["R4"], A0, B0, lag=1))
ref_c2 = st(simulate(*REF["R4"], A0, B0, mult=2.0))
gates = {}
for k, spec in CANDS.items():
    c = main[k]
    g = {"O1": obj(c, main["H"]), "O2": guard(c, main["H"]), "O3": obj(c, main["R4"])}
    hv = {}
    for nm, (a, b) in (("h1", H1), ("h2", H2)):
        cs, hs = st(ser[k], a, b), st(H, a, b)
        hv[nm] = {"stat": cs, "H": hs, "R4": st(ser["R4"], a, b), "O1": obj(cs, hs), "O2": guard(cs, hs)}
    g["R1"] = {"detail": hv, "pass": all(x["O1"]["pass"] and x["O2"] for x in hv.values())}
    for nm, s, ref in (("R2", st(simulate(*spec, A0, B0, lag=1)), ref_lag), ("R3", st(simulate(*spec, A0, B0, mult=2.0)), ref_c2)):
        g[nm] = {"stat": s, "ref": ref, "O1": obj(s, main["H"]), "O2": guard(s, main["H"]), "O3": obj(s, ref)}
        g[nm]["pass"] = g[nm]["O1"]["pass"] and g[nm]["O2"] and g[nm]["O3"]["pass"]
    s14, h14 = st(ser[k], *W14), st(H, *W14)
    g["R4"] = {"stat": s14, "H": h14, "R4ref": st(ser["R4"], *W14), "O1": obj(s14, h14), "O2": guard(s14, h14)}
    g["R4"]["pass"] = g["R4"]["O1"]["pass"] and g["R4"]["O2"]
    core = g["O1"]["pass"] and g["O2"]
    rest = g["O3"]["pass"] and all(g[x]["pass"] for x in ("R1", "R2", "R3", "R4"))
    g["verdict"] = "历史未证伪（超预算 · 只按探索）" if core and rest else ("不比现行好 / 不稳" if core else "不通过")
    g["avgExposure"] = avg_e(spec[0], A0, B0)
    gates[k] = g

# ---------------------------------------------------------------- 网格
EXPS, EQS, NES = ["M", "G50", "G"], ["MKT", "LV", "MIX"], ["CASH", "BOND", "GB"]
cells = list(itertools.product(EXPS, EQS, NES)) + [("FULL", q, "CASH") for q in EQS]
grid = []
for e, q, n in cells:
    s = simulate(e, q, n, A0, B0)
    a = st(s)
    grid.append({"exp": e, "eq": q, "ne": n if e != "FULL" else "-", **a, "vsH": obj(a, main["H"]),
                 "guard": guard(a, main["H"]), "vsR4": obj(a, main["R4"]), "w14": st(s, *W14), "w20": st(s, *W20),
                 "avgExp": avg_e(e, A0, B0)})
G_ = {(g["exp"], g["eq"], g["ne"]): g for g in grid}
marg = {}
for dim, opts in (("exp", EXPS), ("eq", EQS), ("ne", NES)):
    oth = [x for x in (("exp", EXPS), ("eq", EQS), ("ne", NES)) if x[0] != dim]
    acc = {o: [] for o in opts}
    for o1, o2 in itertools.product(oth[0][1], oth[1][1]):
        for o in opts:
            key = {dim: o, oth[0][0]: o1, oth[1][0]: o2}
            gg = G_[(key["exp"], key["eq"], key["ne"])]
            acc[o].append((gg["cagr"], gg["mdd"]))
    marg[dim] = {o: {"cagr": sum(x[0] for x in v) / len(v), "mdd": sum(x[1] for x in v) / len(v)} for o, v in acc.items()}

# ---------------------------------------------------------------- 危机 / 牛段 / 子窗口
SEGS = [("2008", "2007-10-17", "2008-11-04"), ("2015 股灾", "2015-06-15", "2016-01-28"), ("2018", "2018-01-02", "2018-12-28"),
        ("2021–24 慢熊", "2021-02-18", "2024-02-05"), ("牛 2006–07", "2006-02-06", "2007-10-16"),
        ("牛 2014–15", "2014-07-01", "2015-06-12"), ("牛 2024-09 起", "2024-09-24", B0)]
segs = [{"name": nm, "from": a, "to": b, **{k: cum(ser[k], a, b) for k in ser}} for nm, a, b in SEGS]
sub = {w: {k: st(ser[k], *rng) for k in ser} for w, rng in (("2014起", W14), ("2020起", W20))}

# ---------------------------------------------------------------- 可转债段
CBA = "2018-01-03"
cbw = {"H": st(hold(CBA, B0)), "CB": st(simulate("FULL", "CBONLY", "CASH", CBA, B0, fees=False))}
for k, (e, q, n) in {**CANDS, **REF}.items():
    cbw[k] = st(simulate(e, q, n, CBA, B0))
    if k in CANDS:
        cbw[k + "+CB"] = st(simulate(e, "MIX3", n, CBA, B0))
cbw["MIX3HOLD"] = st(simulate("FULL", "MIX3", "CASH", CBA, B0))
cbw["MIXHOLD"] = st(simulate("FULL", "MIX", "CASH", CBA, B0))

# 相关（日收益，主窗口）
import numpy as np  # noqa: E402

idx = range(POS[A0], POS[B0] + 1)
names = ["H", "LV", "BOND", "GOLD"]
mat = np.array([[RT[k][i] for i in idx] for k in names])
corr = np.corrcoef(mat).round(3).tolist()
rel = np.corrcoef(np.array([[RT["LV"][i] - RT["H"][i] for i in idx], [RT["GOLD"][i] for i in idx]]))[0, 1]

out = {"spec_sha256": SPEC_SHA, "window": [A0, B0], "reconcile": recon, "main": main, "gates": gates, "grid": grid,
       "marginal": marg, "segments": segs, "subwindows": sub, "cbondWindow": {"from": CBA, "to": B0, "stats": cbw},
       "corr": {"names": names, "daily": corr}, "timingSwitches": sum(1 for i in idx if G_POS[i] != G_POS[i - 1])}
(HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))

pf = lambda x: f"{x * 100:6.2f}%"  # noqa: E731
print("复现", json.dumps({k: ({kk: round(vv, 5) for kk, vv in v.items()} if isinstance(v, dict) and all(isinstance(x, float) for x in v.values()) else v) for k, v in recon.items()}, ensure_ascii=False, default=str)[:900])
for k, s in main.items():
    print(f"{k:8s} 年化 {pf(s['cagr'])} 回撤 {pf(s['mdd'])} 夏普 {s['sharpe']:.3f}")
for k, g in gates.items():
    print(k, g["verdict"], "O1", {x: round(y, 2) if isinstance(y, float) else y for x, y in g["O1"].items()}, "O2", g["O2"],
          "O3", {x: round(y, 2) if isinstance(y, float) else y for x, y in g["O3"].items()},
          "R1", g["R1"]["pass"], "R2", g["R2"]["pass"], "R3", g["R3"]["pass"], "R4", g["R4"]["pass"], "avgE", round(g["avgExposure"], 3))
