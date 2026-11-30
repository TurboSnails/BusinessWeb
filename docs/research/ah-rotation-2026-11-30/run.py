"""L-100 主实现：A / H 股同股不同价轮动（按 SPEC.md，冻结提交 6391b160）。
用法：research-py/.venv/bin/python run.py  → results.json
"""
import gzip, hashlib, json, os
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
K_DIV = 1.19
KAPPA = 0.0030
C2_DRAG = 0.0030
SEED = 20261130


# ---------- 读快照 ----------
def load():
    raw = gzip.open(os.path.join(HERE, "inputs.json.gz")).read()
    man = json.load(open(os.path.join(HERE, "inputs-manifest.json")))
    assert hashlib.sha256(raw).hexdigest() == man["_file"]["inputs.json.gz_sha256_uncompressed"], "快照哈希不符"
    return json.loads(raw), man


X, MAN = load()


def S(key):
    r = X[key]
    return pd.Series([float(v) for _, v in r], index=pd.to_datetime([d for d, _ in r])).sort_index()


def month_end(s):
    return s.groupby(s.index.to_period("M")).last()


def mid_month(s):
    """每月 15 日或之前最后一个有值日。"""
    s2 = s[s.index.day <= 15]
    return s2.groupby(s2.index.to_period("M")).last()


def fred_monthly(key):
    s = S(key)
    m = pd.Series(s.values, index=s.index.to_period("M"))
    idx = pd.period_range(m.index.min(), "2026-12", freq="M")
    return m.reindex(idx).ffill()


# ---------- 原始序列 ----------
d_ahxa, d_ahxh, d_hsahp, d_hscahsi = S("em_ahxa"), S("em_ahxh"), S("em_hsahp"), S("em_hscahsi")
d_tr50, d_p50, d_hscei = S("csi_h00016"), S("csi_000016"), S("em_hscei")
d_cn, d_hk = S("fred_dexchus"), S("fred_dexhkus")
IR = fred_monthly("fred_ir3tib01cnm156n")


def patch_dec2014(m_a, m_h, m_s):
    """SPEC 第 2 节：2014-12 月末缺口补值。"""
    d0, d1 = pd.Timestamp("2014-12-18"), pd.Timestamp("2014-12-31")
    r50 = d_p50.loc[d1] / d_p50.loc[d0]
    rce = d_hscei.loc[d1] / d_hscei.loc[d0]
    hk0, hk1 = d_hk.loc[d0], d_hk.loc[d1]
    p = pd.Period("2014-12", "M")
    assert m_a.index.get_loc(p) is not None
    m_a = m_a.copy(); m_h = m_h.copy(); m_s = m_s.copy()
    m_a.loc[p] = d_ahxa.loc[d0] * r50
    m_h.loc[p] = d_ahxh.loc[d0] * rce
    m_s.loc[p] = d_hscahsi.loc[d0] * rce * hk0 / hk1
    return m_a, m_h, m_s


def build(sampler, patch=True):
    """返回月度 DataFrame：rA, rH, rS（未扣 C2 费）, dA, dH, 价格收益等。sampler = month_end 或 mid_month。"""
    a, h, s = sampler(d_ahxa), sampler(d_ahxh), sampler(d_hscahsi)
    if patch:
        a, h, s = patch_dec2014(a, h, s)
    ap = sampler(d_hsahp)
    tr, pr = sampler(d_tr50), sampler(d_p50)
    cn, hk = sampler(d_cn), sampler(d_hk)
    idx = pd.period_range("2006-01", "2026-11", freq="M")
    df = pd.DataFrame({"a": a, "h": h, "s": s, "ap": ap, "tr": tr, "pr": pr, "cn": cn, "hk": hk}).reindex(idx)
    df["x"] = df.cn / df.hk  # 人民币 / 港元
    out = pd.DataFrame(index=idx)
    out["dA"] = (df.tr / df.tr.shift(1)) / (df.pr / df.pr.shift(1)) - 1
    out["dH"] = out.dA * df.ap.shift(1) / 100
    out["pa"] = df.a / df.a.shift(1) - 1
    out["ph"] = df.h / df.h.shift(1)  # 港元价格比
    out["ps"] = df.s / df.s.shift(1)
    out["fx_h"] = df.x / df.x.shift(1)
    out["fx_s"] = df.cn / df.cn.shift(1)
    out["ap"] = df.ap
    return out


