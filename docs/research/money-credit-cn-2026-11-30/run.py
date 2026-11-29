"""L-082 主实现：A 股货币环境（C1）与信用过热（C2）择时 + 探索网格 → 同目录 results.json（确定性）。

口径见 SPEC.md（预注册冻结 cf764d64）。
用法（worktree 根目录）：/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/money-credit-cn-2026-11-30/run.py
"""
import hashlib
import json
import math
import pathlib

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
INPUT_SHA = "fe85adf5a53137c461045bcb4f6a9eafeecd4a1d12d4e9df8003ae5c6de946f5"
buf = (HERE / "inputs.json").read_bytes()
assert hashlib.sha256(buf).hexdigest() == INPUT_SHA, "inputs.json 哈希不符"
S = json.loads(buf)["series"]

KAPPA = 0.001
MAIN = ("2005-02-01", "2023-10-31")
HALVES = [("2005-02-01", "2014-06-30"), ("2014-07-01", "2023-10-31")]
REPORT = ("2023-11-01", "2026-11-27")
M1_FIX = {"2018-06": 6.6, "2019-02": 2.0, "2022-12": 3.7}

# ---------- 日历与价格 ----------
def idx(code):
    s = pd.Series({d: c for d, c in S[f"idx_{code}"]["rows"]}, dtype=float)
    return s.drop("2018-06-18", errors="ignore")

H300 = idx("H00300")
CAL = H300.index
PX = {"H00300": H300, "H00906": idx("H00906").reindex(CAL).ffill(), "000985": idx("000985").reindex(CAL).ffill()}
RET = {k: v.pct_change() for k, v in PX.items()}

# 现金
sh = pd.Series({d: r for d, r in S["shibor_3m"]["rows"] if r is not None}, dtype=float)
sh_cal = sh.reindex(sorted(set(sh.index) | set(CAL))).ffill().reindex(CAL)
cash_rate = sh_cal.shift(1)  # 前一个有值日
pre = pd.Series(np.where(CAL <= "2006-08-18", 1.71, 1.80), index=CAL)
cash_rate = cash_rate.where(CAL >= "2006-10-09", pre)
cash_rate = cash_rate.fillna(pre)
CASH = cash_rate / 100 / 252

# 决策日：每月最后一个交易日
cal_dt = pd.to_datetime(CAL)
per = cal_dt.to_period("M")
DEC = pd.Series(CAL, index=cal_dt).groupby(per).last()  # Period -> date str
DEC_PREV = pd.Series(CAL, index=cal_dt).groupby(per).apply(lambda s: s.iloc[-2] if len(s) > 1 else s.iloc[-1])


def pm(p, k):
    return p - k


# ---------- 信号 ----------
money = {}
for m, m1, m1y, m2, m2y in S["money_sina"]["rows"]:
    money[pd.Period(m, "M")] = (M1_FIX.get(m, m1y), m2y)


def m2y(p):
    v = money[p][1]
    assert v is not None, p
    return v


def m1y(p):
    v = money[p][0]
    assert v is not None, p
    return v


def sig_m2(t, k=6):  # C1 / E5
    return 0.5 if m2y(t - 1) - m2y(t - 1 - k) < 0 else 1.0


def sc(p):
    return m1y(p) - m2y(p)


def sig_sc_d(t, k=6):  # E1
    return 0.5 if sc(t - 1) - sc(t - 1 - k) < 0 else 1.0


def sc_sf(p):  # 春节平均后的剪刀差
    if p.month in (1, 2):
        y = p.year
        return (sc(pd.Period(f"{y}-01", "M")) + sc(pd.Period(f"{y}-02", "M"))) / 2
    return sc(p)


def _e2_jan(t):  # 1 月末决策用统计月 12 月，不涉及春节
    return 0.5 if sc_sf(t - 1) - sc_sf(t - 13) < 0 else 1.0


def sig_e2_clean(t):
    if t.month == 2:
        return _e2_jan(t - 1)
    return 0.5 if sc_sf(t - 1) - sc_sf(t - 13) < 0 else 1.0


