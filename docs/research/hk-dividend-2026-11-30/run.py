"""L-098 主实现：港股高股息指数代替恒指（C1 中证港股通高股息全收益、C2 3110 恒生高股息率 ETF；进攻型）。
按 SPEC.md（预注册 a099c9ac）执行。用法：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I run.py
输出同目录 results.json。"""
import json, gzip, hashlib, os, math
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
L083 = os.path.join(HERE, "..", "hk-timing-2026-11-30")


def load(path, manifest):
    raw = gzip.open(path).read()
    want = json.load(open(manifest))["_file"]["inputs.json.gz_sha256_uncompressed"]
    assert hashlib.sha256(raw).hexdigest() == want, path
    return json.loads(raw)


D = load(os.path.join(HERE, "inputs.json.gz"), os.path.join(HERE, "inputs-manifest.json"))
O = load(os.path.join(L083, "inputs.json.gz"), os.path.join(L083, "inputs-manifest.json"))


def daily(rows):
    s = pd.Series({pd.Timestamp(d): float(v) for d, v in rows}).sort_index()
    return s[~s.index.duplicated(keep="last")]


def divs_from(f0, f2):
    a, b = daily(f0), daily(f2)
    diff = (b - a).dropna()
    j = diff.diff()
    return j[(j.abs() > 1e-6)].dropna()  # 除息日 → 每单位分红


def month_end(s):
    return s.groupby(s.index.to_period("M")).last()


def mid_month(s):
    s2 = s[s.index.day <= 15]
    return s2.groupby(s2.index.to_period("M")).last(), s2.groupby(s2.index.to_period("M")).apply(lambda x: x.index[-1])


# ---------- 原始序列 ----------
h20914 = daily(D["csi_h20914"]); p930914 = daily(D["csi_930914"])
h20915 = daily(D["csi_h20915"]); h20839 = daily(D["csi_h20839"])
hshdyi = daily(D["em_hshdyi_daily"])
p3110 = daily(D["em_3110_fqt0"]); d3110 = divs_from(D["em_3110_fqt0"], D["em_3110_fqt2"])
p2800n = daily(D["em_2800_fqt0"]); d2800n = divs_from(D["em_2800_fqt0"], D["em_2800_fqt2"])
hsi = daily(O["yahoo_hsi_daily"])
p2800o = daily(O["em_2800_fqt0"]); d2800o = divs_from(O["em_2800_fqt0"], O["em_2800_fqt2"])
gtr = daily(O["em_hsigtri_daily"])
hib = pd.Series({pd.Period(m, "M"): v for m, v, _, _ in O["hkma_hibor_month_end"] if v is not None})
cash = (hib.shift(1) / 1200.0)  # c_t = y_{t-1}/12
cash.index = hib.index


def div_by_month(dv, idx_px_prev_end):
    g = dv.groupby(dv.index.to_period("M")).sum()
    return g


# ---------- 月度收益 ----------
def ret_index(s):
    m = month_end(s)
    return m.pct_change()


def ret_tr_px(px, dv):
    """(P_t + D_t)/P_{t-1} − 1，D_t = 月 t 内除息的每单位分红"""
    m = month_end(px)
    dm = dv.groupby(dv.index.to_period("M")).sum().reindex(m.index).fillna(0.0)
    return (m + dm) / m.shift(1) - 1


def ret_hsi_tr(hsi_px, px2800, dv2800):
    """L-083 口径：恒指价格收益 + 盈富分红 ÷ 2800 上月末不复权收盘"""
    m = month_end(hsi_px)
    m28 = month_end(px2800)
    dm = dv2800.groupby(dv2800.index.to_period("M")).sum().reindex(m.index).fillna(0.0)
    d = dm / m28.reindex(m.index).shift(1)
    return m / m.shift(1) - 1 + d, m / m.shift(1) - 1, d


R_H, R_Hpx, d_H = ret_hsi_tr(hsi, p2800o, d2800o)
R_H20914 = ret_index(h20914); R_930914 = ret_index(p930914)
R_H20915 = ret_index(h20915); R_H20839 = ret_index(h20839)
R_3110 = ret_tr_px(p3110, d3110)
R_2800 = ret_tr_px(p2800n, d2800n)
FEE = 0.006

C1W = pd.period_range("2014-12", "2026-10", freq="M")
C2W = pd.period_range("2014-05", "2026-10", freq="M")


