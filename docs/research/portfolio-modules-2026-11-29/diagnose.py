#!/usr/bin/env python3
"""L-061 组合诊断主实现（描述性，0 候选）。严格按冻结规格 DIAG.md（提交 c79df3ea）计算；章节号指 DIAG.md。

用法：research-py/.venv/bin/python -I docs/research/portfolio-modules-2026-11-29/diagnose.py [仓库根目录]
前置：先跑 rerun_frozen.py（核对 A，生成 rerun-frozen.json）。
输出：同目录 results.json 与 ui.json——只含汇总统计，不含任何月度序列或净值（AQR 条款，第 10 节）。
本文件自包含：除 crisis_list.py（按路径加载、只读市场序列）外不依赖仓库里的其他 Python 模块。
"""
import csv
import datetime as dt
import hashlib
import importlib.util
import json
import math
import sys
from pathlib import Path

sys.dont_write_bytecode = True  # 加载 crisis_list.py 时不在仓库里留 __pycache__

import numpy as np
import openpyxl

ROOT = Path(sys.argv[1]).resolve() if len(sys.argv) > 1 else Path(__file__).resolve().parents[3]
HERE = Path(__file__).resolve().parent
R = ROOT / "docs/research"

# ---------------------------------------------------------------- 输入与 SHA（第 3 节）
P = {
    "ff": R / "trend-1871-2026-11-26/inputs/ff-factors.json",
    "tiers": R / "robustness-2026-11-25/inputs.json",
    "tiers_page": R / "return-objective-2026-11-28/inputs.json",
    "sec": R / "sector-rotation-2026-11-26/results.json",
    "industry": R / "defensive-tilt-2026-11-26/inputs/industry.json",
    "sty": R / "style-rotation-2026-11-28/confirm/legs_dxus_full.csv",
    "aqr": ROOT / "data-raw/managed-futures/raw/aqr-Time-Series-Momentum-Factors-Monthly.xlsx",
    "bond": ROOT / "research-py/data/processed/bond5_daily.csv",
    "gold": ROOT / "research-py/data/processed/gold_daily.csv",
}
SHA = {
    "ff": "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8",
    "tiers": "701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41",
    "tiers_page": "1152386f16137b37d65287981d7bd900c365633d21f91727169af0a00e5c4a38",
    "sec": "c4b208e26308fe45ea47fb17c293a9805c66db4dde295db8e7be31b38293253d",
    "industry": "074a415e19d01ecdc4f0cbfb6dcbbff4d3bc87bcaab0e51b7eb201d231b60d64",
    "sty": "74bccea9fd9964e53a21d0c7a9640d8c291253d140c866d1945b73d9eec91a6a",
    "aqr": "33470930e2269c0d97be4732ec2d9c27ddbc69ac8133b059a263e27400263eeb",
    "bond": "a6940b972d142b5f7ab6525c6960bc31557d1fdc5e677187623346e69c826395",
    "gold": "e74e29f6e98c3dddc81601c151a62ce4cdea805771365a96be348376b5bdecee",
}
END, MF_END = "2026-09", "2026-05"
SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
TOL_CAGR, TOL_MDD = 0.0005, 0.0010
SEED, DRAWS, BLOCK = 20261129, 2000, 12
ORDER = ["MKT", "V22", "SEC", "TILT", "STY", "MF", "BOND", "GOLD"]
LABEL = {"MKT": "大盘", "V22": "宏观攻守 v2.2", "SEC": "板块轮动", "TILT": "防守倾斜", "STY": "风格轮动",
         "MF": "管理期货", "BOND": "5 年期国债", "GOLD": "黄金"}
W1, W2 = ("1991-11", "2026-05"), ("1987-01", "2026-05")
LAYERS = {
    "W1": {"股票腿超额": ["SEC", "TILT", "STY"], "卫星": ["MF", "BOND", "GOLD"],
           "合并": ["V22", "SEC", "TILT", "STY", "MF", "BOND", "GOLD"]},
    "W2": {"股票腿超额": ["SEC", "TILT"], "卫星": ["MF", "BOND", "GOLD"],
           "合并": ["V22", "SEC", "TILT", "MF", "BOND", "GOLD"]},
}
FROZEN_CRISES = [  # DIAG 第 5 节（峰月末, 首个收益月, 谷, 月数）
    ("1929-08", "1929-09", "1932-06", 34), ("1946-05", "1946-06", "1947-05", 12), ("1961-12", "1962-01", "1962-06", 6),
    ("1966-01", "1966-02", "1966-09", 8), ("1968-11", "1968-12", "1970-06", 19), ("1972-12", "1973-01", "1974-09", 21),
    ("1980-11", "1980-12", "1982-07", 20), ("1987-08", "1987-09", "1987-11", 3), ("1990-05", "1990-06", "1990-10", 5),
    ("1998-06", "1998-07", "1998-08", 2), ("2000-08", "2000-09", "2002-09", 25), ("2007-10", "2007-11", "2009-02", 16),
    ("2020-01", "2020-02", "2020-03", 2), ("2021-12", "2022-01", "2022-09", 9),
]
RATE_SHOCKS = [("R1", "1994 年联储突然加息", "1994-02", "1994-11"), ("R2", "2013 年缩减恐慌", "2013-05", "2013-08"),
               ("R3", "2022 年加息", "2022-01", "2022-10")]
