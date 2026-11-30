"""L-099 主实现：L-092 C1 动量轮动规则换池检验（C1 美元同构池、C2 A 股机械选池，均为进攻型）+ 探索 X1–X9。
按 SPEC.md（预注册 f7e8db7b）执行。用法（worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/rotation-generalize-2026-11-30/run.py
输出同目录 results.json。"""
import json, gzip, hashlib, os, math, itertools
import numpy as np
import pandas as pd
from numpy.lib.stride_tricks import sliding_window_view

HERE = os.path.dirname(os.path.abspath(__file__))
KAPPA = 0.001
WIN_START = pd.Timestamp("2006-02-01")
WIN_END = pd.Timestamp("2026-11-27")
SPLICE = pd.Timestamp("2011-06-30")
LOOKS = [10, 20, 25, 40, 60, 120, 250]
SEED = 20261130
LAST_ANN15 = [None, None]  # CLARIFY-1：最近一次全部组合计算的 2015 年起年化（规则、等权）


# ---------------- 数据 ----------------
def load_inputs():
    blob = gzip.open(os.path.join(HERE, "inputs.json.gz")).read()
    man = json.load(open(os.path.join(HERE, "inputs-manifest.json")))
    assert hashlib.sha256(blob).hexdigest() == man["_file"]["inputs.json.gz_sha256_uncompressed"], "快照校验失败"
    return json.loads(blob)


def ser(rows, col=1):
    s = pd.Series({pd.Timestamp(r[0]): r[col] for r in rows if r[col] is not None}, dtype=float).sort_index()
    return s[~s.index.duplicated(keep="last")]


def on_cal(s, cal):
    return s.reindex(s.index.union(cal)).ffill().reindex(cal)


def etf_tr(d, tag):
    """港股 ETF 含分红收益指数：fqt0 不复权 + 由 (fqt2 − fqt0) 的变化推出每份分红（东财后复权为加法）。"""
    p0 = ser(d["em_hk_%s_fqt0" % tag]); p2 = ser(d["em_hk_%s_fqt2" % tag])
    idx = p0.index.intersection(p2.index)
    p0, p2 = p0[idx], p2[idx]
    div = (p2 - p0).diff().fillna(0.0)
    div[div.abs() < 1e-6] = 0.0
    r = (p0 + div) / p0.shift(1) - 1
    r.iloc[0] = 0.0
    return (1 + r).cumprod()


def foreign_on(s_foreign, cal, strict=True):
    """北京日期 d 的取值 = 严格早于 d（strict）或不晚于 d 的最后一个外国交易日的值。"""
    s_foreign = s_foreign.dropna()
    fd = s_foreign.index.values
    pos = np.searchsorted(fd, cal.values, side="left" if strict else "right") - 1
    out = np.where(pos >= 0, s_foreign.values[np.maximum(pos, 0)], np.nan)
    return pd.Series(out, index=cal)


def fx_on(fx, dates):
    return fx.reindex(fx.index.union(dates)).ffill().reindex(dates)


def ndx_cny(d):
    """L-092 A3：纳指 100 价格 + QQQ 分红近似全收益，乘 DEXCHUS（美国日期）。"""
    ndx = ser(d["yahoo_ndx"]); qqq = ser(d["yahoo_qqq_close"])
    divs = pd.Series(0.0, index=ndx.index)
    for dd, amt in d["yahoo_qqq_div"]:
        t = pd.Timestamp(dd)
        if t in divs.index:
            prev = qqq[qqq.index < t]
            divs[t] += amt / prev.iloc[-1]
    rr = ndx / ndx.shift(1) + divs - 1
    rr.iloc[0] = 0.0
    tr = (1 + rr).cumprod()
    fx = ser(d["fred_dexchus"])
    return (tr * fx_on(fx, tr.index)).dropna()


def hk_cny(tr_hkd, d):
    fx = ser(d["fred_dexchus"]) / ser(d["fred_dexhkus"])  # 人民币 / 港元
    fx = fx.dropna()
    return (tr_hkd * fx_on(fx, tr_hkd.index)).dropna()


def hsce_tr(d):
    p = ser(d["yahoo_idx_HSCE"])
    r = p / p.shift(1) - 1 + 0.03 / 250
    r.iloc[0] = 0.0
    return (1 + r).cumprod()


# ---------------- A 股日历上的全集 U（与 C2、L-092 原池、行业池共用） ----------------
U_NAMES = ["上证50", "沪深300", "中证500", "中证1000", "中证红利", "创业板位置",
           "能源", "原材料", "工业", "可选消费", "主要消费", "医药卫生", "金融地产", "信息技术", "通信服务", "公用事业",
           "纳指100", "标普500", "恒指", "国企指数", "黄金"]
U_FEES = np.array([0.005] * 16 + [0.008] * 4 + [0.006])
BOND_FEE = 0.003