def sig_sc_level(t):  # E3
    return 0.5 if sc(t - 1) < 0 else 1.0


def sig_m1(t, k=6):  # E4
    return 0.5 if m1y(t - 1) - m1y(t - 1 - k) < 0 else 1.0


bis = {}
for q, a, b, c in S["bis_gap_cn"]["rows"]:
    bis[pd.Period(q.replace("-Q", "Q"), "Q")] = (a, c)


def bis_latest(t, lag=6):
    """季末月 + lag ≤ t 的最新季度。"""
    q = (t - lag).asfreq("Q")
    # (t-lag) 所在季度的季末月可能 > t-lag
    if q.asfreq("M", "end") > t - lag:
        q = q - 1
    return q


def sig_gap(t):  # C2
    q = bis_latest(t)
    g = bis[q][1]
    assert g is not None, q
    return 0.5 if g > 10 else 1.0


QS = sorted(bis)
A_SER = pd.Series({q: bis[q][0] for q in QS}, dtype=float)
X3 = (A_SER - A_SER.shift(12)).dropna()
DT_MED = {q: float(np.median(X3.loc[:q].values)) for q in X3.index}


def sig_dt(t):  # E6
    q = bis_latest(t)
    hist = X3.loc[:q]
    assert len(hist) >= 20
    return 0.5 if X3[q] > DT_MED[q] else 1.0


# GDP 季度值
gq = {}
for per_s, v in S["gdp_cum"]["rows"]:
    y = int(per_s[:4])
    n = {"第1季度": 1, "第1-2季度": 2, "第1-3季度": 3, "第1-4季度": 4}[per_s[5:]]
    gq[(y, n)] = v
GDPQ = {}
for (y, n), v in gq.items():
    GDPQ[pd.Period(f"{y}Q{n}", "Q")] = v - (gq[(y, n - 1)] if n > 1 else 0)
GDPQ = pd.Series(GDPQ).sort_index()
GDP4 = GDPQ.rolling(4).sum()


def gdp4_latest(t):
    q = (t - 1).asfreq("Q")
    if q.asfreq("M", "end") > t - 1:
        q = q - 1
    return GDP4[q]


def flow_series(key):
    return pd.Series({pd.Period(m, "M"): v for m, v in S[key]["rows"]}, dtype=float).sort_index()


LOANS = flow_series("new_loans")
TSF = flow_series("tsf_flow")


def make_impulse(fl):
    n12 = fl.rolling(12).sum()
    return n12 - n12.shift(12)


IMP_L, IMP_T = make_impulse(LOANS), make_impulse(TSF)


def sig_imp(series):
    def f(t):
        v = series.get(t - 1)
        assert v is not None and not math.isnan(v), t
        return 0.5 if v / gdp4_latest(t) < 0 else 1.0
    return f


# 两融
fin = pd.concat([pd.Series({d: v for d, v, _ in S["margin_sse"]["rows"]}, dtype=float),
                 pd.Series({d: v for d, v, _ in S["margin_szse"]["rows"]}, dtype=float)], axis=1).reindex(CAL).ffill()
FIN = fin.sum(axis=1, min_count=2)
LEV = {}
for p, d in DEC_PREV.items():
    if "2010-04-01" <= d <= "2026-11-05" and not math.isnan(FIN[d]):
        LEV[p] = math.log(FIN[d]) - math.log(PX["000985"][d])
LEV = pd.Series(LEV).sort_index()
XM = (LEV - LEV.shift(6)).dropna()
XM_A = XM.loc[pd.Period("2012-07", "M"):]
XM_THR = XM_A.expanding(24).quantile(0.8)


def sig_e9a(t):
    thr = XM_THR.get(t)
    if thr is None or math.isnan(thr):
        raise KeyError(t)
    return 0.5 if XM_A[t] > thr else 1.0


def sig_e9b(t):
    return 0.5 if XM[t] > 0.30 else 1.0


