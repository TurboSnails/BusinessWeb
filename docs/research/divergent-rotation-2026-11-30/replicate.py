"""L-073 第二实现：只依据 SPEC.md 与其列出的输入复算确认项（不读 run.py / results.json）。

运行：cd research-py && uv run python ../docs/research/divergent-rotation-2026-11-30/replicate.py
输出：docs/research/divergent-rotation-2026-11-30/replicate.json

实现方式：月份编成整数下标，numpy + 纯 Python 循环；不用 pandas。
"""

from __future__ import annotations

import csv
import hashlib
import json
import math
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]

KF_CSV = ROOT / "docs/research/sector-rotation-2026-11-26/inputs/processed/kf12_vw.csv"
ETF_CSV = ROOT / "docs/research/sector-rotation-2026-11-26/inputs/processed/etf_month_end_adjclose.csv"
FF_JSON = ROOT / "docs/research/trend-1871-2026-11-26/inputs/ff-factors.json"
TIERS_JSON = ROOT / "docs/research/tier-switch-tilt-2026-11-28/inputs/tiers.json"
EXPECTED_SHA = {
    KF_CSV: "4f27d815bb156593389e18ac8e18fb8eee964fa9a59d7ff4c2cbd71eb2231e46",
    ETF_CSV: "5dd292cad9a6273998a8fdfa5a11e55d3ac5f147ee3cde4a9a2379538c498cfb",
    FF_JSON: "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8",
    TIERS_JSON: "bd45aa482151dc85e9587a686dae2b71ca5438af1f592120d9c261110c423c5e",
}

KF_SECTORS = sorted(["BusEq", "Chems", "Durbl", "Enrgy", "Hlth", "Manuf", "Money", "NoDur", "Shops", "Telcm", "Utils"])
ETF_SECTORS = sorted(["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"])
LOCKBOX_START = "2023-11"


# ---------------------------------------------------------------- 月份下标
def ym_to_int(s: str) -> int:
    y, m = s.split("-")
    return int(y) * 12 + (int(m) - 1)


def int_to_ym(k: int) -> str:
    return f"{k // 12:04d}-{k % 12 + 1:02d}"


def sha256(p: Path) -> str:
    h = hashlib.sha256()
    h.update(p.read_bytes())
    return h.hexdigest()


# ---------------------------------------------------------------- 指标
def cagr(r: np.ndarray) -> float:
    n = len(r)
    g = 1.0
    for x in r:
        g *= 1.0 + float(x)
    return g ** (12.0 / n) - 1.0


def max_dd(r: np.ndarray) -> float:
    v = 1.0
    peak = 1.0
    worst = 0.0
    for x in r:
        v *= 1.0 + float(x)
        if v > peak:
            peak = v
        d = v / peak - 1.0
        if d < worst:
            worst = d
    return worst


def sharpe(r: np.ndarray, rf: np.ndarray) -> float:
    ex = [float(a) - float(b) for a, b in zip(r, rf)]
    n = len(ex)
    mu = sum(ex) / n
    var = sum((e - mu) ** 2 for e in ex) / (n - 1)
    return mu / math.sqrt(var) * math.sqrt(12.0)


def vol(r: np.ndarray) -> float:
    xs = [float(x) for x in r]
    n = len(xs)
    mu = sum(xs) / n
    return math.sqrt(sum((x - mu) ** 2 for x in xs) / (n - 1)) * math.sqrt(12.0)


def stats(r, rf, with_vol=False):
    out = {"cagr": cagr(r), "maxDd": max_dd(r), "sharpe": sharpe(r, rf)}
    if with_vol:
        out["vol"] = vol(r)
    return out


# ---------------------------------------------------------------- 回测引擎
def simulate(W: np.ndarray, R: np.ndarray, fee: np.ndarray, c: float, cost_mask: np.ndarray) -> np.ndarray:
    """W、R：H×A（目标权重、资产当月收益）。首月不计交易成本，照扣持有费。"""
    H = W.shape[0]
    net = np.empty(H)
    drift_prev = None
    for h in range(H):
        w = W[h]
        r = R[h]
        gross = float(np.dot(w, r))
        if drift_prev is None:
            tc = 0.0
        else:
            tc = c * float(np.sum(np.abs(w - drift_prev) * cost_mask))
        hold = float(np.dot(w, fee)) / 12.0
        net[h] = gross - tc - hold
        grown = w * (1.0 + r)
        drift_prev = grown / grown.sum()
    return net