def basket_returns(b, k=K_DIV, h_tax=0.0, scale_h=True, drag=C2_DRAG):
    dH = b.dH if scale_h else b.dA
    rA = b.pa + k * b.dA
    rH = (b.ph + k * dH * (1 - h_tax)) * b.fx_h - 1
    dS = np.maximum(b.dA, dH)
    rS = (b.ps + k * dS) * b.fx_s - 1 - drag / 12
    return rA, rH, rS


# 主口径
BM = build(month_end)
rA, rH, rS = basket_returns(BM)
rM = 0.5 * rA + 0.5 * rH
CASH = (IR.shift(1) / 1200).reindex(BM.index)


# ---------- 统计 ----------
def P(a, b):
    return pd.period_range(a, b, freq="M")


def cagr(r):
    r = np.asarray(r, float)
    return float(np.prod(1 + r) ** (12 / len(r)) - 1)


def mdd(r):
    nav = np.cumprod(1 + np.asarray(r, float))
    nav = np.concatenate([[1.0], nav])
    return float((nav / np.maximum.accumulate(nav) - 1).min())


def sharpe(r, c):
    r = np.asarray(r, float); c = np.asarray(c, float)
    return float((r - c).mean() / r.std(ddof=1) * np.sqrt(12))


def stats(r, w):
    rr = r.loc[w]
    assert rr.notna().all(), ("缺值", rr[rr.isna()].index[:3])
    return {"cagr": cagr(rr), "mdd": mdd(rr), "sharpe": sharpe(rr, CASH.loc[w]), "vol": float(rr.std(ddof=1) * np.sqrt(12)),
            "n": int(len(rr))}


def pick_B(rA_, rH_, w):
    return ("A", rA_) if cagr(rA_.loc[w]) >= cagr(rH_.loc[w]) else ("H", rH_)


# ---------- C1 ----------
def expanding_q(ap_m, start="2006-01", min_n=24):
    v = ap_m.loc[pd.Period(start, "M"):].dropna()
    q = {}
    vals = v.values
    for i, p in enumerate(v.index):
        if i + 1 >= min_n:
            q[p] = float((vals[: i + 1] <= vals[i]).sum() / (i + 1))
    return pd.Series(q)


def rolling_q(ap_m, n=60):
    v = ap_m.dropna(); vals = v.values; q = {}
    for i, p in enumerate(v.index):
        if i + 1 >= n:
            win = vals[i + 1 - n: i + 1]
            q[p] = float((win <= vals[i]).sum() / n)
    return pd.Series(q)


def state_from_q(q, hi=0.70, lo=0.30):
    return q.apply(lambda x: 1.0 if x >= hi else (0.0 if x <= lo else 0.5))


def rotation(w_sig, rA_, rH_, w, lag=1, kappa=KAPPA):
    """w_sig：月末 t 的目标 H 权重（作用于 t+lag 月）。返回主窗口收益序列与权重。"""
    wt = w_sig.copy(); wt.index = wt.index + lag
    wt = wt.reindex(w)
    assert wt.notna().all(), "权重缺值"
    turn = wt.diff().abs().fillna(0.0)
    r = wt * rH_.loc[w] + (1 - wt) * rA_.loc[w] - kappa * turn
    return r, wt


def rot_from_array(wv, rAv, rHv, kappa=KAPPA):
    turn = np.concatenate([[0.0], np.abs(np.diff(wv))])
    return wv * rHv + (1 - wv) * rAv - kappa * turn


AP = BM.ap
Q = expanding_q(AP)
W1 = state_from_q(Q)
WIN1 = P("2008-01", "2026-10")
WIN2 = P("2013-08", "2026-10")
H1 = (P("2008-01", "2017-05"), P("2017-06", "2026-10"))
H2 = (P("2013-08", "2020-02"), P("2020-03", "2026-10"))
R6W = P("2015-01", "2026-10")

