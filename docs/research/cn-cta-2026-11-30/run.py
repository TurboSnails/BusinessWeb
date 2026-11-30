"""L-101 主实现：国内商品期货趋势作 A 股组合分散腿 → 同目录 results.json（确定性）。

严格按冻结的 SPEC.md（预注册提交 83286442）。偏离见 CLARIFY-*.md。
用法（worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/cn-cta-2026-11-30/run.py
"""
import datetime as dt
import gzip
import hashlib
import json
import math
import pathlib

import numpy as np

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]

FILES = {
    "nh": ("docs/research/cn-cta-2026-11-30/inputs.json", "6a32736878c5d743e942abdcd0432ba2c30599a335a17b2eadbe6f070e4cd6e6"),
    "l092": ("docs/research/etf-rotation-cn-2026-11-30/inputs.json.gz", "f4b84995f7f69732755daabf124c7440f3f31370bb449f9943231bad7e850820"),
    "l082": ("docs/research/money-credit-cn-2026-11-30/inputs.json", "fe85adf5a53137c461045bcb4f6a9eafeecd4a1d12d4e9df8003ae5c6de946f5"),
}
RAW, SHA = {}, {}
for k, (f, want) in FILES.items():
    b = (ROOT / f).read_bytes()
    got = hashlib.sha256(b).hexdigest()
    assert got == want, f"{f} SHA 不符 {got}"
    SHA[f] = got
    RAW[k] = json.loads(gzip.decompress(b) if f.endswith(".gz") else b)

TICKERS = ["NHCI", "NHII", "NHAI", "NHMI", "NHECI"]
END = "2026-11-27"

# ---------------- 日历与序列 ----------------
H_ROWS = [(d, float(c)) for d, c in RAW["l092"]["csi_H00300"] if d <= END and d != "2018-06-18"]
CAL = [d for d, _ in H_ROWS]
assert CAL[0] == "2004-12-31" and CAL[-1] == END
for a, b in zip(CAL, CAL[1:]):
    assert b > a
N = len(CAL)
IDX = {d: i for i, d in enumerate(CAL)}


def on_cal(rows, name):
    m = dict(rows)
    out = []
    for d in CAL:
        assert d in m, f"{name} 缺 {d}"
        out.append(m[d])
    return np.array(out, dtype=float)


PH = np.array([c for _, c in H_ROWS])
PG = on_cal([(d, float(c)) for d, c in RAW["l092"]["em_000012"]], "000012")
NH_ALL = {tk: [(d, float(c)) for d, c in RAW["nh"]["gateway"][tk]] for tk in TICKERS}


def build_nh(source="gateway"):
    """日历上的南华收盘；source='api' 时 2012-07-17 起换成研究页接口（SPEC 6.7）。"""
    out = {}
    for tk in TICKERS:
        g = dict(NH_ALL[tk])
        if source == "api":
            a = dict((d, float(c)) for d, c in RAW["nh"]["api"][tk])
            d0 = "2012-07-17"
            scale = g[d0] / a[d0]
            for d in g:
                if d >= d0 and d in a:
                    g[d] = a[d] * scale
        out[tk] = (on_cal(list(g.items()), tk), g)
    return out


def ret(p):
    r = np.zeros_like(p)
    r[1:] = p[1:] / p[:-1] - 1
    return r


RH, RG = ret(PH), ret(PG)

# 现金
sh = sorted((d, r) for d, r in RAW["l082"]["series"]["shibor_3m"]["rows"] if r is not None)
CASH = np.zeros(N)
j, last = 0, None
for i, d in enumerate(CAL):
    while j < len(sh) and sh[j][0] < d:
        last = sh[j][1]
        j += 1
    if d < "2006-10-09" or last is None:
        rate = 1.71 if d <= "2006-08-18" else 1.80
    else:
        rate = last
    CASH[i] = rate / 100 / 252
CASH[0] = 0.0

# 月末（日历上每月最后一个交易日）
ME_CAL = [i for i in range(N) if i == N - 1 or CAL[i + 1][:7] != CAL[i][:7]]
START = IDX["2005-06-30"]
assert START in ME_CAL
REB = [i for i in ME_CAL if START <= i < N - 1]  # 调仓日：2005-06-30 … 2026-10-30
M = len(REB)
assert M == 257, M