def build_cn(d, hk_strict=True):
    cal = ser(d["csi_H00300"]).index
    cal = cal[cal >= pd.Timestamp("2004-12-31")]
    cols = {}
    for i, code in enumerate(["H00016", "H00300", "H00905", "H00852", "H00922"]):
        cols[i] = on_cal(ser(d["csi_" + code]), cal)
    a2a = on_cal(ser(d["csi_H00905"]), cal)
    a2b = on_cal(ser(d["em_399606"]), cal)
    for j, code in enumerate(range(986, 996)):
        cols[6 + j] = on_cal(ser(d["csi_H%05d" % code]), cal)
    cols[16] = foreign_on(ndx_cny(d), cal, strict=True)
    spx = ser(d["yahoo_idx_SP500TR"], 2)
    spx_c = (spx * fx_on(ser(d["fred_dexchus"]), spx.index)).dropna()
    cols[17] = foreign_on(spx_c, cal, strict=True)
    cols[18] = foreign_on(hk_cny(etf_tr(d, "2800"), d), cal, strict=hk_strict)
    cols[19] = foreign_on(hk_cny(hsce_tr(d), d), cal, strict=hk_strict)
    cols[20] = on_cal(ser(d["em_au9999"]), cal)
    bond = on_cal(ser(d["em_000012"]), cal)
    cash = on_cal(ser(d["csi_H11025"]), cal)
    # 价格矩阵（打分用）：创业板位置有两条历史，按信号日切换
    P = np.column_stack([cols[i].to_numpy(float) if i != 5 else a2a.to_numpy(float) for i in range(21)])
    P_alt5 = a2b.to_numpy(float)
    use_alt = cal > SPLICE
    # 收益矩阵（扣持有费）；创业板位置 SPLICE 及以前用中证 500，之后创业板R
    ret = lambda x: np.concatenate([[np.nan], x[1:] / x[:-1] - 1])
    R = np.column_stack([ret(P[:, i]) for i in range(21)])
    r5 = np.where(cal <= SPLICE, ret(a2a.to_numpy(float)), ret(a2b.to_numpy(float)))
    R[:, 5] = r5
    R = R - U_FEES / 244.0
    rb = ret(bond.to_numpy(float)) - BOND_FEE / 244.0
    c = ret(cash.to_numpy(float))
    h = ret(cols[1].to_numpy(float))  # H00300 无费
    return dict(cal=cal, P=P, P_alt5=P_alt5, use_alt=use_alt, R=R, rb=rb, c=c, h=h)


# ---------------- 打分 ----------------
def slope_r2(logp, L):
    """每行、每列：最近 L 日 ln 价格对 0..L−1 回归，(e^{250 b} − 1) × R²；前 L−1 行 NaN（与 L-092 同式）。"""
    n, k = logp.shape
    out = np.full((n, k), np.nan)
    if n < L:
        return out
    x = np.arange(L, dtype=float); xm = x.mean(); xc = x - xm; sxx = (xc ** 2).sum()
    Y = sliding_window_view(logp, L, axis=0)  # (n−L+1, k, L)
    ym = Y.mean(axis=2)
    dev = Y - ym[:, :, None]
    sxy = (dev * xc).sum(axis=2)
    b = sxy / sxx
    sst = (dev ** 2).sum(axis=2)
    ssr = b ** 2 * sxx
    with np.errstate(invalid="ignore", divide="ignore"):
        r2 = np.where(sst > 0, ssr / np.where(sst > 0, sst, 1), 0.0)
        sc = (np.exp(250 * b) - 1) * r2
    out[L - 1:] = sc
    return out


def cn_scores(X, L):
    S = slope_r2(np.log(X["P"]), L)
    alt = slope_r2(np.log(X["P_alt5"])[:, None], L)[:, 0]
    S[:, 5] = np.where(X["use_alt"], alt, S[:, 5])
    return S


def choose(S_pool):
    """每行：最高得分 > 0 → 该列序号，否则 −1（兜底）；全 NaN → −2（无信号）。并列取编号小的。"""
    allnan = np.isnan(S_pool).all(axis=1)
    Sf = np.where(np.isnan(S_pool), -np.inf, S_pool)
    j = Sf.argmax(axis=1)
    mx = Sf[np.arange(len(Sf)), j]
    ch = np.where(mx > 0, j, -1)
    ch[allnan] = -2
    return ch


