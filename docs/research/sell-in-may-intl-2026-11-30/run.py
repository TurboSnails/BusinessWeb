"""L-104 主实现：五月卖出半仓多市场确认（按 SPEC v1，预注册 fd33702e）。

用法（worktree 根目录）：
  /Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/sell-in-may-intl-2026-11-30/run.py
输出本目录 results.json（只含汇总数字，不含 MSCI 月度序列）。
"""
import hashlib
import itertools
import json
import math
import pathlib

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
CACHE = ROOT / ".local" / "sell-in-may-intl"
MAN = json.loads((HERE / "inputs-manifest.json").read_text())
FRED = json.loads((HERE / "inputs-fred.json").read_text())

START, END = pd.Period("2001-01", "M"), pd.Period("2026-10", "M")
KAPPA = 0.001
X = 12
SUMMER = frozenset(range(5, 11))
DM = {"Austria", "Finland", "Ireland", "NewZealand", "Portugal", "Singapore"}


# ---------- 数据 ----------
def load_levels(market, key):
    meta = next(m for m in MAN["markets"] if m["market"] == market)["variants"][key]
    if meta["n"] == 0:
        return None
    raw = (CACHE / meta["file"]).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == meta["sha256"], f"sha256 mismatch {meta['file']}"
    d = json.loads(raw)["indexes"]["INDEX_LEVELS"]
    return pd.Series({pd.Period(str(x["calc_date"])[:6], "M"): float(x["level_eod"]) for x in d}).sort_index()


MARKETS = [m["market"] for m in MAN["markets"]]
ZH = {m["market"]: m["zh"] for m in MAN["markets"]}
MONTHS = pd.period_range(START, END, freq="M")
N_M = len(MONTHS)
MON = np.array([p.month for p in MONTHS])


def returns(key):
    out = {}
    for mk in MARKETS:
        s = load_levels(mk, key)
        if s is None:
            continue
        r = s.pct_change().reindex(MONTHS)
        out[mk] = r.to_numpy()
    return out


tb = FRED["TB3MS"]
CASH = np.array([tb[str(p - 1)] / 100 / 12 for p in MONTHS])
R = returns("GRTR_USD")
assert len(R) == 20 and all(np.isfinite(v).all() for v in R.values())
RM = np.vstack([R[m] for m in MARKETS])  # 20 × 310


# ---------- 记账 ----------
def weights(half_months, summer_w=0.5, months=MON):
    return np.where(np.isin(months, list(half_months)), summer_w, 1.0)


def strat(ret, w, cash, kappa=KAPPA):
    prev = np.concatenate([[1.0], w[:-1]])
    return w * ret + (1 - w) * cash - kappa * np.abs(w - prev)


def const(ret, wbar, cash):
    return wbar * ret + (1 - wbar) * cash


def nav(r):
    return np.concatenate([[1.0], np.cumprod(1 + r)])


def ann(r):
    r = r[np.isfinite(r)]
    return float(nav(r)[-1] ** (12 / len(r)) - 1)


def mdd(r):
    r = r[np.isfinite(r)]
    v = nav(r)
    return float((v / np.maximum.accumulate(v) - 1).min())


def sharpe(r, c):
    m = np.isfinite(r)
    e = r[m] - c[m]
    return float(e.mean() / e.std(ddof=1) * math.sqrt(12))


def stats(r, c):
    return {"ann": ann(r), "mdd": mdd(r), "sharpe": sharpe(r, c)}


def idx(a, b=None):
    a = pd.Period(a, "M")
    b = pd.Period(b, "M") if b else END
    return np.array([(p >= a) and (p <= b) for p in MONTHS])


SEG = {
    "full": idx("2001-01"), "h1": idx("2001-01", "2013-11"), "h2": idx("2013-12"),
    "from2002": idx("2002-01"), "from2003": idx("2003-01"), "from2012_05": idx("2012-05"),
    "from2015": idx("2015-01"), "from2020": idx("2020-01"), "from2023": idx("2023-01"),
}