EXPECTED_FULL = {  # DIAG 第 6 节（上三角，含对角）
    "MKT": [1203, 644, 1191, 1113, 419, 473, 776, 620], "V22": [644, 644, 644, 419, 473, 644, 620],
    "SEC": [1191, 1113, 419, 473, 776, 620], "TILT": [1113, 419, 473, 776, 620], "STY": [419, 415, 419, 419],
    "MF": [473, 473, 473], "BOND": [776, 620], "GOLD": [620]}
EXPECTED_CRISIS = {
    "MKT": [182, 102, 182, 148, 54, 62, 135, 82], "V22": [102, 102, 102, 54, 62, 102, 82],
    "SEC": [182, 148, 54, 62, 135, 82], "TILT": [148, 54, 62, 135, 82], "STY": [54, 54, 54, 54],
    "MF": [62, 62, 62], "BOND": [135, 82], "GOLD": [82]}
# 页面一句话（≤ 90 字），看完结果后写定（文字，不参与计算）
SUMMARY = "按超额看，已通过的几块彼此相关很低（约 6 个独立方向），但涨跌仍主要由股票仓位决定；1987、2020 年急跌里股票腿也跑输，2022 年股债金齐跌，只有管理期货赚钱。"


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


def rel_path(a, b):
    """相对净值的逐月收益：(1+a)/(1+b) − 1。"""
    return [(1 + x) / (1 + y) - 1 for x, y in zip(a, b)]


# ---------------------------------------------------------------- 读输入
def check_shas():
    got = {}
    for k, p in P.items():
        h = sha256(p)
        if h != SHA[k]:
            stop(f"{p} SHA {h} ≠ {SHA[k]}")
        got[str(p.relative_to(ROOT))] = h
    return got


SHAS = check_shas()
ff = json.loads(P["ff"].read_text())
MKT = {m: (x + rf) / 100 for m, x, rf in ff["rows"]}
RF = {m: rf / 100 for m, x, rf in ff["rows"]}


# ---------------------------------------------------------------- 第 3 节：各模块序列
def build_v22(tier_map):
    v22, m13 = {}, {}
    for t in months("1973-02", END):
        w = SHARE[tier_map[add_month(t, -1)]]
        v22[t] = w * MKT[t] + (1 - w) * RF[t]
        w13 = min(1.3, 1.3 * w)
        c = 1 - w13
        m13[t] = w13 * MKT[t] + c * (RF[t] if c >= 0 else RF[t] + 0.015 / 12)
    return v22, m13


TIER = {r["d"]: r["pageFinal"] for r in json.loads(P["tiers"].read_text())["realtime"]}
TIER_PAGE = {d: t for d, t in json.loads(P["tiers_page"].read_text())["monthly"]["timeline"]}
V22, M13 = build_v22(TIER)
V22_PAGE, _ = build_v22(TIER_PAGE)
V22_W = {t: SHARE[TIER[add_month(t, -1)]] for t in months("1973-02", END)}

# SEC：直接读已入库序列
_sec = json.loads(P["sec"].read_text())["series"]
SEC = dict(zip(_sec["months"], _sec["S1"]))
if min(SEC) != "1927-07" or max(SEC) != END or sorted(SEC) != months("1927-07", END):
    stop("SEC 序列月份不符")


# TILT：按 L-026 冻结规则重算 P2
def build_tilt():
    ind = json.loads(P["industry"].read_text())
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

    tilt, cost, fee = 0.3, 0.001, 0.0015 / 12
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


TILT, TILT_M = build_tilt()

# STY：按 L-042 冻结规则重算 R2（除美国发达市场，连续模拟）
LEGS = ["V+", "V-", "M+", "M-", "P+", "P-", "I+", "I-", "S+", "S-"]
PAIRS = [("V+", "V-"), ("M+", "M-"), ("P+", "P-"), ("I+", "I-"), ("S+", "S-")]


def read_legs():
    rows = {}
    with open(P["sty"], newline="") as f:
        for rec in csv.DictReader(f):
            rows[rec["month"]] = {k: (float(v) if v != "" else None) for k, v in rec.items() if k != "month"}
    return rows


LEG = read_legs()
LEG_MS = list(LEG)


def r2_weights(h):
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


def sim_r2(ms, cost=0.001):
    out, prev = {}, None
    for h in ms:
        W = r2_weights(h)
        Rv = np.array([LEG[h][c] for c in LEGS])
        t = 1.0 if prev is None else float(np.abs(W - prev).sum())
        g = float(W @ Rv)
        out[h] = (1 + g) * (1 - cost * t) - 1
        grown = W * (1 + Rv)
        prev = grown / grown.sum()
    return out