# ---------------- 记账 ----------------
class Book:
    def __init__(self, cal, start=WIN_START, end=WIN_END):
        self.cal = cal
        self.s0 = int(np.searchsorted(cal.values, np.datetime64(start)))
        self.s1 = int(np.searchsorted(cal.values, np.datetime64(end)))
        assert cal[self.s1] == end, (cal[self.s1], end)
        n = self.s1 - self.s0 + 1
        yrs = (end - cal[self.s0 - 1]).days / 365.25
        self.T = n / yrs
        self.dates = cal[self.s0:self.s1 + 1]

    def held(self, ch, k, lag=1):
        """ch：信号日选择（0..k−1 排名资产，−1 兜底 → 列 k）。返回每日收盘后持仓的列号（−9 未定义）。"""
        n = len(ch)
        col = np.where(ch == -1, k, ch).astype(int)
        col[ch == -2] = -9
        H = np.full(n, -9, int)
        H[lag:] = col[:n - lag]
        # 无信号日沿用之前持仓
        for i in range(1, n):
            if H[i] == -9 and H[i - 1] != -9:
                H[i] = H[i - 1]
        return H

    def run_cols(self, Hc, Rfull, kappa=KAPPA, s0=None, s1=None):
        """单一资产全仓：第 s 日收益 = R[s, H[s−1]] − κ·(换仓 ? 2 : 0)（窗口最后一日不计）；窗口第一日另计 κ。"""
        s0 = self.s0 if s0 is None else s0
        s1 = self.s1 if s1 is None else s1
        h = Hc[s0 - 1:s1 + 1]
        assert (h >= 0).all(), "窗口内有未定义持仓"
        gross = Rfull[np.arange(s0, s1 + 1), h[:-1]]
        sw = (h[1:] != h[:-1]).astype(float) * 2.0
        cost = np.zeros(len(gross))
        cost[:-1] = kappa * sw[:-1]
        cost[0] += kappa
        return gross - cost, h[:-1]

    def run_drift(self, Rfull, months_first, w, kappa=KAPPA, s0=None, s1=None):
        """固定目标权重 w，每月第一个交易日收盘调回；其余时间随价格漂移。"""
        s0 = self.s0 if s0 is None else s0
        s1 = self.s1 if s1 is None else s1
        tg = set(int(i) for i in months_first)
        cur = w.copy()
        out = np.empty(s1 - s0 + 1)
        first = True
        for q, s in enumerate(range(s0, s1 + 1)):
            r = np.nan_to_num(Rfull[s])
            g = float(cur @ r)
            cur = cur * (1 + r) / (1 + g)
            cost = kappa if first else 0.0
            first = False
            if s in tg and s < s1:
                cost += kappa * np.abs(w - cur).sum()
                cur = w.copy()
            out[q] = (1 + g) * (1 - cost) - 1
        return out


def stats(r, T, c=None):
    v = np.cumprod(1 + r)
    ann = v[-1] ** (T / len(r)) - 1
    vv = np.concatenate([[1.0], v])
    mdd = float((vv / np.maximum.accumulate(vv) - 1).min())
    out = {"ann": float(ann), "mdd": mdd, "vol": float(np.std(r, ddof=1) * math.sqrt(T)), "n": int(len(r))}
    if c is not None:
        ex = r - np.nan_to_num(c)
        out["sharpe"] = float(ex.mean() / ex.std(ddof=1) * math.sqrt(T))
    return out


def yearly(r, dates):
    s = pd.Series(r, index=dates)
    return {str(y): float((1 + g).prod() - 1) for y, g in s.groupby(s.index.year)}


def month_firsts(idx):
    m = idx.to_period("M")
    return np.array([i for i in range(len(idx)) if i == 0 or m[i - 1] != m[i]])


# ---------------- 一个池的完整评估 ----------------
class Pool:
    """排名资产价格 P（n×k，打分用）或直接给得分函数；收益 Rfull（n×(k+1)，最后一列为兜底）；c 无风险；h 对照。"""

    def __init__(self, name, cal, Rfull, c, h, score_fn, names, start=WIN_START, end=WIN_END, subs=None):
        self.name, self.cal, self.Rfull, self.c, self.h = name, cal, Rfull, c, h
        self.score_fn, self.names = score_fn, names
        self.k = Rfull.shape[1] - 1
        self.bk = Book(cal, start, end)
        self.subs = subs or {}

    def signal(self, L=25):
        return choose(self.score_fn(L))

    def run(self, L=25, lag=1, kappa=KAPPA):
        H = self.bk.held(self.signal(L), self.k, lag)
        return self.bk.run_cols(H, self.Rfull, kappa)

    def wc(self):
        b = self.bk
        return b.c_win if hasattr(b, "c_win") else self.c[b.s0:b.s1 + 1]

    def base_stats(self, L=25):
        b = self.bk
        r, h = self.run(L)
        st = stats(r, b.T, self.c[b.s0:b.s1 + 1])
        st["switches_per_year"] = float((h[1:] != h[:-1]).sum() / (len(r) / b.T))
        share = np.bincount(h, minlength=self.k + 1) / len(h)
        st["time_share"] = share.tolist()
        st["contrib"] = [float(self.Rfull[np.arange(b.s0, b.s1 + 1), :][h == j, j].sum()) for j in range(self.k + 1)]
        return r, h, st


def segments(r, rH, c, dates, T, subs):
    half = len(r) // 2
    out = {"half1": (slice(0, half)), "half2": slice(half, len(r))}
    for k, v in subs.items():
        i = int(np.searchsorted(dates.values, np.datetime64(pd.Timestamp(v))))
        out[k] = slice(i, len(r))
    res = {}
    for k, sl in out.items():
        a = stats(r[sl], T, c[sl]); b = stats(rH[sl], T, c[sl])
        res[k] = {"C": a, "H": b, "start": str(dates[sl][0].date())}
    return res


