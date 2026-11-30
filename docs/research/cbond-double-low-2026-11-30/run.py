"""L-093 主实现：可转债双低轮动（SPEC.md）。输出 results.json。

用法（worktree 根目录）：/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I \
    docs/research/cbond-double-low-2026-11-30/run.py
"""
import json
import pathlib
import sys

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from common_data import Data  # noqa: E402

D = Data()
CAL = D.cal
KAPPA = 0.0015
N = 20
START = pd.Timestamp("2018-01-02")
END = pd.Timestamp("2026-11-27")
HALF = pd.Timestamp("2022-06-30")
SEED = 20261130


# ---------- 选债规则 ----------
def conv_price_matrix():
    """逐日转股价（正股价 = 转股价值 × 转股价 / 100）。"""
    m = np.full(D.close.shape, np.nan)
    for j, c in enumerate(D.codes):
        for row in D.snap["cb_daily"][c]:
            d = pd.Timestamp(row[0])
            if d in D.pos and row[2] is not None:
                m[D.pos[d], j] = float(row[2])
    return m


CONVP = conv_price_matrix()
STOCK = D.cval * CONVP / 100.0
EXPIRE = np.array([pd.Timestamp(D.lst[c]["EXPIRE_DATE"][:10]) if D.lst[c].get("EXPIRE_DATE") else pd.NaT for c in D.codes])


def score_dl(i, e, a=1.0):
    return D.close[i, e] + a * D.prem[i, e]


def pick(i, e, score, n):
    if len(e) == 0:
        return np.array([], dtype=int)
    s = score(i, e)
    order = np.lexsort((np.array([D.codes[k] for k in e]), s))
    return e[order[:n]]


def filt_c2(i, e, price=True, stock=True, size=False):
    ok = np.ones(len(e), dtype=bool)
    if price:
        ok &= D.close[i, e] >= 90
    if stock:
        sp = STOCK[i, e]
        ok &= ~(sp < 2)   # 缺值不剔除
    if size:
        ok &= D.scale[e] >= 3
    return e[ok]


def rule_c1(i, n=N):
    return pick(i, D.eligible(i), score_dl, n)


def rule_c2(i, n=N):
    return pick(i, filt_c2(i, D.eligible(i)), score_dl, n)


# ---------- 回测 ----------
def rebalance_points(freq="M"):
    """返回 [(排序日位置, 成交日位置)]，主窗口内。"""
    s = pd.Series(range(len(CAL)), index=CAL)
    if freq == "M":
        g = s.groupby(CAL.to_period("M")).max()
    else:
        g = s.groupby(CAL.to_period("W-FRI")).max()
    pts = []
    for t in g.values:
        t = int(t)
        if t + 1 >= len(CAL):
            continue
        e = t + 1
        if CAL[e] < START or CAL[e] > END:
            continue
        pts.append((t, e))
    return pts


PTS_M = rebalance_points("M")
assert CAL[PTS_M[0][1]] == START, CAL[PTS_M[0][1]]
I_END = D.pos[END]