STY = sim_r2(months("1991-11", END))
STY_M = {m: LEG[m]["MKT"] for m in months("1991-11", END)}


# MF：AQR TSMOM（只在内存里，不落盘）
def read_tsmom():
    wb = openpyxl.load_workbook(P["aqr"], read_only=True, data_only=True)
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


def build_mf():
    ts = read_tsmom()
    keys = sorted(ts)

    def sd(xs):
        n = len(xs)
        mu = sum(xs) / n
        return math.sqrt(sum((x - mu) ** 2 for x in xs) / (n - 1))

    out = {}
    for t in months("1987-01", MF_END):
        hist = [ts[m] for m in keys if m < t]
        if len(hist) < 24:
            stop("MF 历史不足 24 个月")
        k = min(3.0, 0.10 / (sd(hist[-60:]) * math.sqrt(12)))
        out[t] = RF[t] + k * ts[t] - 0.015 / 12
    return out


MF = build_mf()


# BOND / GOLD
def build_bond():
    prod = {}
    with open(P["bond"], newline="") as f:
        for rec in csv.DictReader(f):
            if rec["ret"] == "":
                continue
            m = rec["date"][:7]
            prod[m] = prod.get(m, 1.0) * (1 + float(rec["ret"]))
    return {m: prod[m] - 1 for m in months("1962-02", END)}, {m: v - 1 for m, v in prod.items()}


def build_gold():
    last = {}
    with open(P["gold"], newline="") as f:
        for rec in csv.DictReader(f):
            last[rec["date"][:7]] = float(rec["price"])
    ms = sorted(last)
    allr = {b: last[b] / last[a] - 1 for a, b in zip(ms, ms[1:])}
    return {m: allr[m] for m in months("1975-02", END)}, allr


BOND, BOND_ALL = build_bond()
GOLD, GOLD_ALL = build_gold()

TOTAL = {"MKT": MKT, "V22": V22, "M13": M13, "SEC": SEC, "TILT": TILT, "STY": STY, "MF": MF, "BOND": BOND, "GOLD": GOLD}
OWN_MKT = {"SEC": MKT, "TILT": TILT_M, "STY": STY_M}


def diag_series(code, v22=None):
    """第 4 节：进入相关的月序列。"""
    if code == "MKT":
        return {t: MKT[t] - RF[t] for t in MKT}
    if code == "V22":
        src = v22 or V22
        return {t: src[t] - RF[t] for t in src}
    if code in OWN_MKT:
        mk = OWN_MKT[code]
        return {t: TOTAL[code][t] - mk[t] for t in TOTAL[code]}
    return {t: TOTAL[code][t] - RF[t] for t in TOTAL[code]}


D = {c: diag_series(c) for c in ORDER}
COVER = {c: (min(D[c]), max(D[c]), len(D[c])) for c in ORDER}
for c in ORDER:
    a, b, n = COVER[c]
    if sorted(D[c]) != months(a, b):
        stop(f"{c} 月份不连续")


# ---------------------------------------------------------------- 第 9 节 B：另写实现核对
def J(p):
    return json.loads((R / p).read_text())


def rec_item(module, study, field, window, mine_cagr, mine_mdd, tgt_cagr, tgt_mdd, kind="cagr"):
    dc, dm = mine_cagr - tgt_cagr, mine_mdd - tgt_mdd
    return {"module": module, "study": study, "target": field, "window": window, "metric": kind,
            "mine": [mine_cagr, mine_mdd], "target_value": [tgt_cagr, tgt_mdd], "diff": [dc, dm],
            "pass": abs(dc) <= TOL_CAGR and abs(dm) <= TOL_MDD}


recB = []
mfres = J("managed-futures-2026-11-28/results.json")
MS55 = months("1987-01", "2026-05")
v = [V22[t] for t in MS55]
recB.append(rec_item("V22", "L-055", "reports.B0", "1987-01–2026-05", cagr(v), mdd(v),
                     mfres["reports"]["B0"]["cagr"], mfres["reports"]["B0"]["mdd"]))
v = [MF[t] for t in MS55]
recB.append(rec_item("MF", "L-055", "reports.satellite_itself", "1987-01–2026-05", cagr(v), mdd(v),
                     mfres["reports"]["satellite_itself"]["cagr"], mfres["reports"]["satellite_itself"]["mdd"]))


def combo(t, weq, s):
    c = 1.0 - weq - s
    rc = RF[t] if c >= 0 else RF[t] + 0.015 / 12
    return weq * MKT[t] + s * MF[t] + c * rc


c1 = [combo(t, min(1.3, 1.3 * V22_W[t]), min(0.15, 1.3 - min(1.3, 1.3 * V22_W[t]))) for t in MS55]
e1 = [combo(t, V22_W[t], min(0.15, 1.0 - V22_W[t])) for t in MS55]
recB.append(rec_item("MF", "L-055", "C1.cand（V22 + MF 重组）", "1987-01–2026-05", cagr(c1), mdd(c1),
                     mfres["C1"]["cand"]["cagr"], mfres["C1"]["cand"]["mdd"]))
