#!/usr/bin/env python3
"""L-077 共用模块库：统一月末口径的模块收益序列 + 组合引擎 + 统计。

序列构造逐字沿用 L-061（docs/research/portfolio-modules-2026-11-29/diagnose.py，DIAG.md 第 3 节），
并用 L-061 results.json 的 module_stats 逐项核对（容差 1e-9）。L-061 的脚本在导入时就会重算并写文件，
所以这里复制其构造函数而不是 import。新增（L-061 没有）的只有：
- S1 的可调版本（成本、执行滞后、标签置换），默认参数须与 L-037 入库序列逐位一致；
- MF / TILT 的费率参数（成本翻倍检验用）；
- 白银月收益（L-060 口径：世界银行月均价环比 − 0.5%/年）与 L-060 联合信号 J 的月份；
- 标普月均价（macro-significance inputs，L-027 G9 同源），供趋势封顶探索；
- 债券十个月均线信号（L-030 C1 写法搬到美国 5 年期合成债）。

只在内存里构造序列，不把任何月度序列写盘（AQR 条款）。

第二轮接口（给 L-071～L-076 的新信号 / 新收益序列）见 INTEGRATION.md 末节：
    D = load()
    D.sleeves["NEW"] = {"YYYY-MM": 月收益小数, ...}     # 新的可持有收益序列（收益月 t）
    D.signals["NEW_SIG"] = {"YYYY-MM": 数值或档位, ...}  # 信号月 m 的读数，组合里按 t−1（或 t−2）使用
    r = run_portfolio(months, lambda t: {"MKT": w, "NEW": x, "CASH": 1 - w - x}, D.sleeves)
"""
from __future__ import annotations

import csv
import datetime as dt
import hashlib
import json
import math
import sys
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np

sys.dont_write_bytecode = True

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = ROOT / "docs/research"

P = {
    "ff": R / "trend-1871-2026-11-26/inputs/ff-factors.json",
    "tiers": R / "robustness-2026-11-25/inputs.json",
    "sec": R / "sector-rotation-2026-11-26/results.json",
    "kf12": R / "sector-rotation-2026-11-26/inputs/processed/kf12_vw.csv",
    "industry": R / "defensive-tilt-2026-11-26/inputs/industry.json",
    "sty": R / "style-rotation-2026-11-28/confirm/legs_dxus_full.csv",
    "aqr": ROOT / "data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx",
    "bond": ROOT / "research-py/data/processed/bond5_daily.csv",
    "gold": ROOT / "research-py/data/processed/gold_daily.csv",
    "gsr": R / "gsr-vix-bottom-2026-11-29/inputs.json",
    "gsr_res": R / "gsr-vix-bottom-2026-11-29/results.json",
    "spxavg": R / "macro-significance-2026-11-25/inputs.json",
    "l061": R / "portfolio-modules-2026-11-29/results.json",
}
SHA = {
    "ff": "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8",
    "tiers": "701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41",
    "sec": "c4b208e26308fe45ea47fb17c293a9805c66db4dde295db8e7be31b38293253d",
    "industry": "074a415e19d01ecdc4f0cbfb6dcbbff4d3bc87bcaab0e51b7eb201d231b60d64",
    "sty": "74bccea9fd9964e53a21d0c7a9640d8c291253d140c866d1945b73d9eec91a6a",
    "aqr": "33470930e2269c0d97be4732ec2d9c27ddbc69ac8133b059a263e27400263eeb",
    "bond": "a6940b972d142b5f7ab6525c6960bc31557d1fdc5e677187623346e69c826395",
    "gold": "e74e29f6e98c3dddc81601c151a62ce4cdea805771365a96be348376b5bdecee",
}
END, MF_END = "2026-09", "2026-05"
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
TIER_RANK = {"defense": 0, "lean-defense": 1, "neutral": 2, "lean-offense": 3, "offense": 4}
SECTORS = ["BusEq", "Chems", "Durbl", "Enrgy", "Hlth", "Manuf", "Money", "NoDur", "Shops", "Telcm", "Utils"]


def stop(msg):
    raise SystemExit(f"停止：{msg}")


