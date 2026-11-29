"""L-083 主实现：港股指数趋势择时（C1 10 个月均线、C2 12 个月时间序列动量，防守型）。
按 SPEC.md（预注册 42d1d9a1）执行。用法：
  research-py/.venv/bin/python -I run.py
输出同目录 results.json。"""
import json, gzip, hashlib, os, math
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
KAPPA = 0.0015
MAIN = ("1988-01", "2026-10")
HALVES = [("1988-01", "2007-05"), ("2007-06", "2026-10")]


# ---------- 数据 ----------
def load_inputs():
    blob = gzip.open(os.path.join(HERE, "inputs.json.gz")).read()
    man = json.load(open(os.path.join(HERE, "inputs-manifest.json")))
    assert hashlib.sha256(blob).hexdigest() == man["_file"]["inputs.json.gz_sha256_uncompressed"], "快照校验失败"
    return json.loads(blob)


def daily(d, key):
    s = pd.Series({pd.Timestamp(r[0]): r[1] for r in d[key]}).sort_index()
    return s[s.notna()].astype(float)


def month_end(s):
    return s.groupby(s.index.to_period("M")).last()


def build(d, pre2000_yield=0.032):
    hsi_d = daily(d, "yahoo_hsi_daily")
    P = month_end(hsi_d)
    # 盈富分红
    p0 = daily(d, "em_2800_fqt0"); p2 = daily(d, "em_2800_fqt2")
    adj = (p2 - p0).round(6)
    D = adj.diff()
    D = D[D.abs() > 1e-6]
    assert (D > 0).all()
    Dm = D.groupby(D.index.to_period("M")).sum()
    p0m = month_end(p0)
    months = P.index
    div = pd.Series(0.0, index=months)
    for m in months:
        if m < pd.Period("2000-01", "M"):
            div[m] = pre2000_yield / 12
        else:
            div[m] = Dm.get(m, 0.0) / p0m[m - 1]
    R = P / P.shift(1) - 1 + div
    # 现金
    hib = {pd.Period(r[0], "M"): r[1] for r in d["hkma_hibor_month_end"]}
    tb = {pd.Timestamp(r[0]).to_period("M"): r[1] for r in d["fred_tb3ms"]}
    cash = pd.Series(index=months, dtype=float)
    for m in months:
        prev = m - 1
        y = hib[prev] if prev >= pd.Period("1996-07", "M") else tb[prev]
        cash[m] = y / 1200
    return dict(P=P, R=R, cash=cash, div=div, hsi_d=hsi_d, D=D, p0=p0)


# ---------- 记账 ----------
def sim(e, R, c, kappa=KAPPA, e0=1.0):
    e = np.asarray(e, float); R = np.asarray(R, float); c = np.asarray(c, float)
    prev = np.concatenate([[e0], e[:-1]])
    return e * R + (1 - e) * c - kappa * np.abs(e - prev)


def cagr(r):
    r = np.asarray(r)
    return float(np.prod(1 + r) ** (12 / len(r)) - 1)


def mdd(r):
    v = np.cumprod(1 + np.asarray(r))
    v = np.concatenate([[1.0], v])
    return float(np.min(v / np.maximum.accumulate(v) - 1))


def mdd_span(r, labels):
    """最大回撤的前高月末与谷底月末（labels[i] 为收益月 i；下标 0 前一月记为 'start'）。"""
    v = np.concatenate([[1.0], np.cumprod(1 + np.asarray(r))])
    dd = v / np.maximum.accumulate(v) - 1
    q = int(np.argmin(dd)); p = int(np.argmax(v[:q + 1]))
    lab = lambda i: "start" if i == 0 else str(labels[i - 1])
    return [lab(p), lab(q)]


def sharpe(r, c):
    x = np.asarray(r) - np.asarray(c)
    return float(np.mean(x) / np.std(r, ddof=1) * math.sqrt(12))


