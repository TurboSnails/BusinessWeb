#!/usr/bin/env python3
"""L-055 预注册 v1 的功效 / 校准（冻结前运行）。

纪律：本脚本**不读取任何 AQR 文件、ETF 或共同基金数据**，不计算任何管理期货或候选的真实收益。
只用：
- Ken French 市场与 RF（`docs/research/trend-1871-2026-11-26/inputs/ff-factors.json`）；
- v2.2 实时档位（`docs/research/robustness-2026-11-25/inputs.json` → realtime[].pageFinal）、
  留出档位（`docs/research/multi-asset-2026-11-25/holdout-tiers.json`）、页面口径月收益（同一 inputs.json → returns）；
- **模拟的**卫星超额收益（参数取文献量级，不从任何管理期货数据估计）。

输出 `calib-results.json`：
1. 真实基准（B0、M13、H）在月末口径各窗口的年化 / 回撤 / 波动 / 夏普与最大回撤起止（允许：只涉及 B0、M13 与大盘）；
   与页面口径（月均价、d+2）的对账。
2. 模拟：H0（卫星费后超额为 0）与 H1 下各门槛、降级条件与「通过」的概率。
   - C1（确认候选）：M13 股票不变 + 卫星补位 min(15%, 1.3 − 股票)；
   - C2（报告项，原拟第二候选）：卫星常驻 15%，股票 = min(M13, 1.15)；
   - E1（报告项，原 SCOPE 的 C2）：v2.2 不加杠杆 + 卫星补位 min(15%, 1 − 股票)。
   C2、E1 降为报告项的理由见 PREREG 第三节（按本文件的模拟结果，冻结前决定，没有读任何管理期货数据）。

口径与 PREREG.md 第四、五节一致。用法：python3 -I calib.py <repo_root>
"""
import json
import math
import sys
from pathlib import Path

import numpy as np

ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[3]
OUT = Path(__file__).resolve().parent / "calib-results.json"

SHARE = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}
CAP_B0, CAP_M13 = 1.0, 1.3
SAT = 0.15
SPREAD = 0.015          # 借款利差（主口径），年
FEE_STRESS_EXTRA = 0.015  # 压力费率 3.0% − 主口径 1.5%
DELTA = 0.0030          # G2 增量门槛（年化，几何）
MDD_TOL_HALF = 0.01     # 子期 / 否决的回撤容差
NW_LAGS = 3
VETO_BAND = -0.0025     # 否决：增量低于 −0.25 个百分点
N_SIM = 2000
SEED = 20261129
MAIN = ("1987-01", "2026-05")
HALF1 = ("1987-01", "2009-12")
HALF2 = ("2010-01", "2026-05")
VETO = ("1929-07", "1972-12")
VETO_CONST_W = 0.70     # 1959-10 前没有档位：B0 侧恒定 0.70（≈ v2.2 1973–2026 平均仓位 0.677 取最近的档）
TIERS_FROM = "1959-10"  # 留出档位 1959-09 起 → 收益月 1959-10 起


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


# ---------- 数据 ----------
kf = json.loads((ROOT / "docs/research/trend-1871-2026-11-26/inputs/ff-factors.json").read_text())
MKT = {m: (x + rf) / 100 for m, x, rf in kf["rows"]}
RF = {m: rf / 100 for m, x, rf in kf["rows"]}
rob = json.loads((ROOT / "docs/research/robustness-2026-11-25/inputs.json").read_text())
TIER_RT = {r["d"]: r["pageFinal"] for r in rob["realtime"]}
hold = json.loads((ROOT / "docs/research/multi-asset-2026-11-25/holdout-tiers.json").read_text())
TIER_HO = dict(hold["tiers"])
PAGE_RET = {m: (spx, cash) for m, spx, cash in rob["returns"]}


def tier_weight(t, lag, table):
    tier = table.get(add_month(t, -lag))
    if tier is None:
        raise KeyError(f"缺档位：收益月 {t} 滞后 {lag}")
    return SHARE[tier]


# ---------- 组合核算 ----------
def port(w, s, rm, rf, rmf=None):
    """w 股票、s 卫星、余下 c = 1 − w − s；c < 0 时按 RF + 利差借款。数组化。"""
    c = 1.0 - w - s
    cash_ret = np.where(c >= 0, rf, rf + SPREAD / 12)
    r = w * rm + c * cash_ret
    if rmf is not None:
        r = r + s * rmf
    return r