# ---------- 回测引擎 ----------
def decisions(win):
    s, e = win
    first = [p for p, d in DEC.items() if d < s][-1]
    return [p for p in DEC.index if p >= first and DEC[p] < e]


def run(sig, win=MAIN, code="H00300", kappa=KAPPA, lag=0, shift=None, zero=False, monthly=None):
    ps = decisions(win)
    if monthly is None:
        e = np.array([sig(p) for p in ps], dtype=float)
        if lag:
            e = np.r_[np.ones(lag), e[:-lag]]
    else:
        e = np.array(monthly, dtype=float)
    if zero:
        e = np.where(e < 1, 0.0, 1.0)
    if shift is not None:
        e = np.roll(e, shift)
    dates = CAL[(CAL >= win[0]) & (CAL <= win[1])]
    dec_dates = [DEC[p] for p in ps]
    # 每日仓位：当天之前最近的决策日
    pos = np.searchsorted(np.array(dec_dates), np.array(dates), side="left") - 1
    ed = e[pos]
    first_day = np.r_[True, pos[1:] != pos[:-1]]
    prev_e = np.where(pos > 0, e[np.maximum(pos - 1, 0)], 1.0)
    cost = np.where(first_day, kappa * np.abs(ed - prev_e), 0.0)
    R = RET[code].reindex(dates).values
    c = CASH.reindex(dates).values
    r = ed * R + (1 - ed) * c - cost
    return {"dates": dates, "r": r, "c": c, "e_daily": ed, "e_monthly": e, "ps": ps, "R": R}


def const(w, win=MAIN, code="H00300"):
    dates = CAL[(CAL >= win[0]) & (CAL <= win[1])]
    R = RET[code].reindex(dates).values
    c = CASH.reindex(dates).values
    return {"dates": dates, "r": w * R + (1 - w) * c, "c": c}


def prev_day(d):
    i = CAL.get_loc(d)
    return CAL[i - 1]


def metrics(x, start=None, end=None):
    dates, r, c = x["dates"], x["r"], x["c"]
    m = np.ones(len(dates), bool)
    if start:
        m &= np.array(dates >= start)
    if end:
        m &= np.array(dates <= end)
    d, rr, cc = dates[m], r[m], c[m]
    nav = np.cumprod(1 + rr)
    D = (pd.Timestamp(d[-1]) - pd.Timestamp(prev_day(d[0]))).days
    cagr = nav[-1] ** (365.25 / D) - 1
    peak = np.maximum.accumulate(np.r_[1.0, nav])
    mdd = float(np.min(np.r_[1.0, nav] / peak - 1))
    ex = rr - cc
    sharpe = float(np.mean(ex) / np.std(ex, ddof=1) * math.sqrt(252))
    vol = float(np.std(rr, ddof=1) * math.sqrt(252))
    return {"cagr": float(cagr), "mdd": mdd, "sharpe": sharpe, "vol": vol, "nav": float(nav[-1]), "days": int(len(rr))}


def mdd_of(r):
    nav = np.cumprod(1 + r)
    peak = np.maximum.accumulate(np.r_[1.0, nav])
    return float(np.min(np.r_[1.0, nav] / peak - 1))


def episodes(r_h, dates, thr=-0.20):
    nav = np.r_[1.0, np.cumprod(1 + r_h)]
    eps, peak_i, trough_i = [], 0, 0
    for i in range(1, len(nav)):
        if nav[i] >= nav[peak_i]:
            if nav[trough_i] / nav[peak_i] - 1 <= thr:
                eps.append((peak_i, trough_i))
            peak_i, trough_i = i, i
        elif nav[i] < nav[trough_i]:
            trough_i = i
    if trough_i != peak_i and nav[trough_i] / nav[peak_i] - 1 <= thr:
        eps.append((peak_i, trough_i))
    # 索引 i 表示第 i 个收益日之后的净值（0 = 起点）
    return eps