def month_end_series(nhmap):
    """月末序列（南华自己的 2004-06～2004-11 月末 + 日历月末），返回 [(年月, 收盘)]。"""
    own = {}
    for d in sorted(nhmap):
        if d < "2004-12-01":  # 2004-12 起用日历月末
            own[d[:7]] = nhmap[d]
    seq = [(ym, own[ym]) for ym in sorted(own)]
    seq += [(CAL[i][:7], nhmap[CAL[i]]) for i in ME_CAL]
    assert len(set(ym for ym, _ in seq)) == len(seq), "月末序列有重复月份"
    return seq


def signals(nhmap, lookback=12):
    """每个调仓日（REB）的 ret_L；不足 L 个月时用第一个可得值（只在 R2 首月出现，CLARIFY-1）。"""
    seq = month_end_series(nhmap)
    pos = {ym: k for k, (ym, _) in enumerate(seq)}
    first = min(nhmap)  # 2004-06-01（基日 1000）
    out = []
    for i in REB:
        k = pos[CAL[i][:7]]
        base = seq[k - lookback][1] if k - lookback >= 0 else nhmap[first]
        out.append(seq[k][1] / base - 1)
    return np.array(out)


def signals_at(nhmap, months, lookback=12):
    """任意月末（年月列表）的 ret_L。"""
    seq = month_end_series(nhmap)
    pos = {ym: k for k, (ym, _) in enumerate(seq)}
    first = min(nhmap)
    out = []
    for ym in months:
        k = pos[ym]
        base = seq[k - lookback][1] if k - lookback >= 0 else nhmap[first]
        out.append(seq[k][1] / base - 1)
    return np.array(out)


# ---------------- 引擎 ----------------
KS, KB, KF, RHO, MARGIN = 0.001, 0.0005, 0.0005, 0.004, 0.20


def simulate(targets, rn, mult=1.0):
    """targets: 长度 M 的列表，每项 dict(wE, wG, wZ, wF, a={tk: 名义占 V' 的比例})，作用于 REB[k] 收盘后到下一个调仓日。
    rn: {tk: 日收益数组}。返回 (日收益数组 r[START+1..N-1], 最大 |N|/F)。"""
    ks, kb, kf, rho = KS * mult, KB * mult, KF * mult, RHO * mult
    E = G = Z = F = 0.0
    Nn = {}
    V = 1.0
    out = np.zeros(N)
    reb_pos = {i: k for k, i in enumerate(REB)}
    max_ratio = 0.0
    for t in range(START, N):
        if t > START:
            E *= 1 + RH[t]
            G *= 1 + RG[t]
            Z *= 1 + CASH[t]
            tot = sum(abs(x) for x in Nn.values())
            pnl = sum(Nn[k] * rn[k][t] for k in Nn)
            F = F + pnl + max(F - MARGIN * tot, 0.0) * CASH[t] - rho * tot / 252
            for k in Nn:
                Nn[k] *= 1 + rn[k][t]
            Vnew = E + G + Z + F
            tot2 = sum(abs(x) for x in Nn.values())
            if F > 0 and tot2 > 0:
                max_ratio = max(max_ratio, tot2 / F)
        else:
            Vnew = V
        if t in reb_pos:
            tg = targets[reb_pos[t]]
            assert sum(abs(x) for x in tg["a"].values()) <= tg["wF"] + 1e-12
            assert abs(tg["wE"] + tg["wG"] + tg["wZ"] + tg["wF"] - 1) < 1e-12

            def cost(Vb):
                c = ks * abs(tg["wE"] * Vb - E) + kb * abs(tg["wG"] * Vb - G)
                keys = set(Nn) | set(tg["a"])
                c += kf * sum(abs(tg["a"].get(k, 0.0) * Vb - Nn.get(k, 0.0)) for k in keys)
                return c

            Vp = Vnew - cost(Vnew)
            E, G, Z, F = tg["wE"] * Vp, tg["wG"] * Vp, tg["wZ"] * Vp, tg["wF"] * Vp
            Nn = {k: v * Vp for k, v in tg["a"].items() if v != 0}
            Vnew = Vp
        if t > START:
            out[t] = Vnew / V - 1
        V = Vnew if t > START else 1.0  # 起点净值按建仓前的 1 计，建仓成本进第一个收益日
    return out[START + 1:], max_ratio


