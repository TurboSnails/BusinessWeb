"""L-092 主实现：国内社区「ETF 动量轮动」复核（C1 25 日斜率 × R² 日度、C2 12−1 月双动量月度，均为进攻型）。
按 SPEC.md 执行。用法（在 worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/etf-rotation-cn-2026-11-30/run.py
输出同目录 results.json 与 series.json.gz（页面曲线用的月末净值）。"""
import json, gzip, hashlib, os, math
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
KAPPA = 0.001
FEES = np.array([0.005, 0.005, 0.008, 0.006, 0.003])  # A1..A5 年费
ASSETS = ["沪深300", "创业板位置", "纳指100", "黄金", "国债"]
SPLICE = pd.Timestamp("2011-06-30")  # A2：此日及以前中证 500，之后创业板R
WIN_START = pd.Timestamp("2006-02-01")
WIN_END = pd.Timestamp("2026-11-27")
SUBS = {"since2013H2": "2013-07-01", "since2015": "2015-01-05", "since2020": "2020-01-02", "since2023": "2023-01-03"}
ETF_START = pd.Timestamp("2013-09-02")


# ---------- 数据 ----------
def load_inputs():
    blob = gzip.open(os.path.join(HERE, "inputs.json.gz")).read()
    man = json.load(open(os.path.join(HERE, "inputs-manifest.json")))
    assert hashlib.sha256(blob).hexdigest() == man["_file"]["inputs.json.gz_sha256_uncompressed"], "快照校验失败"
    return json.loads(blob)


def ser(rows, col=1):
    s = pd.Series({pd.Timestamp(r[0]): r[col] for r in rows if r[col] is not None}, dtype=float).sort_index()
    return s[~s.index.duplicated(keep="last")]


def etf_tr(d, code):
    """ETF 含分红收益指数：fqt0 不复权收盘 + 由 (fqt2 − fqt0) 的变化推出的每份分红（东财后复权为加法）。"""
    p0 = ser(d["em_etf_%s_fqt0" % code]); p2 = ser(d["em_etf_%s_fqt2" % code])
    idx = p0.index.intersection(p2.index)
    p0, p2 = p0[idx], p2[idx]
    if code == "513100":  # 2022-01-14 一拆五，东财后复权为乘法；该基金不分红，直接用后复权比值
        return p2 / p2.iloc[0]
    gap = p2 - p0
    div = gap.diff().fillna(0.0)
    div[div.abs() < 1e-6] = 0.0
    r = (p0 + div) / p0.shift(1) - 1
    r.iloc[0] = 0.0
    return (1 + r).cumprod()


def build(d):
    cal = ser(d["csi_H00300"]).index
    cal = cal[cal >= pd.Timestamp("2004-12-31")]  # 含基日，C2 第一笔信号需要 2004-12 月末

    def on_cal(s):
        return s.reindex(s.index.union(cal)).ffill().reindex(cal)

    a1 = on_cal(ser(d["csi_H00300"]))
    a2a = on_cal(ser(d["csi_H00905"]))
    a2b = on_cal(ser(d["em_399606"]))
    # 纳指 100 近似全收益（美国日期），再乘人民币汇率，按「北京日期之前最后一个美国交易日」对齐
    ndx = ser(d["yahoo_ndx"]); qqq = ser(d["yahoo_qqq_close"])
    divs = pd.Series(0.0, index=ndx.index)
    for dd, amt in d["yahoo_qqq_div"]:
        t = pd.Timestamp(dd)
        if t in divs.index:
            prev = qqq[qqq.index < t]
            divs[t] += amt / prev.iloc[-1]
    rr = ndx / ndx.shift(1) + divs - 1
    rr.iloc[0] = 0.0
    ndx_tr = (1 + rr).cumprod()
    fx = ser(d["fred_dexchus"])
    fx_on = fx.reindex(fx.index.union(ndx_tr.index)).ffill().reindex(ndx_tr.index)
    us_cny = (ndx_tr * fx_on).dropna()
    us_dates = us_cny.index.values
    pos = np.searchsorted(us_dates, cal.values, side="left") - 1  # 严格早于北京日期
    a3 = pd.Series(us_cny.values[pos], index=cal)
    a4 = on_cal(ser(d["em_au9999"]))
    a5 = on_cal(ser(d["em_000012"]))
    cash = on_cal(ser(d["csi_H11025"]))
    px = pd.DataFrame({"A1": a1, "A2a": a2a, "A2b": a2b, "A3": a3, "A4": a4, "A5": a5, "cash": cash})
    return px