def triple(ret, cash, half=SUMMER, summer_w=0.5, kappa=KAPPA, mask=None):
    """返回 (C, H, Bavg) 三条月收益（mask 内），C 的仓位按全窗口算再切段（成本连续）。"""
    w = weights(half, summer_w)
    c = strat(ret, w, cash, kappa)
    mask = SEG["full"] if mask is None else mask
    wbar = float(w[mask].mean())
    b = const(ret, wbar, cash)
    return c[mask], ret[mask], b[mask], cash[mask], wbar


def compare(ret, cash, **kw):
    c, h, b, cc, wbar = triple(ret, cash, **kw)
    sc, sh, sb = stats(c, cc), stats(h, cc), stats(b, cc)
    return {"C": sc, "H": sh, "Bavg": sb, "wbar": wbar,
            "mdd_diff": (sc["mdd"] - sh["mdd"]) * 100, "ann_diff": (sc["ann"] - sh["ann"]) * 100,
            "ann_vs_bavg": (sc["ann"] - sb["ann"]) * 100}


def d123(cmp):
    return {"D1": cmp["mdd_diff"] >= 10.0, "D2": cmp["ann_diff"] >= -1.0, "D3": cmp["ann_vs_bavg"] > 0}


def relaxed(cmp):
    return cmp["mdd_diff"] > 0 and cmp["ann_diff"] >= -2.0


# ---------- 危机段 ----------
def crisis_segments(h):
    v = nav(h)
    segs, peak_i, i = [], 0, 1
    n = len(v)
    while i < n:
        if v[i] >= v[peak_i]:
            peak_i = i
            i += 1
            continue
        # 进入回撤：找再创新高前的最低点
        j = i
        trough_i = i
        while j < n and v[j] < v[peak_i]:
            if v[j] < v[trough_i]:
                trough_i = j
            j += 1
        dd = v[trough_i] / v[peak_i] - 1
        if dd <= -0.20:
            segs.append((peak_i, trough_i, j if j < n else None, dd))
        peak_i = j if j < n else peak_i
        i = j + 1 if j < n else n
    return segs  # nav 下标：段内收益月 = 下标 (peak, trough] → 收益数组下标 peak .. trough-1


def drop_best(c, h):
    segs = crisis_segments(h)
    if not segs:
        return c, h, None
    best, bc = None, -1e9
    for p, t, rec, dd in segs:
        contrib = math.log(np.prod(1 + c[p:t])) - math.log(np.prod(1 + h[p:t]))
        if contrib > bc:
            bc, best = contrib, (p, t, dd)
    p, t, dd = best
    keep = np.ones(len(c), bool)
    keep[p:t] = False
    return c[keep], h[keep], {"peak_idx": p, "trough_idx": t, "dd": dd, "contrib": bc}


def seg_table(c, h, months):
    out = []
    for p, t, rec, dd in crisis_segments(h):
        out.append({"peak": str(months[p - 1]) if p > 0 else str(months[0] - 1), "trough": str(months[t - 1]),
                    "recovered": (str(months[rec - 1]) if rec is not None else None),
                    "H_loss": float(np.prod(1 + h[p:t]) - 1), "C_loss": float(np.prod(1 + c[p:t]) - 1),
                    "contrib": math.log(np.prod(1 + c[p:t])) - math.log(np.prod(1 + h[p:t]))})
    return out


# ---------- C1 ----------
def ew(rm):
    return np.nanmean(rm, axis=0)


H_EW = ew(RM)


def c1_eval(ret, cash, half=SUMMER, kappa=KAPPA, summer_w=0.5):
    full = compare(ret, cash, half=half, kappa=kappa, summer_w=summer_w)
    out = {"full": full, "gates": d123(full)}
    return out


def market_eval(half=SUMMER, kappa=KAPPA, mask=None, summer_w=0.5, rm=RM, cash=CASH):
    res = []
    for k in range(rm.shape[0]):
        cmp = compare(rm[k], cash, half=half, kappa=kappa, mask=mask, summer_w=summer_w)
        res.append(cmp)
    return res


def count_P(res):
    return sum(all(d123(c).values()) for c in res)