# ---------------- 指标 ----------------
RET_DATES = CAL[START + 1:]
C_SLICE = CASH[START + 1:]


def days_between(d0, d1):
    return (dt.date.fromisoformat(d1) - dt.date.fromisoformat(d0)).days


def window(lo_date, hi_date=END):
    """收益日 [lo_date, hi_date] 在 RET_DATES 中的切片，以及起点日（lo 前一个交易日）。"""
    lo = next(k for k, d in enumerate(RET_DATES) if d >= lo_date)
    hi = max(k for k, d in enumerate(RET_DATES) if d <= hi_date)
    base = CAL[START + lo]  # 收益日 lo 的前一个交易日
    return lo, hi, base


def stats(r, lo_date="2005-07-01", hi_date=END):
    lo, hi, base = window(lo_date, hi_date)
    rr = r[lo:hi + 1]
    cc = C_SLICE[lo:hi + 1]
    nav = np.concatenate([[1.0], np.cumprod(1 + rr)])
    D = days_between(base, RET_DATES[hi])
    ann = nav[-1] ** (365.25 / D) - 1
    peak = np.maximum.accumulate(nav)
    mdd = float((nav / peak - 1).min())
    ex = rr - cc
    sh = float(ex.mean() / ex.std(ddof=1) * math.sqrt(252))
    vol = float(rr.std(ddof=1) * math.sqrt(252))
    return {"ann": float(ann), "mdd": mdd, "sharpe": sh, "vol": vol, "total": float(nav[-1] - 1), "from": base, "to": RET_DATES[hi]}


def mdd_of(rr):
    nav = np.concatenate([[1.0], np.cumprod(1 + rr)])
    return float((nav / np.maximum.accumulate(nav) - 1).min())


def ann252(rr):
    return float(np.prod(1 + rr) ** (252 / len(rr)) - 1)


# ---------------- 目标构造 ----------------
def t_mix(wE, wG=0.0, wZ=0.0, wF=0.0, a=None):
    return {"wE": wE, "wG": wG, "wZ": wZ, "wF": wF, "a": a or {}}


def sgn(x):
    return 1.0 if x > 0 else (-1.0 if x < 0 else 0.0)


def tg_B(w=0.7):
    return [t_mix(w, wG=1 - w)] * M


def tg_K():
    return [t_mix(0.7, wZ=0.3)] * M


def tg_H():
    return [t_mix(1.0)] * M


def tg_ls(dirs, tk="NHCI", w=0.3, coef=None):
    """多空：名义 = 方向 × (系数) × 分腿资金。"""
    out = []
    for k, s in enumerate(dirs):
        c = 1.0 if coef is None else coef[k]
        out.append(t_mix(1 - w, wF=w, a={tk: s * c * w} if s != 0 else {}))
    return out


def tg_lo(dirs, tk="NHCI", w=0.3):
    """只做多：方向 > 0 → 期货腿做多；否则分腿放国债。"""
    return [t_mix(1 - w, wF=w, a={tk: w}) if s > 0 else t_mix(1 - w, wG=w) for s in dirs]


# ---------------- 主计算 ----------------
NH = build_nh("gateway")
RN = {tk: ret(NH[tk][0]) for tk in TICKERS}
NHMAP = {tk: NH[tk][1] for tk in TICKERS}
SIG = signals(NHMAP["NHCI"])
DIR = np.array([sgn(x) for x in SIG])
# 晚一个月：收益月用上上个月末的方向
REB_YM_PREV = []
for k, i in enumerate(REB):
    y, m = int(CAL[i][:4]), int(CAL[i][5:7])
    y2, m2 = (y, m - 1) if m > 1 else (y - 1, 12)
    REB_YM_PREV.append(f"{y2:04d}-{m2:02d}")
SIG_LAG = signals_at(NHMAP["NHCI"], REB_YM_PREV)
DIR_LAG = np.array([sgn(x) for x in SIG_LAG])


def run_set(rn, dirs, mult=1.0):
    res = {}
    res["H"], _ = simulate(tg_H(), rn, 0.0)  # H 无成本
    res["B"], _ = simulate(tg_B(), rn, mult)
    res["K"], _ = simulate(tg_K(), rn, mult)
    res["C1"], r1 = simulate(tg_ls(dirs), rn, mult)
    res["C2"], r2 = simulate(tg_lo(dirs), rn, mult)
    return res, {"C1": r1, "C2": r2}