def returns_matrix(px):
    """代理日收益（扣持有费）；A2 在 SPLICE 及以前用中证 500，之后用创业板R。"""
    r = px.pct_change()
    a2 = np.where(px.index <= SPLICE, r["A2a"], r["A2b"])
    R = np.column_stack([r["A1"], a2, r["A3"], r["A4"], r["A5"]]) - FEES / 244.0
    return R


def score_prices(px, splice=True):
    """打分用价格矩阵：A2 列按信号日在 SPLICE 前后取不同指数（各自历史）。返回 (A2 中证500 版, A2 创业板版) 由调用方选择。"""
    base = px[["A1", "A2a", "A3", "A4", "A5"]].to_numpy(dtype=float)
    alt = px[["A1", "A2b", "A3", "A4", "A5"]].to_numpy(dtype=float)
    use_b = (px.index > SPLICE) if splice else np.zeros(len(px), bool)
    return base, alt, use_b


# ---------- 打分 ----------
def slope_r2_score(logp, L):
    """每日、每列：最近 L 日 ln 价格对 0..L−1 回归，(e^{250 b} − 1) × R²。前 L−1 行为 NaN。"""
    n, k = logp.shape
    out = np.full((n, k), np.nan)
    x = np.arange(L, dtype=float); xm = x.mean(); sxx = ((x - xm) ** 2).sum()
    for t in range(L - 1, n):
        y = logp[t - L + 1:t + 1]
        if np.isnan(y).any(axis=0).all():
            continue
        ym = y.mean(axis=0)
        sxy = ((x - xm)[:, None] * (y - ym)).sum(axis=0)
        b = sxy / sxx
        sst = ((y - ym) ** 2).sum(axis=0)
        ssr = b ** 2 * sxx
        r2 = np.where(sst > 0, ssr / np.where(sst > 0, sst, 1), 0.0)
        out[t] = (np.exp(250 * b) - 1) * r2
    return out


def pick_score(px, fn, pool, splice=True):
    """对 pool（列号 0..4）算打分；A2 列在 SPLICE 后用创业板历史。"""
    base, alt, use_b = score_prices(px, splice)
    sb = fn(base); sa = fn(alt)
    s = np.where(use_b[:, None], sa, sb)
    mask = np.full(5, False); mask[list(pool)] = True
    s[:, ~mask] = np.nan
    return s


def top1_weights(score, fallback=4, thresh=None):
    """每行：最高得分 > 阈值（默认 0）→ 全仓该列，否则全仓 fallback。得分全 NaN 时返回 NaN 行。"""
    n = score.shape[0]
    W = np.full((n, 5), np.nan)
    for t in range(n):
        s = score[t]
        if np.isnan(s).all():
            continue
        j = int(np.nanargmax(s))  # 并列取编号小的
        th = 0.0 if thresh is None else thresh[t]
        w = np.zeros(5)
        if s[j] > th:
            w[j] = 1.0
        else:
            w[fallback] = 1.0
        W[t] = w
    return W


def topk_weights(score, k=2, fallback=4):
    n = score.shape[0]
    W = np.full((n, 5), np.nan)
    for t in range(n):
        s = score[t]
        if np.isnan(s).all():
            continue
        order = sorted([j for j in range(5) if not np.isnan(s[j])], key=lambda j: (-s[j], j))[:k]
        w = np.zeros(5)
        for j in order:
            if s[j] > 0:
                w[j] += 1.0 / k
            else:
                w[fallback] += 1.0 / k
        W[t] = w
    return W


# ---------- 日历 ----------
def month_ends(idx):
    m = idx.to_period("M")
    return np.array([i for i in range(len(idx)) if i == len(idx) - 1 or m[i + 1] != m[i]])


def week_ends(idx):
    w = idx.to_period("W")
    return np.array([i for i in range(len(idx)) if i == len(idx) - 1 or w[i + 1] != w[i]])


def month_firsts(idx):
    m = idx.to_period("M")
    return np.array([i for i in range(len(idx)) if i == 0 or m[i - 1] != m[i]])