recB.append(rec_item("MF", "L-055", "E1_report.cand（V22 + MF 重组）", "1987-01–2026-05", cagr(e1), mdd(e1),
                     mfres["E1_report"]["cand"]["cagr"], mfres["E1_report"]["cand"]["mdd"]))

secres = J("sector-rotation-2026-11-26/results.json")["main"]["S1"]["vsMKT"]["full"]["cand"]
v = [SEC[t] for t in months("1927-07", END)]
recB.append(rec_item("SEC", "L-037", "main.S1.vsMKT.full.cand", "1927-07–2026-09", cagr(v), mdd(v), secres["cagr"], secres["maxDd"]))

tres = J("defensive-tilt-2026-11-26/results.json")["results"]["P2"]
for win, node, lab in ((("1934-01", "1972-12"), tres["main"], "main"), (("1973-01", END), tres["later"]["1973-2026"], 'later["1973-2026"]')):
    ms = months(*win)
    v = [TILT[t] for t in ms]
    recB.append(rec_item("TILT", "L-026", f"results.P2.{lab}.S", f"{win[0]}–{win[1]}", cagr(v), mdd(v), node["S"]["cagr"], node["S"]["maxDd"]))
    v = [TILT_M[t] for t in ms]
    recB.append(rec_item("TILT", "L-026", f"results.P2.{lab}.M（市场腿）", f"{win[0]}–{win[1]}", cagr(v), mdd(v), node["M"]["cagr"], node["M"]["maxDd"]))

sres = J("style-rotation-2026-11-28/results.json")["markets"]["dxus"]["R2"]
v = [STY[t] for t in months("1991-11", "2023-10")]
recB.append(rec_item("STY", "L-042", "markets.dxus.R2", "1991-11–2023-10", cagr(v), mdd(v), sres["cagr"], sres["maxDd"]))
cres = J("style-rotation-2026-11-28/confirm/results.json")["markets"]["dxus"]["R2"]
fresh = sim_r2(months("2023-11", "2026-09"))
v = [fresh[t] for t in months("2023-11", "2026-09")]
recB.append(rec_item("STY", "L-042", "confirm markets.dxus.R2（2023-11 重新建仓）", "2023-11–2026-09", cum(v), mdd(v),
                     cres["cum"], cres["maxDd"], kind="cum"))


# L-036 静态组合（BOND / GOLD 核对）
def l036_static(mix, lo="1978-01", hi="2025-12"):
    tm = J("trend-momentum-2026-11-26/results.json")
    cols = ["BOND", "EXUS", "GOLD", "US", "CASH"]
    cost = {"US": 0.0010, "EXUS": 0.0010, "BOND": 0.0005, "GOLD": 0.0015, "CASH": 0.0}
    fee = {"US": 0.0003, "EXUS": 0.0007, "BOND": 0.0015, "GOLD": 0.0040, "CASH": 0.0}
    countries = ["Australia", "Belgium", "Canada", "France", "Germany", "Italy", "Japan",
                 "Netherlands", "Norway", "Spain", "Sweden", "Switzerland", "UK"]
    ex = {}
    for c in countries:
        p = R / f"defensive-trend-2026-11-26/inputs/processed/{c}.csv"
        if sha256(p) != tm["inputSha256"][str(p.relative_to(ROOT))]:
            stop(f"{c}.csv SHA 与 L-036 记录不符")
        with open(p, newline="") as f:
            for rec in csv.DictReader(f):
                ex.setdefault(rec["month"], {})[c] = float(rec["equity_usd"]) if rec["equity_usd"] != "" else None
    ms = months(lo, hi)
    W = np.array([float(mix.get(k, 0.0)) for k in cols])
    cv, fv = np.array([cost[k] for k in cols]), np.array([fee[k] for k in cols])
    net, prev_R = [], None
    for i, t in enumerate(ms):
        vals = [ex[t][c] for c in countries]
        if any(x is None for x in vals):
            stop(f"EXUS 缺 {t}")
        exus = float(np.mean(vals))
        Rv = np.array([BOND_ALL[t], exus, GOLD_ALL[t], MKT[t], RF[t]])
        gross = float((W * Rv).sum())
        tc = 0.0
        if i > 0:
            drift = W * (1 + prev_R)
            drift = drift / drift.sum()
            tc = float((cv * np.abs(W - drift)).sum())
        net.append(gross - tc - float((W * fv).sum()) / 12)
        prev_R = Rv
    return net, tm