def evaluate(pool, ew_w, label):
    """确认候选：主表、门槛 O1–O4、R1、R2、R4、R5、R6（R3 另算）、报告项。"""
    b = pool.bk; T = b.T; dates = b.dates
    c = pool.c[b.s0:b.s1 + 1]
    rH = pool.h[b.s0:b.s1 + 1]
    mf = month_firsts(pool.cal)
    rEW = b.run_drift(pool.Rfull, mf, ew_w)
    r, h, st = pool.base_stats(25)
    sH, sEW = stats(rH, T, c), stats(rEW, T, c)
    g = {"O1": st["ann"] - sH["ann"], "O2": st["mdd"] - sH["mdd"], "O3": st["sharpe"] - sH["sharpe"], "O4": st["ann"] - sEW["ann"]}
    seg = segments(r, rH, c, dates, T, pool.subs)
    segEW = segments(rEW, rH, c, dates, T, pool.subs)
    g["R1"] = {p: {"dAnn": seg[p]["C"]["ann"] - seg[p]["H"]["ann"], "dMdd": seg[p]["C"]["mdd"] - seg[p]["H"]["mdd"]} for p in ("half1", "half2")}
    r2, _ = pool.run(25, lag=2); s2 = stats(r2, T, c)
    g["R2"] = {"ann": s2["ann"], "mdd": s2["mdd"], "dAnn": s2["ann"] - sH["ann"], "dMdd": s2["mdd"] - sH["mdd"]}
    yc, yh = yearly(r, dates), yearly(rH, dates)
    best = max(yc, key=lambda y: math.log(1 + yc[y]) - math.log(1 + yh[y]))
    keep = dates.year != int(best)
    g["R4"] = {"year": best, "dAnn": float((np.prod(1 + r[keep]) ** (T / keep.sum()) - 1) - (np.prod(1 + rH[keep]) ** (T / keep.sum()) - 1))}
    r5, _ = pool.run(25, kappa=2 * KAPPA); s5 = stats(r5, T, c)
    g["R5"] = {"ann": s5["ann"], "mdd": s5["mdd"], "dAnn": s5["ann"] - sH["ann"], "dMdd": s5["mdd"] - sH["mdd"]}
    g["R6"] = {"dAnn": seg["since2015"]["C"]["ann"] - seg["since2015"]["H"]["ann"], "dMdd": seg["since2015"]["C"]["mdd"] - seg["since2015"]["H"]["mdd"]}
    # R3 循环平移
    n = len(r); Rw = pool.Rfull[b.s0:b.s1 + 1]
    rows = np.arange(n)
    anns = []
    for k in range(63, n - 62):
        hk = np.roll(h, -k)
        gross = Rw[rows, hk]
        sw = (hk[1:] != hk[:-1]).astype(float) * 2.0
        cost = np.zeros(n); cost[:-1] = KAPPA * sw; cost[0] += KAPPA
        anns.append(np.prod(1 + gross - cost) ** (T / n) - 1)
    anns = np.array(anns)
    p = (1 + (anns >= st["ann"] - 1e-15).sum()) / (len(anns) + 1)
    g["R3"] = {"p": float(p), "K": int(len(anns)), "placebo_median_ann": float(np.median(anns))}
    # 报告项
    rep = {}
    w = np.array(st["time_share"])
    rep["M_static"] = stats(b.run_drift(pool.Rfull, mf, w), T, c)
    r0, _ = pool.run(25, lag=0); rep["close_t"] = stats(r0, T, c)
    singles = {}
    for j in range(pool.k + 1):
        rj = pool.Rfull[b.s0:b.s1 + 1, j]
        singles[pool.names[j]] = stats(rj, T, c)
    rep["singles"] = singles
    best_single = max(range(pool.k), key=lambda j: singles[pool.names[j]]["ann"])
    rep["best_single"] = {"name": pool.names[best_single], **singles[pool.names[best_single]]}
    out = {"label": label, "stats": st, "H": sH, "EW": sEW, "gates": g, "segments": seg,
           "segments_EW": {k: v["C"] for k, v in segEW.items()},
           "yearly": {"C": yc, "H": yh, "EW": yearly(rEW, dates)}, "report": rep,
           "window": [str(dates[0].date()), str(dates[-1].date())], "n_days": int(n), "T": T,
           "names": pool.names}
    curves = {}
    mpos = [i for i in range(len(dates)) if i == len(dates) - 1 or dates[i + 1].month != dates[i].month]
    for key, v in [("C", r), ("H", rH), ("EW", rEW)]:
        nav = np.cumprod(1 + v)
        curves[key] = [round(float(nav[i]), 4) for i in mpos]
    curves["dates"] = [str(dates[i].date())[:7] for i in mpos]
    out["curves"] = curves
    return out