def sha256(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def add_month(d, k):
    y, m = map(int, d.split("-"))
    n = y * 12 + (m - 1) + k
    return f"{n // 12:04d}-{n % 12 + 1:02d}"


def months(a, b):
    out, d = [], a
    while d <= b:
        out.append(d)
        d = add_month(d, 1)
    return out


# ---------------------------------------------------------------- 统计
def cagr(rs):
    w = 1.0
    for r in rs:
        w *= 1 + r
    return w ** (12 / len(rs)) - 1


def mdd(rs):
    w, pk, dd = 1.0, 1.0, 0.0
    for r in rs:
        w *= 1 + r
        pk = max(pk, w)
        dd = min(dd, w / pk - 1)
    return dd


def cum(rs):
    w = 1.0
    for r in rs:
        w *= 1 + r
    return w - 1


def stats(series, ms, rf):
    rs = [series[t] for t in ms]
    ex = np.array([series[t] - rf[t] for t in ms])
    return {"n": len(ms), "cagr": cagr(rs), "mdd": mdd(rs), "vol": float(np.std(rs, ddof=1) * math.sqrt(12)),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * math.sqrt(12))}


# ---------------------------------------------------------------- 组合引擎
def run_portfolio(ms, target_fn, sleeves, cost=0.0005):
    """每月初调回目标权重（target_fn(t) → {套: 权重}，权重和须为 1，现金写成 'CASH'）。

    成本 = cost × Σ|目标 − 上月漂移后权重|（首月记 0，与 L-061 TILT 同）。返回 {月: 净收益}。
    """
    out, drift = {}, None
    for t in ms:
        w = {k: v for k, v in target_fn(t).items() if v != 0}
        s = sum(w.values())
        if abs(s - 1) > 1e-9:
            stop(f"{t} 权重和 {s}")
        rets = {k: sleeves[k][t] for k in w}
        gross = sum(w[k] * rets[k] for k in w)
        to = 0.0
        if drift is not None:
            keys = set(w) | set(drift)
            to = sum(abs(w.get(k, 0.0) - drift.get(k, 0.0)) for k in keys)
        out[t] = gross - cost * to
        V = 1 + gross
        drift = {k: w[k] * (1 + rets[k]) / V for k in w}
    return out


# ---------------------------------------------------------------- 数据容器
@dataclass
class Data:
    MKT: dict
    RF: dict
    TIER: dict  # 信号月 → 档位（收益月 t 用 TIER[t−1]）
    sleeves: dict = field(default_factory=dict)
    signals: dict = field(default_factory=dict)
    extra: dict = field(default_factory=dict)

    def w(self, t, lag=1):
        """收益月 t 的 v2.2 股票比例（默认 t−1 信号；lag=2 为晚一个月执行）。"""
        return SHARE[self.TIER[add_month(t, -lag)]]

    def tier(self, t, lag=1):
        return self.TIER[add_month(t, -lag)]


# ---------------------------------------------------------------- 构造函数（L-061 第 3 节，逐字沿用）
def _tilt(industry_path, cost=0.001, fee=0.0015 / 12):
    ind = json.loads(Path(industry_path).read_text())
    ms_all = [d for d, _ in ind["returns"]]
    Rr = {d: [None if v is None else v / 100 for v in r] for d, r in ind["returns"]}
    F, S0 = dict(ind["firms"]), dict(ind["size"])
    M = {}
    for t in ms_all:
        p = add_month(t, -1)
        r, f, z = Rr[t], F.get(p), S0.get(p)
        if not f or not z:
            continue
        w = s = 0.0
        for i, v in enumerate(r):
            cap = f[i] * z[i] if (f[i] > 0 and z[i] > 0) else 0
            if v is not None and cap > 0:
                w += cap
                s += cap * v
        if w > 0:
            M[t] = s / w

    def sd(xs):
        m = sum(xs) / len(xs)
        return math.sqrt(sum((x - m) ** 2 for x in xs) / (len(xs) - 1))

    def members(t):
        hist = [Rr.get(add_month(t, -1 - k)) for k in range(36)]
        if any(h is None for h in hist):
            return None
        n = len(ind["industries"])
        cand = [i for i in range(n) if all(h[i] is not None for h in hist)]
        vol = {i: sd([h[i] for h in hist]) for i in cand}
        cand.sort(key=lambda i: (vol[i], i))
        return [i for i in cand[:10] if Rr[t][i] is not None]

    tilt = 0.3
    out, drift = {}, None
    for t in months("1934-01", END):
        m, r, mem = M.get(t), Rr[t], members(t)
        if m is None or not mem:
            stop(f"TILT 缺 {t}")
        target = {i: tilt / len(mem) for i in mem}
        turnover = 0.0
        if drift:
            turnover += abs((1 - tilt) - drift["m"])
            keys = list(target) + [k for k in drift["d"] if k not in target]
            for i in keys:
                turnover += abs(target.get(i, 0) - drift["d"].get(i, 0))
        gross = (1 - tilt) * m
        for i, w in target.items():
            gross += w * r[i]
        out[t] = (1 + gross - tilt * fee) * (1 - cost * turnover) - 1
        V = 1 + gross
        drift = {"m": (1 - tilt) * (1 + m) / V, "d": {i: w * (1 + r[i]) / V for i, w in target.items()}}
    return out, {t: M[t] for t in months("1934-01", END)}