net6040, tm = l036_static({"US": 0.6, "BOND": 0.4})
t6040 = tm["report"]["refs"]["6040"]["full"]
recB.append(rec_item("BOND", "L-036", 'report.refs["6040"].full', "1978-01–2025-12", cagr(net6040), mdd(net6040), t6040["cagr"], t6040["maxDd"]))
for k in ("T1", "T2"):
    netf, _ = l036_static(tm["report"]["avgWeights"][k])
    tf = tm["report"]["fixedAvg"][k]["cand"]
    recB.append(rec_item("GOLD", "L-036", f"report.fixedAvg.{k}.cand", "1978-01–2025-12", cagr(netf), mdd(netf), tf["cagr"], tf["maxDd"]))

# 核对 A（rerun_frozen.py 的结果）
rerun_path = HERE / "rerun-frozen.json"
if not rerun_path.exists():
    stop("缺 rerun-frozen.json：先运行 rerun_frozen.py")
rerun = json.loads(rerun_path.read_text())
recA = [{"study": j["study"], "modules": j["modules"], "pass": j["pass"],
         "files": [{"file": f["file"], "fields": f["fields"], "maxDiff": f["maxDiff"], "mismatchCount": f["mismatchCount"]} for f in j["files"]]}
        for j in rerun["jobs"]]

passB = {}
for it in recB:
    passB[it["module"]] = passB.get(it["module"], True) and it["pass"]
INCLUDED = [c for c in ORDER if c == "MKT" or passB.get(c, False)]
EXCLUDED = []
for c in ORDER[1:]:
    if c not in INCLUDED:
        worst = max((it for it in recB if it["module"] == c), key=lambda it: abs(it["diff"][0]))
        EXCLUDED.append({"module": LABEL[c], "reason": f"核对不一致：年化差 {worst['diff'][0] * 100:+.3f} 个百分点、回撤差 {worst['diff'][1] * 100:+.3f} 个百分点"})
EXCLUDED += [{"module": "十个月均线（MA10）", "reason": "已是 v2.2 最终档位的一部分，单列会重复计数"},
             {"module": "现金", "reason": "波动接近零，会虚增独立赌注数"},
             {"module": "v2.2 × 1.3（M13）", "reason": "要借钱，默认不借钱；只在危机段表里作对照"}]


# ---------------------------------------------------------------- 第 5 节：危机段重算并比对
spec = importlib.util.spec_from_file_location("crisis_list_l061", HERE / "crisis_list.py")
cl = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cl)
gen = cl.crisis_windows([(m, MKT[m]) for m in months("1926-07", END)])
if [(w["peak"], w["first"], w["trough"], w["months"]) for w in gen] != FROZEN_CRISES:
    stop("危机段重算与 DIAG 冻结清单不一致")
CRISIS_MONTHS = set()
for _, first, tr, _n in FROZEN_CRISES:
    CRISIS_MONTHS.update(months(first, tr))


# ---------------------------------------------------------------- 第 6 节：相关
def corr(x, y):
    x, y = np.asarray(x, float), np.asarray(y, float)
    xc, yc = x - x.mean(), y - y.mean()
    return float((xc * yc).sum() / math.sqrt((xc * xc).sum() * (yc * yc).sum()))


def pair_months(a, b, lo=None, crisis=False, series=D):
    s = max(min(series[a]), min(series[b]), lo or "0000-00")
    e = min(max(series[a]), max(series[b]))
    ms = months(s, e) if s <= e else []
    return [m for m in ms if m in CRISIS_MONTHS] if crisis else ms


def pairwise(codes, lo=None, crisis=False, series=D):
    k = len(codes)
    mat = [[None] * k for _ in range(k)]
    cnt = [[0] * k for _ in range(k)]
    for i, a in enumerate(codes):
        for j, b in enumerate(codes):
            ms = pair_months(a, b, lo, crisis, series)
            cnt[i][j] = len(ms)
            mat[i][j] = 1.0 if i == j else (corr([series[a][m] for m in ms], [series[b][m] for m in ms]) if len(ms) > 2 else None)
    return mat, cnt


def check_counts(cnt, expected, name):
    for i, a in enumerate(ORDER):
        row = cnt[i][i:]
        if row != expected[a]:
            stop(f"{name} 重叠月数 {a} {row} ≠ DIAG {expected[a]}")


codes = [c for c in ORDER if c in INCLUDED]
full_m, full_n = pairwise(codes)
p2k_m, p2k_n = pairwise(codes, lo="2000-01")
cr_m, cr_n = pairwise(codes, crisis=True)
if codes == ORDER:
    check_counts(full_n, EXPECTED_FULL, "全期")
    check_counts(cr_n, EXPECTED_CRISIS, "危机月")
    for i, a in enumerate(ORDER):
        for j, b in enumerate(ORDER):
            exp = 317 if "MF" in (a, b) else 321
            if p2k_n[i][j] != exp:
                stop(f"2000 起重叠月数 {a}/{b} {p2k_n[i][j]} ≠ {exp}")


def window_matrix(win, cs):
    ms = months(*win)
    X = np.array([[D[c][m] for c in cs] for m in ms])
    return X, ms


def corr_matrix(X):
    k = X.shape[1]
    return [[1.0 if i == j else corr(X[:, i], X[:, j]) for j in range(k)] for i in range(k)]