def verdict(g, p_holm):
    ok = {"O1": g["O1"] >= 0.02, "O2": g["O2"] >= -0.03, "O3": g["O3"] >= 0, "O4": g["O4"] > 0,
          "R1": all(v["dAnn"] > 0 and v["dMdd"] >= -0.06 for v in g["R1"].values()),
          "R2": g["R2"]["dAnn"] >= 0.02 and g["R2"]["dMdd"] >= -0.03,
          "R3": p_holm <= 0.10, "R4": g["R4"]["dAnn"] > 0,
          "R5": g["R5"]["dAnn"] >= 0.02 and g["R5"]["dMdd"] >= -0.03,
          "R6": g["R6"]["dAnn"] > 0 and g["R6"]["dMdd"] >= -0.06}
    m = all(ok[k] for k in ("O1", "O2", "O3", "O4")); rr = all(ok[k] for k in ("R1", "R2", "R3", "R4", "R5", "R6"))
    return ok, ("历史未证伪" if m and rr else ("部分成立（历史）" if m else "不通过"))


def quick(pool, L=25, ew_w=None):
    b = pool.bk; c = pool.c[b.s0:b.s1 + 1]
    r, h = pool.run(L)
    st = stats(r, b.T, c)
    st["switches_per_year"] = float((h[1:] != h[:-1]).sum() / (len(r) / b.T))
    rH = pool.h[b.s0:b.s1 + 1]
    st["H"] = stats(rH, b.T, c)
    if ew_w is not None:
        st["EW"] = stats(b.run_drift(pool.Rfull, month_firsts(pool.cal), ew_w), b.T, c)
    return st


# ---------------- 池的构造 ----------------
SUBS_CN = {"since2013H2": "2013-07-01", "since2015": "2015-01-05", "since2020": "2020-01-02", "since2023": "2023-01-03"}
SUBS_US = {"since2013H2": "2013-07-01", "since2015": "2015-01-02", "since2020": "2020-01-02", "since2023": "2023-01-03"}


def cn_pool(X, idx, name, S_cache):
    Rfull = np.column_stack([X["R"][:, idx], X["rb"]])
    names = [U_NAMES[i] for i in idx] + ["国债"]
    fn = lambda L: S_cache(L)[:, idx]
    return Pool(name, X["cal"], Rfull, X["c"], X["h"], fn, names, subs=SUBS_CN)


def build_us(d, syms, fb):
    cal = ser(d["yahoo_SPY"], 2).index
    cal = cal[cal >= pd.Timestamp("2004-11-18")]
    P = np.column_stack([on_cal(ser(d["yahoo_" + s], 2), cal).to_numpy(float) for s in syms])
    pf = on_cal(ser(d["yahoo_" + fb], 2), cal).to_numpy(float)
    ret = lambda x: np.concatenate([[np.nan], x[1:] / x[:-1] - 1])
    Rfull = np.column_stack([ret(P[:, i]) for i in range(len(syms))] + [ret(pf)])
    y = ser(d["fred_dtb3"])
    yv = foreign_on(y, cal, strict=True).to_numpy(float)  # 严格早于当日的最后一个观测
    spy = on_cal(ser(d["yahoo_SPY"], 2), cal).to_numpy(float)
    return cal, P, Rfull, yv, ret(spy)


def us_pool(d, syms, fb, name):
    cal, P, Rfull, yv, h = build_us(d, syms, fb)
    bk = Book(cal)
    c = (1 + yv / 100.0) ** (1.0 / bk.T) - 1
    cache = {}

    def fn(L):
        if L not in cache:
            cache[L] = slope_r2(np.log(P), L)
        return cache[L]
    return Pool(name, cal, Rfull, c, h, fn, syms + [fb], subs=SUBS_US)


def hk_pool(d, tags, start, name):
    cal = ser(d["em_hk_2800_fqt0"]).index
    cal = cal[(cal >= pd.Timestamp("2013-01-01")) & (cal <= WIN_END)]
    trs = [on_cal(etf_tr(d, t), cal).to_numpy(float) for t in tags]
    P = np.column_stack(trs)
    ret = lambda x: np.concatenate([[np.nan], x[1:] / x[:-1] - 1])
    hib = pd.Series({pd.Timestamp(r[0]): r[2] for r in d["hkma_daily_liquidity"] if r[2] is not None}).sort_index()
    hv = foreign_on(hib, cal, strict=True).to_numpy(float)
    bk = Book(cal, pd.Timestamp(start), WIN_END)
    c = (1 + hv / 100.0) ** (1.0 / bk.T) - 1
    Rfull = np.column_stack([ret(P[:, i]) for i in range(len(tags))] + [c])
    cache = {}

    def fn(L):
        if L not in cache:
            with np.errstate(invalid="ignore", divide="ignore"):
                cache[L] = slope_r2(np.log(P), L)
        return cache[L]
    h = ret(on_cal(etf_tr(d, "2800"), cal).to_numpy(float))
    p = Pool(name, cal, Rfull, c, h, fn, tags + ["港元现金"], start=pd.Timestamp(start), subs={})
    return p