rC1, wC1 = rotation(W1, rA, rH, WIN1)
rC1 = rC1.reindex(BM.index)
rC2 = rS.copy()


def gates(name, rC, w, halves, rC_late, w_late, rA_late, rH_late, rC_cost2, p_r3):
    out = {}
    bn, rB = pick_B(rA, rH, w)
    sC, sB, sA, sH, sM = (stats(x, w) for x in (rC, rB, rA, rH, rM))
    out["B"] = bn
    out["main"] = {"C": sC, "B": sB, "A": sA, "H": sH, "M": sM}
    o1 = sC["cagr"] - sB["cagr"]; o2 = sC["mdd"] - sB["mdd"]
    out["O1"] = {"diff": o1, "pass": o1 >= 0.02}
    out["O2"] = {"diff": o2, "pass": o2 >= -0.03}
    out["O3"] = {"C": sC["sharpe"], "max_AH": max(sA["sharpe"], sH["sharpe"]), "pass": sC["sharpe"] >= max(sA["sharpe"], sH["sharpe"])}
    out["O4"] = {"diff": sC["cagr"] - sM["cagr"], "pass": sC["cagr"] > sM["cagr"]}
    # R1
    r1 = []
    for hw in halves:
        bn_h, rB_h = pick_B(rA, rH, hw)
        c, b = stats(rC, hw), stats(rB_h, hw)
        r1.append({"window": [str(hw[0]), str(hw[-1])], "B": bn_h, "C": c, "Bs": b, "d_cagr": c["cagr"] - b["cagr"],
                   "d_mdd": c["mdd"] - b["mdd"], "pass": (c["cagr"] - b["cagr"] > 0) and (c["mdd"] - b["mdd"] >= -0.06)})
    out["R1"] = {"halves": r1, "pass": all(x["pass"] for x in r1)}
    # R2
    bn2, rB2 = pick_B(rA_late, rH_late, w_late)
    c2, b2 = stats_any(rC_late, w_late), stats_any(rB2, w_late)
    out["R2"] = {"window": [str(w_late[0]), str(w_late[-1])], "B": bn2, "C": c2, "Bs": b2, "d_cagr": c2["cagr"] - b2["cagr"],
                 "d_mdd": c2["mdd"] - b2["mdd"], "pass": (c2["cagr"] - b2["cagr"] >= 0.02) and (c2["mdd"] - b2["mdd"] >= -0.03)}
    # R3 p（外部算好）
    out["R3"] = p_r3
    # R4
    d = np.log1p(rC.loc[w]) - np.log1p(rB.loc[w])
    by = d.groupby(d.index.year).sum()
    best = int(by.idxmax())
    keep = [p for p in w if p.year != best]
    c4, b4 = cagr(rC.loc[keep]), cagr(rB.loc[keep])
    out["R4"] = {"best_year": best, "best_year_dlog": float(by.max()), "d_cagr": c4 - b4, "pass": c4 - b4 > 0,
                 "by_year_dlog": {int(k): float(v) for k, v in by.items()}}
    # R5
    c5 = stats(rC_cost2, w)
    out["R5"] = {"C": c5, "d_cagr": c5["cagr"] - sB["cagr"], "d_mdd": c5["mdd"] - sB["mdd"],
                 "pass": (c5["cagr"] - sB["cagr"] >= 0.02) and (c5["mdd"] - sB["mdd"] >= -0.03)}
    # R6
    w6 = [p for p in R6W if p in set(w)]
    w6 = pd.PeriodIndex(w6, freq="M")
    bn6, rB6 = pick_B(rA, rH, w6)
    c6, b6 = stats(rC, w6), stats(rB6, w6)
    out["R6"] = {"window": [str(w6[0]), str(w6[-1])], "B": bn6, "C": c6, "Bs": b6, "d_cagr": c6["cagr"] - b6["cagr"],
                 "d_mdd": c6["mdd"] - b6["mdd"], "pass": (c6["cagr"] - b6["cagr"] > 0) and (c6["mdd"] - b6["mdd"] >= -0.06)}
    rec = {}
    for lab, a in (("2020", "2020-01"), ("2023", "2023-01")):
        ww = P(a, "2026-10")
        rec[lab] = {k: stats(v, ww) for k, v in (("C", rC), ("A", rA), ("H", rH), ("M", rM))}
    out["recent"] = rec
    out["main_pass"] = all(out[k]["pass"] for k in ("O1", "O2", "O3", "O4"))
    out["robust_pass"] = {k: out[k]["pass"] for k in ("R1", "R2", "R3", "R4", "R5", "R6")}
    if not out["main_pass"]:
        out["verdict"] = "不通过"
    elif all(out["robust_pass"].values()):
        out["verdict"] = "历史未证伪"
    else:
        out["verdict"] = "部分成立（历史）"
    return out