R, RATIO = run_set(RN, DIR)
R_LAG, _ = run_set(RN, DIR_LAG)
R_X2, _ = run_set(RN, DIR, 2.0)

WIN = {
    "main": ("2005-07-01", END),
    "half1": ("2005-07-01", "2015-12-31"),
    "half2": ("2016-01-04", END),
    "r6_2015": ("2015-01-05", END),
    "from_2020": ("2020-01-02", END),
    "from_2023": ("2023-01-03", END),
    "y2008": ("2008-01-02", "2008-12-31"),
    "y2015": ("2015-01-05", "2015-12-31"),
    "y2018": ("2018-01-02", "2018-12-28"),
    "y2022": ("2022-01-04", "2022-12-30"),
    "from_2024": ("2024-01-02", END),
    "post_mop_2012": ("2012-01-04", END),
    "post_cn_2018": ("2018-01-02", END),
}


def table(res, keys=("H", "B", "K", "C1", "C2")):
    return {w: {k: stats(res[k], *WIN[w]) for k in keys if k in res} for w in WIN}


TAB = table(R)
TAB_LAG = {w: {k: stats(R_LAG[k], *WIN[w]) for k in ("B", "C1", "C2")} for w in ("main",)}
TAB_X2 = {w: {k: stats(R_X2[k], *WIN[w]) for k in ("B", "K", "C1", "C2")} for w in ("main",)}


def pp(x):
    return x * 100


# ---------------- 门槛 ----------------
def diff(t, a, b, f):
    return t[a][f] - t[b][f]


G = {"C1": {}, "C2": {}}
m_ = TAB["main"]
G["C1"]["D1"] = {"value": pp(diff(m_, "C1", "B", "mdd")), "need": ">= +3.0", "pass": pp(diff(m_, "C1", "B", "mdd")) >= 3.0}
G["C1"]["D2"] = {"value": pp(diff(m_, "C1", "B", "ann")), "need": ">= -0.5", "pass": pp(diff(m_, "C1", "B", "ann")) >= -0.5}
G["C1"]["D3"] = {"value": pp(diff(m_, "C1", "K", "ann")), "need": "> 0（对 K）", "pass": diff(m_, "C1", "K", "ann") > 0}
h1, h2 = TAB["half1"], TAB["half2"]
G["C1"]["R1"] = {"half1": {"mdd": pp(diff(h1, "C1", "B", "mdd")), "ann": pp(diff(h1, "C1", "B", "ann"))},
                 "half2": {"mdd": pp(diff(h2, "C1", "B", "mdd")), "ann": pp(diff(h2, "C1", "B", "ann"))}}
G["C1"]["R1"]["pass"] = all(G["C1"]["R1"][h]["mdd"] > 0 and G["C1"]["R1"][h]["ann"] >= -1.0 for h in ("half1", "half2"))
tl = TAB_LAG["main"]
G["C1"]["R2"] = {"mdd": pp(diff(tl, "C1", "B", "mdd")), "ann": pp(diff(tl, "C1", "B", "ann"))}
G["C1"]["R2"]["pass"] = G["C1"]["R2"]["mdd"] >= 3.0 and G["C1"]["R2"]["ann"] >= -0.5
tx = TAB_X2["main"]
G["C1"]["R5"] = {"mdd": pp(diff(tx, "C1", "B", "mdd")), "ann": pp(diff(tx, "C1", "B", "ann"))}
G["C1"]["R5"]["pass"] = G["C1"]["R5"]["mdd"] >= 3.0 and G["C1"]["R5"]["ann"] >= -0.5
r6 = TAB["r6_2015"]
G["C1"]["R6"] = {"mdd": pp(diff(r6, "C1", "B", "mdd")), "ann": pp(diff(r6, "C1", "B", "ann"))}
G["C1"]["R6"]["pass"] = G["C1"]["R6"]["mdd"] > 0 and G["C1"]["R6"]["ann"] >= -1.0