def backtest(selections, pts=PTS_M, kappa=KAPPA, W=None, same_day=False):
    """selections: 与 pts 等长的列位置数组列表。返回日净值 Series（START 起，=1）与年换手。"""
    W = D.W if W is None else W
    nav = np.full(len(CAL), np.nan)
    i0 = pts[0][1]
    nav_val = 1.0
    prev_w = None  # 上一期漂移后的权重（dict 列 → 权重），现金另记
    turn = 0.0
    for p, (t, e) in enumerate(pts):
        ex = t if same_day else e
        nxt = (pts[p + 1][0] if same_day else pts[p + 1][1]) if p + 1 < len(pts) else I_END
        sel = selections[p]
        k = len(sel)
        new_w = {int(b): 1.0 / k for b in sel} if k else {}
        if prev_w is None:
            tr = sum(new_w.values())
        else:
            keys = set(new_w) | set(prev_w)
            tr = sum(abs(new_w.get(b, 0.0) - prev_w.get(b, 0.0)) for b in keys)
        turn += tr
        nav_val *= (1 - kappa * tr)
        if k == 0:
            seg = D.cash_idx.values[ex:nxt + 1] / D.cash_idx.values[ex]
            nav[ex:nxt + 1] = nav_val * seg
            prev_w = {}
            nav_val = nav[nxt]
            continue
        cols = np.array(sel, dtype=int)
        g = W[ex:nxt + 1, cols] / W[ex, cols]
        val = g.mean(axis=1)
        nav[ex:nxt + 1] = nav_val * val
        # 漂移后权重；已走到 L_b 的（现金）不计卖出成本
        endg = g[-1]
        tot = endg.sum()
        alive = D.last[cols] >= nxt
        alive |= D.alive_end[cols]
        prev_w = {int(b): float(endg[q] / tot) for q, b in enumerate(cols) if alive[q]}
        nav_val = nav[nxt]
    s = pd.Series(nav, index=CAL).loc[CAL[i0]:END].ffill()
    years = (END - CAL[i0]).days / 365.25
    return s / s.iloc[0], turn / 2 / years  # 单边年换手


def stats(nav, a=None, b=None):
    s = nav.loc[a or nav.index[0]:b or nav.index[-1]]
    s = s / s.iloc[0]
    days = (s.index[-1] - s.index[0]).days
    cagr = s.iloc[-1] ** (365.25 / days) - 1
    dd = s / s.cummax() - 1
    trough = dd.idxmin()
    peak = s.loc[:trough].idxmax()
    m = s.resample("ME").last()
    m = pd.concat([s.iloc[:1], m])
    m = m[~m.index.duplicated(keep="last")]
    mr = m.pct_change().dropna()
    cr = D.cash_rate.resample("ME").last().shift(1).reindex(mr.index, method="ffill") / 12
    ex = mr - cr.values
    sharpe = ex.mean() / mr.std(ddof=1) * np.sqrt(12)
    vol = s.pct_change().dropna().std(ddof=1) * np.sqrt(252)
    return {"cagr": 100 * cagr, "mdd": 100 * dd.min(), "sharpe": float(sharpe), "vol": 100 * vol,
            "ddPeak": str(peak.date()), "ddTrough": str(trough.date())}


def seg_ret(nav, a, b):
    s = nav.loc[a:b]
    return 100 * (s.iloc[-1] / s.iloc[0] - 1)


def year_rets(nav):
    out = {}
    for y in range(2018, 2027):
        s = nav.loc[f"{y - 1}-12-25":f"{y}-12-31"]
        prev = nav.loc[:f"{y - 1}-12-31"]
        base = prev.iloc[-1] if len(prev) else nav.iloc[0]
        out[y] = 100 * (s.iloc[-1] / base - 1)
    return out


def drop_year_cagr(nav_c, nav_h, year):
    rc = nav_c.pct_change().fillna(0)
    rh = nav_h.pct_change().fillna(0)
    keep = rc.index.year != year
    days_total = (nav_c.index[-1] - nav_c.index[0]).days
    yr = nav_c.index[nav_c.index.year == year]
    yr_days = (min(yr[-1], nav_c.index[-1]) - max(pd.Timestamp(f"{year - 1}-12-31"), nav_c.index[0])).days
    span = (days_total - yr_days) / 365.25
    gc = (1 + rc[keep]).prod()
    gh = (1 + rh[keep]).prod()
    return 100 * (gc ** (1 / span) - 1), 100 * (gh ** (1 / span) - 1)


H_NAV = (D.h832.loc[START:END] / D.h832.loc[START])
H300_NAV = (D.h300.loc[START:END] / D.h300.loc[START])


def selections_for(rule, pts=PTS_M):
    return [rule(t) for t, _ in pts]