def top3(mom: dict) -> list:
    codes = sorted(mom.keys())  # ASCII 序
    codes = sorted(codes, key=lambda k: -mom[k])  # 稳定降序
    return codes[:3]


# ---------------------------------------------------------------- 读数据
def load_kf():
    with open(KF_CSV, newline="") as f:
        rows = list(csv.DictReader(f))
    kept = [row for row in rows if row["month"] < LOCKBOX_START]
    assert all(row["month"] < LOCKBOX_START for row in kept)
    assert kept[-1]["month"] == "2023-10"
    months = [ym_to_int(row["month"]) for row in kept]
    assert months[0] == ym_to_int("1926-07")
    for a, b in zip(months, months[1:]):
        assert b == a + 1
    sec = np.array([[float(row[s]) / 100.0 for s in KF_SECTORS] for row in kept])

    ff = json.loads(FF_JSON.read_text())
    assert ff["columns"] == ["month", "Mkt-RF", "RF"]
    ffrows = [r for r in ff["rows"] if r[0] < LOCKBOX_START]
    assert all(r[0] < LOCKBOX_START for r in ffrows)
    ffmap = {ym_to_int(r[0]): (float(r[1]), float(r[2])) for r in ffrows}
    mkt = np.array([(ffmap[m][0] + ffmap[m][1]) / 100.0 for m in months])
    rf = np.array([ffmap[m][1] / 100.0 for m in months])
    assert max(ffmap) == ym_to_int("2023-10")
    return months, sec, mkt, rf


def load_etf():
    with open(ETF_CSV, newline="") as f:
        rows = list(csv.DictReader(f))
    months = [ym_to_int(r["month"]) for r in rows]
    for a, b in zip(months, months[1:]):
        assert b == a + 1
    cols = ETF_SECTORS + ["SPY"]
    P = np.full((len(rows), len(cols)), np.nan)
    for i, r in enumerate(rows):
        for j, c in enumerate(cols):
            if r[c] != "":
                P[i, j] = float(r[c])
    tiers = json.loads(TIERS_JSON.read_text())
    cash = {ym_to_int(m): float(v) for m, v in tiers["cash"]}
    return months, cols, P, cash


# ---------------------------------------------------------------- KF 主窗口
def kf_signals(sec, mkt):
    """返回函数：给月末下标 t，得 S1 前 3（板块下标）、C1 轮动?、C2 轮动?"""
    n_all = len(mkt)
    M = np.empty(n_all)
    g = 1.0
    for k in range(n_all):
        g *= 1.0 + mkt[k]
        M[k] = g

    def s1(t):
        # t−11 … t−1 累计收益（基点 1926-06 月末 = 1）
        mom = {}
        for j, code in enumerate(KF_SECTORS):
            p = 1.0
            for s in range(t - 11, t):
                assert s >= 0
                p *= 1.0 + sec[s, j]
            mom[code] = p - 1.0
        return [KF_SECTORS.index(c) for c in top3(mom)]

    def c1_rot(t):
        lo = max(0, t - 23)
        assert t - lo + 1 >= 12
        p = 1.0
        for s in range(lo, t + 1):
            p *= 1.0 + mkt[s]
        return not (p - 1.0 < 0.0)

    def c2_rot(t):
        assert t >= 9
        avg = sum(M[s] for s in range(t - 9, t + 1)) / 10.0
        return M[t] < avg

    return s1, c1_rot, c2_rot


def build_weights(h_idx, lag, n_assets, s1, rot_fn, mkt_col):
    W = np.zeros((len(h_idx), n_assets))
    states = []
    for i, h in enumerate(h_idx):
        t = h - lag
        if rot_fn is None:
            rot = True
        else:
            rot = rot_fn(t)
        states.append(1 if rot else 0)
        if rot:
            for j in s1(t):
                W[i, j] = 1.0 / 3.0
        else:
            W[i, mkt_col] = 1.0
    return W, np.array(states, dtype=int)