def stats(r, c=None):
    r = r.dropna()
    n = len(r)
    nav = np.concatenate([[1.0], np.cumprod(1 + r.values)])
    ann = nav[-1] ** (12.0 / n) - 1
    mdd = float((nav / np.maximum.accumulate(nav) - 1).min())
    out = {"n": n, "ann": float(ann), "mdd": mdd, "vol": float(r.std(ddof=1) * math.sqrt(12)),
           "cum": float(nav[-1] - 1)}
    if c is not None:
        ex = r - c.reindex(r.index)
        out["sharpe"] = float(ex.mean() / r.std(ddof=1) * math.sqrt(12))
    return out


def compare(rc, rb, win):
    a, b = stats(rc.reindex(win), cash), stats(rb.reindex(win), cash)
    return {"C": a, "B": b, "d_ann": a["ann"] - b["ann"], "d_mdd": a["mdd"] - b["mdd"],
            "d_sharpe": a["sharpe"] - b["sharpe"]}


def check_series(r, win, name):
    x = r.reindex(win)
    assert x.notna().all(), (name, x[x.isna()].index.tolist())


C1 = R_H20914 - FEE / 12
C2 = R_3110
for r, w, nm in [(C1, C1W, "C1"), (R_H, C1W, "H"), (C2, C2W, "C2"), (R_2800, C2W, "H2")]:
    check_series(r, w, nm)
check_series(cash, C2W, "cash")

CANDS = {
    "C1": {"c": C1, "b": R_H, "win": C1W, "halves": (pd.period_range("2014-12", "2020-10", freq="M"), pd.period_range("2020-11", "2026-10", freq="M"))},
    "C2": {"c": C2, "b": R_2800, "win": C2W, "halves": (pd.period_range("2014-05", "2020-07", freq="M"), pd.period_range("2020-08", "2026-10", freq="M"))},
}


# ---------- R2 取样日推迟到月中 ----------
def mid_rets(kind):
    if kind == "C1":
        s, dates = mid_month(h20914)
        r = s.pct_change() - FEE / 12
        sb, db = mid_month(hsi)
        p28 = p2800o
        # 恒指含息：价格收益 + 区间内除息分红 ÷ 2800 上一取样日不复权收盘
        p28s = p28.reindex(pd.DatetimeIndex(db.values), method="ffill")
        p28s.index = db.index
        divs = []
        for i, per in enumerate(db.index):
            if i == 0:
                divs.append(np.nan); continue
            lo, hi = db.iloc[i - 1], db.iloc[i]
            dsum = d2800o[(d2800o.index > lo) & (d2800o.index <= hi)].sum()
            divs.append(dsum / p28s.iloc[i - 1])
        rb = sb.pct_change() + pd.Series(divs, index=db.index)
        win = pd.period_range("2014-12", "2026-11", freq="M")
        return r, rb, win
    s, dates = mid_month(p3110)
    sb, db = mid_month(p2800n)

    def tr(px, dts, dv):
        out = [np.nan]
        for i in range(1, len(px)):
            lo, hi = dts.iloc[i - 1], dts.iloc[i]
            dsum = dv[(dv.index > lo) & (dv.index <= hi)].sum()
            out.append((px.iloc[i] + dsum) / px.iloc[i - 1] - 1)
        return pd.Series(out, index=px.index)
    r = tr(s, dates, d3110); rb = tr(sb, db, d2800n)
    win = pd.period_range("2014-05", "2026-11", freq="M")
    return r, rb, win


# ---------- R3 平稳块自助法 ----------
def stationary_boot_p(d, B=10000, L=12, seed=20261130):
    rng = np.random.default_rng(seed)
    d = np.asarray(d, float); n = len(d); dbar = d.mean()
    pr = 1.0 / L
    cnt = 0
    for _ in range(B):
        idx = np.empty(n, dtype=int)
        idx[0] = rng.integers(n)
        u = rng.random(n)
        starts = rng.integers(n, size=n)
        for t in range(1, n):
            idx[t] = starts[t] if u[t] < pr else (idx[t - 1] + 1) % n
        m = d[idx].mean()
        if m - dbar >= dbar:
            cnt += 1
    return (1 + cnt) / (B + 1), float(dbar)


def holm(ps):
    keys = sorted(ps, key=lambda k: ps[k]); m = len(keys); out = {}; prev = 0
    for i, k in enumerate(keys):
        v = min(1.0, max(prev, (m - i) * ps[k])); out[k] = v; prev = v
    return out