def lagged(sels, pts=PTS_M):
    out = [sels[0]]
    for p in range(1, len(pts)):
        e = pts[p][1]
        prev = sels[p - 1]
        lastx = np.where(D.alive_end[prev], 10 ** 9, D.last[prev])
        out.append(prev[lastx - e >= 10] if len(prev) else prev)
    return out


def W_no_coupon():
    """不加票息的财富指数（报告项）。"""
    nd, nb = D.close.shape
    W = np.full((nd, nb), np.nan)
    cd = D.cash_daily.values
    for j in range(nb):
        i0, i1 = max(D.first[j], 0), D.last[j]
        if i1 < 0 or i1 < i0:
            continue
        p = D.close[i0:i1 + 1, j]
        w = p / p[0]
        W[i0:i1 + 1, j] = w
        if i1 + 1 < nd:
            W[i1 + 1:, j] = w[-1] * D.term_adj[j] * np.cumprod(1 + cd[i1 + 1:])
    return W


def placebo(pool_fn, cand_cagr, draws=1000, seed=SEED, n=N, kappa=KAPPA):
    rng = np.random.default_rng(seed)
    pools = [pool_fn(t) for t, _ in PTS_M]
    hits = 0
    vals = []
    for _ in range(draws):
        sels = [rng.choice(pl, size=min(n, len(pl)), replace=False) for pl in pools]
        nav, _ = backtest(sels, kappa=kappa)
        c = stats(nav)["cagr"]
        vals.append(c)
        hits += c >= cand_cagr
    return (1 + hits) / (draws + 1), vals


def holm(ps):
    order = np.argsort(ps)
    m = len(ps)
    adj = np.zeros(m)
    run = 0.0
    for r, k in enumerate(order):
        run = max(run, min(1.0, (m - r) * ps[k]))
        adj[k] = run
    return adj.tolist()