LEGS = ["V+", "V-", "M+", "M-", "P+", "P-", "I+", "I-", "S+", "S-"]
PAIRS = [("V+", "V-"), ("M+", "M-"), ("P+", "P-"), ("I+", "I-"), ("S+", "S-")]


def _sty(path):
    LEG = {}
    with open(path, newline="") as f:
        for rec in csv.DictReader(f):
            LEG[rec["month"]] = {k: (float(v) if v != "" else None) for k, v in rec.items() if k != "month"}
    LEG_MS = list(LEG)

    def weights(h):
        j = LEG_MS.index(h)
        win = [LEG[m] for m in LEG_MS[j - 12:j]]
        if len(win) != 12 or any(w[c] is None for w in win for c in LEGS):
            stop(f"STY 窗口不全 {h}")
        w = np.zeros(len(LEGS))
        for a, b in PAIRS:
            d = round(float(np.sum(np.array([x[a] for x in win]) - np.array([x[b] for x in win]))), 10)
            ia, ib = LEGS.index(a), LEGS.index(b)
            if d > 0:
                w[ia] += 0.2
            elif d < 0:
                w[ib] += 0.2
            else:
                w[ia] += 0.1
                w[ib] += 0.1
        return w

    out, prev = {}, None
    for h in months("1991-11", END):
        W = weights(h)
        Rv = np.array([LEG[h][c] for c in LEGS])
        t = 1.0 if prev is None else float(np.abs(W - prev).sum())
        g = float(W @ Rv)
        out[h] = (1 + g) * (1 - 0.001 * t) - 1
        grown = W * (1 + Rv)
        prev = grown / grown.sum()
    return out, {m: LEG[m]["MKT"] for m in months("1991-11", END)}


def read_tsmom(path):
    import openpyxl
    wb = openpyxl.load_workbook(path, read_only=True, data_only=True)
    ws = wb.worksheets[0]
    col, out = None, {}
    for row in ws.iter_rows(values_only=True):
        if col is None:
            if row and len(row) > 5 and row[1] == "TSMOM":
                col = 1
            continue
        if not row or not isinstance(row[0], dt.datetime):
            continue
        v = row[col]
        if v is None or not isinstance(v, (int, float)):
            stop(f"TSMOM {row[0]} 空值")
        out[row[0].strftime("%Y-%m")] = float(v)
    if sorted(out) != months("1985-01", MF_END):
        stop("TSMOM 月份不符")
    return out


def build_mf(ts, RF, fee=0.015):
    keys = sorted(ts)

    def sd(xs):
        n = len(xs)
        mu = sum(xs) / n
        return math.sqrt(sum((x - mu) ** 2 for x in xs) / (n - 1))

    out = {}
    for t in months("1987-01", MF_END):
        hist = [ts[m] for m in keys if m < t]
        k = min(3.0, 0.10 / (sd(hist[-60:]) * math.sqrt(12)))
        out[t] = RF[t] + k * ts[t] - fee / 12
    return out