def placebo(states, W_rot, W_mkt, R, fee, c, cost_mask, rf, ks):
    """状态序列循环平移；每月目标权重只取决于当月状态，漂移只取决于上月状态与上月收益，
    因此可预计算 4 种 (上月状态, 本月状态) 组合的换手。"""
    H = len(states)
    gross = np.stack([np.einsum("ha,ha->h", W_mkt, R), np.einsum("ha,ha->h", W_rot, R)])  # [state, h]
    hold = np.stack([W_mkt @ fee, W_rot @ fee]) / 12.0
    Ws = [W_mkt, W_rot]
    drift = []
    for W in Ws:
        g = W * (1.0 + R)
        drift.append(g / g.sum(axis=1, keepdims=True))
    TO = np.zeros((2, 2, H))  # [prev, cur, h]
    for a in range(2):
        for b in range(2):
            TO[a, b, 1:] = np.sum(np.abs(Ws[b][1:] - drift[a][:-1]) * cost_mask, axis=1)
    hh = np.arange(H)
    sh, cg = [], []
    for k in ks:
        st = np.roll(states, k)
        net = gross[st, hh] - hold[st, hh]
        net[1:] -= c * TO[st[:-1], st[1:], hh[1:]]
        ex = net - rf
        sh.append(ex.mean() / ex.std(ddof=1) * math.sqrt(12.0))
        cg.append(np.prod(1.0 + net) ** (12.0 / H) - 1.0)
    return np.array(sh), np.array(cg)