def mom_12_1(px, splice=True, look=12, skip=1, fn_avg=None):
    """月末打分：第 m−look 个月末至第 m−skip 个月末的收益。返回 (n×5) 只在月末行有值。"""
    base, alt, use_b = score_prices(px, splice)
    me = month_ends(px.index)
    out = np.full((len(px), 5), np.nan)
    for q, t in enumerate(me):
        if q - look < 0:
            continue
        P = alt if use_b[t] else base
        if fn_avg is None:
            out[t] = P[me[q - skip]] / P[me[q - look]] - 1
        else:
            vals = [P[me[q]] / P[me[q - L]] - 1 for L in fn_avg if q - L >= 0]
            if len(vals) == len(fn_avg):
                out[t] = np.mean(vals, axis=0)
    return out


# ---------- 记账 ----------
class Book:
    def __init__(self, px):
        self.px = px
        self.idx = px.index
        self.R = returns_matrix(px)
        self.c = px["cash"].pct_change().to_numpy()
        self.s0 = int(np.searchsorted(self.idx.values, np.datetime64(WIN_START)))
        self.s1 = int(np.searchsorted(self.idx.values, np.datetime64(WIN_END)))
        assert self.idx[self.s1] == WIN_END
        n = self.s1 - self.s0 + 1
        yrs = (WIN_END - self.idx[self.s0 - 1]).days / 365.25
        self.T = n / yrs

    def held_from_signals(self, W, lag=1, exec_rows=None):
        """W：信号日目标权重（NaN 行 = 当日无信号）。返回每日收盘后的持仓 H（n×5），第 t 日信号在第 t+lag 日收盘生效。"""
        n = len(self.idx)
        H = np.full((n, 5), np.nan)
        cur = None
        rows = range(n) if exec_rows is None else None
        tgt = {}
        sig_rows = np.where(~np.isnan(W).any(axis=1))[0] if exec_rows is None else exec_rows
        for t in sig_rows:
            if t + lag < n and not np.isnan(W[t]).any():
                tgt[t + lag] = W[t]
        for i in range(n):
            if i in tgt:
                cur = tgt[i]
            if cur is not None:
                H[i] = cur
        return H

    def run_fixed(self, H, kappa=KAPPA, R=None, s0=None, s1=None, fees=True):
        """H 为每日收盘后持仓（单一资产或固定权重、不漂移的近似只用于单一资产策略）。
        第 s 日收益 = H[s−1]·R[s] − κ·|H[s] − H[s−1]|（窗口最后一日收盘不计成交）；窗口第一日另计 κ×1 建仓。"""
        R = self.R if R is None else R
        s0 = self.s0 if s0 is None else s0
        s1 = self.s1 if s1 is None else s1
        h = H[s0 - 1:s1 + 1]
        assert not np.isnan(h).any(), "窗口内有未定义持仓"
        gross = (h[:-1] * R[s0:s1 + 1]).sum(axis=1)
        turn = np.abs(np.diff(h, axis=0)).sum(axis=1)  # turn[j] = |h[s0+j] − h[s0+j−1]|
        cost = np.zeros(len(gross))
        cost[:-1] = kappa * turn[:-1]  # 第 s0+j 日收盘由 h[j] 换到 h[j+1]；最后一日收盘不计
        cost[0] += kappa * 1.0
        return gross - cost, h[:-1]

    def run_drift(self, targets, kappa=KAPPA, R=None):
        """targets：{日序号: 目标权重}，在该日收盘调到目标；其余时间权重随价格漂移。"""
        R = self.R if R is None else R
        s0, s1 = self.s0, self.s1
        w = None
        for i in sorted(k for k in targets if k <= s0 - 1):
            w = targets[i].copy()
        assert w is not None
        out = []
        first = True
        for s in range(s0, s1 + 1):
            g = float(w @ R[s])
            w = w * (1 + R[s]) / (1 + g)
            cost = kappa if first else 0.0
            first = False
            if s in targets and s < s1:
                cost += kappa * np.abs(targets[s] - w).sum()
                w = targets[s].copy()
            out.append((1 + g) * (1 - cost) - 1)
        return np.array(out)


def stats(r, T, c=None):
    v = np.cumprod(1 + r)
    ann = v[-1] ** (T / len(r)) - 1
    peak = np.maximum.accumulate(np.concatenate([[1.0], v]))
    mdd = float((np.concatenate([[1.0], v]) / peak - 1).min())
    out = {"ann": float(ann), "mdd": mdd, "vol": float(np.std(r, ddof=1) * math.sqrt(T)), "n": int(len(r))}
    if c is not None:
        ex = r - c
        out["sharpe"] = float(ex.mean() / ex.std(ddof=1) * math.sqrt(T))
    return out


def yearly(r, dates):
    s = pd.Series(r, index=dates)
    return {str(y): float((1 + g).prod() - 1) for y, g in s.groupby(s.index.year)}