def stats_any(r, w):
    rr = r.loc[w]
    assert rr.notna().all()
    c = CASH_ANY.loc[w]
    return {"cagr": cagr(rr), "mdd": mdd(rr), "sharpe": sharpe(rr, c), "n": int(len(rr))}


CASH_ANY = CASH

# ---------- R2 ----------
# C1：信号晚一个月（窗口 2008-02 起，见 CLARIFY-1）
WIN1_LATE = P("2008-02", "2026-10")
rC1_late, _ = rotation(W1, rA, rH, WIN1_LATE, lag=2)
rC1_late = rC1_late.reindex(BM.index)
# C2：取样日改为月中
BMID = build(mid_month, patch=False)
rA_mid, rH_mid, rS_mid = basket_returns(BMID)
CASH_MID = (IR.shift(1) / 1200).reindex(BMID.index)
# SPEC：收益期 2013-08-15 至 2026-10-15，期以当月 15 日结束 → 期 2013-09 … 2026-10（158 期；SPEC 写的「159 期」是算术笔误，见 CLARIFY-1）
WIN2_MID = P("2013-09", "2026-10")


# ---------- R3 ----------
def r3_c1():
    wv = wC1.values; rAv = rA.loc[WIN1].values; rHv = rH.loc[WIN1].values
    c0 = cagr(rot_from_array(wv, rAv, rHv)); n = len(wv)
    ks = range(12, n - 12 + 1)
    cs = np.array([cagr(rot_from_array(np.roll(wv, k), rAv, rHv)) for k in ks])
    p = (1 + int((cs >= c0).sum())) / (len(cs) + 1)
    return {"stat": c0, "K": len(cs), "p": p, "placebo_median": float(np.median(cs))}


def stationary_boot(d, B=10000, L=12, seed=SEED):
    rng = np.random.default_rng(seed)
    n = len(d); pr = 1.0 / L
    means = np.empty(B)
    for b in range(B):
        idx = np.empty(n, dtype=int)
        idx[0] = rng.integers(n)
        jumps = rng.random(n) < pr
        starts = rng.integers(n, size=n)
        for t in range(1, n):
            idx[t] = starts[t] if jumps[t] else (idx[t - 1] + 1) % n
        means[b] = d[idx].mean()
    return means


def r3_c2():
    bn, rB = pick_B(rA, rH, WIN2)
    d = (np.log1p(rC2.loc[WIN2]) - np.log1p(rB.loc[WIN2])).values
    m = stationary_boot(d)
    dbar = float(d.mean())
    p = (1 + int(((m - dbar) >= dbar).sum())) / (len(m) + 1)
    return {"dbar": dbar, "B_label": bn, "p": p}


r3a, r3b = r3_c1(), r3_c2()
ps = [r3a["p"], r3b["p"]]
order = np.argsort(ps)
adj = [0.0, 0.0]; run = 0.0
for rank, i in enumerate(order):
    run = max(run, min(1.0, ps[i] * (2 - rank)))
    adj[i] = run
r3a.update({"p_holm": adj[0], "pass": adj[0] <= 0.10})
r3b.update({"p_holm": adj[1], "pass": adj[1] <= 0.10})