def _bond(path):
    prod = {}
    with open(path, newline="") as f:
        for rec in csv.DictReader(f):
            if rec["ret"] == "":
                continue
            m = rec["date"][:7]
            prod[m] = prod.get(m, 1.0) * (1 + float(rec["ret"]))
    return {m: prod[m] - 1 for m in months("1962-02", END)}


def _gold(path):
    last = {}
    with open(path, newline="") as f:
        for rec in csv.DictReader(f):
            last[rec["date"][:7]] = float(rec["price"])
    ms = sorted(last)
    allr = {b: last[b] / last[a] - 1 for a, b in zip(ms, ms[1:])}
    return {m: allr[m] for m in months("1975-02", END)}


# ---------------------------------------------------------------- S1（L-037 规则，可调）
def kf12_matrix(path):
    rows = {}
    with open(path, newline="") as f:
        for rec in csv.DictReader(f):
            rows[rec["month"]] = [float(rec[s]) / 100 for s in SECTORS]
    ms = [m for m in months("1926-07", END)]
    if any(m not in rows for m in ms):
        stop("kf12 月份不全")
    return ms, np.array([rows[m] for m in ms])


def s1_selection(kms, K):
    """L-037 select(momentum(kf, '12-1'))：行 t 的动量 = idx[t−1]/idx[t−12] − 1，前 3（同值按代码序）。返回 {月: 选中下标集合或 None}。"""
    idx = np.vstack([np.ones(K.shape[1]), np.cumprod(1 + K, axis=0)])  # idx[j] = 第 j 个月末（j=0 为 1926-06）
    sel = {}
    for j, m in enumerate(kms):
        pos = j + 1  # idx 位置
        if pos - 12 < 0:
            sel[m] = None
            continue
        mom = idx[pos - 1] / idx[pos - 12] - 1
        order = sorted(range(len(SECTORS)), key=lambda i: (-mom[i], SECTORS[i]))
        sel[m] = order[:3]
    return sel


def build_s1(kms, K, sel, hold, cost=0.001, fee=0.001, lag=1, perm=None):
    """持有月 t 用 sel[t−lag]；perm（长度 11 的置换）把选中的板块下标映射成别的板块（标签安慰剂）。"""
    pos = {m: j for j, m in enumerate(kms)}
    W = np.zeros((len(hold), len(SECTORS)))
    for i, t in enumerate(hold):
        s = sel[add_month(t, -lag)]
        if s is None:
            stop(f"S1 选择缺 {t}")
        for k in s:
            W[i, perm[k] if perm is not None else k] = 1 / 3
    Rm = K[[pos[t] for t in hold]]
    gross = (W * Rm).sum(axis=1)
    drift = W[:-1] * (1 + Rm[:-1])
    drift = drift / drift.sum(axis=1, keepdims=True)
    tc = np.concatenate([[0.0], cost * np.abs(W[1:] - drift).sum(axis=1)])
    net = gross - tc - fee / 12
    return dict(zip(hold, net.tolist()))