# ---------------- X4 全部组合 ----------------
def all_combos(X, S, combos, kappa=KAPPA):
    """对每个组合返回主窗口年化、MDD、夏普（向量化在天上循环）。"""
    bk = Book(X["cal"])
    s0, s1, T = bk.s0, bk.s1, bk.T
    n = s1 - s0 + 1
    R = X["R"]; rb = X["rb"]; c = X["c"][s0:s1 + 1]
    Sf = np.where(np.isnan(S), -np.inf, S)
    C = np.array(combos)  # (m, 4)
    m = len(C)
    # 信号日 t = s0−1 … s1−1 的选择 → 持有在 t+1 … s1（含窗口前一日的持仓 = 信号 s0−2）
    rows = np.arange(s0 - 2, s1)  # 信号行；held[s] = choice[s−1]
    sub = Sf[rows][:, C]  # (len, m, 4)
    j = sub.argmax(axis=2)
    mx = np.take_along_axis(sub, j[:, :, None], axis=2)[:, :, 0]
    asset = np.take_along_axis(np.broadcast_to(C, (len(rows), m, 4)), j[:, :, None], axis=2)[:, :, 0]
    held = np.where(mx > 0, asset, -1)  # held[q] 为第 rows[q]+1 日收盘后持仓；−1 兜底
    # 第 s 日收益用 held of s−1 → rows 索引 q = s−1 − (s0−2) − 1 = s − s0
    hprev = held[:-1]  # 对应 s = s0 … s1 的前一日持仓（held at s−1）
    hcur = held[1:]   # 第 s 日收盘后持仓
    Rw = R[s0:s1 + 1]; rbw = rb[s0:s1 + 1]
    gross = np.empty((n, m))
    for q in range(n):
        hp = hprev[q]
        gross[q] = np.where(hp >= 0, Rw[q, np.maximum(hp, 0)], rbw[q])
    sw = (hcur != hprev).astype(float) * 2.0
    cost = kappa * sw
    cost[-1] = 0.0
    cost[0] += kappa
    r = gross - cost
    v = np.cumprod(1 + r, axis=0)
    ann = v[-1] ** (T / n) - 1
    vv = np.vstack([np.ones((1, m)), v])
    mdd = (vv / np.maximum.accumulate(vv, axis=0) - 1).min(axis=0)
    ex = r - c[:, None]
    sh = ex.mean(axis=0) / ex.std(axis=0, ddof=1) * math.sqrt(T)
    # CLARIFY-1（事后追加的描述项）：2015 年起子段年化
    i15 = int(np.searchsorted(bk.dates.values, np.datetime64(pd.Timestamp("2015-01-05"))))
    v15 = np.cumprod(1 + r[i15:], axis=0)
    LAST_ANN15[0] = v15[-1] ** (T / (n - i15)) - 1
    return ann, mdd, sh


def all_combos_ew(X, combos, kappa=KAPPA):
    bk = Book(X["cal"]); s0, s1, T = bk.s0, bk.s1, bk.T
    mf = set(int(i) for i in month_firsts(X["cal"]))
    C = np.array(combos); m = len(C)
    Rall = np.column_stack([X["R"], X["rb"]])
    w = np.full(5, 0.2)
    cur = np.tile(w, (m, 1))
    idx = np.column_stack([C, np.full(m, 21)])
    out = np.empty((s1 - s0 + 1, m))
    for q, s in enumerate(range(s0, s1 + 1)):
        r = np.nan_to_num(Rall[s][idx])  # (m,5)
        g = (cur * r).sum(axis=1)
        cur = cur * (1 + r) / (1 + g)[:, None]
        cost = np.full(m, kappa if q == 0 else 0.0)
        if s in mf and s < s1:
            cost = cost + kappa * np.abs(w - cur).sum(axis=1)
            cur = np.tile(w, (m, 1))
        out[q] = (1 + g) * (1 - cost) - 1
    v = np.cumprod(1 + out, axis=0)
    i15 = int(np.searchsorted(bk.dates.values, np.datetime64(pd.Timestamp("2015-01-05"))))
    v15 = np.cumprod(1 + out[i15:], axis=0)
    LAST_ANN15[1] = v15[-1] ** (T / (out.shape[0] - i15)) - 1
    return v[-1] ** (T / out.shape[0]) - 1


def pct(arr, q):
    return {str(p): float(np.percentile(arr, p)) for p in q}