# ---------------------------------------------------------------- 第 7 节：有效赌注数
def enb_eig(C):
    lam = np.clip(np.linalg.eigvalsh(np.asarray(C, float)), 0, None)
    p = lam / lam.sum()
    return float(math.exp(-sum(x * math.log(x) for x in p if x > 0)))


def sym_sqrt(A):
    w, V = np.linalg.eigh(A)
    return (V * np.sqrt(np.clip(w, 0, None))) @ V.T


def enb_mt(C):
    """第 7.2 节，按 CLARIFY-1 更正：t·C·tᵀ 为对角阵（不是单位阵），贡献按 b̃_k²·(tCtᵀ)_kk / (wᵀCw)；停止条件加 max|Δd| ≤ 1e-12。"""
    C = np.asarray(C, float)
    k = C.shape[0]
    c = sym_sqrt(C)
    d = np.ones(k)
    f_prev, pi_, converged_iter = None, None, None
    for it in range(10000):
        d_old = d
        U = np.diag(d) @ C @ np.diag(d)
        u = sym_sqrt(U)
        q = np.linalg.solve(u, np.diag(d) @ c)
        d = np.diag(q @ c).copy()
        pi_ = np.diag(d) @ q
        f = float(np.linalg.norm(c - pi_, "fro"))
        if f_prev is not None and (f == 0 or abs(f - f_prev) / f / k <= 1e-12) and float(np.abs(d - d_old).max()) <= 1e-12:
            converged_iter = it + 1
            break
        f_prev = f
    t = pi_ @ np.linalg.inv(c)
    S = t @ C @ t.T
    offdiag = float(np.abs(S - np.diag(np.diag(S))).max())
    w = np.full(k, 1.0 / k)
    b = np.linalg.inv(t).T @ w
    v = b ** 2 * np.diag(S)
    p = v / float(w @ C @ w)
    val = float(math.exp(-sum(x * math.log(x) for x in p if x > 0)))
    pl = b ** 2 / (b ** 2).sum()  # DIAG 原文写法（已由 CLARIFY-1 更正），只留档
    literal = float(math.exp(-sum(x * math.log(x) for x in pl if x > 0)))
    return {"value": val, "iterations": converged_iter, "offdiag_resid": offdiag, "decomposition_gap": float(abs(v.sum() - w @ C @ w)),
            "converged": offdiag <= 1e-6 and converged_iter is not None, "contrib": [float(x) for x in p],
            "literal_diag_formula_value": literal}


def boot_ci(X):
    T = X.shape[0]
    rng = np.random.default_rng(SEED)
    nb = math.ceil(T / BLOCK)
    draws = []
    for _ in range(DRAWS):
        starts = rng.integers(0, T, size=nb)
        idx = ((starts[:, None] + np.arange(BLOCK)[None, :]) % T).ravel()[:T]
        draws.append(enb_eig(np.corrcoef(X[idx], rowvar=False)))
    lo, hi = np.percentile(draws, [2.5, 97.5])
    return [float(lo), float(hi)]


enb = {}
win_mats = {}
for wname, win in (("W1", W1), ("W2", W2)):
    enb[wname] = {"window": list(win), "months": len(months(*win)), "layers": {}}
    allc = [c for c in ORDER if c in INCLUDED and (wname == "W1" or c != "STY")]
    Xa, _ = window_matrix(win, allc)
    win_mats[wname] = {"labels": allc, "matrix": corr_matrix(Xa)}
    for lname, cs in LAYERS[wname].items():
        cs = [c for c in cs if c in INCLUDED]
        if len(cs) < 2:
            continue
        X, _ = window_matrix(win, cs)
        C = corr_matrix(X)
        off = [C[i][j] for i in range(len(cs)) for j in range(len(cs)) if i < j]
        enb[wname]["layers"][lname] = {"modules": cs, "k": len(cs), "enb_eig": enb_eig(C), "ci95": boot_ci(X),
                                       "enb_mt_equal_weight": enb_mt(C), "mean_offdiag_corr": float(np.mean(off))}


# ---------------------------------------------------------------- 第 8 节：危机段表
def seg_stats(code, ms):
    src = TOTAL[code]
    if any(m not in src for m in ms):
        return None
    r = [src[m] for m in ms]
    out = {"cum": cum(r), "mdd": mdd(r)}
    if code in OWN_MKT:
        mk = OWN_MKT[code]
        rr = rel_path(r, [mk[m] for m in ms])
        out["rel_cum"] = cum(rr)
        out["rel_mdd"] = mdd(rr)
    return out