def main():
    ambiguities = []
    inputs = {}
    for p, exp in EXPECTED_SHA.items():
        got = sha256(p)
        assert got == exp, (p, got)
        inputs[str(p.relative_to(ROOT))] = got

    # ================= KF =================
    months, sec, mkt, rf = load_kf()
    base = months[0]
    idx = lambda ym: ym_to_int(ym) - base  # noqa: E731
    n_sec = len(KF_SECTORS)
    MKT_COL = n_sec
    A = n_sec + 1
    R_all = np.column_stack([sec, mkt])
    fee = np.array([0.0010] * n_sec + [0.0003])
    cost_mask = np.ones(A)  # 没有 CASH
    c = 0.0010

    s1, c1_rot, c2_rot = kf_signals(sec, mkt)
    h_main = list(range(idx("1927-07"), idx("2023-10") + 1))
    assert len(h_main) == 1156
    R = R_all[h_main]
    RF = rf[h_main]

    W_s1, _ = build_weights(h_main, 1, A, s1, None, MKT_COL)
    W_c1, st_c1 = build_weights(h_main, 1, A, s1, c1_rot, MKT_COL)
    W_c2, st_c2 = build_weights(h_main, 1, A, s1, c2_rot, MKT_COL)
    W_ew = np.zeros((len(h_main), A))
    W_ew[:, :n_sec] = 1.0 / n_sec
    W_mkt = np.zeros((len(h_main), A))
    W_mkt[:, MKT_COL] = 1.0

    nets = {
        "S1": simulate(W_s1, R, fee, c, cost_mask),
        "EW": simulate(W_ew, R, fee, c, cost_mask),
        "MKT": simulate(W_mkt, R, fee, c, cost_mask),
        "C1": simulate(W_c1, R, fee, c, cost_mask),
        "C2": simulate(W_c2, R, fee, c, cost_mask),
    }
    main_res = {k: stats(v, RF, with_vol=True) for k, v in nets.items()}
    main_res["C1"]["rotationMonths"] = int(st_c1.sum())
    main_res["C2"]["rotationMonths"] = int(st_c2.sum())

    # 分段（从全样本运行截取）
    hm = [months[h] for h in h_main]
    def seg(a, b):
        i0 = hm.index(ym_to_int(a))
        i1 = hm.index(ym_to_int(b)) + 1
        return i0, i1
    segments = {}
    for a, b in [("1927-07", "1999-12"), ("2000-01", "2023-10"), ("2011-01", "2023-10"),
                 ("1927-07", "1975-08"), ("1975-09", "2023-10")]:
        i0, i1 = seg(a, b)
        segments[f"{a}..{b}"] = {k: {**stats(v[i0:i1], RF[i0:i1]), "n": i1 - i0} for k, v in nets.items()}

    # ---------------- 晚一个月
    h_lag = list(range(idx("1927-08"), idx("2023-10") + 1))
    R_l = R_all[h_lag]
    RF_l = rf[h_lag]
    W_s1l, _ = build_weights(h_lag, 2, A, s1, None, MKT_COL)
    W_c1l, _ = build_weights(h_lag, 2, A, s1, c1_rot, MKT_COL)
    W_c2l, _ = build_weights(h_lag, 2, A, s1, c2_rot, MKT_COL)
    lag_nets = {
        "S1_lag": simulate(W_s1l, R_l, fee, c, cost_mask),
        "C1_lag": simulate(W_c1l, R_l, fee, c, cost_mask),
        "C2_lag": simulate(W_c2l, R_l, fee, c, cost_mask),
        "MKT": nets["MKT"][1:],
    }
    lag_res = {k: stats(v, RF_l) for k, v in lag_nets.items()}
    lag_res["n"] = len(h_lag)

    # ---------------- G5
    years = np.array([months[h] // 12 for h in h_main])
    uniq_years = sorted(set(years.tolist()))
    def drop_best_year(a, b):
        d = np.log1p(a) - np.log1p(b)
        by = {y: float(d[years == y].sum()) for y in uniq_years}
        best = max(uniq_years, key=lambda y: by[y])
        keep = years != best
        return best, by[best], keep
    g5 = {}
    for cand in ("C1", "C2"):
        ya, va, keep_a = drop_best_year(nets[cand], nets["MKT"])
        yb, vb, keep_b = drop_best_year(nets[cand], nets["S1"])
        g5[cand] = {
            "a_year": ya, "a_logSum": va,
            "a_cagr_C": cagr(nets[cand][keep_a]), "a_cagr_MKT": cagr(nets["MKT"][keep_a]),
            "b_year": yb, "b_logSum": vb,
            "b_sharpe_C": sharpe(nets[cand][keep_b], RF[keep_b]),
            "b_sharpe_S1": sharpe(nets["S1"][keep_b], RF[keep_b]),
        }
        g5[cand]["pass"] = bool(g5[cand]["a_cagr_C"] > g5[cand]["a_cagr_MKT"]
                                and g5[cand]["b_sharpe_C"] > g5[cand]["b_sharpe_S1"])

    # ---------------- G4 安慰剂
    N = len(h_main)
    ks = list(range(24, N - 24 + 1))
    assert len(ks) == 1109
    W_rot_all, _ = build_weights(h_main, 1, A, s1, None, MKT_COL)
    g4 = {}
    for cand, st in (("C1", st_c1), ("C2", st_c2)):
        sh0, cg0 = placebo(st, W_rot_all, W_mkt, R, fee, c, cost_mask, RF, [0])
        assert abs(sh0[0] - main_res[cand]["sharpe"]) < 1e-10, (sh0[0], main_res[cand]["sharpe"])
        assert abs(cg0[0] - main_res[cand]["cagr"]) < 1e-10
        sh, cg = placebo(st, W_rot_all, W_mkt, R, fee, c, cost_mask, RF, ks)
        p = (int(np.sum(sh >= main_res[cand]["sharpe"] - 1e-12)) + 1) / (len(ks) + 1)
        p_cagr = (int(np.sum(cg >= main_res[cand]["cagr"] - 1e-12)) + 1) / (len(ks) + 1)
        g4[cand] = {"p_raw": p, "p_cagr": p_cagr}
    order = sorted(("C1", "C2"), key=lambda k: g4[k]["p_raw"])
    m = len(order)
    running = 0.0
    for i, k in enumerate(order):
        adj = min(1.0, (m - i) * g4[k]["p_raw"])
        running = max(running, adj)
        g4[k]["p_holm"] = running
        g4[k]["pass"] = bool(running <= 0.10)

    # ================= ETF =================
    em, ecols, P, cash = load_etf()
    ebase = em[0]
    eidx = lambda ym: ym_to_int(ym) - ebase  # noqa: E731
    ne = len(ETF_SECTORS)
    SPY = ne
    EA = ne + 1
    Rets = np.full_like(P, np.nan)
    Rets[1:] = P[1:] / P[:-1] - 1.0
    h_etf = list(range(eidx("2000-01"), eidx("2026-10") + 1))
    assert len(h_etf) == 322
    RE = Rets[h_etf]
    assert not np.isnan(RE).any()
    RFE = np.array([cash[em[h]] for h in h_etf])
    fee_e = np.zeros(EA)
    mask_e = np.ones(EA)
    ce = 0.0005
    spy_start = eidx("1993-02")

    def e_s1(t):
        b = t - 12
        assert b >= eidx("1998-12")
        mom = {}
        for j, code in enumerate(ETF_SECTORS):
            pr = 1.0
            for s in range(t - 11, t):
                pr *= 1.0 + Rets[s, j]
            assert not math.isnan(pr)
            mom[code] = pr - 1.0
        return list(ETF_SECTORS.index(cd) for cd in top3(mom))

    def e_c1(t):
        lo = max(spy_start, t - 23)
        assert t - lo + 1 >= 24
        pr = 1.0
        for s in range(lo, t + 1):
            pr *= 1.0 + Rets[s, SPY]
        return not (pr - 1.0 < 0.0)

    # SPY 总收益指数（1993-01 月末 = 1）
    MS = np.full(len(em), np.nan)
    g = 1.0
    MS[spy_start - 1] = 1.0
    for k in range(spy_start, len(em)):
        g *= 1.0 + Rets[k, SPY]
        MS[k] = g

    def e_c2(t):
        avg = sum(MS[s] for s in range(t - 9, t + 1)) / 10.0
        return MS[t] < avg

    WE_s1, _ = build_weights(h_etf, 1, EA, e_s1, None, SPY)
    WE_c1, ste1 = build_weights(h_etf, 1, EA, e_s1, e_c1, SPY)
    WE_c2, ste2 = build_weights(h_etf, 1, EA, e_s1, e_c2, SPY)
    WE_ew = np.zeros((len(h_etf), EA))
    WE_ew[:, :ne] = 1.0 / ne
    WE_spy = np.zeros((len(h_etf), EA))
    WE_spy[:, SPY] = 1.0
    enets = {
        "S1-ETF": simulate(WE_s1, RE, fee_e, ce, mask_e),
        "EW9": simulate(WE_ew, RE, fee_e, ce, mask_e),
        "SPY": simulate(WE_spy, RE, fee_e, ce, mask_e),
        "C1-ETF": simulate(WE_c1, RE, fee_e, ce, mask_e),
        "C2-ETF": simulate(WE_c2, RE, fee_e, ce, mask_e),
    }
    etf_res = {k: stats(v, RFE) for k, v in enets.items()}
    etf_res["C1-ETF"]["rotationMonths"] = int(ste1.sum())
    etf_res["C2-ETF"]["rotationMonths"] = int(ste2.sum())
    i11 = [em[h] for h in h_etf].index(ym_to_int("2011-01"))
    etf_2011 = {k: {**stats(v[i11:], RFE[i11:]), "n": len(v) - i11} for k, v in enets.items()}

    t_now = eidx("2026-10")
    etf_now = {
        "S1_top3": [ETF_SECTORS[j] for j in e_s1(t_now)],
        "C1_rotation": bool(e_c1(t_now)),
        "C2_rotation": bool(e_c2(t_now)),
    }

    # ================= 门槛 =================
    def shallower(a, b):
        return abs(a) < abs(b)

    gates = {}
    for cand in ("C1", "C2"):
        mr = main_res
        G1 = mr[cand]["cagr"] > mr["MKT"]["cagr"] and shallower(mr[cand]["maxDd"], mr["MKT"]["maxDd"])
        G2 = (mr[cand]["sharpe"] - mr["S1"]["sharpe"] > 0) and (mr[cand]["sharpe"] - mr["EW"]["sharpe"] > 0)
        lr = lag_res
        G3 = (lr[cand + "_lag"]["cagr"] > lr["MKT"]["cagr"]
              and shallower(lr[cand + "_lag"]["maxDd"], lr["MKT"]["maxDd"])
              and lr[cand + "_lag"]["sharpe"] > lr["S1_lag"]["sharpe"])
        G5 = g5[cand]["pass"]
        er = etf_res
        G6 = (er[cand + "-ETF"]["cagr"] > er["SPY"]["cagr"]
              and shallower(er[cand + "-ETF"]["maxDd"], er["SPY"]["maxDd"])
              and etf_2011[cand + "-ETF"]["cagr"] > etf_2011["S1-ETF"]["cagr"])
        G4 = g4[cand]["pass"]
        gates[cand] = {"G1": bool(G1), "G2": bool(G2), "G3": bool(G3), "G4": bool(G4),
                       "G5": bool(G5), "G6": bool(G6)}
        failed = [k for k, v in gates[cand].items() if not v]
        gates[cand]["verdict"] = "证伪：不通过" if failed else "历史未证伪"
        gates[cand]["failed"] = failed

    ambiguities += [
        "MKT 对照按「可持有资产」处理：每月照扣 0.03%/12 持有费，不计交易成本（单资产权重不变，换手自然为 0）。SPEC 只说单独持有时没有交易成本，未明说免持有费。",
        "maxDd 以负数报告（例如 -0.84）；「浅于」= 绝对值更小。",
        "vol = 月净收益（非超额）标准差 ddof=1 × √12。",
        "C1 的 24 个月累计用 KF 毛市场收益 (Mkt−RF+RF)/100，不扣 MKT 持有费；C2 的 M_t 同样用毛收益。",
        "C1/C2 中「大盘」状态持 100% MKT；从轮动切到大盘的换手 = 漂移后板块权重之和 + MKT 权重变化（约 2），都计成本。",
        "S1 动量 = Π_{s=t−11..t−1}(1+r_s) − 1，用板块原始（毛）收益；ETF 用复权价月收益，等价于 P_{t−1}/P_{t−12} − 1。",
        "晚一个月：持有月 h 使用月末 h−2 的状态与入选，持有月 1927-08–2023-10（1,155 个月），首月不计交易成本；MKT 取主运行 1927-08 起的截取。",
        "G5 日历年按持有月的年份分组（1927 年只有 7–12 月也算一年）；(a) 用 C 与 MKT 的净收益，去掉该年后两条序列剩余月份直接连乘，年化指数 12/N_剩余；(b) 夏普用剩余月份的超额收益（同月 RF）。",
        "G5 只按主窗口（1927-07–2023-10、正常执行）判定。",
        "ETF 段 RF 与 CASH 用 tiers.json 的 cash 当月（持有月）值；ETF 无 CASH 持仓，RF 只用于夏普。",
        "ETF C1 的 24 个月累计 = SPY 月收益 t−23..t 连乘；C2 用 SPY 总收益指数（1993-01 月末 = 1，月收益从 1993-02 起）与其 t−9..t 均值，指数缩放不影响比较。",
        "ETF 9 只等权每月再平衡，c=0.05%；SPY 单独持有无交易成本、f=0。",
        "G4 平移方向：持有月状态 s_k[h] = s[(h−k) mod N]（np.roll）；k 集合 24..N−24 关于 N 对称，方向不影响 p。S1 入选与资产收益不动，每个 k 重算漂移与成本；首个持有月仍不计交易成本。",
        "Holm（m=2）：较小 p ×2，较大 p ×1，再取单调累计最大，上限 1。",
    ]

    out = {
        "spec": "docs/research/divergent-rotation-2026-11-30/SPEC.md",
        "implementation": "replicate.py（独立第二实现，numpy + 纯 Python）",
        "inputs": inputs,
        "main": {"window": "1927-07..2023-10", "n": len(h_main), **main_res},
        "mainSegments": segments,
        "lag": {"window": "1927-08..2023-10", **lag_res},
        "G5": g5,
        "G4": g4,
        "etf": {"window": "2000-01..2026-10", "n": len(h_etf), **etf_res},
        "etf2011": {"window": "2011-01..2026-10", **etf_2011},
        "etfNow_2026_10": etf_now,
        "gates": gates,
        "ambiguities": ambiguities,
    }
    (HERE / "replicate.json").write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n")

    # 简要打印
    def f(x):
        return f"{x:.4f}"
    for k, v in main_res.items():
        print("main", k, {kk: (f(vv) if isinstance(vv, float) else vv) for kk, vv in v.items()})
    for k, v in lag_res.items():
        if isinstance(v, dict):
            print("lag", k, {kk: f(vv) for kk, vv in v.items()})
    for k, v in etf_res.items():
        print("etf", k, {kk: (f(vv) if isinstance(vv, float) else vv) for kk, vv in v.items()}, "2011 cagr", f(etf_2011[k]["cagr"]))
    print("G5", json.dumps(g5, ensure_ascii=False))
    print("G4", json.dumps(g4, ensure_ascii=False))
    print("gates", json.dumps(gates, ensure_ascii=False))
    print("now", etf_now)


if __name__ == "__main__":
    main()