def stats(r, c, e=None):
    out = {"cagr": cagr(r), "mdd": mdd(r), "sharpe": sharpe(r, c), "vol": float(np.std(r, ddof=1) * math.sqrt(12))}
    if e is not None:
        e = np.asarray(e, float)
        out["avg_exposure"] = float(e.mean())
        out["switches_per_year"] = float(np.sum(np.abs(np.diff(e)) > 0) / (len(e) / 12))
    return out


def segments(rH, depth=-0.20):
    """H 回撤 ≥ 20% 的段：返回 (peak_idx, trough_idx)，净值下标 0 为窗口起点（收益月 i 对应净值下标 i+1）。"""
    v = np.concatenate([[1.0], np.cumprod(1 + np.asarray(rH))])
    segs, peak, trough = [], 0, 0
    for i in range(1, len(v)):
        if v[i] >= v[peak]:
            if trough > peak and v[trough] / v[peak] - 1 <= depth:
                segs.append((peak, trough))
            peak, trough = i, i
        elif v[i] < v[trough]:
            trough = i
    if trough > peak and v[trough] / v[peak] - 1 <= depth:
        segs.append((peak, trough))
    return segs


def seg_logs(r, segs):
    r = np.asarray(r)
    return [float(np.sum(np.log1p(r[p:q]))) for p, q in segs]  # 收益月 p..q-1（0 基）= 净值下标 p+1..q


def loss_ratio(rC, rH, segs):
    return sum(seg_logs(rC, segs)) / sum(seg_logs(rH, segs))


def holm(ps):
    order = sorted(range(len(ps)), key=lambda i: ps[i])
    adj, run = [0.0] * len(ps), 0.0
    for rank, i in enumerate(order):
        run = max(run, min(1.0, (len(ps) - rank) * ps[i]))
        adj[i] = run
    return adj


# ---------- 信号 ----------
def sig_sma(P, n):
    return (P > P.rolling(n).mean()).astype(float).where(P.rolling(n).mean().notna())


def sig_tsmom(R, cash, n):
    tr = (1 + R.fillna(0.0)).cumprod()  # 基点：第一个月末 = 1
    cc = (1 + cash).cumprod()
    ex = tr / tr.shift(n) - (cc / cc.shift(n))
    return (ex > 0).astype(float).where(ex.notna())


def window(s, a, b):
    return s.loc[pd.Period(a, "M"):pd.Period(b, "M")]


def exposure(sig, a, b, lag=1, out=0.0, fill_head=None):
    """仓位 e_t = s_{t-lag}；s=0 时仓位为 out。fill_head：窗口开头没有信号的月份按此仓位（CLARIFY-1，只用于 R2）。"""
    e = sig.shift(lag)
    e = e.map(lambda x: x if np.isnan(x) else (1.0 if x == 1 else out))
    w = window(e, a, b)
    if fill_head is not None:
        first = w.first_valid_index()
        w = w.copy(); w.loc[:first] = w.loc[:first].fillna(fill_head)
    assert w.notna().all(), "窗口内信号缺失"
    return w


def evaluate(name, e, R, cash, a=MAIN[0], b=MAIN[1], kappa=KAPPA):
    Rw, cw = window(R, a, b), window(cash, a, b)
    r = sim(e.values, Rw.values, cw.values, kappa)
    return r, Rw.values, cw.values