# R5 序列
rC1_c2, _ = rotation(W1, rA, rH, WIN1, kappa=2 * KAPPA)
rC1_c2 = rC1_c2.reindex(BM.index)
_, _, rS_c2 = basket_returns(BM, drag=2 * C2_DRAG)

CASH_ANY = CASH
G1 = gates("C1", rC1, WIN1, H1, rC1_late, WIN1_LATE, rA, rH, rC1_c2, r3a)
CASH_ANY = CASH_MID
G2 = gates("C2", rC2, WIN2, H2, rS_mid, WIN2_MID, rA_mid, rH_mid, rS_c2, r3b)
CASH_ANY = CASH


# ---------- 报告项 ----------
def seg(r, w):
    rr = r.loc[w]
    return {"cum": float(np.prod(1 + rr) - 1), "mdd": mdd(rr), "n": int(len(rr))}


def annual(r, w):
    rr = r.loc[w]
    return {int(y): float(np.prod(1 + g) - 1) for y, g in rr.groupby(rr.index.year)}


SEGS = {
    "沪港通前 2008-01–2014-10": P("2008-01", "2014-10"),
    "沪港通后 2014-11–2026-10": P("2014-11", "2026-10"),
    "深港通后 2016-12–2026-10": P("2016-12", "2026-10"),
    "2008 全球危机": P("2008-01", "2008-12"),
    "2014-07–2015-05 A 股牛市": P("2014-07", "2015-05"),
    "2015-06–2016-02 A 股股灾": P("2015-06", "2016-02"),
    "2021-02–2022-10 港股暴跌": P("2021-02", "2022-10"),
    "2023 全年": P("2023-01", "2023-12"),
    "2015 年起": P("2015-01", "2026-10"),
    "2020 年起": P("2020-01", "2026-10"),
    "2023 年起": P("2023-01", "2026-10"),
}
rep = {}
rep["segments"] = {}
for k, w in SEGS.items():
    row = {"A": seg(rA, w), "H": seg(rH, w), "M": seg(rM, w), "C1": seg(rC1, w)}
    if w[0] >= WIN2[0]:
        row["C2"] = seg(rC2, w)
    rep["segments"][k] = row
rep["annual"] = {"A": annual(rA, WIN1), "H": annual(rH, WIN1), "M": annual(rM, WIN1), "C1": annual(rC1, WIN1),
                 "C2": annual(rC2, WIN2)}
occ = wC1.value_counts(normalize=True).to_dict()
rep["c1_states"] = {"H": float(occ.get(1.0, 0)), "half": float(occ.get(0.5, 0)), "A": float(occ.get(0.0, 0)),
                    "switches_per_year": float((wC1.diff().abs() > 0).sum() / (len(wC1) / 12)),
                    "path": [[str(p), float(v)] for p, v in wC1.items()]}
q_main = Q.reindex(P("2007-12", "2026-09"))
rep["c1_q"] = [[str(p), float(v)] for p, v in q_main.items()]
rep["hsahp_month_end"] = [[str(p), float(v)] for p, v in AP.loc[P("2006-01", "2026-10")].items()]
# 状态拆分超额
bn1, rB1 = pick_B(rA, rH, WIN1)
ex = (rC1.loc[WIN1] - rB1.loc[WIN1])
rep["c1_excess_by_state"] = {str(s): {"months": int((wC1 == s).sum()), "mean_monthly_excess": float(ex[wC1 == s].mean())}
                             for s in (1.0, 0.5, 0.0) if (wC1 == s).sum() > 0}
# C2 回溯与全期
WBACK = P("2006-02", "2013-07"); WFULL = P("2006-02", "2026-10")
rep["c2_backfill"] = {lab: {k: stats(v, w) for k, v in (("C2", rC2), ("A", rA), ("H", rH), ("M", rM))}
                      for lab, w in (("2006-02–2013-07 回溯", WBACK), ("2006-02–2026-10 全期", WFULL))}
