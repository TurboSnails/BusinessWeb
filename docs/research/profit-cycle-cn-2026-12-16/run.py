"""L-150 主实现：A 股「盈利下行」择时（C1）+ 探索网格 → 同目录 results.json（确定性）。

口径见 SPEC.md（预注册冻结 4807a15b5）；记账引擎照 L-082 run.py。
用法（仓库根目录）：research-py/.venv/bin/python -I docs/research/profit-cycle-cn-2026-12-16/run.py
"""
import hashlib
import json
import math
import pathlib

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
INPUT_SHA = "e0de16397b8088fbaa6cbe236a2973ab3c9db892712738cc05cf5faf076565fb"
buf = (HERE / "inputs.json").read_bytes()
assert hashlib.sha256(buf).hexdigest() == INPUT_SHA, "inputs.json 哈希不符"
S = json.loads(buf)["series"]

KAPPA = 0.001
MAIN = ("2006-09-01", "2023-10-31")
HALVES = [("2006-09-01", "2015-03-31"), ("2015-04-01", "2023-10-31")]
REPORT = ("2023-11-01", "2026-11-27")
V1WIN = ("2012-08-01", "2023-10-31")
M1_FIX = {"2018-06": 6.6, "2019-02": 2.0, "2022-12": 3.7}
HOLM_OTHERS = {"L-135 C1": 0.220, "L-135 C2": 0.045, "L-145 C1": 0.166, "L-145 C2": 0.093, "L-147 C1": 1.0, "L-147 C2": 1.0}


# ---------- 日历与价格 ----------
def idx(code):
    s = pd.Series({d: c for d, c in S[f"idx_{code}"]["rows"]}, dtype=float)
    return s.drop("2018-06-18", errors="ignore")


H300 = idx("H00300")
CAL = H300.index
PX = {"H00300": H300, "H00906": idx("H00906").reindex(CAL).ffill()}
RET = {k: v.pct_change() for k, v in PX.items()}

sh = pd.Series({d: r for d, r in S["shibor_3m"]["rows"] if r is not None}, dtype=float)
sh_cal = sh.reindex(sorted(set(sh.index) | set(CAL))).ffill().reindex(CAL)
cash_rate = sh_cal.shift(1)
pre = pd.Series(np.where(CAL <= "2006-08-18", 1.71, 1.80), index=CAL)
cash_rate = cash_rate.where(CAL >= "2006-10-09", pre).fillna(pre)
CASH = cash_rate / 100 / 252

cal_dt = pd.to_datetime(CAL)
per = cal_dt.to_period("M")
DEC = pd.Series(CAL, index=cal_dt).groupby(per).last()

# ---------- 信号 ----------
PPI = pd.Series({pd.Period(m, "M"): v for m, v in S["ppi_em"]["rows"]}, dtype=float)
PX300 = pd.Series({d: c for d, c, _ in S["csi_000300"]["rows"]}, dtype=float)
PE_CS = pd.Series({d: p for d, _, p in S["csi_000300"]["rows"] if p is not None}, dtype=float)

EPS_LG, ROE_LG = {}, {}
pb = {d: v for d, v in S["lg_pb_csi300"]["rows"]}
for d, pe_ttm, _ in S["lg_pe_csi300"]["rows"]:
    p = pd.Period(d[:7], "M")
    assert d == DEC.get(p, d) or d in PX300.index, d
    EPS_LG[p] = PX300[d] / pe_ttm
    if d in pb:
        ROE_LG[p] = pb[d] / pe_ttm
EPS_LG = pd.Series(EPS_LG).sort_index()
ROE_LG = pd.Series(ROE_LG).sort_index()


def yoy(s):  # 按月份对齐的 12 个月同比（不按位置 shift，缺月不会错位）
    return pd.Series({p: s[p] / s[p - 12] - 1 for p in s.index if (p - 12) in s.index}).sort_index()


assert len(EPS_LG) == len(pd.period_range(EPS_LG.index[0], EPS_LG.index[-1], freq="M")), "乐咕月末有缺月"
G_LG = yoy(EPS_LG)

EPS_CS = {}
for d, pe_cs in PE_CS.items():  # 每月最后一个有中证官网 PE 的交易日（只有 2011-06 不是月末：28 日起才有值）
    EPS_CS[pd.Period(d[:7], "M")] = PX300[d] / pe_cs