# ---------- 朋友择时 F ----------
def friend_timing(px, d, book):
    cal = px.index
    idx_ = cal
    p300 = ser(d["csi_000300"]).reindex(cal)
    p922 = ser(d["csi_000922"]).reindex(cal)
    ratio = (p300 / p922)
    closes = px["A1"].to_numpy()
    n = len(cal)
    bull = np.full(n, np.nan)
    q = []
    last = None
    for i in range(n):
        if not (np.isnan(ratio.iloc[i])):
            q.append(ratio.iloc[i])
            if len(q) > 20:
                q.pop(0)
            if len(q) == 20:
                s = 0.0
                for v in q:
                    s += v
                last = 1.0 if ratio.iloc[i] > s / 20 else 0.0
        bull[i] = 1.0 if last is None else last
    e12 = e26 = closes[0]; dea = 0.0
    dif = np.zeros(n); de = np.zeros(n)
    for i in range(n):
        if i > 0:
            e12 += 2 / 13 * (closes[i] - e12); e26 += 2 / 27 * (closes[i] - e26)
        dif[i] = e12 - e26
        dea += 0.2 * (dif[i] - dea)
        de[i] = dea
    gold = np.zeros(n, bool); death = np.zeros(n, bool)
    for i in range(1, n):
        gold[i] = dif[i - 1] <= de[i - 1] and dif[i] > de[i]
        death[i] = dif[i - 1] >= de[i - 1] and dif[i] < de[i]
    hold = np.zeros(n)
    trade = np.zeros(n)
    state = 0; pend_buy = False; pend_sell = False; buy_day = -1
    for i in range(n):
        if pend_buy:
            state = 1; trade[i] += 1; pend_buy = False; buy_day = i
        elif pend_sell:
            state = 0; trade[i] += 1; pend_sell = False
        if state == 1 and i >= 120 and death[i]:
            if i == buy_day:
                pend_sell = True
            else:
                state = 0; trade[i] += 1
        if state == 0 and not pend_buy and i >= 120 and gold[i] and bull[i] == 1.0:
            pend_buy = True
        hold[i] = state
    rH = px["A1"].pct_change().to_numpy()
    s0, s1 = book.s0, book.s1
    r = hold[s0 - 1:s1] * rH[s0:s1 + 1] - 0.001 * trade[s0:s1 + 1]
    return r, hold