# 股息代理敏感性
sens = {}
for lab, kw in (("a_不含股息", dict(k=0.0)), ("b_k=1", dict(k=1.0)), ("c_H股息扣20%", dict(h_tax=0.20)),
                ("d_H股息不放大", dict(scale_h=False))):
    a_, h_, s_ = basket_returns(BM, **kw)
    if lab == "c_H股息扣20%":
        # C2 的股息大部分来自 H 股：按月报 H 股权重近似，C2 股息同样扣 20%
        s_ = (BM.ps + kw.get("k", K_DIV) * np.maximum(BM.dA, BM.dH) * 0.8) * BM.fx_s - 1 - C2_DRAG / 12
    c1_, _ = rotation(W1, a_, h_, WIN1)
    row = {}
    for nm, rc, w in (("C1", c1_.reindex(BM.index), WIN1), ("C2", s_, WIN2)):
        bn_, rb_ = pick_B(a_, h_, w)
        row[nm] = {"B": bn_, "C_cagr": cagr(rc.loc[w]), "B_cagr": cagr(rb_.loc[w]), "d_cagr": cagr(rc.loc[w]) - cagr(rb_.loc[w]),
                   "d_mdd": mdd(rc.loc[w]) - mdd(rb_.loc[w]), "O1_pass": cagr(rc.loc[w]) - cagr(rb_.loc[w]) >= 0.02}
    sens[lab] = row
rep["dividend_sensitivity"] = sens
# 股息锚点
dS = np.maximum(BM.dA, BM.dH) * K_DIV
fs = MAN["_factsheet"]
yrs = (pd.Timestamp("2026-10-30") - pd.Timestamp("2006-01-03")).days / 365.25
rep["c2_dividend_anchor"] = {
    "proxy_full_log_pa": float(np.log1p(dS.loc[P("2006-02", "2026-10")]).sum() / (len(P("2006-02", "2026-10")) / 12)),
    "factsheet_full_log_pa": float(np.log(fs["HSCAHSI_TRI"] / fs["HSCAHSI"]) / yrs),
    "proxy_5y_log_pa": float(np.log1p(dS.loc[P("2021-11", "2026-10")]).sum() / 5),
    "factsheet_5y_log_pa": float(np.log((1 + fs["pct_change_5y"]["tri"] / 100) / (1 + fs["pct_change_5y"]["price"] / 100)) / 5)}
# 合理性：A − H（人民币价格）与 ln HSAHP 变化
pa_cny = BM.pa; ph_cny = BM.ph * BM.fx_h - 1
dl = np.log(AP).diff()
w_ = P("2006-02", "2026-10")
rep["sanity_corr_AminusH_vs_dlogHSAHP"] = float(np.corrcoef((np.log1p(pa_cny) - np.log1p(ph_cny)).loc[w_], dl.loc[w_])[0, 1])
# AHXAH 对比（只报告）
d_ahxah = S("em_ahxah"); m_ah = month_end(d_ahxah).reindex(BM.index)
r_ah = m_ah / m_ah.shift(1) - 1
cands = {"CNY": 0.5 * BM.pa + 0.5 * (BM.ph * BM.fx_h - 1), "HKD": 0.5 * ((1 + BM.pa) / BM.fx_h - 1) + 0.5 * (BM.ph - 1),
         "USD": 0.5 * ((1 + BM.pa) / BM.fx_s - 1) + 0.5 * (BM.ph * BM.fx_h / BM.fx_s - 1)}
cors = {k: float(np.corrcoef(r_ah.loc[w_], v.loc[w_])[0, 1]) for k, v in cands.items()}
cur = max(cors, key=cors.get)
fx_to_cny = {"CNY": 1.0, "HKD": BM.fx_h, "USD": BM.fx_s}[cur]
r_ah_cny = (1 + r_ah + K_DIV * 0.5 * (BM.dA + BM.dH)) * fx_to_cny - 1
rep["c2_vs_ahxah"] = {"ahxah_currency_guess": cur, "corrs": cors,
                      "C2_cagr": cagr(rC2.loc[WIN2]), "AHXAH_cagr_cny_with_div": cagr(r_ah_cny.loc[WIN2]),
                      "note": "AHXAH 2014-12 不补缺口；股息按 A、H 代理各半近似"}