# ---------------- 主流程 ----------------
def main():
    d = load_inputs()
    l092 = json.load(open(os.path.join(HERE, "..", "etf-rotation-cn-2026-11-30", "results.json")))
    X = build_cn(d)
    Scache = {}

    def S(L):
        if L not in Scache:
            Scache[L] = cn_scores(X, L)
        return Scache[L]

    res = {"meta": {"prereg": "f7e8db7b", "kappa": KAPPA, "universe": U_NAMES, "looks": LOOKS}}

    # 报告项 6：L-092 原池复现（代码核对）
    p092 = cn_pool(X, [1, 5, 16, 20], "L-092 原池", S)
    r092, _ = p092.run(25)
    a092 = stats(r092, p092.bk.T)["ann"]
    res["l092_repro"] = {"ann": a092, "l092_results_ann": l092["C1"]["stats"]["ann"], "rel_diff": abs(a092 / l092["C1"]["stats"]["ann"] - 1)}
    assert res["l092_repro"]["rel_diff"] < 1e-9, res["l092_repro"]
    print("L-092 复现", a092, l092["C1"]["stats"]["ann"])

    # 确认候选
    c1 = us_pool(d, ["SPY", "QQQ", "EFA", "GLD"], "IEF", "C1 美元同构池")
    c2 = cn_pool(X, [0, 18, 20], "C2 A 股机械选池", S)
    E1 = evaluate(c1, np.full(5, 0.2), "C1")
    E2 = evaluate(c2, np.full(4, 0.25), "C2")
    ps = sorted([("C1", E1["gates"]["R3"]["p"]), ("C2", E2["gates"]["R3"]["p"])], key=lambda kv: kv[1])
    adj = {}; run_ = 0.0
    for i, (k, p) in enumerate(ps):
        run_ = max(run_, min(1.0, (2 - i) * p)); adj[k] = run_
    for k, E in (("C1", E1), ("C2", E2)):
        E["gates"]["R3"]["p_holm"] = adj[k]
        E["pass"], E["verdict"] = verdict(E["gates"], adj[k])
    res["C1"], res["C2"] = E1, E2
    v1, v2 = E1["verdict"], E2["verdict"]
    if v1 == "历史未证伪" and v2 == "历史未证伪":
        gen = "可以推广"
    elif (v1 == "历史未证伪" or v2 == "历史未证伪") or (v1 != "不通过" and v2 != "不通过"):
        gen = "部分推广"
    elif v1 == "不通过" and v2 == "不通过":
        gen = "不能推广"
    else:
        gen = "基本不能推广"
    res["generalize"] = gen
    # 报告项 5：C2 恒指同日对齐
    Xs = build_cn(d, hk_strict=False)
    Ss = {}
    c2s = cn_pool(Xs, [0, 18, 20], "C2 同日对齐", lambda L: Ss.setdefault(L, cn_scores(Xs, L)))
    res["C2"]["report"]["same_day_hk"] = quick(c2s, 25, np.full(4, 0.25))

    # 探索
    ex = {}
    # X2 行业池
    ind = cn_pool(X, list(range(6, 16)), "X2 行业池", S)
    # X3 港股池
    hk = hk_pool(d, ["2800", "2828", "3110", "2840"], "2014-07-01", "X3 港股池")
    hk5 = hk_pool(d, ["2800", "2828", "3110", "2840", "3033"], "2020-10-01", "X3b 港股池 + 3033")
    ex["X2_industry"] = quick(ind, 25, np.full(11, 1 / 11))
    ex["X3_hk"] = quick(hk, 25, np.full(5, 0.2)); ex["X3_hk"]["window"] = [str(hk.bk.dates[0].date()), str(hk.bk.dates[-1].date())]
    ex["X3b_hk_3033"] = quick(hk5, 25, np.full(6, 1 / 6)); ex["X3b_hk_3033"]["window"] = [str(hk5.bk.dates[0].date()), str(hk5.bk.dates[-1].date())]
    # X5 / X6 / X8 美元
    ex["X5_spy_qqq_gld_tlt_shy"] = quick(us_pool(d, ["SPY", "QQQ", "GLD", "TLT"], "SHY", "X5"), 25, np.full(5, 0.2))
    ex["X6_iwm_for_qqq"] = quick(us_pool(d, ["SPY", "IWM", "EFA", "GLD"], "IEF", "X6"), 25, np.full(5, 0.2))
    for drop in ["QQQ", "EFA", "GLD"]:
        syms = [s for s in ["SPY", "QQQ", "EFA", "GLD"] if s != drop]
        ex["X8_no_" + drop] = quick(us_pool(d, syms, "IEF", "X8"), 25, np.full(4, 0.25))
    # X7 C2 国企
    ex["X7_hsce"] = quick(cn_pool(X, [0, 19, 20], "X7", S), 25, np.full(4, 0.25))
    # X9 L-092 原池纳指换标普
    ex["X9_l092_spx"] = quick(cn_pool(X, [1, 5, 17, 20], "X9", S), 25, np.full(5, 0.2))
    ex["L092_pool"] = quick(p092, 25, np.full(5, 0.2))

    # X4 全部组合 + 随机 1,000 组
    combos = list(itertools.combinations(range(21), 4))
    ew_all = all_combos_ew(X, combos)
    ew15 = LAST_ANN15[1]
    bk = Book(X["cal"]); cw = X["c"][bk.s0:bk.s1 + 1]
    sH = stats(X["h"][bk.s0:bk.s1 + 1], bk.T, cw)
    rng = np.random.default_rng(SEED)
    draws = [tuple(sorted(rng.choice(21, 4, replace=False).tolist())) for _ in range(1000)]
    cidx = {cb: i for i, cb in enumerate(combos)}
    di = np.array([cidx[x] for x in draws])
    l092_i = cidx[(1, 5, 16, 20)]
    x4 = {"H": sH, "n_combos": len(combos), "by_L": {}}
    Q = [5, 10, 25, 50, 75, 90, 95]
    for L in LOOKS:
        ann, mdd, sh = all_combos(X, S(L), combos)
        blk = {"all": {"ann": pct(ann, Q), "mdd": pct(mdd, Q), "sharpe": pct(sh, Q),
                       "d_ann_H": pct(ann - sH["ann"], Q), "d_ann_EW": pct(ann - ew_all, Q),
                       "share_O1": float((ann - sH["ann"] >= 0.02).mean()), "share_gt_EW": float((ann > ew_all).mean()),
                       "share_gt_H": float((ann > sH["ann"]).mean()), "share_sharpe_gt_H": float((sh >= sH["sharpe"]).mean())},
               "l092_pool": {"ann": float(ann[l092_i]), "mdd": float(mdd[l092_i]), "sharpe": float(sh[l092_i]), "ew": float(ew_all[l092_i]),
                             "pct_rank": float((ann < ann[l092_i]).mean() * 100), "rank": int((ann > ann[l092_i]).sum() + 1)}}
        if L == 25:
            a_r = ann[di]
            blk["random1000"] = {"ann": pct(a_r, Q), "d_ann_H": pct(a_r - sH["ann"], Q), "d_ann_EW": pct(a_r - ew_all[di], Q),
                                 "share_O1": float((a_r - sH["ann"] >= 0.02).mean()), "share_gt_EW": float((a_r > ew_all[di]).mean()),
                                 "l092_pct_rank": float((a_r < ann[l092_i]).mean() * 100), "unique_combos": int(len(set(draws)))}
            # 每只资产出现在组合里时的平均年化（看哪些资产在拉高）
            blk["asset_mean_ann"] = {U_NAMES[a]: float(ann[[i for i, cb in enumerate(combos) if a in cb]].mean()) for a in range(21)}
            top = np.argsort(-ann)[:10]
            blk["top10"] = [{"pool": [U_NAMES[a] for a in combos[i]], "ann": float(ann[i]), "mdd": float(mdd[i])} for i in top]
            blk["hist"] = np.histogram(ann, bins=np.arange(-0.04, 0.32, 0.02))[0].tolist()
            blk["hist_edges"] = np.arange(-0.04, 0.32, 0.02).round(2).tolist()
            blk["ew_all"] = pct(ew_all, Q)
            a15 = LAST_ANN15[0]
            i15 = int(np.searchsorted(bk.dates.values, np.datetime64(pd.Timestamp("2015-01-05"))))
            h15 = stats(X["h"][bk.s0 + i15:bk.s1 + 1], bk.T)["ann"]
            blk["since2015_clarify1"] = {"H_ann": h15, "ann": pct(a15, Q), "share_gt_H": float((a15 > h15).mean()),
                                         "share_gt_EW": float((a15 > ew15).mean()), "d_ann_EW": pct(a15 - ew15, Q),
                                         "l092_ann": float(a15[l092_i]), "l092_pct_rank": float((a15 < a15[l092_i]).mean() * 100)}
            res["x4_ann25"] = ann.tolist()
            res["x4_ew"] = ew_all.tolist()
        x4["by_L"][str(L)] = blk
        print("X4 L", L, "median", np.median(ann), "L092 pct", blk["l092_pool"]["pct_rank"])
    ex["X4_random"] = x4

    # X1 回看期曲线
    x1 = {}
    for nm, pool, ew in [("L092_pool", p092, np.full(5, 0.2)), ("C1", c1, np.full(5, 0.2)), ("C2", c2, np.full(4, 0.25)),
                         ("X2_industry", ind, np.full(11, 1 / 11)), ("X3_hk", hk, np.full(5, 0.2))]:
        x1[nm] = {}
        for L in LOOKS:
            q = quick(pool, L)
            x1[nm][str(L)] = {"ann": q["ann"], "mdd": q["mdd"], "sharpe": q["sharpe"], "switches_per_year": q["switches_per_year"],
                              "H_ann": q["H"]["ann"]}
    x1["X4_median"] = {str(L): x4["by_L"][str(L)]["all"]["ann"]["50"] for L in LOOKS}
    ex["X1_lookback"] = x1
    res["explore"] = ex
    json.dump(res, open(os.path.join(HERE, "results.json"), "w"), ensure_ascii=False, indent=1)
    for k in ("C1", "C2"):
        E = res[k]; st = E["stats"]
        print(k, E["verdict"], "ann %.4f mdd %.4f sh %.3f | H %.4f %.4f %.3f | EW %.4f %.4f" % (
            st["ann"], st["mdd"], st["sharpe"], E["H"]["ann"], E["H"]["mdd"], E["H"]["sharpe"], E["EW"]["ann"], E["EW"]["mdd"]), E["pass"])
    print("推广：", gen)


if __name__ == "__main__":
    main()