EPS_CS = pd.Series(EPS_CS).sort_index()
G_CS = yoy(EPS_CS)

money = {pd.Period(m, "M"): (M1_FIX.get(m, m1y), m2y) for m, _, m1y, _, m2y in S["money_sina"]["rows"]}


def val(s, p):
    v = s.get(p)
    if v is None or (isinstance(v, float) and math.isnan(v)):
        raise KeyError(p)
    return float(v)


def dppi(t, k=6):
    return val(PPI, t - 1) - val(PPI, t - 1 - k)


def g(t, src=G_LG):
    return val(src, t)


def sig_c1(t):
    return 0.5 if (dppi(t) < 0 and g(t - 1) < 0) else 1.0


def sig_c1_cs(t):
    return 0.5 if (dppi(t) < 0 and g(t - 1, G_CS) < 0) else 1.0


def sig_e1(t):
    return 0.5 if dppi(t) < 0 else 1.0


def sig_e2(t):
    return 0.5 if g(t - 1) < 0 else 1.0


def sig_e3(t):
    return 0.5 if val(PPI, t - 1) < 0 else 1.0


def sig_e4(t):
    return 0.5 if (dppi(t) < 0 or g(t - 1) < 0) else 1.0


def sig_e5(t):
    return 0.5 if (dppi(t) < 0 and g(t) < 0) else 1.0


def sc(p):
    m1y, m2y = money[p]
    return m1y - m2y


def sig_e7(t):
    return 0.5 if (sig_c1(t) < 1 and sc(t - 1) - sc(t - 7) < 0) else 1.0


def sig_e8(t):
    return 0.5 if val(ROE_LG, t - 1) - val(ROE_LG, t - 13) < 0 else 1.0


def sig_e10(t):
    return 0.5 if (dppi(t, 3) < 0 and g(t - 1) < 0) else 1.0


# ---------- 回测引擎（同 L-082） ----------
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
    pos = np.searchsorted(np.array(dec_dates), np.array(dates), side="left") - 1
    ed = e[pos]
    first_day = np.r_[True, pos[1:] != pos[:-1]]
    prev_e = np.where(pos > 0, e[np.maximum(pos - 1, 0)], 1.0)
    cost = np.where(first_day, kappa * np.abs(ed - prev_e), 0.0)
    R = RET[code].reindex(dates).values
    c = CASH.reindex(dates).values
    r = ed * R + (1 - ed) * c - cost
    return {"dates": dates, "r": r, "c": c, "e_daily": ed, "e_monthly": e, "ps": ps}


def const(w, win=MAIN, code="H00300"):
    dates = CAL[(CAL >= win[0]) & (CAL <= win[1])]
    R = RET[code].reindex(dates).values
    c = CASH.reindex(dates).values
    return {"dates": dates, "r": w * R + (1 - w) * c, "c": c}


def prev_day(d):
    return CAL[CAL.get_loc(d) - 1]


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
    return {"cagr": float(cagr), "mdd": mdd, "sharpe": float(np.mean(ex) / np.std(ex, ddof=1) * math.sqrt(252)),
            "vol": float(np.std(rr, ddof=1) * math.sqrt(252)), "nav": float(nav[-1]), "days": int(len(rr))}


def score(mc, mh):
    return (mc["cagr"] - mh["cagr"]) * 100 + (mc["mdd"] - mh["mdd"]) * 100


def mdd_of(r):
    nav = np.cumprod(1 + r)
    peak = np.maximum.accumulate(np.r_[1.0, nav])
    return float(np.min(np.r_[1.0, nav] / peak - 1))


def cagr_of(r, days):
    return float(np.prod(1 + r) ** (365.25 / days) - 1)


def episodes(r_h, thr=-0.20):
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
    return eps