G["C2"]["O1"] = {"value": pp(diff(m_, "C2", "B", "ann")), "need": ">= +1.0", "pass": pp(diff(m_, "C2", "B", "ann")) >= 1.0}
G["C2"]["O2"] = {"value": pp(diff(m_, "C2", "B", "mdd")), "need": ">= -3.0", "pass": pp(diff(m_, "C2", "B", "mdd")) >= -3.0}
G["C2"]["O3"] = {"value": m_["C2"]["sharpe"] - m_["B"]["sharpe"], "need": ">= 0", "pass": m_["C2"]["sharpe"] >= m_["B"]["sharpe"]}
G["C2"]["R1"] = {"half1": {"ann": pp(diff(h1, "C2", "B", "ann")), "mdd": pp(diff(h1, "C2", "B", "mdd"))},
                 "half2": {"ann": pp(diff(h2, "C2", "B", "ann")), "mdd": pp(diff(h2, "C2", "B", "mdd"))}}
G["C2"]["R1"]["pass"] = all(G["C2"]["R1"][h]["ann"] > 0 and G["C2"]["R1"][h]["mdd"] >= -6.0 for h in ("half1", "half2"))
G["C2"]["R2"] = {"ann": pp(diff(tl, "C2", "B", "ann")), "mdd": pp(diff(tl, "C2", "B", "mdd"))}
G["C2"]["R2"]["pass"] = G["C2"]["R2"]["ann"] >= 1.0 and G["C2"]["R2"]["mdd"] >= -3.0
G["C2"]["R5"] = {"ann": pp(diff(tx, "C2", "B", "ann")), "mdd": pp(diff(tx, "C2", "B", "mdd"))}
G["C2"]["R5"]["pass"] = G["C2"]["R5"]["ann"] >= 1.0 and G["C2"]["R5"]["mdd"] >= -3.0
G["C2"]["R6"] = {"ann": pp(diff(r6, "C2", "B", "ann")), "mdd": pp(diff(r6, "C2", "B", "mdd"))}
G["C2"]["R6"]["pass"] = G["C2"]["R6"]["ann"] > 0 and G["C2"]["R6"]["mdd"] >= -6.0

# R3 循环平移
KS_SHIFT = list(range(12, M - 12 + 1))
TIE = 1e-12  # 浮点并列（平移后最大回撤段内方向不变）算作 ≥（CLARIFY-1）
TIES = {}
assert len(KS_SHIFT) == 234
mdd0 = m_["C1"]["mdd"]
ann0 = m_["C2"]["ann"]
sh_mdd, sh_ann = [], []
for k in KS_SHIFT:
    d2 = np.roll(DIR, -k)  # d2[i] = DIR[(i + k) mod M]
    r1, _ = simulate(tg_ls(d2), RN)
    r2, _ = simulate(tg_lo(d2), RN)
    sh_mdd.append(stats(r1)["mdd"])
    sh_ann.append(stats(r2)["ann"])
TIES = {'C1': sum(1 for x in sh_mdd if abs(x - mdd0) <= TIE), 'C2': sum(1 for x in sh_ann if abs(x - ann0) <= TIE)}
p1 = (1 + sum(1 for x in sh_mdd if x >= mdd0 - TIE)) / (len(KS_SHIFT) + 1)
p2 = (1 + sum(1 for x in sh_ann if x >= ann0 - TIE)) / (len(KS_SHIFT) + 1)
ps = sorted([("C1", p1), ("C2", p2)], key=lambda x: x[1])
holm = {}
run_max = 0.0
for rank, (nm, p) in enumerate(ps):
    adj = min(1.0, p * (2 - rank))
    run_max = max(run_max, adj)
    holm[nm] = run_max
G["C1"]["R3"] = {"p": p1, "p_holm": holm["C1"], "pass": holm["C1"] <= 0.10,
                 "ties": TIES["C1"], "dist_mdd_pct": {q: float(np.percentile(sh_mdd, q)) for q in (5, 25, 50, 75, 95)}, "actual_mdd": mdd0}
G["C2"]["R3"] = {"p": p2, "p_holm": holm["C2"], "pass": holm["C2"] <= 0.10,
                 "ties": TIES["C2"], "dist_ann_pct": {q: float(np.percentile(sh_ann, q)) for q in (5, 25, 50, 75, 95)}, "actual_ann": ann0}

# R4
lo, hi, _ = window(*WIN["main"])
navH = np.concatenate([[1.0], np.cumprod(1 + R["H"][lo:hi + 1])])
segs = []
peak_i, peak_v, trough_i, trough_v = 0, 1.0, 0, 1.0
for t in range(1, len(navH)):
    v = navH[t]
    if v >= peak_v:
        if trough_v / peak_v - 1 <= -0.20:
            segs.append((peak_i, trough_i))
        peak_i, peak_v, trough_i, trough_v = t, v, t, v
    elif v < trough_v:
        trough_i, trough_v = t, v