def evaluate(sig, win=MAIN, code="H00300", halves=HALVES, placebo=True, name=None, **kw):
    x = run(sig, win, code, **kw)
    h = const(1.0, win, code)
    w = float(np.mean(x["e_daily"]))
    b = const(w, win, code)
    mc, mh, mb = metrics(x), metrics(h), metrics(b)
    d1 = (mc["mdd"] - mh["mdd"]) * 100
    d2 = (mc["cagr"] - mh["cagr"]) * 100
    res = {
        "window": list(win), "code": code, "avg_pos": w,
        "n_decisions": len(x["ps"]), "half_months": int(np.sum(x["e_monthly"] < 1)),
        "switches": int(np.sum(np.abs(np.diff(np.r_[1.0, x["e_monthly"]])) > 0)),
        "C": mc, "H": mh, "Bavg": mb,
        "D1_diff_pp": d1, "D2_diff_pp": d2, "D3_diff_pp": (mc["cagr"] - mb["cagr"]) * 100,
        "D1": d1 >= 10.0, "D2": d2 >= -1.0, "D3": mc["cagr"] > mb["cagr"],
    }
    # R1
    if halves:
        hs = []
        for s_, e_ in halves:
            a, bb = metrics(x, s_, e_), metrics(h, s_, e_)
            dd, dc = (a["mdd"] - bb["mdd"]) * 100, (a["cagr"] - bb["cagr"]) * 100
            hs.append({"window": [s_, e_], "C": a, "H": bb, "mdd_diff_pp": dd, "cagr_diff_pp": dc, "ok": dd > 0 and dc >= -2.0})
        res["R1_halves"] = hs
        res["R1"] = all(z["ok"] for z in hs)
    # R2
    x2 = run(sig, win, code, lag=1, **kw)
    m2 = metrics(x2)
    r2d1, r2d2 = (m2["mdd"] - mh["mdd"]) * 100, (m2["cagr"] - mh["cagr"]) * 100
    res["R2_lag"] = {"C": m2, "D1_diff_pp": r2d1, "D2_diff_pp": r2d2}
    res["R2"] = r2d1 >= 10.0 and r2d2 >= -1.0
    # R5
    x5 = run(sig, win, code, kappa=2 * KAPPA, **{k: v for k, v in kw.items() if k != "kappa"})
    m5 = metrics(x5)
    r5d1, r5d2 = (m5["mdd"] - mh["mdd"]) * 100, (m5["cagr"] - mh["cagr"]) * 100
    res["R5_cost"] = {"C": m5, "D1_diff_pp": r5d1, "D2_diff_pp": r5d2}
    res["R5"] = r5d1 >= 10.0 and r5d2 >= -1.0
    # R4
    eps = episodes(h["r"], h["dates"])
    nav_c = np.r_[1.0, np.cumprod(1 + x["r"])]
    nav_h = np.r_[1.0, np.cumprod(1 + h["r"])]
    ep_rows = []
    for pi, ti in eps:
        contrib = math.log(nav_c[ti] / nav_c[pi]) - math.log(nav_h[ti] / nav_h[pi])
        ep_rows.append({"peak": h["dates"][pi - 1] if pi > 0 else prev_day(h["dates"][0]), "trough": h["dates"][ti - 1],
                        "H_ret": nav_h[ti] / nav_h[pi] - 1, "C_ret": nav_c[ti] / nav_c[pi] - 1, "contrib_log": contrib, "pi": pi, "ti": ti})
    if ep_rows:
        best = max(ep_rows, key=lambda z: z["contrib_log"])
        keep = np.ones(len(x["r"]), bool)
        keep[best["pi"]:best["ti"]] = False  # 收益日索引 pi..ti-1 即 (前高, 低点]
        d4 = (mdd_of(x["r"][keep]) - mdd_of(h["r"][keep])) * 100
        res["R4_drop_best"] = {"dropped": {k: best[k] for k in ("peak", "trough", "H_ret", "C_ret", "contrib_log")}, "mdd_diff_pp": d4}
        res["R4"] = d4 > 0
    res["episodes"] = [{k: z[k] for k in ("peak", "trough", "H_ret", "C_ret", "contrib_log")} for z in ep_rows]
    # R3
    if placebo:
        N = len(x["e_monthly"])
        s0 = d1
        sk = []
        for k in range(12, N - 12 + 1):
            xk = run(sig, win, code, monthly=x["e_monthly"], shift=k, **{kk: v for kk, v in kw.items() if kk not in ("zero",)})
            sk.append((mdd_of(xk["r"]) - mh["mdd"]) * 100)
        sk = np.array(sk)
        p = (1 + np.sum(sk >= s0 - 1e-12)) / (len(sk) + 1)
        res["R3_placebo"] = {"K": int(len(sk)), "S0": s0, "p_raw": float(p), "S_q10_50_90": [float(np.percentile(sk, q)) for q in (10, 50, 90)]}
    res["monthly"] = [[str(p), float(v)] for p, v in zip(x["ps"], x["e_monthly"])]
    return res