def cagr(r):
    return float(np.prod(1 + r) ** (12 / len(r)) - 1)


def cagr_mat(R):  # R: sims × T
    return np.exp(np.log1p(R).sum(axis=1) * 12 / R.shape[1]) - 1


def mdd_mat(R):
    nav = np.cumprod(1 + R, axis=-1)
    nav = np.concatenate([np.ones(nav.shape[:-1] + (1,)), nav], axis=-1)
    peak = np.maximum.accumulate(nav, axis=-1)
    return (nav / peak - 1).min(axis=-1)


def mdd_dates(r, ms):
    nav, peak, pk, worst = 1.0, 1.0, None, (0.0, None, None)
    for t, x in zip(ms, r):
        nav *= 1 + x
        if nav > peak:
            peak, pk = nav, t
        if nav / peak - 1 < worst[0]:
            worst = (nav / peak - 1, pk or "期初", t)
    return {"peak_month_end": worst[1], "trough_month_end": worst[2]}


def stats(r, rf, ms=None):
    r = np.asarray(r)
    ex = r - np.asarray(rf)
    out = {
        "cagr": cagr(r), "mdd": float(mdd_mat(r[None, :])[0]), "vol": float(r.std(ddof=1) * math.sqrt(12)),
        "sharpe": float(ex.mean() / ex.std(ddof=1) * math.sqrt(12)), "months": len(r),
    }
    if ms is not None:
        out["mdd_window"] = mdd_dates(r, ms)
    return out


def nw_p(D):
    """D: sims × T 月度差。单侧 p（均值 > 0），Newey–West Bartlett 权重 NW_LAGS 阶。"""
    T = D.shape[1]
    mu = D.mean(axis=1)
    e = D - mu[:, None]
    v = (e * e).sum(axis=1) / T
    for L in range(1, NW_LAGS + 1):
        g = (e[:, L:] * e[:, :-L]).sum(axis=1) / T
        v = v + 2 * (1 - L / (NW_LAGS + 1)) * g
    t = mu / np.sqrt(v / T)
    return 0.5 * np.vectorize(math.erfc)(t / math.sqrt(2))


# ---------- 真实基准（只涉及 B0、M13、H） ----------
def base_arrays(win, lag=1, table=None, const_before=None):
    ms = months(*win)
    w = []
    for t in ms:
        if const_before is not None and t < const_before[0]:
            w.append(const_before[1])
        else:
            w.append(tier_weight(t, lag, table or TIER_RT))
    return ms, np.array(w), np.array([MKT[t] for t in ms]), np.array([RF[t] for t in ms])


bench = {}
for name, win, lag in [("main", MAIN, 1), ("half1", HALF1, 1), ("half2", HALF2, 1), ("main_late", MAIN, 2)]:
    ms, w, rm, rf = base_arrays(win, lag)
    bench[name] = {
        "window": list(win), "lag": lag,
        "B0": stats(port(w, 0, rm, rf), rf, ms),
        "M13": stats(port(np.minimum(CAP_M13, 1.3 * w), 0, rm, rf), rf, ms),
        "H": stats(rm, rf, ms),
        "B0_avg_equity": float(w.mean()),
        "share_offense": float((w == 1.0).mean()),
        "avg_sat_C1": float(np.minimum(SAT, CAP_M13 - np.minimum(CAP_M13, 1.3 * w)).mean()),
        "avg_sat_E1": float(np.minimum(SAT, CAP_B0 - w).mean()),
        "avg_equity_C2": float(np.minimum(np.minimum(CAP_M13, 1.3 * w), CAP_M13 - SAT).mean()),
        "avg_equity_M13": float(np.minimum(CAP_M13, 1.3 * w).mean()),
    }
# 否决窗口（1959-10 前恒定 0.70，之后留出档位）
ms, w, rm, rf = base_arrays(VETO, 1, TIER_HO, (TIERS_FROM, VETO_CONST_W))
bench["veto"] = {
    "window": list(VETO), "const_before": TIERS_FROM, "const_w": VETO_CONST_W,
    "B0": stats(port(w, 0, rm, rf), rf, ms), "M13": stats(port(np.minimum(CAP_M13, 1.3 * w), 0, rm, rf), rf, ms),
    "H": stats(rm, rf, ms),
}
# 页面口径对账（月均价 + 股息率/12，现金 3 个月国库券，d+2；借款 = 现金 + 1.5%）
ms = months(*MAIN)
w = np.array([tier_weight(t, 2, TIER_RT) for t in ms])
rm = np.array([PAGE_RET[t][0] for t in ms])
cash = np.array([PAGE_RET[t][1] for t in ms])
bench["page_basis_main"] = {
    "note": "页面口径（标普月均价、TB3MS、信号月 d → d+2）只作对账；候选不在此口径计算（与月末卫星收益错位半个月）",
    "B0": stats(port(w, 0, rm, cash), cash), "M13": stats(port(np.minimum(CAP_M13, 1.3 * w), 0, rm, cash), cash),
    "H": stats(rm, cash),
}