def main():
    res = {"study": "L-093", "window": {"start": str(START.date()), "end": str(END.date()), "rebalances": len(PTS_M)}}
    sels = {"C1": selections_for(rule_c1), "C2": selections_for(rule_c2)}
    pools = {"C1": lambda t: D.eligible(t), "C2": lambda t: filt_c2(t, D.eligible(t))}
    allew = selections_for(lambda t: D.eligible(t))
    navs, turns = {}, {}
    for k in ("C1", "C2"):
        navs[k], turns[k] = backtest(sels[k])
    navs["EW"], turns["EW"] = backtest(allew)
    navs["H"] = H_NAV
    navs["H300"] = H300_NAV
    main_stats = {k: stats(v) for k, v in navs.items()}
    for k in ("C1", "C2", "EW"):
        main_stats[k]["turnover"] = 100 * turns[k]
    for k in ("C1", "C2"):
        main_stats[k]["avgHold"] = float(np.mean([len(s) for s in sels[k]]))
        main_stats[k]["avgDL"] = float(np.mean([np.mean(D.close[t, s] + D.prem[t, s]) for (t, _), s in zip(PTS_M, sels[k]) if len(s)]))
        main_stats[k]["avgPrice"] = float(np.mean([np.mean(D.close[t, s]) for (t, _), s in zip(PTS_M, sels[k]) if len(s)]))
        main_stats[k]["avgPremium"] = float(np.mean([np.mean(D.prem[t, s]) for (t, _), s in zip(PTS_M, sels[k]) if len(s)]))
    main_stats["EW"]["avgHold"] = float(np.mean([len(s) for s in allew]))
    for k in navs:
        main_stats[k]["firstHalf"] = stats(navs[k], START, HALF)["cagr"]
        main_stats[k]["secondHalf"] = stats(navs[k], HALF, END)["cagr"]
        main_stats[k]["from2020"] = stats(navs[k], "2020-01-02", END)["cagr"]
        main_stats[k]["from2023"] = stats(navs[k], "2023-01-03", END)["cagr"]
        main_stats[k]["from2020Mdd"] = stats(navs[k], "2020-01-02", END)["mdd"]
        main_stats[k]["from2023Mdd"] = stats(navs[k], "2023-01-03", END)["mdd"]
    res["main"] = main_stats
    H = main_stats["H"]

    # 逐段
    segs = [("2018 年全年", "2018-01-02", "2018-12-28"), ("2022 年全年", "2021-12-31", "2022-12-30"),
            ("2024 年初小盘踩踏", "2024-01-02", "2024-02-07"), ("2024 退市新规恐慌", "2024-04-12", "2024-09-23"),
            ("2020 年起", "2020-01-02", str(END.date())), ("2023 年起", "2023-01-03", str(END.date()))]
    res["segments"] = []
    for lab, a, b in segs:
        row = {"label": lab, "start": a, "end": b}
        for k in ("C1", "C2", "EW", "H", "H300"):
            row[k] = seg_ret(navs[k], a, b)
            row[k + "_mdd"] = stats(navs[k], a, b)["mdd"]
        res["segments"].append(row)
    res["years"] = {k: year_rets(navs[k]) for k in ("C1", "C2", "EW", "H", "H300")}

    # 门槛
    lag_navs = {k: backtest(lagged(sels[k]))[0] for k in ("C1", "C2")}
    cost2 = {k: backtest(sels[k], kappa=2 * KAPPA)[0] for k in ("C1", "C2")}
    plc = {}
    for k in ("C1", "C2"):
        p, vals = placebo(pools[k], main_stats[k]["cagr"])
        plc[k] = {"p": p, "median": float(np.median(vals)), "p90": float(np.percentile(vals, 90)), "p10": float(np.percentile(vals, 10))}
    adj = holm([plc["C1"]["p"], plc["C2"]["p"]])
    plc["C1"]["holm"], plc["C2"]["holm"] = adj
    gates = {}
    for k in ("C1", "C2"):
        S = main_stats[k]
        rows = []
        d1 = S["cagr"] - H["cagr"]
        dm = S["mdd"] - H["mdd"]
        rows.append({"id": "O1", "pass": d1 >= 2.0, "value": d1})
        rows.append({"id": "O2", "pass": dm >= -3.0, "value": dm})
        rows.append({"id": "O3", "pass": S["sharpe"] >= H["sharpe"], "value": S["sharpe"] - H["sharpe"]})
        h1c, h1h = stats(navs[k], START, HALF), stats(H_NAV, START, HALF)
        h2c, h2h = stats(navs[k], HALF, END), stats(H_NAV, HALF, END)
        r1 = (h1c["cagr"] - h1h["cagr"] > 0 and h2c["cagr"] - h2h["cagr"] > 0 and h1c["mdd"] - h1h["mdd"] >= -6
              and h2c["mdd"] - h2h["mdd"] >= -6)
        rows.append({"id": "R1", "pass": bool(r1), "half1": [h1c["cagr"] - h1h["cagr"], h1c["mdd"] - h1h["mdd"]],
                     "half2": [h2c["cagr"] - h2h["cagr"], h2c["mdd"] - h2h["mdd"]]})
        L = stats(lag_navs[k])
        rows.append({"id": "R2", "pass": bool(L["cagr"] - H["cagr"] >= 2 and L["mdd"] - H["mdd"] >= -3),
                     "cagr": L["cagr"], "mdd": L["mdd"], "o1": L["cagr"] - H["cagr"], "o2": L["mdd"] - H["mdd"]})
        rows.append({"id": "R3", "pass": bool(plc[k]["holm"] <= 0.10), **plc[k]})
        yc, yh = res["years"][k], res["years"]["H"]
        best = max(yc, key=lambda y: yc[y] - yh[y])
        c4, h4 = drop_year_cagr(navs[k], H_NAV, best)
        rows.append({"id": "R4", "pass": bool(c4 - h4 > 0), "year": int(best), "cagr": c4, "hCagr": h4, "diff": c4 - h4})
        C = stats(cost2[k])
        rows.append({"id": "R5", "pass": bool(C["cagr"] - H["cagr"] >= 2 and C["mdd"] - H["mdd"] >= -3),
                     "cagr": C["cagr"], "mdd": C["mdd"], "o1": C["cagr"] - H["cagr"], "o2": C["mdd"] - H["mdd"]})
        rows.append({"id": "R6", "pass": bool(d1 > 0 and dm >= -6), "o1": d1, "o2": dm,
                     "from2020": [S["from2020"] - H["from2020"], S["from2020Mdd"] - H["from2020Mdd"]],
                     "from2023": [S["from2023"] - H["from2023"], S["from2023Mdd"] - H["from2023Mdd"]]})
        failed = [r["id"] for r in rows if not r["pass"]]
        main_ok = all(r["pass"] for r in rows[:3])
        verdict = "历史通过" if not failed else ("部分成立（历史）" if main_ok else "不通过")
        gates[k] = {"verdict": verdict, "failed": failed, "rows": rows}
    res["gates"] = gates

    # 报告项
    Wn = W_no_coupon()
    rep = {}
    rep["noCoupon"] = {k: stats(backtest(sels[k], W=Wn)[0]) for k in ("C1", "C2")}
    rep["noCoupon"]["EW"] = stats(backtest(allew, W=Wn)[0])
    sd_sels = {k: selections_for(r) for k, r in (("C1", rule_c1), ("C2", rule_c2))}
    rep["sameDay"] = {k: stats(backtest(sd_sels[k], same_day=True)[0]) for k in ("C1", "C2")}
    rep["vsH300"] = {k: {"cagr": main_stats[k]["cagr"] - main_stats["H300"]["cagr"], "mdd": main_stats[k]["mdd"] - main_stats["H300"]["mdd"]}
                     for k in ("C1", "C2", "EW", "H")}
    # 踩到的信用事件转债
    ev_codes = {"128100", "123015", "128085", "110072", "123099", "128044", "128114", "128062"}
    hits = {}
    for k in ("C1", "C2"):
        hl = []
        for (t, e), s in zip(PTS_M, sels[k]):
            for b in s:
                if D.codes[b] in ev_codes:
                    hl.append({"date": str(CAL[t].date()), "code": D.codes[b], "name": D.lst[D.codes[b]]["SECURITY_NAME_ABBR"],
                               "price": float(D.close[t, b]), "premium": float(D.prem[t, b])})
        # 这些转债在各持有期对组合的贡献（期初权重 × 期内收益，按期内组合净值折算成对累计净值的影响近似：Σ log(1 + 贡献)）
        contrib = 0.0
        for p, ((t, e), s) in enumerate(zip(PTS_M, sels[k])):
            nxt = PTS_M[p + 1][1] if p + 1 < len(PTS_M) else I_END
            cols = np.array(s, dtype=int)
            g = D.W[nxt, cols] / D.W[e, cols]
            port = g.mean()
            for q, b in enumerate(cols):
                if D.codes[b] in ev_codes:
                    contrib += np.log(port / (port - (g[q] - 1) / len(cols)))
        hits[k] = {"months": len(hl), "bonds": sorted({h["name"] for h in hl}), "last": hl[-3:], "logContrib": float(contrib)}
    rep["creditHits"] = hits
    # 补充：只算到 2025 年底的最大回撤（说明主窗口 O2 部分靠指数 2026 年自身下跌；事后描述，不参与判定）
    rep["to2025"] = {k: {"mdd": stats(navs[k], START, "2025-12-31")["mdd"], "cagr": stats(navs[k], START, "2025-12-31")["cagr"]}
                     for k in ("C1", "C2", "EW", "H")}
    # 补充（不在 SPEC 内，不参与判定）：随机组合每月几乎全换，成本比候选高；不计成本时再比一次
    rep["placeboNoCost"] = {}
    for k in ("C1", "C2"):
        c0 = stats(backtest(sels[k], kappa=0.0)[0])["cagr"]
        p0, v0 = placebo(pools[k], c0, draws=1000, kappa=0.0)
        rep["placeboNoCost"][k] = {"cand": c0, "p": p0, "median": float(np.median(v0)), "p90": float(np.percentile(v0, 90))}
    rep["ewNoCost"] = stats(backtest(allew, kappa=0.0)[0])["cagr"]

    # 补充：自建「发行规模 × 价格」加权全市场组合（月度、不计成本）对照官网 000832，检验数据有没有系统性偏高
    def capw(W):
        out = np.full(len(CAL), np.nan)
        v = 1.0
        for p, (t, e) in enumerate(PTS_M):
            nxt = PTS_M[p + 1][1] if p + 1 < len(PTS_M) else I_END
            el = D.eligible(t)
            w = D.scale[el] * D.close[t, el]
            w = w / w.sum()
            g = W[e:nxt + 1, el] / W[e, el]
            out[e:nxt + 1] = v * (g * w).sum(axis=1)
            v = out[nxt]
        s_ = pd.Series(out, index=CAL).loc[START:END]
        return s_ / s_.iloc[0]
    rep["selfCapW"] = {}
    for nm, Wx in (("coupon", D.W), ("noCoupon", Wn)):
        sc = capw(Wx)
        st = stats(sc)
        rep["selfCapW"][nm] = {"cagr": st["cagr"], "mdd": st["mdd"],
                               "dailyCorr": float(sc.pct_change().dropna().corr(H_NAV.pct_change().dropna())),
                               "years": year_rets(sc)}
    # 东财 128080 顺丰转债 2020-08-11 末行收盘 100.0 是停牌后的异常值（CLARIFY-1）；核对它是否进过候选
    sf = D.codes.index("128080")
    rep["shunfengHeld"] = {k: int(sum(sf in set(map(int, s)) for s in sels[k])) for k in ("C1", "C2")}
    rep["eligibleN"] = {"min": int(min(len(D.eligible(t)) for t, _ in PTS_M)), "max": int(max(len(D.eligible(t)) for t, _ in PTS_M)),
                        "first": int(len(D.eligible(PTS_M[0][0]))),
                        "c2PoolFirst": int(len(filt_c2(PTS_M[0][0], D.eligible(PTS_M[0][0])))),
                        "c2PoolMin": int(min(len(filt_c2(t, D.eligible(t))) for t, _ in PTS_M))}
    res["report"] = rep

    # 探索
    ex = []

    def add(key, label, sel_list, pts=PTS_M, kappa=KAPPA, nav=None):
        nv = nav if nav is not None else backtest(sel_list, pts=pts, kappa=kappa)[0]
        s = stats(nv)
        ex.append({"key": key, "label": label, "cagr": s["cagr"], "mdd": s["mdd"], "sharpe": s["sharpe"],
                   "from2022": stats(nv, "2021-12-31", END)["cagr"], "from2022Mdd": stats(nv, "2021-12-31", END)["mdd"]})

    for n in (10, 30, 50):
        add(f"X1_N{n}", f"X1 双低原样 N = {n}", selections_for(lambda t, n=n: rule_c1(t, n)))
    PTS_W = rebalance_points("W")
    add("X2_weekly", "X2 双低原样 周度调仓", [rule_c1(t) for t, _ in PTS_W], pts=PTS_W)
    add("X3_lowprem", "X3 只看低溢价（价格 ≤ 130 中溢价率最低 20 只）",
        selections_for(lambda t: pick(t, D.eligible(t)[D.close[t, D.eligible(t)] <= 130], lambda i, e: D.prem[i, e], N)))
    add("X4_lowprice", "X4 只看低价（价格最低 20 只）", selections_for(lambda t: pick(t, D.eligible(t), lambda i, e: D.close[i, e], N)))
    add("X5_price", "X5a 双低 + 只剔除价格 < 90", selections_for(lambda t: pick(t, filt_c2(t, D.eligible(t), True, False, False), score_dl, N)))
    add("X5_stock", "X5b 双低 + 只剔除正股 < 2 元", selections_for(lambda t: pick(t, filt_c2(t, D.eligible(t), False, True, False), score_dl, N)))
    add("X5_size", "X5c 双低 + 只剔除发行规模 < 3 亿", selections_for(lambda t: pick(t, filt_c2(t, D.eligible(t), False, False, True), score_dl, N)))

    def ttm_ok(t):
        e = D.eligible(t)
        rem = np.array([(EXPIRE[b] - CAL[t]).days / 365.25 if EXPIRE[b] is not pd.NaT else 9 for b in e])
        return e[rem >= 1]
    add("X6_ttm", "X6 双低 + 剔除剩余期限 < 1 年", selections_for(lambda t: pick(t, ttm_ok(t), score_dl, N)))
    add("X7_new", "X7 双低 + 剔除上市不满 20 个交易日", selections_for(lambda t: pick(t, D.eligible(t)[t - D.first[D.eligible(t)] >= 20], score_dl, N)))
    add("X8_a15", "X8a 价格 + 1.5 × 溢价率", selections_for(lambda t: pick(t, D.eligible(t), lambda i, e: score_dl(i, e, 1.5), N)))
    add("X8_a05", "X8b 价格 + 0.5 × 溢价率", selections_for(lambda t: pick(t, D.eligible(t), lambda i, e: score_dl(i, e, 0.5), N)))
    # X9 双低择时：全市场双低中位数 > 扩张窗口 80% 分位 → 下个月半仓
    med = [float(np.median(D.close[t, D.eligible(t)] + D.prem[t, D.eligible(t)])) for t, _ in PTS_M]
    nav_c1 = navs["C1"]
    r = nav_c1.pct_change().fillna(0)
    cash = D.cash_daily.loc[r.index]
    expo = pd.Series(1.0, index=r.index)
    for p, (t, e) in enumerate(PTS_M):
        hist = med[:p + 1]
        half = len(hist) >= 12 and med[p] > np.percentile(hist, 80)
        nxt = PTS_M[p + 1][1] if p + 1 < len(PTS_M) else I_END
        if half:
            expo.loc[CAL[e + 1]:CAL[nxt]] = 0.5
    nav9 = (1 + expo * r + (1 - expo) * cash).cumprod()
    add("X9_timing", "X9 双低择时（全市场双低中位数高于 80% 分位时半仓）", None, nav=nav9 / nav9.iloc[0])
    # X10 50/50 中证转债 + C1（月度再平衡，不计成本差异）
    rc = nav_c1.pct_change().fillna(0)
    rh = H_NAV.pct_change().fillna(0)
    wv = pd.Series(np.nan, index=rc.index)
    navx = [1.0]
    a_, b_ = 0.5, 0.5
    reb = {CAL[e] for _, e in PTS_M}
    for d in rc.index[1:]:
        a_ *= 1 + rc[d]
        b_ *= 1 + rh[d]
        v = a_ + b_
        navx.append(v)
        if d in reb:
            a_, b_ = v / 2, v / 2
    add("X10_mix", "X10 一半中证转债 + 一半双低原样（月度再平衡）", None, nav=pd.Series(navx, index=rc.index))
    res["explore"] = ex
    res["navMonthly"] = {k: [[str(d.date()), round(float(v), 5)] for d, v in navs[k].resample("ME").last().items()] for k in navs}
    (HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1, default=float) + "\n")
    print(json.dumps({k: {m: round(v[m], 2) for m in ("cagr", "mdd", "sharpe")} for k, v in main_stats.items()}, ensure_ascii=False))
    for k in ("C1", "C2"):
        print(k, gates[k]["verdict"], gates[k]["failed"])


if __name__ == "__main__":
    main()