def holm(ps):
    order = sorted(range(len(ps)), key=lambda i: ps[i])
    adj, run_max = [0.0] * len(ps), 0.0
    for rank, i in enumerate(order):
        run_max = max(run_max, min(1.0, (len(ps) - rank) * ps[i]))
        adj[i] = run_max
    return adj


def verdict(r):
    main = r["D1"] and r["D2"] and r["D3"]
    rob = all(r.get(k, False) for k in ("R1", "R2", "R3", "R4", "R5"))
    if main and rob:
        return "历史未证伪"
    if main:
        return "部分成立（历史）"
    return "不通过"


# ---------- 数据核对 ----------
def crosscheck():
    a = json.loads((ROOT / "docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json").read_text())["series"]["H00300"]
    b = json.loads((ROOT / "docs/research/etf-volume-2026-11-25/inputs.json").read_text())["targets"]["H00300"]["rows"]
    ref = {d: v for d, v in a}
    ref.update({r[0]: r[1] for r in b if r[0] >= "2011-01-01"})
    common = [d for d in CAL if d in ref]
    rel = max(abs(H300[d] / ref[d] - 1) for d in common)
    em = {m: (x, y) for m, x, y in S["money_em"]["rows"]}
    m2diff = [(m, em[m][1], money[pd.Period(m, "M")][1]) for m in em if pd.Period(m, "M") in money and em[m][1] is not None
              and money[pd.Period(m, "M")][1] is not None and abs(em[m][1] - money[pd.Period(m, "M")][1]) >= 0.25]
    return {"H00300_vs_L062_common_days": len(common), "H00300_max_rel_diff": rel, "M2_sina_vs_em_diff_ge_0.25": m2diff}