# ---------- 模拟 ----------
def sat_excess(rng, n, z, mu, rho, shape, mu2=None, split=None):
    """卫星费后超额收益（对 RF），sims × T。σ = 10%/年。"""
    eps = rng.standard_normal((n, len(z)))
    if shape == "smile":
        core = 0.4 * (z ** 2 - 1) / math.sqrt(2)
        sh = core[None, :] + math.sqrt(1 - 0.16) * eps
    else:
        sh = rho * z[None, :] + math.sqrt(1 - rho ** 2) * eps
    m = np.full(len(z), mu / 12)
    if mu2 is not None:
        m[split:] = mu2 / 12
    return m[None, :] + 0.10 / math.sqrt(12) * sh


def zscore(rm, rf):
    ex = rm - rf
    return (ex - ex.mean()) / ex.std(ddof=1)


SCEN = [
    ("H0_rho0", 0.0, 0.0, "lin", None),
    ("H0_rho-0.3", 0.0, -0.3, "lin", None),
    ("H0_rho+0.2", 0.0, 0.2, "lin", None),
    ("H0_smile", 0.0, 0.0, "smile", None),
    ("H1_mu1_rho0", 0.01, 0.0, "lin", None),
    ("H1_mu2_rho0", 0.02, 0.0, "lin", None),
    ("H1_mu3_rho0", 0.03, 0.0, "lin", None),
    ("H1_mu5_rho0", 0.05, 0.0, "lin", None),
    ("H1_mu3_rho-0.3", 0.03, -0.3, "lin", None),
    ("H1_mu3_smile", 0.03, 0.0, "smile", None),
    ("decay_mu5_then0", 0.05, 0.0, "lin", 0.0),
    ("decay_mu5_then2", 0.05, 0.0, "lin", 0.02),
]

msM = months(*MAIN)
split = msM.index(HALF2[0])
wM = np.array([tier_weight(t, 1, TIER_RT) for t in msM])
wL = np.array([tier_weight(t, 2, TIER_RT) for t in msM])
rmM = np.array([MKT[t] for t in msM])
rfM = np.array([RF[t] for t in msM])
zM = zscore(rmM, rfM)
years = np.array([int(t[:4]) for t in msM])
msV, wV, rmV, rfV = base_arrays(VETO, 1, TIER_HO, (TIERS_FROM, VETO_CONST_W))
zV = zscore(rmV, rfV)

def m13(w):
    return np.minimum(CAP_M13, 1.3 * w)


# 每个候选返回 (基准股票仓位, 候选股票仓位, 候选卫星仓位)；基准不含卫星。
CANDS = {
    # C1 补位：M13 股票不变，卫星 = min(15%, 1.3 − 股票)，进攻档为 0
    "C1": lambda w: (m13(w), m13(w), np.minimum(SAT, CAP_M13 - m13(w))),
    # C2 常驻：卫星恒为 15%，股票 = min(M13, 1.15)（只有进攻档从 1.30 降到 1.15）
    "C2": lambda w: (m13(w), np.minimum(m13(w), CAP_M13 - SAT), np.full_like(w, SAT)),
    # E1（只报告）：v2.2 不加杠杆 + 卫星补位 min(15%, 1 − 股票)
    "E1": lambda w: (w, w, np.minimum(SAT, CAP_B0 - w)),
}
CONFIRM = ("C1",)  # 确认族；C2、E1 为报告项