def evaluate(sig, win=MAIN, code="H00300", halves=HALVES, placebo=True, **kw):
    x = run(sig, win, code, **kw)
    h = const(1.0, win, code)
    w = float(np.mean(x["e_daily"]))
    b = const(w, win, code)
    mc, mh, mb = metrics(x), metrics(h), metrics(b)
    s0, sb = score(mc, mh), score(mb, mh)
    res = {
        "window": list(win), "code": code, "avg_pos": w, "n_decisions": len(x["ps"]),
        "half_months": int(np.sum(x["e_monthly"] < 1)),
        "switches": int(np.sum(np.abs(np.diff(np.r_[1.0, x["e_monthly"]])) > 0)),
        "C": mc, "H": mh, "Bavg": mb,
        "dCAGR_pp": (mc["cagr"] - mh["cagr"]) * 100, "dMDD_pp": (mc["mdd"] - mh["mdd"]) * 100,
        "score": s0, "score_Bavg": sb,
        "O1": s0 > 0, "O2": (mc["cagr"] - mh["cagr"]) * 100 >= -1.0, "O3": s0 > sb,
    }
    if halves:
        hs = []
        for s_, e_ in halves:
            a, bb = metrics(x, s_, e_), metrics(h, s_, e_)
            sc_ = score(a, bb)
            dc = (a["cagr"] - bb["cagr"]) * 100
            hs.append({"window": [s_, e_], "C": a, "H": bb, "score": sc_, "dCAGR_pp": dc, "ok": sc_ > 0 and dc >= -2.0})
        res["R1_halves"] = hs
        res["R1"] = all(z["ok"] for z in hs)
    kw2 = {k: v for k, v in kw.items() if k != "kappa"}
    x2 = run(sig, win, code, lag=1, **kw2)
    m2 = metrics(x2)
    res["R2_lag"] = {"C": m2, "score": score(m2, mh), "dCAGR_pp": (m2["cagr"] - mh["cagr"]) * 100}
    res["R2"] = res["R2_lag"]["score"] > 0 and res["R2_lag"]["dCAGR_pp"] >= -1.0
    x5 = run(sig, win, code, kappa=2 * KAPPA, **kw2)
    m5 = metrics(x5)
    res["R5_cost"] = {"C": m5, "score": score(m5, mh), "dCAGR_pp": (m5["cagr"] - mh["cagr"]) * 100}
    res["R5"] = res["R5_cost"]["score"] > 0 and res["R5_cost"]["dCAGR_pp"] >= -1.0
    eps = episodes(h["r"])
    nav_c = np.r_[1.0, np.cumprod(1 + x["r"])]
    nav_h = np.r_[1.0, np.cumprod(1 + h["r"])]
    ep_rows = []
    for pi, ti in eps:
        ep_rows.append({"peak": h["dates"][pi - 1] if pi > 0 else prev_day(h["dates"][0]), "trough": h["dates"][ti - 1],
                        "H_ret": nav_h[ti] / nav_h[pi] - 1, "C_ret": nav_c[ti] / nav_c[pi] - 1,
                        "contrib_log": math.log(nav_c[ti] / nav_c[pi]) - math.log(nav_h[ti] / nav_h[pi]), "pi": pi, "ti": ti})
    days = (pd.Timestamp(h["dates"][-1]) - pd.Timestamp(prev_day(h["dates"][0]))).days
    if ep_rows:
        best = max(ep_rows, key=lambda z: z["contrib_log"])
        keep = np.ones(len(x["r"]), bool)
        keep[best["pi"]:best["ti"]] = False
        dropped_days = (pd.Timestamp(best["trough"]) - pd.Timestamp(best["peak"])).days
        d_eff = days - dropped_days
        s4 = (cagr_of(x["r"][keep], d_eff) - cagr_of(h["r"][keep], d_eff)) * 100 + (mdd_of(x["r"][keep]) - mdd_of(h["r"][keep])) * 100
        res["R4_drop_best"] = {"dropped": {k: best[k] for k in ("peak", "trough", "H_ret", "C_ret", "contrib_log")}, "score": s4}
        res["R4"] = s4 > 0
    res["episodes"] = [{k: z[k] for k in ("peak", "trough", "H_ret", "C_ret", "contrib_log")} for z in ep_rows]
    if placebo:
        N = len(x["e_monthly"])
        sk = []
        for k in range(12, N - 12 + 1):
            xk = run(sig, win, code, monthly=x["e_monthly"], shift=k, **kw2)
            sk.append(score(metrics(xk), mh))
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
    main = r["O1"] and r["O2"] and r["O3"]
    rob = all(r.get(k, False) for k in ("R1", "R2", "R3", "R4", "R5"))
    if main and rob:
        return "历史未证伪"
    if main:
        return "部分成立（历史）"
    return "不通过"