def segment_row(sid, label, first, last, kind):
    ms = months(first, last)
    row = {"id": sid, "label": label, "kind": kind, "first": first, "last": last, "months": len(ms), "modules": {}}
    for c in ["MKT", "V22", "M13", "SEC", "TILT", "STY", "MF", "BOND", "GOLD"]:
        if c != "MKT" and c != "M13" and c not in INCLUDED:
            row["modules"][c] = None
            continue
        row["modules"][c] = seg_stats(c, ms)
    tot = [row["modules"][c] for c in ("V22", "MF", "BOND", "GOLD") if row["modules"].get(c)]
    sl = [row["modules"][c] for c in ("SEC", "TILT", "STY") if row["modules"].get(c)]
    row["neg_total"] = [sum(1 for x in tot if x["cum"] < 0), len(tot)]
    row["sleeves_lag"] = [sum(1 for x in sl if x["rel_cum"] < 0), len(sl)]
    return row


crisis_rows = [segment_row(f"C{i + 1:02d}", f"{pk} → {tr}", first, tr, "crisis") for i, (pk, first, tr, _n) in enumerate(FROZEN_CRISES)]
rate_rows = [segment_row(sid, lab, a, b, "rate") for sid, lab, a, b in RATE_SHOCKS]

# ---------------------------------------------------------------- 模块概况（只汇总）
mod_stats = {}
for c in ORDER:
    if c not in INCLUDED:
        continue
    ms = sorted(TOTAL[c])
    r = [TOTAL[c][m] for m in ms]
    x = np.array([D[c][m] for m in ms])
    ms2 = months(*W2) if c != "STY" else months(*W1)
    r2 = [TOTAL[c][m] for m in ms2]
    mod_stats[c] = {"label": LABEL[c], "coverage": [ms[0], ms[-1]], "months": len(ms), "cagr": cagr(r), "mdd": mdd(r),
                    "diag_series_ann_mean": float(x.mean() * 12), "diag_series_ann_vol": float(x.std(ddof=1) * math.sqrt(12)),
                    "common_window": [ms2[0], ms2[-1]], "common_cagr": cagr(r2), "common_mdd": mdd(r2)}

# ---------------------------------------------------------------- V22 档位敏感性
D_page = dict(D)
D_page["V22"] = diag_series("V22", V22_PAGE)
pm, _ = pairwise(codes, series=D_page)
iv = codes.index("V22")
sens = {"tiers_diff_months": sorted(k for k in TIER if TIER_PAGE.get(k) != TIER[k]),
        "max_abs_corr_change_V22_row_full": max(abs(pm[iv][j] - full_m[iv][j]) for j in range(len(codes)) if j != iv),
        "V22_cagr_main_vs_page": [cagr([V22[t] for t in months("1973-02", END)]), cagr([V22_PAGE[t] for t in months("1973-02", END)])],
        "V22_mdd_main_vs_page": [mdd([V22[t] for t in months("1973-02", END)]), mdd([V22_PAGE[t] for t in months("1973-02", END)])]}


# ---------------------------------------------------------------- 输出
def rnd(o, nd=12):
    if isinstance(o, float):
        return round(o, nd)
    if isinstance(o, dict):
        return {k: rnd(v, nd) for k, v in o.items()}
    if isinstance(o, list):
        return [rnd(v, nd) for v in o]
    return o


l055 = {"C1": {k: mfres["C1"]["cand"][k] for k in ("cagr", "mdd")}, "E1": {k: mfres["E1_report"]["cand"][k] for k in ("cagr", "mdd")},
        "M13": {k: mfres["C1"]["base"][k] for k in ("cagr", "mdd")}, "window": "1987-01–2026-05", "note": "引用 L-055 已公开数字，不新算组合"}
results = {
    "study": "L-061", "spec": "docs/research/portfolio-modules-2026-11-29/DIAG.md（冻结 c79df3ea）",
    "nature": "描述，不是检验，也不是推荐；0 个采用候选；数据全部已看过",
    "attribution": "数据：AQR Capital Management, LLC.（TSMOM 因子）；Kenneth R. French Data Library；FRED（DGS5）；黄金现货（Bundesbank / LBMA / GLD 还原费率）",
    "note": "只含汇总统计，不含任何月度序列或净值（AQR 条款）",
    "generatedAt": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    "input_sha256": SHAS,
    "included": INCLUDED, "excluded": EXCLUDED,
    "coverage": {c: list(COVER[c][:2]) + [COVER[c][2]] for c in ORDER},
    "reconciliation": {"tolerance": {"rerun_abs": 1e-9, "reimpl_cagr": TOL_CAGR, "reimpl_mdd": TOL_MDD}, "A_rerun_frozen": recA, "B_reimplementation": recB},
    "crisis_windows": [{"id": f"C{i + 1:02d}", "peak": pk, "first": first, "trough": tr, "months": n} for i, (pk, first, tr, n) in enumerate(FROZEN_CRISES)],
    "rate_shocks": [{"id": s, "label": l, "first": a, "last": b} for s, l, a, b in RATE_SHOCKS],
    "correlation": {
        "labels": codes,
        "series_definition": {"MKT": "MKT−RF", "V22": "r−RF", "SEC": "r−MKT", "TILT": "r−M（49 行业市场腿）", "STY": "r−MKT_dxus",
                              "MF": "r−RF", "BOND": "r−RF", "GOLD": "r−RF"},
        "full": {"matrix": full_m, "months": full_n},
        "from_2000": {"matrix": p2k_m, "months": p2k_n},
        "crisis_months": {"matrix": cr_m, "months": cr_n},
        "W1": {"window": list(W1), "months": len(months(*W1)), **win_mats["W1"]},
        "W2": {"window": list(W2), "months": len(months(*W2)), **win_mats["W2"]},
    },
    "enb": {"bootstrap": {"seed": SEED, "draws": DRAWS, "block": BLOCK, "method": "循环分块自助，每个（窗口，层）新建 default_rng(seed)"}, **enb},
    "crisis_table": crisis_rows, "rate_shock_table": rate_rows,
    "module_stats": mod_stats,
    "v22_tier_sensitivity": sens,
    "l055_published": l055,
}
(HERE / "results.json").write_text(json.dumps(rnd(results), ensure_ascii=False, indent=1) + "\n")