def drop_best_two_years(Rc, Rb):
    """去掉年度增量（几何）最大的两个日历年后的全期年化增量。"""
    uy = np.unique(years)
    inc = np.stack([np.log1p(Rc[:, years == y]).sum(1) - np.log1p(Rb[:, years == y]).sum(1) for y in uy], axis=1)
    top2 = np.argsort(-inc, axis=1)[:, :2]
    keep_mask = np.ones((Rc.shape[0], len(years)), bool)
    for j in range(2):
        yy = uy[top2[:, j]]
        keep_mask &= years[None, :] != yy[:, None]
    n = keep_mask.sum(1)
    gc = np.exp((np.log1p(Rc) * keep_mask).sum(1) * 12 / n) - 1
    gb = np.exp((np.log1p(Rb) * keep_mask).sum(1) * 12 / n) - 1
    return gc - gb


def run_scenario(rng, mu, rho, shape, mu2):
    xM = sat_excess(rng, N_SIM, zM, mu, rho, shape, mu2, split)
    xV = sat_excess(rng, N_SIM, zV, mu, rho, shape)  # 否决窗口用全期 μ（衰减情形下取前段 μ）
    out, pvals = {}, {}
    H_c, H_m = cagr(rmM), float(mdd_mat(rmM[None, :])[0])
    H1c, H1m = cagr(rmM[:split]), float(mdd_mat(rmM[None, :split])[0])
    H2c, H2m = cagr(rmM[split:]), float(mdd_mat(rmM[None, split:])[0])
    for name, f in CANDS.items():
        wb, we, s = f(wM)
        Rb = port(wb, 0, rmM, rfM)[None, :].repeat(N_SIM, 0)
        Rc = port(we[None, :], s[None, :], rmM[None, :], rfM[None, :], rfM[None, :] + xM)
        Rs = port(we[None, :], s[None, :], rmM[None, :], rfM[None, :], rfM[None, :] + xM - FEE_STRESS_EXTRA / 12)
        cb, cc, cs = cagr_mat(Rb), cagr_mat(Rc), cagr_mat(Rs)
        mb, mc, ms_ = mdd_mat(Rb), mdd_mat(Rc), mdd_mat(Rs)
        d = cc - cb
        g1 = (cc > H_c) & (mc > H_m)
        g2_point = (d >= DELTA)
        g2_mdd = mc >= mb  # 全期回撤不深于基准（容差 0）
        g2_mdd_tol1 = mc >= mb - 0.01
        pvals[name] = nw_p(Rc - Rb)
        # 子期
        h_ok = np.ones(N_SIM, bool)
        for a, b in [(0, split), (split, len(msM))]:
            dc = cagr_mat(Rc[:, a:b]) - cagr_mat(Rb[:, a:b])
            dm = mdd_mat(Rc[:, a:b]) - mdd_mat(Rb[:, a:b])
            h_ok &= (dc > 0) & (dm >= -MDD_TOL_HALF)
        g5 = (cs > H_c) & (ms_ > H_m) & (cs - cb > 0)
        # D1 晚一个月
        wbL, weL, sL = f(wL)
        RbL = port(wbL, 0, rmM, rfM)[None, :]
        RcL = port(weL[None, :], sL[None, :], rmM[None, :], rfM[None, :], rfM[None, :] + xM)
        d1 = ~((cagr_mat(RcL) - cagr_mat(RbL) > 0) & (cagr_mat(RcL) > H_c) & (mdd_mat(RcL) > H_m))
        # D2 否决（1929-07 至 1972-12）
        wbV, weV, sV = f(wV)
        RbV = port(wbV, 0, rmV, rfV)[None, :]
        RcV = port(weV[None, :], sV[None, :], rmV[None, :], rfV[None, :], rfV[None, :] + xV)
        d2 = ((cagr_mat(RcV) - cagr_mat(RbV)) < VETO_BAND) | ((mdd_mat(RcV) - mdd_mat(RbV)) < -MDD_TOL_HALF)
        # D3 集中度
        d3 = drop_best_two_years(Rc, Rb) <= 0
        out[name] = dict(d=d, g1=g1, g2_point=g2_point, g2_mdd=g2_mdd, g2_mdd_tol1=g2_mdd_tol1, g4=h_ok, g5=g5,
                         d1=d1, d2=d2, d3=d3,
                         sub_vs_market=[(cagr_mat(Rc[:, :split]) > H1c) & (mdd_mat(Rc[:, :split]) > H1m),
                                        (cagr_mat(Rc[:, split:]) > H2c) & (mdd_mat(Rc[:, split:]) > H2m)])
    # 确认族只有 C1（单侧 α = 0.05）；C2、E1 只报告，同样按 0.05 记录以便比较
    holm = {k: pvals[k] <= 0.05 for k in CANDS}
    res = {}
    for name, o in out.items():
        # v2（manager 2026-11-29 裁定）：G2 的回撤条件为「不深于 M13 超过 1 个百分点」；容差 0 只报告
        g2 = o["g2_point"] & o["g2_mdd_tol1"] & holm[name]
        g2_tol0 = o["g2_point"] & o["g2_mdd"] & holm[name]
        clean = ~(o["d1"] | o["d2"] | o["d3"])
        passed = o["g1"] & g2 & o["g4"] & o["g5"] & clean
        q = np.quantile(o["d"], [0.05, 0.5, 0.95])
        res[name] = {
            "dCAGR_pp_q05_q50_q95": [round(float(x) * 100, 3) for x in q],
            "P_G1_vs_market": float(o["g1"].mean()),
            "P_G2_point_delta": float(o["g2_point"].mean()),
            "P_G2_mdd_not_deeper": float(o["g2_mdd"].mean()),
            "P_G2_mdd_tol1pp": float(o["g2_mdd_tol1"].mean()),
            "P_G2_p_le_005": float(holm[name].mean()),
            "P_G2": float(g2.mean()),
            "P_G2_tol0_report": float(g2_tol0.mean()),
            "P_G3_halves": float(o["g4"].mean()),
            "P_G4_stress": float(o["g5"].mean()),
            "P_D1_late_trigger": float(o["d1"].mean()),
            "P_D2_veto_trigger": float(o["d2"].mean()),
            "P_D3_concentration_trigger": float(o["d3"].mean()),
            "P_pass": float(passed.mean()),
            "P_pass_tol0_report": float((o["g1"] & g2_tol0 & o["g4"] & o["g5"] & clean).mean()),
            "P_pass_delta0": float((o["g1"] & (o["d"] > 0) & o["g2_mdd_tol1"] & holm[name] & o["g4"] & o["g5"] & clean).mean()),
            "P_pass_delta0.2": float((o["g1"] & (o["d"] >= 0.002) & o["g2_mdd_tol1"] & holm[name] & o["g4"] & o["g5"] & clean).mean()),
            "P_pass_without_D3": float((o["g1"] & g2 & o["g4"] & o["g5"] & ~(o["d1"] | o["d2"])).mean()),
            "P_sub_vs_market_half1": float(o["sub_vs_market"][0].mean()),
            "P_sub_vs_market_half2": float(o["sub_vs_market"][1].mean()),
        }
    return res