# ---------- 主流程 ----------
def main():
    d = load_inputs()
    px = build(d)
    bk = Book(px)
    T = bk.T
    dates = px.index[bk.s0:bk.s1 + 1]
    c = bk.c[bk.s0:bk.s1 + 1]
    me, mf = month_ends(px.index), month_firsts(px.index)

    # 对照
    rH = px["A1"].pct_change().to_numpy()[bk.s0:bk.s1 + 1]
    ew_t = {int(i): np.full(5, 0.2) for i in mf}
    rEW = bk.run_drift(ew_t)
    rF, hold_F = friend_timing(px, d, bk)

    # 候选信号
    logp = None
    S1 = pick_score(px, lambda P: slope_r2_score(np.log(P), 25), [0, 1, 2, 3])
    W1 = top1_weights(S1)
    M2 = mom_12_1(px)
    M2_pool = M2.copy(); M2_pool[:, 4] = np.nan
    W2 = np.full((len(px), 5), np.nan)
    for t in me:
        if np.isnan(M2[t]).any():
            continue
        s = M2_pool[t]
        j = int(np.nanargmax(s)); w = np.zeros(5)
        if s[j] > M2[t, 4]:
            w[j] = 1.0
        else:
            w[4] = 1.0
        W2[t] = w

    cands = {"C1": W1, "C2": W2}
    res = {"meta": {"T": T, "window": [str(dates[0].date()), str(dates[-1].date())], "n_days": int(len(dates)),
                    "kappa": KAPPA, "fees": FEES.tolist(), "assets": ASSETS}}
    base = {"H": rH, "EW5": rEW, "F": rF}
    res["controls"] = {k: stats(v, T, c) for k, v in base.items()}
    res["controls"]["F"]["avg_exposure"] = float(hold_F[bk.s0 - 1:bk.s1].mean())
    half = len(dates) // 2
    sub_idx = {k: int(np.searchsorted(dates.values, np.datetime64(pd.Timestamp(v)))) for k, v in SUBS.items()}
    for k, v in SUBS.items():
        assert dates[sub_idx[k]] == pd.Timestamp(v), (k, dates[sub_idx[k]])

    def segs(r):
        out = {"half1": stats(r[:half], T, c[:half]), "half2": stats(r[half:], T, c[half:])}
        for k, i in sub_idx.items():
            out[k] = stats(r[i:], T, c[i:])
        return out

    res["controls_segments"] = {k: segs(v) for k, v in base.items()}
    res["meta"]["halves"] = [[str(dates[0].date()), str(dates[half - 1].date())], [str(dates[half].date()), str(dates[-1].date())]]
    res["yearly"] = {k: yearly(v, dates) for k, v in base.items()}

    held = {}
    series_out = {"dates": [str(x.date()) for x in dates]}
    placebo_p = {}
    for name, W in cands.items():
        H = bk.held_from_signals(W, lag=1)
        r, h = bk.run_fixed(H)
        held[name] = h
        st = stats(r, T, c)
        sw = int((np.abs(np.diff(h, axis=0)).sum(axis=1) > 1e-12).sum())
        st["switches_per_year"] = sw / (len(r) / T)
        st["time_share"] = h.mean(axis=0).tolist()
        st["contrib"] = (h * bk.R[bk.s0:bk.s1 + 1]).sum(axis=0).tolist()
        g = {}
        g["O1"] = st["ann"] - res["controls"]["H"]["ann"]
        g["O2"] = st["mdd"] - res["controls"]["H"]["mdd"]
        g["O3"] = st["sharpe"] - res["controls"]["H"]["sharpe"]
        g["O4"] = st["ann"] - res["controls"]["EW5"]["ann"]
        sg = segs(r)
        hs = res["controls_segments"]["H"]
        g["R1"] = {p: {"dAnn": sg[p]["ann"] - hs[p]["ann"], "dMdd": sg[p]["mdd"] - hs[p]["mdd"]} for p in ("half1", "half2")}
        # R2 晚一期
        H2 = bk.held_from_signals(W, lag=2)
        r2, _ = bk.run_fixed(H2)
        s2 = stats(r2, T, c)
        g["R2"] = {"dAnn": s2["ann"] - res["controls"]["H"]["ann"], "dMdd": s2["mdd"] - res["controls"]["H"]["mdd"], "ann": s2["ann"], "mdd": s2["mdd"]}
        # R3 循环平移
        n = len(r)
        Rw = bk.R[bk.s0:bk.s1 + 1]
        base_ann = st["ann"]
        anns = []
        for k in range(63, n - 62):
            hk = np.roll(h, -k, axis=0)
            gross = (hk * Rw).sum(axis=1)
            turn = np.abs(np.diff(hk, axis=0)).sum(axis=1)
            cost = np.zeros(n); cost[:-1] = KAPPA * turn; cost[0] += KAPPA
            rk = gross - cost
            anns.append(np.prod(1 + rk) ** (T / n) - 1)
        anns = np.array(anns)
        p = (1 + (anns >= base_ann - 1e-15).sum()) / (len(anns) + 1)
        placebo_p[name] = float(p)
        g["R3"] = {"p": float(p), "K": int(len(anns)), "placebo_median_ann": float(np.median(anns))}
        # R4 去掉最好一年
        yc, yh = yearly(r, dates), yearly(rH, dates)
        best = max(yc, key=lambda y: math.log(1 + yc[y]) - math.log(1 + yh[y]))
        keep = dates.year != int(best)
        a_c = np.prod(1 + r[keep]) ** (T / keep.sum()) - 1
        a_h = np.prod(1 + rH[keep]) ** (T / keep.sum()) - 1
        g["R4"] = {"year": best, "dAnn": float(a_c - a_h)}
        # R5 成本翻倍
        r5, _ = bk.run_fixed(H, kappa=2 * KAPPA)
        s5 = stats(r5, T, c)
        g["R5"] = {"dAnn": s5["ann"] - res["controls"]["H"]["ann"], "dMdd": s5["mdd"] - res["controls"]["H"]["mdd"], "ann": s5["ann"], "mdd": s5["mdd"]}
        # R6 近期
        g["R6"] = {"dAnn": sg["since2015"]["ann"] - hs["since2015"]["ann"], "dMdd": sg["since2015"]["mdd"] - hs["since2015"]["mdd"]}
        res[name] = {"stats": st, "segments": sg, "gates": g, "yearly": yc}
        series_out[name] = r.tolist()
    # Holm
    ps = sorted(placebo_p.items(), key=lambda kv: kv[1])
    m = len(ps); adj = {}; run = 0.0
    for i, (k, p) in enumerate(ps):
        run = max(run, min(1.0, (m - i) * p)); adj[k] = run
    for name in cands:
        res[name]["gates"]["R3"]["p_holm"] = adj[name]
        g = res[name]["gates"]
        ok = {
            "O1": g["O1"] >= 0.02, "O2": g["O2"] >= -0.03, "O3": g["O3"] >= 0, "O4": g["O4"] > 0,
            "R1": all(v["dAnn"] > 0 and v["dMdd"] >= -0.06 for v in g["R1"].values()),
            "R2": g["R2"]["dAnn"] >= 0.02 and g["R2"]["dMdd"] >= -0.03,
            "R3": adj[name] <= 0.10,
            "R4": g["R4"]["dAnn"] > 0,
            "R5": g["R5"]["dAnn"] >= 0.02 and g["R5"]["dMdd"] >= -0.03,
            "R6": g["R6"]["dAnn"] > 0 and g["R6"]["dMdd"] >= -0.06,
        }
        main_ok = all(ok[k] for k in ("O1", "O2", "O3", "O4"))
        rob_ok = all(ok[k] for k in ("R1", "R2", "R3", "R4", "R5", "R6"))
        res[name]["pass"] = ok
        res[name]["verdict"] = "历史未证伪" if main_ok and rob_ok else ("部分成立（历史）" if main_ok else "不通过")

    # 报告：M 静态配置（按候选平均持有占比）
    res["report"] = {}
    for name in cands:
        w = np.array(res[name]["stats"]["time_share"])
        rM = bk.run_drift({int(i): w for i in mf})
        res["report"]["M_" + name] = stats(rM, T, c)
    # 报告：14:50 近似（当日收盘成交）
    for name, W in cands.items():
        r0, _ = bk.run_fixed(bk.held_from_signals(W, lag=0))
        res["report"]["close_t_" + name] = stats(r0, T, c)
    # 报告：长历史替代（A2 全程中证 500）
    S1b = pick_score(px, lambda P: slope_r2_score(np.log(P), 25), [0, 1, 2, 3], splice=False)
    R500 = bk.R.copy(); R500[:, 1] = px["A2a"].pct_change().to_numpy() - FEES[1] / 244
    r_alt, _ = bk.run_fixed(bk.held_from_signals(top1_weights(S1b), 1), R=R500)
    res["report"]["alt500_C1"] = stats(r_alt, T, c)
    M2b = mom_12_1(px, splice=False)
    W2b = np.full((len(px), 5), np.nan)
    for t in me:
        if np.isnan(M2b[t]).any():
            continue
        s = M2b[t].copy(); s[4] = np.nan; j = int(np.nanargmax(s)); w = np.zeros(5)
        w[j if s[j] > M2b[t, 4] else 4] = 1.0; W2b[t] = w
    r_alt2, _ = bk.run_fixed(bk.held_from_signals(W2b, 1), R=R500)
    res["report"]["alt500_C2"] = stats(r_alt2, T, c)
    res["report"]["alt500_EW5"] = stats(bk.run_drift(ew_t, R=R500), T, c)

    # 报告：可交易 ETF 版本与代理误差、纳指溢价
    res["report"].update(etf_reports(d, px, bk, cands, held))

    # 探索
    res["explore"] = explore(px, bk, T, c, me, rH)

    # 页面曲线：月末净值
    mpos = [i for i in range(len(dates)) if i == len(dates) - 1 or dates[i + 1].month != dates[i].month]
    curves = {"dates": [str(dates[i].date())[:7] for i in mpos]}
    for k, v in [("H", rH), ("EW5", rEW), ("F", rF), ("C1", np.array(series_out["C1"])), ("C2", np.array(series_out["C2"]))]:
        nav = np.cumprod(1 + v)
        curves[k] = [round(float(nav[i]), 4) for i in mpos]
    res["curves"] = curves
    json.dump(res, open(os.path.join(HERE, "results.json"), "w"), ensure_ascii=False, indent=1)
    print(json.dumps({k: res[k]["verdict"] for k in cands}, ensure_ascii=False))
    for k in cands:
        st = res[k]["stats"]
        print(k, "ann %.4f mdd %.4f sh %.3f" % (st["ann"], st["mdd"], st["sharpe"]), res[k]["pass"])
    for k, v in res["controls"].items():
        print(k, "ann %.4f mdd %.4f sh %.3f" % (v["ann"], v["mdd"], v["sharpe"]))