# ---------------------------------------------------------------- 载入
def load(check=True):
    for k, h in SHA.items():
        got = sha256(P[k])
        if got != h:
            stop(f"{P[k]} SHA {got} ≠ {h}")
    ff = json.loads(P["ff"].read_text())
    MKT = {m: (x + rf) / 100 for m, x, rf in ff["rows"]}
    RF = {m: rf / 100 for m, x, rf in ff["rows"]}
    TIER = {r["d"]: r["pageFinal"] for r in json.loads(P["tiers"].read_text())["realtime"]}
    D = Data(MKT=MKT, RF=RF, TIER=TIER)

    _sec = json.loads(P["sec"].read_text())["series"]
    SEC = dict(zip(_sec["months"], _sec["S1"]))
    kms, K = kf12_matrix(P["kf12"])
    sel = s1_selection(kms, K)
    hold = months("1927-07", END)
    SEC2 = build_s1(kms, K, sel, hold)
    diff = max(abs(SEC[t] - SEC2[t]) for t in hold)
    if diff > 1e-9:
        stop(f"S1 重算与 L-037 入库序列不符：{diff}")
    D.extra["s1_rebuild_maxdiff"] = diff
    D.extra["kf12"] = (kms, K, sel, hold)

    TILT, TILT_M = _tilt(P["industry"])
    STY, STY_M = _sty(P["sty"])
    TS = read_tsmom(P["aqr"])
    D.extra["tsmom"] = TS
    MF = build_mf(TS, RF)
    BOND = _bond(P["bond"])
    GOLD = _gold(P["gold"])

    g = json.loads(P["gsr"].read_text())
    wb = {m: (gold, silver) for m, gold, silver in g["monthly"]["wb"]}
    wbm = sorted(wb)
    SILVER = {b: wb[b][1] / wb[a][1] - 1 - 0.005 / 12 for a, b in zip(wbm, wbm[1:])}
    J = json.loads(P["gsr_res"].read_text())["signals"]["J"]
    SPXAVG = dict(json.loads(P["spxavg"].read_text())["price"])

    D.sleeves = {"MKT": MKT, "CASH": RF, "SEC": SEC, "TILT": TILT, "TILT_M": TILT_M, "STY": STY, "STY_M": STY_M,
                 "MF": MF, "BOND": BOND, "GOLD": GOLD, "SILVER": SILVER}
    D.signals = {"J": set(J), "SPXAVG": SPXAVG}

    # 债券十个月均线信号（信号月 m：债券总收益指数 ≥ 含当月 10 个月均值）
    bidx, v = {}, 1.0
    for m in months("1962-02", END):
        v *= 1 + BOND[m]
        bidx[m] = v
    bm = list(bidx)
    D.signals["BOND_UP"] = {bm[i]: bidx[bm[i]] >= sum(bidx[x] for x in bm[i - 9:i + 1]) / 10 for i in range(9, len(bm))}
    # 标普月均价十个月均线（信号月 m：月均价 < 含当月 10 个月均值 → 破位）
    sm = sorted(SPXAVG)
    D.signals["SPX_BREAK"] = {sm[i]: SPXAVG[sm[i]] < sum(SPXAVG[x] for x in sm[i - 9:i + 1]) / 10 for i in range(9, len(sm))}

    if check:
        D.extra["reconcile"] = reconcile(D)
    return D


def build_v22(D, ms, lag=1):
    return {t: D.w(t, lag) * D.MKT[t] + (1 - D.w(t, lag)) * D.RF[t] for t in ms}


def reconcile(D):
    """与 L-061 module_stats 逐项核对（全覆盖年化 / 回撤与共同窗口年化 / 回撤）。"""
    ref = json.loads(P["l061"].read_text())["module_stats"]
    series = {"MKT": D.MKT, "V22": build_v22(D, months("1973-02", END)), "SEC": D.sleeves["SEC"],
              "TILT": D.sleeves["TILT"], "STY": D.sleeves["STY"], "MF": D.sleeves["MF"], "BOND": D.sleeves["BOND"],
              "GOLD": D.sleeves["GOLD"]}
    out, worst = {}, 0.0
    for k, s in series.items():
        a, b = ref[k]["coverage"]
        ms = months(a, b)
        ca, cb = ref[k]["common_window"]
        cms = months(ca, cb)
        mine = [cagr([s[t] for t in ms]), mdd([s[t] for t in ms]), cagr([s[t] for t in cms]), mdd([s[t] for t in cms])]
        tgt = [ref[k]["cagr"], ref[k]["mdd"], ref[k]["common_cagr"], ref[k]["common_mdd"]]
        d = max(abs(x - y) for x, y in zip(mine, tgt))
        worst = max(worst, d)
        out[k] = {"mine": mine, "l061": tgt, "maxDiff": d}
    if worst > 1e-9:
        stop(f"与 L-061 module_stats 不一致：{worst}")
    return {"tolerance": 1e-9, "maxDiff": worst, "modules": out}


if __name__ == "__main__":
    D = load()
    print(json.dumps({"s1_rebuild_maxdiff": D.extra["s1_rebuild_maxdiff"], "reconcile_maxDiff": D.extra["reconcile"]["maxDiff"]}))