def main():
    d = load_inputs()
    X = build(d)
    P, R, cash = X["P"], X["R"], X["cash"]
    res = {"meta": {"spec": "SPEC.md（预注册 42d1d9a1）", "main_window": MAIN, "kappa": KAPPA, "halves": HALVES}}

    sigs = {"C1": sig_sma(P, 10), "C2": sig_tsmom(R, cash, 12)}
    Rw, cw = window(R, *MAIN).values, window(cash, *MAIN).values
    rH = Rw.copy()
    N = len(rH)
    res["meta"]["months"] = N
    segs = segments(rH)
    res["segments"] = [{"peak": str(window(R, *MAIN).index[p - 1]) if p > 0 else "1987-12", "trough": str(window(R, *MAIN).index[q - 1]),
                        "H": float(np.expm1(l))} for (p, q), l in zip(segs, seg_logs(rH, segs))]
    res["H"] = stats(rH, cw)
    labels = list(window(R, *MAIN).index)
    res["H"]["mdd_span"] = mdd_span(rH, labels)

    cand, ps = {}, {}
    for k, s in sigs.items():
        e = exposure(s, *MAIN)
        r = sim(e.values, Rw, cw)
        st = stats(r, cw, e.values)
        st["mdd_span"] = mdd_span(r, labels)
        w = st["avg_exposure"]
        rB = sim(np.full(N, w), Rw, cw, 0.0)
        B = stats(rB, cw)
        D1 = st["mdd"] - res["H"]["mdd"]
        D2 = st["cagr"] - res["H"]["cagr"]
        D3 = st["cagr"] - B["cagr"]
        # R1
        halves = []
        for a, b in HALVES:
            eh = exposure(s, a, b); Rh, ch = window(R, a, b).values, window(cash, a, b).values
            # 半段第一个月的成本按上一月实际仓位
            prev = exposure(s, MAIN[0], MAIN[1]).shift(1).loc[pd.Period(a, "M")]
            rh = sim(eh.values, Rh, ch, KAPPA, 1.0 if np.isnan(prev) else prev)
            sh, sH = stats(rh, ch), stats(Rh, ch)
            halves.append({"window": [a, b], "C": sh, "H": sH, "mdd_diff": sh["mdd"] - sH["mdd"], "cagr_diff": sh["cagr"] - sH["cagr"],
                           "ok": bool(sh["mdd"] - sH["mdd"] > 0 and sh["cagr"] - sH["cagr"] >= -0.02)})
        R1 = all(h["ok"] for h in halves)
        # R2
        e2 = exposure(s, *MAIN, lag=2, fill_head=1.0)
        r2 = sim(e2.values, Rw, cw); s2 = stats(r2, cw, e2.values)
        R2 = {"C": s2, "D1": s2["mdd"] - res["H"]["mdd"], "D2": s2["cagr"] - res["H"]["cagr"]}
        R2["ok"] = bool(R2["D1"] >= 0.10 and R2["D2"] >= -0.01)
        # R3
        L0 = loss_ratio(r, rH, segs)
        ks = list(range(12, N - 12 + 1))
        Lk = [loss_ratio(sim(np.roll(e.values, kk), Rw, cw), rH, segs) for kk in ks]
        p = (1 + sum(1 for x in Lk if x <= L0)) / (len(ks) + 1)
        ps[k] = p
        # R4
        diffs = [a_ - b_ for a_, b_ in zip(seg_logs(r, segs), seg_logs(rH, segs))]
        j = int(np.argmax(diffs)); pj, qj = segs[j]
        keep = np.ones(N, bool); keep[pj:qj] = False
        R4 = {"removed": res["segments"][j], "mdd_C": mdd(r[keep]), "mdd_H": mdd(rH[keep])}
        R4["D1"] = R4["mdd_C"] - R4["mdd_H"]; R4["ok"] = bool(R4["D1"] > 0)
        # R5
        r5 = sim(e.values, Rw, cw, 2 * KAPPA); s5 = stats(r5, cw)
        R5 = {"C": s5, "D1": s5["mdd"] - res["H"]["mdd"], "D2": s5["cagr"] - res["H"]["cagr"]}
        R5["ok"] = bool(R5["D1"] >= 0.10 and R5["D2"] >= -0.01)
        cand[k] = {"stats": st, "Bavg": B, "D1": D1, "D2": D2, "D3": D3,
                   "D1_ok": bool(D1 >= 0.10), "D2_ok": bool(D2 >= -0.01), "D3_ok": bool(D3 > 0),
                   "R1": {"halves": halves, "ok": R1}, "R2": R2, "R3": {"L0": L0, "p_raw": p, "K": len(ks),
                   "L_placebo_median": float(np.median(Lk))}, "R4": R4, "R5": R5,
                   "seg_C": [float(np.expm1(x)) for x in seg_logs(r, segs)],
                   "exposure": {str(m): float(v) for m, v in e.items()},
                   "equity": [float(x) for x in np.cumprod(1 + r)]}
    adj = holm([ps["C1"], ps["C2"]])
    for k, a in zip(["C1", "C2"], adj):
        c = cand[k]
        c["R3"]["p_holm"] = a; c["R3"]["ok"] = bool(a <= 0.10)
        main_ok = c["D1_ok"] and c["D2_ok"] and c["D3_ok"]
        rob = {x: c[x]["ok"] for x in ["R1", "R2", "R3", "R4", "R5"]}
        c["robust"] = rob
        c["verdict"] = ("历史未证伪" if main_ok and all(rob.values()) else "部分成立（历史）" if main_ok else "不通过")
    res["candidates"] = cand
    res["equity_H"] = [float(x) for x in np.cumprod(1 + rH)]
    res["months_list"] = [str(m) for m in window(R, *MAIN).index]

    # ---------- 报告项 ----------
    rep = {}
    # 日收盘回撤
    hd = X["hsi_d"]; hd = hd[(hd.index >= pd.Timestamp("1987-12-01"))]
    dr = hd.pct_change()
    dd = {}
    for k in ["H", "C1", "C2"]:
        rets = []
        for m in window(R, *MAIN).index:
            idx = dr.index[(dr.index.to_period("M") == m)]
            e_m = 1.0 if k == "H" else cand[k]["exposure"][str(m)]
            nd = len(idx); cd = (1 + cash[m]) ** (1 / nd) - 1
            for i, t in enumerate(idx):
                x = dr[t] + (X["div"][m] if i == nd - 1 else 0.0)
                rr = e_m * x + (1 - e_m) * cd
                if i == 0 and k != "H":
                    prev = cand[k]["exposure"].get(str(m - 1), 1.0)
                    rr -= KAPPA * abs(e_m - prev)
                rets.append(rr)
        dd[k] = mdd(rets)
    rep["daily_mdd"] = dd
    # C1 从 1987-10 起
    e87 = exposure(sigs["C1"], "1987-10", MAIN[1])
    r87 = sim(e87.values, window(R, "1987-10", MAIN[1]).values, window(cash, "1987-10", MAIN[1]).values)
    H87 = window(R, "1987-10", MAIN[1]).values
    rep["C1_from_1987_10"] = {"C1": stats(r87, window(cash, "1987-10", MAIN[1]).values), "H": stats(H87, window(cash, "1987-10", MAIN[1]).values)}
    # 股息敏感性
    sens = {}
    for y in (0.022, 0.042):
        Xs = build(d, y); Rs, cs = window(Xs["R"], *MAIN).values, window(Xs["cash"], *MAIN).values
        out = {"H": stats(Rs, cs)}
        for k, s in {"C1": sig_sma(Xs["P"], 10), "C2": sig_tsmom(Xs["R"], Xs["cash"], 12)}.items():
            e = exposure(s, *MAIN); out[k] = stats(sim(e.values, Rs, cs), cs)
        sens[str(y)] = out
    rep["dividend_sensitivity"] = sens
    # 可交易版本：盈富 2800
    p0 = X["p0"]; p0m = month_end(p0)
    Dm = X["D"].groupby(X["D"].index.to_period("M")).sum()
    R2800 = (p0m + Dm.reindex(p0m.index).fillna(0)) / p0m.shift(1) - 1
    a, b = "2000-01", MAIN[1]
    Rt, ct = window(R2800, a, b).values, window(cash, a, b).values
    trad = {"window": [a, b], "H_2800": stats(Rt, ct), "H_hsi_approx": stats(window(R, a, b).values, ct)}
    for k, s in sigs.items():
        e = exposure(s, a, b); trad[k] = stats(sim(e.values, Rt, ct), ct)
    rep["tradable_2800"] = trad
    # GTR 核对
    g = month_end(daily(d, "em_hsigtri_daily"))
    w = pd.period_range("2019-09", "2026-10", freq="M")
    rep["gtr_check"] = {"approx_cagr": cagr(R.loc[w].values), "gtr_cagr": cagr((g / g.shift(1) - 1).loc[w].values),
                        "monthly_corr": float(np.corrcoef(R.loc[w].values, (g / g.shift(1) - 1).loc[w].values)[0, 1])}
    res["report"] = rep

    # ---------- 探索（不能采用） ----------
    ex = {}

    def run_x(name, e, a=MAIN[0], b=MAIN[1], Rser=R, note=""):
        Rx, cx = window(Rser, a, b).values, window(cash, a, b).values
        r = sim(e.values, Rx, cx)
        ex[name] = {"window": [a, b], "C": stats(r, cx, e.values), "H": stats(Rx, cx), "note": note}

    for n in (6, 8, 12):
        run_x(f"X1_sma{n}", exposure(sig_sma(P, n), *MAIN))
    for n in (3, 6, 9):
        run_x(f"X2_tsmom{n}", exposure(sig_tsmom(R, cash, n), *MAIN))
    run_x("X3_C1_half", exposure(sigs["C1"], *MAIN, out=0.5))
    run_x("X3_C2_half", exposure(sigs["C2"], *MAIN, out=0.5))
    both = ((sigs["C1"] == 0) & (sigs["C2"] == 0)).astype(float)
    both = (1 - both).where(sigs["C1"].notna() & sigs["C2"].notna())
    run_x("X4_both_out", exposure(both, *MAIN))
    either = ((sigs["C1"] == 1) & (sigs["C2"] == 1)).astype(float).where(sigs["C1"].notna() & sigs["C2"].notna())
    run_x("X5_either_out", exposure(either, *MAIN))
    # X6 日度 200 日均线
    hd = X["hsi_d"]; ma = hd.rolling(200).mean(); sd_ = (hd > ma).astype(float).where(ma.notna())
    e_d = sd_.shift(2)  # t 日收盘信号，t+1 收盘调仓，作用于 t+2 日收益
    dret = hd.pct_change()
    span = (hd.index >= pd.Timestamp("1988-01-04")) & (hd.index <= pd.Timestamp("2026-10-30"))
    idx = hd.index[span]
    divd = pd.Series(0.0, index=hd.index)
    cashd = pd.Series(0.0, index=hd.index)
    for m, grp in pd.Series(hd.index, index=hd.index).groupby(hd.index.to_period("M")):
        if m in X["div"].index:
            divd[grp.index[-1]] = X["div"][m]
            cashd[grp.index] = (1 + cash[m]) ** (1 / len(grp)) - 1
    ev = e_d[idx].values; assert not np.isnan(ev).any()
    xr = (dret + divd)[idx].values; cd = cashd[idx].values
    prev = np.concatenate([[1.0], ev[:-1]])
    rd = ev * xr + (1 - ev) * cd - KAPPA * np.abs(ev - prev)
    ndays = len(idx); years = (idx[-1] - idx[0]).days / 365.25
    ex["X6_daily_ma200"] = {"window": ["1988-01-04", "2026-10-30"],
                            "C": {"cagr": float(np.prod(1 + rd) ** (1 / years) - 1), "mdd": mdd(rd), "avg_exposure": float(ev.mean()),
                                  "switches_per_year": float(np.sum(np.abs(np.diff(ev)) > 0) / years)},
                            "H": {"cagr": float(np.prod(1 + xr) ** (1 / years) - 1), "mdd": mdd(xr)}, "note": "日收盘口径"}
    # X7 恒生国企
    hc = month_end(daily(d, "yahoo_hsce_daily"))
    Rhc = hc / hc.shift(1) - 1 + 0.03 / 12
    cash_hc = cash.reindex(Rhc.index)
    s1 = sig_sma(hc, 10); s2 = sig_tsmom(Rhc, cash_hc, 12)
    for nm, s in (("X7_hsce_C1", s1), ("X7_hsce_C2", s2)):
        run_x(nm, exposure(s, "1995-01", MAIN[1]), "1995-01", MAIN[1], Rhc, "收益与信号都用恒生国企，股息按 3.0% 近似")
    # X8 AH 溢价
    ah = month_end(daily(d, "em_hsahp_daily"))
    z = (ah - ah.rolling(36).mean()) / ah.rolling(36).std()
    z = z.reindex(P.index)
    s8 = (z > -1).astype(float).where(z.notna())
    s8r = (z < 1).astype(float).where(z.notna())
    run_x("X8_ah_low_half", exposure(s8, "2009-01", MAIN[1], out=0.5), "2009-01", MAIN[1], note="H 股相对 A 股偏贵（z ≤ −1）时 50%")
    run_x("X8r_ah_high_half", exposure(s8r, "2009-01", MAIN[1], out=0.5), "2009-01", MAIN[1], note="z ≥ +1 时 50%")
    # X9 HIBOR 急升
    hib = pd.Series({pd.Period(r[0], "M"): r[1] for r in d["hkma_hibor_month_end"]})
    up = (hib - hib.shift(3)) >= 1.0
    s9 = (~up).astype(float).where(hib.shift(3).notna()).reindex(P.index)
    run_x("X9_hibor_jump", exposure(s9, "1997-01", MAIN[1], out=0.5), "1997-01", MAIN[1])
    # X10 总结余腰斩
    ab = pd.Series({pd.Timestamp(r[0]): r[1] for r in d["hkma_daily_liquidity"] if r[1] is not None}).sort_index()
    abm = month_end(ab)
    s10 = (abm > 0.5 * abm.shift(6)).astype(float).where(abm.shift(6).notna()).reindex(P.index)
    run_x("X10_aggbal_halve", exposure(s10, "2002-08", MAIN[1], out=0.5), "2002-08", MAIN[1], note="CLARIFY-1：起点由 2002-07 改为 2002-08（总结余 2002-01 起，6 个月前的值最早在 2002-07 月末可得）")
    # X11 美联储最近一次变动方向
    fed = pd.concat([daily(d, "fred_dfedtar"), daily(d, "fred_dfedtaru")]).sort_index()
    chg = fed.diff(); chg = chg[chg.abs() > 1e-9]
    last_dir = pd.Series(index=P.index, dtype=float)
    for m in P.index:
        c_ = chg[chg.index <= m.to_timestamp(how="end")]
        last_dir[m] = np.nan if len(c_) == 0 else (0.0 if c_.iloc[-1] > 0 else 1.0)
    run_x("X11_fed_hike", exposure(last_dir, *MAIN, out=0.5))
    # X12 五月卖出
    hal = pd.Series([0.0 if 5 <= m.month <= 10 else 1.0 for m in P.index], index=P.index)
    # 季节规则：月 t 的仓位直接由月份决定（不滞后）
    hal_sig = hal.shift(-1)
    run_x("X12_sell_in_may", exposure(hal_sig, *MAIN))
    run_x("X12b_sell_in_may_half", exposure(hal_sig, *MAIN, out=0.5))
    res["exploration"] = ex

    json.dump(res, open(os.path.join(HERE, "results.json"), "w"), ensure_ascii=False, indent=1)
    for k in ["C1", "C2"]:
        c = cand[k]
        print(k, c["verdict"], {x: round(c["stats"][x], 4) for x in ["cagr", "mdd", "sharpe", "avg_exposure", "switches_per_year"]},
              "D1 %.4f D2 %.4f D3 %.4f" % (c["D1"], c["D2"], c["D3"]), c["robust"], "p_raw %.4f holm %.4f L0 %.4f" % (c["R3"]["p_raw"], c["R3"]["p_holm"], c["R3"]["L0"]))
    print("H", {x: (round(v, 4) if isinstance(v, float) else v) for x, v in res["H"].items()})
    print("segments", res["segments"])


if __name__ == "__main__":
    main()