def etf_reports(d, px, bk, cands, held):
    out = {}
    cal = px.index
    codes = ["510300", "159915", "513100", "518880", "511010"]
    tr = {}
    for cd in codes:
        s = etf_tr(d, cd)
        tr[cd] = s.reindex(s.index.union(cal)).ffill().reindex(cal)
    E = pd.DataFrame(tr)
    Re = E.pct_change().to_numpy()
    e0 = int(np.searchsorted(cal.values, np.datetime64(ETF_START)))
    assert cal[e0] == ETF_START
    s1 = bk.s1
    dates = cal[e0:s1 + 1]
    c = bk.c[e0:s1 + 1]
    T = bk.T
    # 代理误差
    Rp = bk.R + FEES / 244.0  # 不扣费的代理收益
    err = {}
    for j, cd in enumerate(codes):
        a = Rp[e0:s1 + 1, j]; b = Re[e0:s1 + 1, j]
        ok = ~np.isnan(a) & ~np.isnan(b)
        an_a = np.prod(1 + a[ok]) ** (T / ok.sum()) - 1
        an_b = np.prod(1 + b[ok]) ** (T / ok.sum()) - 1
        # 周度相关（缓和纳指一天时差的错位）
        wa = pd.Series(a, index=dates).groupby(dates.to_period("W")).apply(lambda x: (1 + x).prod() - 1)
        wb = pd.Series(b, index=dates).groupby(dates.to_period("W")).apply(lambda x: (1 + x).prod() - 1)
        err[cd] = {"ann_proxy_nofee": float(an_a), "ann_etf": float(an_b), "corr_daily": float(np.corrcoef(a[ok], b[ok])[0, 1]),
                   "corr_weekly": float(np.corrcoef(wa, wb)[0, 1])}
    out["proxy_error"] = err
    rH = bk.px["A1"].pct_change().to_numpy()[e0:s1 + 1]
    out["etf_H"] = stats(rH, T, c)
    out["etf_hold510300"] = stats(Re[e0:s1 + 1, 0], T, c)
    for name, W in cands.items():
        H = bk.held_from_signals(W, 1)
        r, _ = bk.run_fixed(H, R=Re, s0=e0, s1=s1)
        out["etf_a_" + name] = stats(r, T, c)
        rp, _ = bk.run_fixed(H, s0=e0, s1=s1)
        out["proxy_same_window_" + name] = stats(rp, T, c)
    # (b) C1 信号也用 ETF 价格
    Ep = E.to_numpy(dtype=float)
    S = slope_r2_score(np.log(Ep[:, :4]), 25)
    S = np.column_stack([S, np.full(len(S), np.nan)])
    Wb = top1_weights(S)
    rb, _ = bk.run_fixed(bk.held_from_signals(Wb, 1), R=Re, s0=e0, s1=s1)
    out["etf_b_C1"] = stats(rb, T, c)
    # 纳指溢价
    nav = pd.Series({pd.Timestamp(r[0]): r[1] for r in d["em_nav_513100"] if r[1]}).sort_index()
    close0 = ser(d["em_etf_513100_fqt0"])
    common = close0.index.intersection(nav.index)
    prem = (close0[common] / nav[common] - 1)
    out["premium_by_year"] = {str(y): {"mean": float(g.mean()), "max": float(g.max()), "share_gt5": float((g > 0.05).mean()),
                                       "share_gt10": float((g > 0.10).mean())} for y, g in prem.groupby(prem.index.year)}
    status = pd.Series({pd.Timestamp(r[0]): r[3] for r in d["em_nav_513100"]}).sort_index()
    out["subscription_status_counts"] = {str(y): g.value_counts().to_dict() for y, g in status.groupby(status.index.year)}
    pr_cal = prem.reindex(cal)
    nav_cal = nav.reindex(nav.index.union(cal)).ffill().reindex(cal)
    for name in cands:
        h = held[name]  # 窗口内 h[j] 为第 s0+j 日使用的持仓
        idx_win = cal[bk.s0:bk.s1 + 1]
        a3 = h[:, 2] > 0.5
        days = idx_win[a3]
        pv = pr_cal.reindex(days)
        pv = pv[~pv.isna()]
        # 持有 A3 期间：二级市场收益 vs 净值收益（只在 513100 有数据的日子）
        rc = close0.reindex(close0.index.union(cal)).ffill().reindex(cal).pct_change()
        rn = nav_cal.pct_change()
        sel = [dd for dd in days if dd >= ETF_START]
        m_r = float(np.prod(1 + rc.reindex(sel).fillna(0).to_numpy()) - 1) if sel else None
        n_r = float(np.prod(1 + rn.reindex(sel).fillna(0).to_numpy()) - 1) if sel else None
        out["premium_" + name] = {"days_holding_ndx": int(a3.sum()), "days_with_premium": int(len(pv)),
                                  "share_gt5": float((pv > 0.05).mean()) if len(pv) else None,
                                  "share_gt10": float((pv > 0.10).mean()) if len(pv) else None,
                                  "mean_premium": float(pv.mean()) if len(pv) else None,
                                  "cum_market_while_held_since_etf": m_r, "cum_nav_while_held_since_etf": n_r}
    return out