def main():
    out = {"study": "L-104", "prereg": "fd33702e", "window": [str(START), str(END)], "n_months": N_M,
           "markets": [{"market": m, "zh": ZH[m], "class": "DM" if m in DM else "EM"} for m in MARKETS],
           "X": X, "kappa": KAPPA}

    # ---- C1 主窗口与门槛 ----
    main_cmp = compare(H_EW, CASH)
    g = d123(main_cmp)
    out["C1"] = {"main": main_cmp, "D": g}
    halves = {s: compare(H_EW, CASH, mask=SEG[s]) for s in ("h1", "h2")}
    r1 = all(relaxed(halves[s]) for s in halves)
    lag = compare(H_EW, CASH, half=frozenset(range(6, 12)))
    r2 = lag["mdd_diff"] >= 10 and lag["ann_diff"] >= -1
    c_full, h_full, _, _, _ = triple(H_EW, CASH)
    c_d, h_d, info = drop_best(c_full, h_full)
    r4_diff = (mdd(c_d) - mdd(h_d)) * 100
    r4 = r4_diff > 0
    if info:
        info = {**info, "peak": str(MONTHS[info["peak_idx"] - 1]), "trough": str(MONTHS[info["trough_idx"] - 1])}
    cost2 = compare(H_EW, CASH, kappa=2 * KAPPA)
    r5 = cost2["mdd_diff"] >= 10 and cost2["ann_diff"] >= -1
    segs = {s: compare(H_EW, CASH, mask=SEG[s]) for s in ("from2002", "from2003", "from2012_05", "from2015", "from2020", "from2023")}
    r6 = relaxed(segs["from2015"])

    # ---- R3：924 种同步标签 ----
    combos = list(itertools.combinations(range(1, 13), 6))
    assert len(combos) == 924
    c1_mdds, k_counts, c1_anns = [], [], []
    for S in combos:
        S = frozenset(S)
        w = weights(S)
        c = strat(H_EW, w, CASH)
        c1_mdds.append(mdd(c))
        c1_anns.append(ann(c))
        k_counts.append(count_P(market_eval(half=S)))
    c1_mdds, k_counts = np.array(c1_mdds), np.array(k_counts)
    actual_mdd = mdd(strat(H_EW, weights(SUMMER), CASH))
    p1 = float((c1_mdds >= actual_mdd - 1e-15).sum() / 924)
    rank1 = int((c1_mdds > actual_mdd + 1e-15).sum() + 1)

    # ---- C2 ----
    mres = market_eval()
    P = [all(d123(c).values()) for c in mres]
    K = int(sum(P))
    p2 = float((k_counts >= K).sum() / 924)
    rank2 = int((k_counts > K).sum() + 1)
    ps = sorted([("C1", p1), ("C2", p2)], key=lambda x: x[1])
    holm = {}
    run = 0.0
    for j, (nm, p) in enumerate(ps):
        run = max(run, min(1.0, p * (2 - j)))
        holm[nm] = run

    c2_h = {s: market_eval(mask=SEG[s]) for s in ("h1", "h2")}
    c2_r1 = {s: int(sum(relaxed(c) for c in c2_h[s])) for s in c2_h}
    c2_lag = market_eval(half=frozenset(range(6, 12)))
    c2_r2 = int(sum(c["mdd_diff"] >= 10 and c["ann_diff"] >= -1 for c in c2_lag))
    c2_r4 = []
    for k in range(20):
        cf, hf, _, _, _ = triple(RM[k], CASH)
        cd, hd, inf = drop_best(cf, hf)
        c2_r4.append({"market": MARKETS[k], "mdd_diff": (mdd(cd) - mdd(hd)) * 100,
                      "dropped": (None if inf is None else [str(MONTHS[inf["peak_idx"] - 1]), str(MONTHS[inf["trough_idx"] - 1])])})
    c2_r4n = int(sum(x["mdd_diff"] > 0 for x in c2_r4))
    c2_cost = market_eval(kappa=2 * KAPPA)
    c2_r5 = int(sum(c["mdd_diff"] >= 10 and c["ann_diff"] >= -1 for c in c2_cost))
    c2_segs = {s: market_eval(mask=SEG[s]) for s in ("from2002", "from2003", "from2012_05", "from2015", "from2020", "from2023")}
    c2_segn = {s: int(sum(relaxed(c) for c in v)) for s, v in c2_segs.items()}
    c2_r6 = c2_segn["from2015"] >= X

    r3_1 = holm["C1"] <= 0.10
    r3_2 = holm["C2"] <= 0.10
    c1_R = {"R1": r1, "R2": r2, "R3": r3_1, "R4": r4, "R5": r5, "R6": r6}
    c2_main = K >= X
    c2_R = {"R1": all(v >= X for v in c2_r1.values()), "R2": c2_r2 >= X, "R3": r3_2, "R4": c2_r4n >= X,
            "R5": c2_r5 >= X, "R6": c2_r6}

    def verdict(main_ok, R, post_ok):
        if not main_ok:
            return "不通过"
        if not all(R.values()):
            return "部分成立（历史）"
        return "历史通过" if post_ok else "历史未证伪"

    c1_post = relaxed(segs["from2012_05"])
    c2_post = c2_segn["from2012_05"] >= X
    out["C1"].update({
        "halves": halves, "lag": lag, "r4": {"mdd_diff": r4_diff, "dropped": info}, "cost2": cost2, "segments": segs,
        "R": c1_R, "R3": {"p": p1, "holm": holm["C1"], "rank": rank1,
                          "mdd_quantiles": {q: float(np.quantile(c1_mdds, q)) for q in (0.05, 0.25, 0.5, 0.75, 0.95)},
                          "best_combo": list(combos[int(np.argmax(c1_mdds))]), "best_mdd": float(c1_mdds.max())},
        "post2012_05_ok": c1_post, "verdict": verdict(all(g.values()), c1_R, c1_post),
        "crisis_segments": seg_table(c_full, h_full, MONTHS),
    })
    out["C2"] = {
        "K": K, "P": dict(zip(MARKETS, P)),
        "markets": [{"market": MARKETS[k], "zh": ZH[MARKETS[k]], **mres[k], **d123(mres[k])} for k in range(20)],
        "R1_counts": c2_r1, "R2_count": c2_r2, "R4_count": c2_r4n, "R4_detail": c2_r4, "R5_count": c2_r5,
        "segment_counts": c2_segn, "R": c2_R,
        "R3": {"p": p2, "holm": holm["C2"], "rank": rank2,
               "count_dist": {int(k): int(v) for k, v in zip(*np.unique(k_counts, return_counts=True))}},
        "post2012_05_ok": c2_post, "verdict": verdict(c2_main, c2_R, c2_post),
        "segment_markets": {s: [{"market": MARKETS[k], "mdd_diff": v[k]["mdd_diff"], "ann_diff": v[k]["ann_diff"]}
                                for k in range(20)] for s, v in c2_segs.items()},
        "half_markets": {s: [{"market": MARKETS[k], "mdd_diff": v[k]["mdd_diff"], "ann_diff": v[k]["ann_diff"]}
                             for k in range(20)] for s, v in c2_h.items()},
    }
    c1v, c2v = out["C1"]["verdict"], out["C2"]["verdict"]
    good = ("历史通过", "历史未证伪")
    out["answer"] = ("普遍成立" if c2v in good else ("组合层面成立、不是每个市场都成立" if c1v in good else "没有证据表明普遍成立"))

    # ---------- 报告项 ----------
    rep = {}
    # 2 季节性描述
    def nw_t(x, lags=6):
        x = x[np.isfinite(x)]
        n = len(x)
        e = x - x.mean()
        s = (e @ e) / n
        for L in range(1, lags + 1):
            s += 2 * (1 - L / (lags + 1)) * (e[L:] @ e[:-L]) / n
        return float(x.mean() / math.sqrt(s / n))

    def season(ret, mask):
        ex = (ret - CASH)[mask]
        mo = MON[mask]
        win = np.isin(mo, [11, 12, 1, 2, 3, 4])
        d = np.where(win, ex, 0) / win.mean() - np.where(~win, ex, 0) / (~win).mean()
        return {"winter": float(ex[win].mean() * 100), "summer": float(ex[~win].mean() * 100),
                "diff": float((ex[win].mean() - ex[~win].mean()) * 100), "nw_t": nw_t(d)}

    rep["season"] = {s: {"EW": season(H_EW, SEG[s]), **{MARKETS[k]: season(RM[k], SEG[s]) for k in range(20)}}
                     for s in ("full", "from2012_05", "from2015")}
    rep["calendar_months_EW"] = {int(m): float(((H_EW - CASH)[MON == m]).mean() * 100) for m in range(1, 13)}
    # 4 口径敏感性
    sens = {}
    for key in ("NETR_USD", "STRD_USD"):
        rr = returns(key)
        rm = np.vstack([rr[m] for m in MARKETS])
        sens[key] = {"C1": compare(ew(rm), CASH), "K": count_P(market_eval(rm=rm))}
    rl = returns("GRTR_LOCAL")
    zero = np.zeros(N_M)
    # CLARIFY-1：本币序列里出现单月 ≤ −90% 或 ≥ +900% 的（接口改基期造成的假行情，巴西 / 墨西哥 / 土耳其 2011-07～2012-01）整个市场不计
    loc_bad = sorted(m for m in rl if np.nanmin(rl[m]) <= -0.9 or np.nanmax(rl[m]) >= 9)
    loc_mk = [m for m in MARKETS if m in rl and m not in loc_bad]
    rml = np.vstack([rl[m] for m in loc_mk])
    loc_res = []
    for k, m in enumerate(loc_mk):
        r = rml[k]
        msk = np.isfinite(r)
        cmp = compare(np.where(msk, r, 0.0), zero, mask=msk & SEG["full"])
        loc_res.append({"market": m, **cmp, **d123(cmp)})
    ew_loc = np.nanmean(rml, axis=0)
    sens["GRTR_LOCAL_zero_cash"] = {"markets_n": len(loc_mk), "excluded_artifact": loc_bad, "C1": compare(ew_loc, zero),
                                    "K": int(sum(all(d123(x).values()) for x in loc_res)), "per_market": loc_res}
    rep["sensitivity"] = sens
    # 5 发达 / 新兴
    dm_i = [k for k, m in enumerate(MARKETS) if m in DM]
    em_i = [k for k, m in enumerate(MARKETS) if m not in DM]
    rep["dm_em"] = {}
    for nm, ii in (("DM6", dm_i), ("EM14", em_i)):
        cmp = compare(ew(RM[ii]), CASH)
        rep["dm_em"][nm] = {**cmp, **d123(cmp), "from2015": compare(ew(RM[ii]), CASH, mask=SEG["from2015"])}
    # 6 循环平移
    shifts = []
    for k in range(12):
        S = frozenset(((m - 1 + k) % 12) + 1 for m in SUMMER)
        c = strat(H_EW, weights(S), CASH)
        shifts.append({"k": k, "months": sorted(S), "mdd": mdd(c), "ann": ann(c)})
    rep["circular_shifts"] = shifts
    rep["ann_rank_924"] = int((np.array(c1_anns) > ann(strat(H_EW, weights(SUMMER), CASH)) + 1e-15).sum() + 1)
    out["report"] = rep

    # ---------- 探索 ----------
    expl = {}
    for nm, kw in (("E1_summer0", {"summer_w": 0.0}), ("E2_summer70", {"summer_w": 0.7}),
                   ("E3_apr_sep", {"half": frozenset(range(4, 10))})):
        expl[nm] = {"C1": compare(H_EW, CASH, **kw), "C1_2015": compare(H_EW, CASH, mask=SEG["from2015"], **kw),
                    "K": count_P(market_eval(**kw)),
                    "K_2015_relaxed": int(sum(relaxed(c) for c in market_eval(mask=SEG["from2015"], **kw)))}
    out["explore"] = expl

    (HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=float))
    m = out["C1"]["main"]
    print("C1", {k: round(v, 4) for k, v in m["C"].items()}, "H", {k: round(v, 4) for k, v in m["H"].items()},
          "Bavg", {k: round(v, 4) for k, v in m["Bavg"].items()})
    print("C1 D", g, "R", c1_R, "p", p1, "holm", holm, "verdict", out["C1"]["verdict"])
    print("C2 K", K, "R", c2_R, {"r1": c2_r1, "r2": c2_r2, "r4": c2_r4n, "r5": c2_r5, "segs": c2_segn}, "p", p2,
          "verdict", out["C2"]["verdict"])
    print("answer", out["answer"])


if __name__ == "__main__":
    main()