rng = np.random.default_rng(SEED)
sims = {}
for name, mu, rho, shape, mu2 in SCEN:
    sims[name] = {"mu": mu, "rho": rho, "shape": shape, "mu_after_2010": mu2, **run_scenario(rng, mu, rho, shape, mu2)}

result = {
    "note": "不读 AQR / ETF 数据；卫星为模拟。真实数字只涉及 B0、M13、H（KF 市场）。",
    "inputs": {
        "ff_factors": "docs/research/trend-1871-2026-11-26/inputs/ff-factors.json",
        "robustness_inputs": "docs/research/robustness-2026-11-25/inputs.json",
        "holdout_tiers": "docs/research/multi-asset-2026-11-25/holdout-tiers.json",
    },
    "params": {"sat": SAT, "spread": SPREAD, "delta": DELTA, "mdd_tol_full_g2": 0.01, "mdd_tol_half": MDD_TOL_HALF, "nw_lags": NW_LAGS,
               "veto_band": VETO_BAND, "n_sim": N_SIM, "seed": SEED, "sigma_sat": 0.10,
               "windows": {"main": MAIN, "half1": HALF1, "half2": HALF2, "veto": VETO}},
    "bench": bench,
    "sims": sims,
}
OUT.write_text(json.dumps(result, ensure_ascii=False, indent=1))
print(json.dumps(bench, ensure_ascii=False, indent=1)[:6000])
for k, v in sims.items():
    print(k, {c: {kk: vv for kk, vv in v[c].items() if kk in ("dCAGR_pp_q05_q50_q95", "P_G1_vs_market", "P_G2", "P_G4_stress",
                                                             "P_G3_halves", "P_D1_late_trigger", "P_D2_veto_trigger", "P_D3_concentration_trigger",
                                                             "P_pass", "P_pass_tol0_report", "P_G2_mdd_not_deeper", "P_G2_p_le_005")}
              for c in ("C1", "C2", "E1")})