if __name__ == "__main__":
    out = {"spec": "SPEC.md（冻结 cf764d64）", "inputs_sha256": INPUT_SHA, "crosscheck": crosscheck()}
    C = {"C1": evaluate(sig_m2), "C2": evaluate(sig_gap)}
    ps = [C["C1"]["R3_placebo"]["p_raw"], C["C2"]["R3_placebo"]["p_raw"]]
    adj = holm(ps)
    for k, a in zip(("C1", "C2"), adj):
        C[k]["R3_placebo"]["p_holm"] = a
        C[k]["R3"] = a <= 0.10
        C[k]["verdict"] = verdict(C[k])
    out["confirm"] = C
    E = {}
    E["E1_sc_d6"] = evaluate(sig_sc_d)
    E["E2_sc_d12_sf"] = evaluate(sig_e2_clean)
    E["E3_sc_level"] = evaluate(sig_sc_level)
    E["E4_m1_d6"] = evaluate(sig_m1)
    E["E5a_m2_d3"] = evaluate(lambda t: sig_m2(t, 3))
    E["E5b_m2_d12"] = evaluate(lambda t: sig_m2(t, 12))
    E["E6_davis_taylor"] = evaluate(sig_dt)
    W7 = ("2010-02-01", "2023-10-31")
    W8 = ("2017-02-01", "2023-10-31")
    W9 = ("2010-11-01", "2023-10-31")
    E["E7_loan_impulse"] = evaluate(sig_imp(IMP_L), win=W7, halves=None)
    E["E8_tsf_impulse"] = evaluate(sig_imp(IMP_T), win=W8, halves=None)
    # E9a：计数阶段 0 次触发，照报
    W9a = ("2014-07-01", "2023-10-31")
    E["E9a_margin_p80"] = evaluate(sig_e9a, win=W9a, halves=None, placebo=False)
    E["E9b_margin_030"] = evaluate(sig_e9b, win=W9, halves=None)
    E["E10_C1_zero"] = evaluate(sig_m2, zero=True)
    E["E10_C2_zero"] = evaluate(sig_gap, zero=True)
    E["E10_E1_zero"] = evaluate(sig_sc_d, zero=True)
    E["E11a_C1_or_C2"] = evaluate(lambda t: min(sig_m2(t), sig_gap(t)))
    E["E11b_C1_and_E1"] = evaluate(lambda t: 0.5 if (sig_m2(t) < 1 and sig_sc_d(t) < 1) else 1.0)
    E["E11c_C1_or_E9b"] = evaluate(lambda t: min(sig_m2(t), sig_e9b(t)), win=W9, halves=None)
    for k, f in (("C1", sig_m2), ("C2", sig_gap), ("E1", sig_sc_d)):
        E[f"E12_{k}_H00906"] = evaluate(f, code="H00906", placebo=False)
        E[f"E13_{k}_report"] = evaluate(f, win=REPORT, halves=None, placebo=False)
    for k, v in E.items():
        if "R3_placebo" in v:
            v["R3"] = v["R3_placebo"]["p_raw"] <= 0.10  # 探索不做多重校正，只描述
        v["verdict_if_confirm"] = verdict(v)
    out["explore"] = E
    out["notes"] = [
        "探索网格只描述，不能采用；E 系列的 R3 用原始 p，不做多重校正",
        "E9a 计数阶段已知 0 次触发（SPEC 8.2），收益与持有相同仅扣零成本",
        "E13 只报告段不参与判定；E12 用 H00906 作对照 H",
    ]

    def clean(o):
        if isinstance(o, dict):
            return {k: clean(v) for k, v in o.items()}
        if isinstance(o, (list, tuple)):
            return [clean(v) for v in o]
        if isinstance(o, (np.floating,)):
            return float(o)
        if isinstance(o, (np.integer,)):
            return int(o)
        if isinstance(o, (np.bool_,)):
            return bool(o)
        return o

    (HERE / "results.json").write_text(json.dumps(clean(out), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for k in ("C1", "C2"):
        r = C[k]
        print(k, r["verdict"], "CAGR", round(r["C"]["cagr"] * 100, 2), "vs H", round(r["H"]["cagr"] * 100, 2), "Bavg", round(r["Bavg"]["cagr"] * 100, 2),
              "MDD", round(r["C"]["mdd"] * 100, 2), "vs", round(r["H"]["mdd"] * 100, 2), "Sh", round(r["C"]["sharpe"], 3), round(r["H"]["sharpe"], 3),
              {g: r[g] for g in ("D1", "D2", "D3", "R1", "R2", "R3", "R4", "R5")}, "p", r["R3_placebo"])
    for k, r in E.items():
        print(k, r["window"][0], r["code"], "CAGR", round(r["C"]["cagr"] * 100, 2), "H", round(r["H"]["cagr"] * 100, 2), "MDD", round(r["C"]["mdd"] * 100, 2), round(r["H"]["mdd"] * 100, 2),
              "w", round(r["avg_pos"], 2), {g: r.get(g) for g in ("D1", "D2", "D3", "R1", "R2", "R3", "R4", "R5")})
    print(out["crosscheck"])