# ---------- 探索 ----------
def explo(r, w):
    s = stats(r, w)
    return {"window": [str(w[0]), str(w[-1])], **s,
            "A": stats(rA, w), "H": stats(rH, w), "M": stats(rM, w)}


EX = {}
for lab, (hi, lo) in (("X1 三分位", (2 / 3, 1 / 3)), ("X2 80/20", (0.8, 0.2)), ("X3 中位二分", (0.5, 0.5))):
    if lab == "X3 中位二分":
        ws = Q.apply(lambda x: 1.0 if x >= 0.5 else 0.0)
    else:
        ws = state_from_q(Q, hi, lo)
    r, _ = rotation(ws, rA, rH, WIN1)
    EX[lab] = explo(r.reindex(BM.index), WIN1)
rq = rolling_q(AP.loc[P("2006-01", "2026-10")], 60)
r, _ = rotation(state_from_q(rq), rA, rH, P("2011-01", "2026-10"))
EX["X4 滚动 60 个月分位"] = explo(r.reindex(BM.index), P("2011-01", "2026-10"))
apv = AP.loc[P("2006-01", "2026-10")]
z = (apv - apv.rolling(36).mean()) / apv.rolling(36).std()
wz = z.dropna().apply(lambda x: 1.0 if x >= 1 else (0.0 if x <= -1 else 0.5))
r, _ = rotation(wz, rA, rH, P("2009-01", "2026-10"))
EX["X5 36 个月 z 分数"] = explo(r.reindex(BM.index), P("2009-01", "2026-10"))
h66 = month_end(S("csi_h50066")).reindex(BM.index)
r, _ = rotation(state_from_q(expanding_q(h66)), rA, rH, WIN1)
EX["X6 信号换 H50066"] = explo(r.reindex(BM.index), WIN1)
# X7 换篮子
tr300, p300 = month_end(S("csi_h00300")).reindex(BM.index), None
r300 = tr300 / tr300.shift(1) - 1
ce = month_end(d_hscei).reindex(BM.index)
p0, p2 = S("em_2828_fqt0"), S("em_2828_fqt2")
adjs = (p2 - p0).round(6)
jump = adjs.diff()
D = jump[jump > 1e-4]
Dm = D.groupby(D.index.to_period("M")).sum().reindex(BM.index).fillna(0.0)
p0m = month_end(p0).reindex(BM.index).ffill()
dce = Dm / p0m.shift(1)
rce = (ce / ce.shift(1) + dce) * BM.fx_h - 1
r, _ = rotation(W1, r300, rce, WIN1)
EX["X7 换篮子（沪深300全收益 / 国企+2828分红）"] = {"window": [str(WIN1[0]), str(WIN1[-1])], **stats(r.reindex(BM.index), WIN1),
                                         "A": stats(r300, WIN1), "H": stats(rce, WIN1), "M": stats(0.5 * r300 + 0.5 * rce, WIN1)}
# X8 追强
cumA = np.log1p(rA).rolling(12).sum(); cumH = np.log1p(rH).rolling(12).sum()
wm = (cumH > cumA).astype(float).where(cumA.notna() & cumH.notna()).dropna()
r, _ = rotation(wm, rA, rH, WIN1)
EX["X8 追强（过去 12 个月较强者）"] = explo(r.reindex(BM.index), WIN1)
EX["X9 C2 全期（含回溯）"] = explo(rC2, WFULL)
o50 = month_end(S("csi_950090")); p50 = month_end(d_p50)
w10 = P("2016-01", "2026-10")
r950 = (o50 / o50.shift(1) - 1).reindex(BM.index); r50p = (p50 / p50.shift(1) - 1).reindex(BM.index)
EX["X10 上证50AH优选（价格）对上证50（价格）"] = {"window": [str(w10[0]), str(w10[-1])],
                                       "AH优选": {"cagr": cagr(r950.loc[w10]), "mdd": mdd(r950.loc[w10])},
                                       "上证50": {"cagr": cagr(r50p.loc[w10]), "mdd": mdd(r50p.loc[w10])}}