def explore(px, bk, T, c, me, rH):
    out = {}

    def run_W(W, lag=1):
        r, h = bk.run_fixed(bk.held_from_signals(W, lag))
        st = stats(r, T, c)
        st["switches_per_year"] = float((np.abs(np.diff(h, axis=0)).sum(axis=1) > 1e-12).sum() / (len(r) / T))
        return st

    def run_drift_W(W, lag=1):
        tg = {}
        for t in np.where(~np.isnan(W).any(axis=1))[0]:
            if t + lag < len(W):
                tg[int(t + lag)] = W[t]
        # 只在目标变化时调仓（持前 2 名时也不每日拉回）
        prev = None; tg2 = {}
        for k in sorted(tg):
            if prev is None or not np.allclose(tg[k], prev):
                tg2[k] = tg[k]; prev = tg[k]
        r = bk.run_drift(tg2)
        st = stats(r, T, c)
        st["switches_per_year"] = float(sum(1 for k in tg2 if bk.s0 <= k < bk.s1) / (len(r) / T))
        return st

    sr = lambda L: (lambda P: slope_r2_score(np.log(P), L))
    for L in (20, 60, 120):
        out["X1_L%d" % L] = run_W(top1_weights(pick_score(px, sr(L), [0, 1, 2, 3])))

    def roc(N):
        def f(P):
            o = np.full(P.shape, np.nan)
            o[N:] = P[N:] / P[:-N] - 1
            return o
        return f
    for N in (20, 21, 25):
        out["X2_roc%d" % N] = run_W(top1_weights(pick_score(px, roc(N), [0, 1, 2, 3])))
    S25 = pick_score(px, sr(25), [0, 1, 2, 3])
    W = top1_weights(S25)
    we = week_ends(px.index)
    Ww = np.full_like(W, np.nan); Ww[we] = W[we]
    out["X3_weekly"] = run_W(Ww)
    out["X4_top2"] = run_drift_W(topk_weights(S25, 2))
    for lab, pool in (("no_ndx", [0, 1, 3]), ("no_gold", [0, 1, 2]), ("no_cyb", [0, 2, 3])):
        out["X5_" + lab] = run_W(top1_weights(pick_score(px, sr(25), pool)))
    out["X6_bond_ranked"] = run_W(top1_weights(pick_score(px, sr(25), [0, 1, 2, 3, 4])))

    def c2_from(M, k=1):
        W2 = np.full((len(px), 5), np.nan)
        for t in me:
            if np.isnan(M[t]).any():
                continue
            s = M[t].copy(); s[4] = np.nan
            order = sorted(range(4), key=lambda j: (-s[j], j))[:k]
            w = np.zeros(5)
            for j in order:
                w[j if s[j] > M[t, 4] else 4] += 1.0 / k
            W2[t] = w
        return W2
    out["X7_12m_noskip"] = run_W(c2_from(mom_12_1(px, look=12, skip=0)))
    out["X7_6_1"] = run_W(c2_from(mom_12_1(px, look=6, skip=1)))
    out["X7_1_3_6_12avg"] = run_W(c2_from(mom_12_1(px, fn_avg=[1, 3, 6, 12])))
    out["X7_top2"] = run_drift_W(c2_from(mom_12_1(px), k=2))
    S90 = pick_score(px, sr(90), [0, 1, 2, 3])
    out["X8_90d_daily"] = run_W(top1_weights(S90))
    W90 = top1_weights(S90); W90m = np.full_like(W90, np.nan); W90m[me] = W90[me]
    out["X8_90d_monthly"] = run_W(W90m)
    out["X9_er_ba"] = run_W(top1_weights(pick_score(px, roc(20), [0, 1])))
    return out


if __name__ == "__main__":
    main()