if trough_v / peak_v - 1 <= -0.20:
    segs.append((peak_i, trough_i))


def seg_ret(r, a, b):
    # 净值点 a..b 对应收益日 a..b-1（r 的下标从 0 起，净值点 t 是 t 个收益日之后）
    return float(np.prod(1 + r[a:b]) - 1)


crisis = []
for a, b in segs:
    row = {"peak": RET_DATES[lo + a - 1] if a > 0 else CAL[START], "trough": RET_DATES[lo + b - 1]}
    for k in ("H", "B", "C1", "C2"):
        row[k] = seg_ret(R[k][lo:hi + 1], a, b)
    row["contrib_C1"] = math.log(1 + row["C1"]) - math.log(1 + row["B"])
    crisis.append(row)
best = max(range(len(crisis)), key=lambda q: crisis[q]["contrib_C1"])
a, b = segs[best]
keep = np.ones(hi - lo + 1, dtype=bool)
keep[a:b] = False
c1k, bk = R["C1"][lo:hi + 1][keep], R["B"][lo:hi + 1][keep]
G["C1"]["R4"] = {"removed": crisis[best]["peak"] + "→" + crisis[best]["trough"], "mdd_C1": mdd_of(c1k), "mdd_B": mdd_of(bk),
                 "mdd_diff": pp(mdd_of(c1k) - mdd_of(bk))}
G["C1"]["R4"]["pass"] = G["C1"]["R4"]["mdd_diff"] > 0

years = sorted(set(d[:4] for d in RET_DATES[lo:hi + 1]))
yr = {}
for y in years:
    ii = [k for k, d in enumerate(RET_DATES[lo:hi + 1]) if d[:4] == y]
    yr[y] = {k: float(np.prod(1 + R[k][lo:hi + 1][ii]) - 1) for k in ("H", "B", "K", "C1", "C2")}
best_y = max(years, key=lambda y: math.log(1 + yr[y]["C2"]) - math.log(1 + yr[y]["B"]))
keep = np.array([d[:4] != best_y for d in RET_DATES[lo:hi + 1]])
c2k, bk = R["C2"][lo:hi + 1][keep], R["B"][lo:hi + 1][keep]
G["C2"]["R4"] = {"removed_year": best_y, "ann_C2": ann252(c2k), "ann_B": ann252(bk), "ann_diff": pp(ann252(c2k) - ann252(bk))}
G["C2"]["R4"]["pass"] = G["C2"]["R4"]["ann_diff"] > 0

for c, main_keys in (("C1", ("D1", "D2", "D3")), ("C2", ("O1", "O2", "O3"))):
    mains = all(G[c][k]["pass"] for k in main_keys)
    robs = {k: G[c][k]["pass"] for k in ("R1", "R2", "R3", "R4", "R5", "R6")}
    if not mains:
        verdict = "不通过"
    elif all(robs.values()):
        verdict = "历史未证伪"
    else:
        verdict = "部分成立（历史）"
    G[c]["main_pass"] = mains
    G[c]["robust_fail"] = [k for k, v in robs.items() if not v]
    G[c]["verdict"] = verdict

# ---------------- 报告项 ----------------
# 单一市场一栏对 H
SINGLE = {}
for k in ("B", "C1", "C2"):
    s, h = m_[k], m_["H"]
    SINGLE[k] = {"mdd_vs_H": pp(s["mdd"] - h["mdd"]), "ann_vs_H": pp(s["ann"] - h["ann"]), "sharpe_vs_H": s["sharpe"] - h["sharpe"],
                 "D1_10": pp(s["mdd"] - h["mdd"]) >= 10, "D2_-1": pp(s["ann"] - h["ann"]) >= -1.0, "O1_2": pp(s["ann"] - h["ann"]) >= 2.0}