sh = month_end(S("csi_shhksi")); hs = month_end(S("em_hsshhkah"))
w11a, w11b = P("2014-12", "2026-10"), P("2019-09", "2026-10")
rsh = (sh / sh.shift(1) - 1).reindex(BM.index); rhs = (hs / hs.shift(1) - 1).reindex(BM.index)
EX["X11 沪港精明 / 中证恒生沪港通AH精明（价格，只列）"] = {
    "SHHKSI": {"window": [str(w11a[0]), str(w11a[-1])], "cagr": cagr(rsh.loc[w11a]), "mdd": mdd(rsh.loc[w11a])},
    "HSSHHKAH": {"window": [str(w11b[0]), str(w11b[-1])], "cagr": cagr(rhs.loc[w11b]), "mdd": mdd(rhs.loc[w11b])}}
EX["X12 C1 + C2 各半"] = explo(0.5 * rC1 + 0.5 * rC2, WIN2)

res = {"meta": {"id": "L-100", "spec_commit": "6391b160", "k_div": K_DIV, "kappa": KAPPA, "c2_drag": C2_DRAG,
                "windows": {"C1": [str(WIN1[0]), str(WIN1[-1])], "C2": [str(WIN2[0]), str(WIN2[-1])]}},
       "C1": G1, "C2": G2, "report": rep, "explore": EX,
       "nav": {"months": [str(p) for p in WIN1],
               "A": list(np.cumprod(1 + rA.loc[WIN1].values)), "H": list(np.cumprod(1 + rH.loc[WIN1].values)),
               "M": list(np.cumprod(1 + rM.loc[WIN1].values)), "C1": list(np.cumprod(1 + rC1.loc[WIN1].values))}}


def clean(o):
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (np.floating,)):
        return float(o)
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, np.bool_):
        return bool(o)
    return o


json.dump(clean(res), open(os.path.join(HERE, "results.json"), "w"), ensure_ascii=False, indent=1)


def pct(x):
    return "%.2f%%" % (100 * x)


for nm, G in (("C1", G1), ("C2", G2)):
    m = G["main"]
    print(nm, G["verdict"], "B=", G["B"], "C", pct(m["C"]["cagr"]), pct(m["C"]["mdd"]), round(m["C"]["sharpe"], 3),
          "| A", pct(m["A"]["cagr"]), pct(m["A"]["mdd"]), round(m["A"]["sharpe"], 3),
          "| H", pct(m["H"]["cagr"]), pct(m["H"]["mdd"]), round(m["H"]["sharpe"], 3),
          "| M", pct(m["M"]["cagr"]), pct(m["M"]["mdd"]))
    print("  O1", round(100 * G["O1"]["diff"], 2), G["O1"]["pass"], "O2", round(100 * G["O2"]["diff"], 2), G["O2"]["pass"],
          "O3", G["O3"]["pass"], "O4", round(100 * G["O4"]["diff"], 2), G["O4"]["pass"])
    print("  R1", [(x["B"], round(100 * x["d_cagr"], 2), round(100 * x["d_mdd"], 2)) for x in G["R1"]["halves"]], G["R1"]["pass"])
    print("  R2", round(100 * G["R2"]["d_cagr"], 2), round(100 * G["R2"]["d_mdd"], 2), G["R2"]["pass"],
          "R3 p", round(G["R3"]["p"], 4), "holm", round(G["R3"]["p_holm"], 4), G["R3"]["pass"])
    print("  R4", G["R4"]["best_year"], round(100 * G["R4"]["d_cagr"], 2), G["R4"]["pass"], "R5", round(100 * G["R5"]["d_cagr"], 2),
          round(100 * G["R5"]["d_mdd"], 2), G["R5"]["pass"], "R6", G["R6"]["B"], round(100 * G["R6"]["d_cagr"], 2),
          round(100 * G["R6"]["d_mdd"], 2), G["R6"]["pass"])
print("states", {k: v for k, v in rep["c1_states"].items() if k != "path"})