res = {"spec": "a099c9ac", "candidates": {}}
pvals = {}
for k, cf in CANDS.items():
    c, b, win = cf["c"], cf["b"], cf["win"]
    main = compare(c, b, win)
    halves = [compare(c, b, h) for h in cf["halves"]]
    rc2, rb2, w2 = mid_rets(k)
    # 月中取样：w2 是收益月（以区间终点所在月份标记），第一个取样点只作起点
    w2r = w2
    r2 = {"C": stats(rc2.reindex(w2r)), "B": stats(rb2.reindex(w2r))}
    r2["d_ann"] = r2["C"]["ann"] - r2["B"]["ann"]; r2["d_mdd"] = r2["C"]["mdd"] - r2["B"]["mdd"]
    dser = np.log1p(c.reindex(win)) - np.log1p(b.reindex(win))
    p, dbar = stationary_boot_p(dser.values)
    pvals[k] = p
    yrs = dser.groupby(dser.index.year).sum()
    besty = int(yrs.idxmax())
    keep = win[win.year != besty]
    r4 = compare(c, b, keep)
    if k == "C1":
        c5 = R_H20914 - 2 * FEE / 12
    else:
        c5 = C2 - 0.0068 / 12
    r5 = compare(c5, b, win)
    w6 = pd.period_range("2015-01", "2026-10", freq="M")
    r6 = compare(c, b, w6)
    rec20 = compare(c, b, pd.period_range("2020-01", "2026-10", freq="M"))
    rec23 = compare(c, b, pd.period_range("2023-01", "2026-10", freq="M"))
    gates = {
        "O1": main["d_ann"] >= 0.02,
        "O2": main["d_mdd"] >= -0.03,
        "O3": main["d_sharpe"] >= 0,
        "R1": all(h["d_ann"] > 0 and h["d_mdd"] >= -0.06 for h in halves),
        "R2": r2["d_ann"] >= 0.02 and r2["d_mdd"] >= -0.03,
        "R3": None,
        "R4": r4["d_ann"] > 0,
        "R5": r5["d_ann"] >= 0.02 and r5["d_mdd"] >= -0.03,
        "R6": r6["d_ann"] > 0 and r6["d_mdd"] >= -0.06,
    }
    res["candidates"][k] = {"main": main, "halves": halves, "R2": r2, "R3": {"p": p, "dbar": dbar, "B": 10000, "L": 12},
                            "R4": {"best_year": besty, "best_year_dlog": float(yrs.max()), "res": r4,
                                   "year_dlog": {int(y): float(v) for y, v in yrs.items()}},
                            "R5": r5, "R6": r6, "since2020": rec20, "since2023": rec23, "gates": gates,
                            "window": [str(win[0]), str(win[-1])]}
ph = holm(pvals)
for k in CANDS:
    res["candidates"][k]["R3"]["p_holm"] = ph[k]
    g = res["candidates"][k]["gates"]; g["R3"] = ph[k] <= 0.10
    o = g["O1"] and g["O2"] and g["O3"]
    rr = all(g[x] for x in ("R1", "R2", "R3", "R4", "R5", "R6"))
    res["candidates"][k]["verdict"] = "历史未证伪" if (o and rr) else ("部分成立（历史）" if o else "不通过")
    res["candidates"][k]["failed"] = [x for x in ("O1", "O2", "O3", "R1", "R2", "R3", "R4", "R5", "R6") if not g[x]]

# ---------- 报告项 ----------
rep = {}


def seg(c, b, a, z):
    w = pd.period_range(a, z, freq="M")
    w = w[(w >= c.dropna().index.min()) & (w >= b.dropna().index.min())]
    return {"from": str(w[0]), "to": str(w[-1]), "C": stats(c.reindex(w)), "B": stats(b.reindex(w))}


SEGS = [("2015–2016", "2015-01", "2016-12"), ("2017", "2017-01", "2017-12"), ("2018", "2018-01", "2018-12"),
        ("2019", "2019-01", "2019-12"), ("2020–2022", "2020-01", "2022-12"), ("2023", "2023-01", "2023-12"),
        ("2024 以后", "2024-01", "2026-10")]
rep["segments"] = {k: {nm: seg(CANDS[k]["c"].reindex(CANDS[k]["win"]), CANDS[k]["b"].reindex(CANDS[k]["win"]), a, z) for nm, a, z in SEGS} for k in CANDS}


def calyears(c, b, win):
    out = {}
    for y in sorted(set(win.year)):
        w = win[win.year == y]
        out[int(y)] = {"months": len(w), "C": float(np.prod(1 + c.reindex(w).values) - 1), "B": float(np.prod(1 + b.reindex(w).values) - 1)}
    return out


rep["calendar"] = {k: calyears(CANDS[k]["c"], CANDS[k]["b"], CANDS[k]["win"]) for k in CANDS}