# 期货腿单独（100% 分腿）
sleeve = {}
sl_ls, rr_ls = simulate([t_mix(0.0, wF=1.0, a={"NHCI": s} if s != 0 else {}) for s in DIR], RN)
sl_lo, _ = simulate([t_mix(0.0, wF=1.0, a={"NHCI": 1.0}) if s > 0 else t_mix(0.0, wG=1.0) for s in DIR], RN)
sl_bh, _ = simulate([t_mix(0.0, wF=1.0, a={"NHCI": 1.0})] * M, RN)
sl_bond, _ = simulate([t_mix(0.0, wG=1.0)] * M, RN)
for nm, rr in (("ls", sl_ls), ("lo", sl_lo), ("buyhold", sl_bh), ("bond", sl_bond)):
    sleeve[nm] = {w: stats(rr, *WIN[w]) for w in ("main", "half1", "half2", "r6_2015", "from_2020", "from_2023", "y2008", "y2015", "y2018", "y2022", "from_2024")}
    sl = slice(lo, hi + 1)
    sleeve[nm]["corr_H"] = float(np.corrcoef(rr[sl], R["H"][sl])[0, 1])
    sleeve[nm]["corr_bond"] = float(np.corrcoef(rr[sl], sl_bond[sl])[0, 1]) if nm != "bond" else 1.0
sleeve["months"] = {"long": int((DIR > 0).sum()), "short": int((DIR < 0).sum()), "flat": int((DIR == 0).sum())}
sleeve["max_notional_to_equity_C1"] = RATIO["C1"]
sleeve["max_notional_to_equity_sleeve_ls"] = rr_ls
# 月度相关（月末对月末）：期货腿 vs 沪深 300
for nm, rr in (("ls", sl_ls), ("lo", sl_lo)):
    nav = np.cumprod(1 + rr)
    navh = np.cumprod(1 + R["H"])
    me = [k for k, d in enumerate(RET_DATES) if START + 1 + k in ME_CAL]
    mr = np.diff(np.log(nav[me]))
    mh = np.diff(np.log(navh[me]))
    sleeve[nm]["corr_H_monthly"] = float(np.corrcoef(mr, mh)[0, 1])

# 危机段在 H 下跌月份里期货腿方向
DIRS_BY_MONTH = {CAL[i][:7]: float(DIR[k]) for k, i in enumerate(REB)}

# 数据稳健性：研究页接口替换
NH_API = build_nh("api")
RN_API = {tk: ret(NH_API[tk][0]) for tk in TICKERS}
SIG_API = signals({tk: NH_API[tk][1] for tk in TICKERS}["NHCI"])
DIR_API = np.array([sgn(x) for x in SIG_API])
R_API, _ = run_set(RN_API, DIR_API)
ROBUST_API = {w: {k: stats(R_API[k], *WIN[w]) for k in ("B", "C1", "C2")} for w in ("main", "r6_2015")}
ROBUST_API["dir_changed_months"] = int((DIR_API != DIR).sum())
ROBUST_API["D1"] = pp(ROBUST_API["main"]["C1"]["mdd"] - ROBUST_API["main"]["B"]["mdd"])
ROBUST_API["D2"] = pp(ROBUST_API["main"]["C1"]["ann"] - ROBUST_API["main"]["B"]["ann"])
ROBUST_API["O1"] = pp(ROBUST_API["main"]["C2"]["ann"] - ROBUST_API["main"]["B"]["ann"])
ROBUST_API["O2"] = pp(ROBUST_API["main"]["C2"]["mdd"] - ROBUST_API["main"]["B"]["mdd"])

# ---------------- 探索 ----------------
EXP = {}


def explore(name, desc, tgts, ref="B", ref_t=None):
    r, _ = simulate(tgts, RN)
    rb = R["B"] if ref_t is None else simulate(ref_t, RN)[0]
    row = {"desc": desc}
    for w in ("main", "r6_2015"):
        s, b_ = stats(r, *WIN[w]), stats(rb, *WIN[w])
        row[w] = {"ann": s["ann"], "mdd": s["mdd"], "sharpe": s["sharpe"], "ref_ann": b_["ann"], "ref_mdd": b_["mdd"], "ref_sharpe": b_["sharpe"],
                  "d_ann": pp(s["ann"] - b_["ann"]), "d_mdd": pp(s["mdd"] - b_["mdd"]), "d_sharpe": s["sharpe"] - b_["sharpe"]}
    EXP[name] = row


for L, nm in ((1, "E1a"), (3, "E1b"), (6, "E1c")):
    d = np.array([sgn(x) for x in signals(NHMAP["NHCI"], L)])
    explore(nm, f"C1 回看 {L} 个月", tg_ls(d))