# ui.json
UI_KEYS = {"MKT": "mkt", "V22": "v22", "SEC": "sec", "TILT": "tilt", "STY": "sty", "MF": "mf", "BOND": "bond", "GOLD": "gold"}


def ui_val(row, c):
    x = row["modules"].get(c)
    if x is None:
        return None
    return round(x["rel_cum"] if c in OWN_MKT else x["cum"], 4)


ui_crisis = []
for row in crisis_rows + rate_rows:
    e = {"window": f"{row['first']} 至 {row['last']}", "months": row["months"]}
    if row["kind"] == "rate":
        e["window"] = f"{row['label']}（{row['first']} 至 {row['last']}）"
    for c, k in UI_KEYS.items():
        e[k] = ui_val(row, c)
    e["kind"] = row["kind"]
    ui_crisis.append(e)
ui_enb = []
for wname in ("W1", "W2"):
    for lname, x in enb[wname]["layers"].items():
        ui_enb.append({"layer": f"{lname}（{enb[wname]['window'][0]} 至 {enb[wname]['window'][1]}，{x['k']} 个模块）",
                       "value": round(x["enb_eig"], 2), "ci": [round(x["ci95"][0], 2), round(x["ci95"][1], 2)]})
ui = {
    "asOf": END,
    "summary": SUMMARY if len(SUMMARY) <= 90 else stop("summary 超过 90 字"),
    "enb": ui_enb,
    "corr": {"labels": [LABEL[c] for c in codes], "matrix": [[None if v is None else round(v, 2) for v in r] for r in full_m], "overlapMonths": full_n},
    "crisis": ui_crisis,
    "excluded": EXCLUDED,
    "caveats": [
        "描述，不是检验，也不是推荐；数据全部已在各模块研究里看过。",
        "板块轮动、防守倾斜、风格轮动三列是相对各自大盘的累计超额；其余为累计总收益。",
        "相关的口径：股票腿用相对大盘的超额，v2.2 与卫星用扣现金后的收益；每格用各自重叠月份。",
        "国债为 5 年期收益率合成的总收益，不可直接交易；黄金 1999-01 至 2000-08 为月均价插值。",
        "风格轮动是除美国外发达市场（美元计价），1991-11 起；管理期货到 2026-05。",
        "空格表示该模块没有覆盖整段。危机段由规则生成（大盘月末自高点回撤 ≥ 15%），计算前冻结。",
        "管理期货数据：AQR Capital Management, LLC.；只展示汇总数字。",
    ],
}
(HERE / "ui.json").write_text(json.dumps(ui, ensure_ascii=False, indent=1) + "\n")

# 终端摘要
print("核对 B：", [(it["module"], it["target"], f"{it['diff'][0]:+.2e}", f"{it['diff'][1]:+.2e}", it["pass"]) for it in recB])
print("纳入：", INCLUDED)
for wname in ("W1", "W2"):
    for lname, x in enb[wname]["layers"].items():
        print(wname, lname, x["modules"], round(x["enb_eig"], 3), [round(v, 3) for v in x["ci95"]], "MT", round(x["enb_mt_equal_weight"]["value"], 3), "avg ρ", round(x["mean_offdiag_corr"], 3))
print("全期相关：")
for i, a in enumerate(codes):
    print(f"  {a:5s}", " ".join(f"{v:+.2f}" if v is not None else "  — " for v in full_m[i]))
print("危机月相关：")
for i, a in enumerate(codes):
    print(f"  {a:5s}", " ".join(f"{v:+.2f}" if v is not None else "  — " for v in cr_m[i]))
for row in crisis_rows + rate_rows:
    print(row["id"], row["first"], row["last"], row["months"],
          {c: (None if row["modules"].get(c) is None else round((row["modules"][c].get("rel_cum") if c in OWN_MKT else row["modules"][c]["cum"]) * 100, 1)) for c in ORDER + ["M13"]},
          "neg", row["neg_total"], "lag", row["sleeves_lag"])
print("敏感性", sens)