# β、捕获率
for k in CANDS:
    c = CANDS[k]["c"].reindex(CANDS[k]["win"]); b = CANDS[k]["b"].reindex(CANDS[k]["win"])
    beta = float(np.cov(c, b, ddof=1)[0, 1] / b.var(ddof=1))
    up = b > 0
    rep.setdefault("beta_capture", {})[k] = {"beta": beta, "corr": float(np.corrcoef(c, b)[0, 1]),
                                             "up_capture": float(c[up].mean() / b[up].mean()),
                                             "down_capture": float(c[~up].mean() / b[~up].mean())}

# 2008：HSHDYI 价格 vs 恒指价格
R_hshdyi = ret_index(hshdyi)
w08 = pd.period_range("2007-07", "2009-12", freq="M")
rep["y2008"] = {"window_2007_07_2009_12": {"C": stats(R_hshdyi.reindex(w08)), "B": stats(R_Hpx.reindex(w08))},
                "cal2008": {"C": float(np.prod(1 + R_hshdyi.reindex(pd.period_range("2008-01", "2008-12", freq="M")).values) - 1),
                            "B": float(np.prod(1 + R_Hpx.reindex(pd.period_range("2008-01", "2008-12", freq="M")).values) - 1)},
                "note": "两者都只是价格（不含息），偏向不利于高股息"}

# 发布前后
pre = pd.period_range("2014-12", "2016-11", freq="M"); post = pd.period_range("2016-12", "2026-10", freq="M")
rep["publication_c1"] = {"pre_backfill": compare(C1, R_H, pre), "post": compare(C1, R_H, post)}
hpre = pd.period_range("2007-07", "2012-11", freq="M"); hpost = pd.period_range("2012-12", "2026-10", freq="M")
rep["publication_hshdyi_price"] = {"pre_backfill": {"C": stats(R_hshdyi.reindex(hpre)), "B": stats(R_Hpx.reindex(hpre))},
                                   "post": {"C": stats(R_hshdyi.reindex(hpost)), "B": stats(R_Hpx.reindex(hpost))}}
for kk in ("pre_backfill", "post"):
    x = rep["publication_hshdyi_price"][kk]; x["d_ann"] = x["C"]["ann"] - x["B"]["ann"]; x["d_mdd"] = x["C"]["mdd"] - x["B"]["mdd"]

# HSHDYI 总收益锚点
fs = json.load(open(os.path.join(HERE, "inputs-manifest.json")))["_factsheet"]
yrs_anchor = (pd.Timestamp("2026-10-30") - pd.Timestamp("2007-06-29")).days / 365.25
wa = pd.period_range("2007-07", "2026-10", freq="M")
h_anchor = stats(R_H.reindex(wa))
rep["hshdyi_tri_anchor"] = {"tri_ann": (fs["HSHDYI_TRI"] / 1000.0) ** (1 / yrs_anchor) - 1,
                            "price_ann": (fs["HSHDYI"] / 1000.0) ** (1 / yrs_anchor) - 1,
                            "hsi_tr_ann_same_window": h_anchor["ann"], "years": yrs_anchor}

# 股息税敏感性
tax = {}
for tau in (0.10, 0.20):
    c_t = R_930914 + (1 - tau) * (R_H20914 - R_930914) - FEE / 12
    b_t = R_Hpx + (1 - tau) * d_H
    cc = compare(c_t, b_t, C1W)
    tax[str(tau)] = {"d_ann": cc["d_ann"], "d_mdd": cc["d_mdd"], "C_ann": cc["C"]["ann"], "B_ann": cc["B"]["ann"]}
rep["dividend_tax"] = tax

# 日收盘最大回撤
def daily_mdd(s):
    v = s.values; return float((v / np.maximum.accumulate(v) - 1).min())


hd = hsi[(hsi.index >= "2014-11-28") & (hsi.index <= "2026-10-31")]
p28 = p2800o.reindex(hd.index, method="ffill")
dv = d2800o.reindex(hd.index).fillna(0.0)
rr = hd.pct_change().fillna(0.0) + dv / p28.shift(1).fillna(p28.iloc[0])
hidx = (1 + rr).cumprod()
cd = h20914[(h20914.index >= "2014-11-28") & (h20914.index <= "2026-10-31")]
rep["daily_mdd"] = {"C1_H20914": daily_mdd(cd), "H_hsi_tr": daily_mdd(hidx)}

# 滚动 36 个月
ex = []
cw = C1.reindex(C1W); bw = R_H.reindex(C1W)
for i in range(36, len(C1W) + 1):
    a = np.prod(1 + cw.values[i - 36:i]) ** (1 / 3) - 1; b_ = np.prod(1 + bw.values[i - 36:i]) ** (1 / 3) - 1
    ex.append(a - b_)