SEC = ["NHAI", "NHMI", "NHECI"]
SECDIR = {tk: np.array([sgn(x) for x in signals(NHMAP[tk])]) for tk in SEC}
explore("E2a", "板块多空（农产品 / 金属 / 能化各 1/3）", [t_mix(0.7, wF=0.3, a={tk: SECDIR[tk][k] * 0.1 for tk in SEC if SECDIR[tk][k] != 0}) for k in range(M)])
e2b = []
for k in range(M):
    pos = [tk for tk in SEC if SECDIR[tk][k] > 0]
    e2b.append(t_mix(0.7, wG=0.1 * (3 - len(pos)), wF=0.1 * len(pos), a={tk: 0.1 for tk in pos}))
explore("E2b", "板块只做多（方向为负的板块那 1/3 放国债）", e2b)
d_ii = np.array([sgn(x) for x in signals(NHMAP["NHII"])])
explore("E3", "工业品 NHII 多空", tg_ls(d_ii, tk="NHII"))
# E4 波动缩放
coef = []
for i in REB:
    rr = RN["NHCI"][i - 59:i + 1]
    sig = rr.std(ddof=1) * math.sqrt(252)
    coef.append(min(1.0, 0.10 / sig))
explore("E4", "波动缩放多空（目标 10%，上限 1 倍）", tg_ls(DIR, coef=coef))
explore("E5a", "C1 分腿 20%（对 80/20 股债）", tg_ls(DIR, w=0.2), ref_t=tg_B(0.8))
explore("E5b", "C1 分腿 50%（对 50/50 股债）", tg_ls(DIR, w=0.5), ref_t=tg_B(0.5))
explore("E6", "70 / 15 国债 / 15 多空趋势", [t_mix(0.7, wG=0.15, wF=0.15, a={"NHCI": s * 0.15} if s != 0 else {}) for s in DIR])
seq = month_end_series(NHMAP["NHCI"])
posm = {ym: k for k, (ym, _) in enumerate(seq)}
d_ma = []
for i in REB:
    k = posm[CAL[i][:7]]
    ma = np.mean([v for _, v in seq[k - 9:k + 1]])
    d_ma.append(1.0 if seq[k][1] > ma else -1.0)
explore("E7", "10 个月均线多空", tg_ls(np.array(d_ma)))
explore("E8", "一直做多南华商品", [t_mix(0.7, wF=0.3, a={"NHCI": 0.3})] * M)
d1 = np.array([sgn(x) for x in signals(NHMAP["NHCI"], 1)])
d_dual = np.array([DIR[k] if DIR[k] == d1[k] else 0.0 for k in range(M)])
explore("E9", "12 个月与 1 个月同向才持仓", tg_ls(d_dual))

# ---------------- 输出 ----------------
OUT = {
    "study": "L-101",
    "spec_commit": "83286442",
    "inputs_sha256": SHA,
    "calendar": {"days": N, "first": CAL[0], "last": CAL[-1], "start": CAL[START], "months": M},
    "costs": {"kappa_stock": KS, "kappa_bond": KB, "kappa_fut": KF, "roll_per_year": RHO, "margin": MARGIN},
    "signal": {"dir_by_month": DIRS_BY_MONTH, "months": sleeve["months"]},
    "table": TAB,
    "lag": TAB_LAG,
    "cost_x2": TAB_X2,
    "gates": G,
    "single_market_vs_H": SINGLE,
    "sleeve": sleeve,
    "crisis": crisis,
    "years": yr,
    "robust_api": ROBUST_API,
    "explore": EXP,
}


def clean(o):
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (np.floating,)):
        return float(o)
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.bool_,)):
        return bool(o)
    return o


(HERE / "results.json").write_text(json.dumps(clean(OUT), ensure_ascii=False, indent=1))
for c in ("C1", "C2"):
    print(c, G[c]["verdict"], "未过：", G[c]["robust_fail"] if G[c]["main_pass"] else [k for k in G[c] if isinstance(G[c][k], dict) and G[c][k].get("pass") is False])
for k in ("H", "B", "K", "C1", "C2"):
    s = TAB["main"][k]
    print(k, f"{s['ann']*100:.2f}% {s['mdd']*100:.2f}% {s['sharpe']:.3f}")