def current():
    """最新可用读数（给仪表盘，只描述）。"""
    t = max(PPI.index) + 1  # 最新 PPI 统计月的下一个月末可用
    rows = []
    for p in pd.period_range(t - 12, t, freq="M"):
        try:
            rows.append({"decision_month": str(p), "ppi_month": str(p - 1), "ppi_yoy": val(PPI, p - 1), "dPPI6": dppi(p),
                         "eps_month": str(p - 1), "g": g(p - 1) if (p - 1) in G_LG.index else None,
                         "c1": None})
        except KeyError:
            continue
    for r in rows:
        try:
            r["c1"] = sig_c1(pd.Period(r["decision_month"], "M"))
        except KeyError:
            r["c1"] = None
    return rows


def clean(o):
    if isinstance(o, dict):
        return {k: clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, np.floating):
        return float(o)
    if isinstance(o, np.integer):
        return int(o)
    if isinstance(o, np.bool_):
        return bool(o)
    return o


if __name__ == "__main__":
    out = {"spec": "SPEC.md（冻结 4807a15b5）", "inputs_sha256": INPUT_SHA}
    C1 = evaluate(sig_c1)
    names = list(HOLM_OTHERS) + ["L-150 C1"]
    adj = holm(list(HOLM_OTHERS.values()) + [C1["R3_placebo"]["p_raw"]])
    C1["R3_placebo"]["p_holm"] = adj[-1]
    C1["R3_placebo"]["holm_family"] = dict(zip(names, list(HOLM_OTHERS.values()) + [C1["R3_placebo"]["p_raw"]]))
    C1["R3"] = adj[-1] <= 0.10
    C1["verdict"] = verdict(C1)
    out["confirm"] = {"C1": C1}
    E = {
        "E1_ppi_only": evaluate(sig_e1),
        "E2_eps_only": evaluate(sig_e2),
        "E3_ppi_level": evaluate(sig_e3),
        "E4_either": evaluate(sig_e4),
        "E5_no_extra_lag": evaluate(sig_e5),
        "E6_zero": evaluate(sig_c1, zero=True),
        "E7_and_m1m2": evaluate(sig_e7),
        "E8_roe": evaluate(sig_e8),
        "E9_H00906": evaluate(sig_c1, code="H00906", placebo=False),
        "E10_ppi_d3": evaluate(sig_e10),
    }
    for v in E.values():
        if "R3_placebo" in v:
            v["R3"] = v["R3_placebo"]["p_raw"] <= 0.10
        v["verdict_if_confirm"] = verdict(v)
    out["explore"] = E
    out["report"] = {
        "V1_csindex_pe": evaluate(sig_c1_cs, win=V1WIN, halves=None, placebo=False),
        "V1_lg_same_window": evaluate(sig_c1, win=V1WIN, halves=None, placebo=False),
        "C1_report": evaluate(sig_c1, win=REPORT, halves=None, placebo=False),
        "E1_report": evaluate(sig_e1, win=REPORT, halves=None, placebo=False),
        "E2_report": evaluate(sig_e2, win=REPORT, halves=None, placebo=False),
    }
    out["current"] = current()
    out["notes"] = ["探索只描述，不能采用；E 系列 R3 用原始 p", "R4 删段后年化按删去段的日历天数扣减后重算"]
    (HERE / "results.json").write_text(json.dumps(clean(out), ensure_ascii=False, indent=1) + "\n", encoding="utf-8")

    def line(k, r):
        return (f"{k:18s} {r['window'][0]} {r['code']} C {r['C']['cagr']*100:6.2f}/{r['C']['mdd']*100:7.2f} H {r['H']['cagr']*100:6.2f}/{r['H']['mdd']*100:7.2f} "
                f"B {r['Bavg']['cagr']*100:6.2f}/{r['Bavg']['mdd']*100:7.2f} w {r['avg_pos']:.3f} score {r['score']:6.2f} sB {r['score_Bavg']:6.2f} "
                + str({g_: r.get(g_) for g_ in ('O1', 'O2', 'O3', 'R1', 'R2', 'R3', 'R4', 'R5')}))
    print(line("C1", C1), C1["verdict"], C1["R3_placebo"])
    for k, r in E.items():
        print(line(k, r), r.get("R3_placebo", {}).get("p_raw"))
    for k, r in out["report"].items():
        print(line(k, r))
    print(C1["episodes"])
    print(out["current"][-3:])