ex = np.array(ex)
rep["rolling36"] = {"n": len(ex), "share_pos": float((ex > 0).mean()), "min": float(ex.min()), "max": float(ex.max()),
                    "last": float(ex[-1])}

# 利率敏感性
dh = hib.diff().reindex(C1W) / 100
rep["hibor_corr"] = float(np.corrcoef((cw - bw).values, dh.values)[0, 1])

# C2 对指数 H；C1 与 C2 相关
cc = compare(C2, R_H, C2W)
w12 = C1W
rep["c2_vs_index_H"] = {"d_ann": cc["d_ann"], "d_mdd": cc["d_mdd"], "C_ann": cc["C"]["ann"], "B_ann": cc["B"]["ann"]}
rep["corr_c1_c2"] = float(np.corrcoef(C1.reindex(w12), C2.reindex(w12))[0, 1])
rep["h20915_cny_ann"] = stats(R_H20915.reindex(C1W))["ann"]

# H 对 HSIGTRI 核对
wg = pd.period_range("2019-09", "2026-10", freq="M")
rg = ret_index(gtr)
rep["gtr_check"] = {"H_ann": stats(R_H.reindex(wg))["ann"], "GTR_ann": stats(rg.reindex(wg))["ann"],
                    "corr": float(np.corrcoef(R_H.reindex(wg), rg.reindex(wg))[0, 1])}


def mdd_dates(r):
    r = r.dropna()
    nav = pd.Series(np.cumprod(1 + r.values), index=r.index)
    nav = pd.concat([pd.Series([1.0], index=[r.index[0] - 1]), nav])
    dd = nav / nav.cummax() - 1
    tr = dd.idxmin(); pk = nav.loc[:tr].idxmax()
    rec = nav.loc[tr:][nav.loc[tr:] >= nav.loc[pk]]
    return {"peak": str(pk), "trough": str(tr), "recovered": str(rec.index[0]) if len(rec) else None, "mdd": float(dd.min())}


rep["mdd_dates"] = {k: {"C": mdd_dates(CANDS[k]["c"].reindex(CANDS[k]["win"])), "B": mdd_dates(CANDS[k]["b"].reindex(CANDS[k]["win"]))} for k in CANDS}
res["report"] = rep

# ---------- 探索 ----------
X = {}
# X1 高股息 + 10 个月均线
pm = month_end(p930914)
ma = pm.rolling(10).mean()
sig = (pm > ma).astype(float).where(ma.notna())
w = pd.period_range("2015-09", "2026-10", freq="M")
e = sig.shift(1).reindex(w)
assert e.notna().all()
eprev = e.shift(1); eprev.iloc[0] = 1.0
rx = e * C1.reindex(w) + (1 - e) * cash.reindex(w) - 0.0015 * (e - eprev).abs()
X["X1"] = {"window": [str(w[0]), str(w[-1])], **compare(rx, R_H, w), "C1_same_window": stats(C1.reindex(w), cash),
           "avg_pos": float(e.mean())}
# X2 一半一半
rx = 0.5 * C1 + 0.5 * R_H
X["X2"] = {"window": [str(C1W[0]), str(C1W[-1])], **compare(rx, R_H, C1W)}
# X3 高息精选
rx = R_H20839 - FEE / 12
X["X3"] = {"window": [str(C1W[0]), str(C1W[-1])], **compare(rx, R_H, C1W)}
# X4 相对动量
th = month_end(h20914); tb = (1 + R_H.reindex(th.index).fillna(0.0)).cumprod()
m12c = th / th.shift(12) - 1; m12b = tb / tb.shift(12) - 1
s4 = (m12c > m12b).astype(float).where(m12c.notna() & m12b.notna())
w = pd.period_range("2015-12", "2026-10", freq="M")
e = s4.shift(1).reindex(w); assert e.notna().all()
eprev = e.shift(1); eprev.iloc[0] = e.iloc[0]
rx = e * C1.reindex(w) + (1 - e) * R_H.reindex(w) - 0.003 * (e - eprev).abs()
X["X4"] = {"window": [str(w[0]), str(w[-1])], **compare(rx, R_H, w), "share_in_hdy": float(e.mean()),
           "switches": int((e - eprev).abs().sum())}
res["explore"] = X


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
for k in CANDS:
    c = res["candidates"][k]; m = c["main"]
    print(k, c["verdict"], c["failed"], "ann %.4f vs %.4f  mdd %.4f vs %.4f  sh %.3f vs %.3f" % (
        m["C"]["ann"], m["B"]["ann"], m["C"]["mdd"], m["B"]["mdd"], m["C"]["sharpe"], m["B"]["sharpe"]))
