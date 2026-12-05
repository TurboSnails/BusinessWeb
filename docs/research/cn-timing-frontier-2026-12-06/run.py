"""L-135 主实现：A 股指数择时前沿复查（RSRS C1、52 周高点锚定 C2、探索 E1–E13）。
用法（仓库根目录）：research-py/.venv/bin/python -I docs/research/cn-timing-frontier-2026-12-06/run.py → results.json
口径见 SPEC.md（a62eebbf9 冻结）。"""
import hashlib
import json
import pathlib

import numpy as np
import pandas as pd
from scipy import stats

HERE = pathlib.Path(__file__).resolve().parent
INP = HERE / "inputs"
ROOT = HERE.parents[2]
COST = 0.001
LAG = 2
WIN = ("2008-01-02", "2026-12-04")
HALVES = [("2008-01-02", "2017-06-30"), ("2017-07-03", "2026-12-04")]
SEED = 20261206
NSHIFT = 2000


def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


# ---------------- 数据 ----------------
def load():
    s = pd.DataFrame(json.load(open(INP / "sina-000300.json")))
    s = s[s.day >= "2005-01-04"].copy()
    s.index = pd.to_datetime(s.day)
    px = s[["open", "high", "low", "close", "volume"]].astype(float)
    h = pd.Series({pd.Timestamp(r[0]): r[1] for r in json.load(open(INP / "csindex-H00300.json"))["rows"]})
    cs = json.load(open(INP / "csindex-000300.json"))["rows"]
    amt = pd.Series({pd.Timestamp(r[0]): (r[2] if r[2] is not None else np.nan) for r in cs})
    df = px.copy()
    df["H"] = h.reindex(df.index)
    miss_h = int(df.H.isna().sum())
    df["H"] = df.H.ffill()
    df["amount"] = amt.reindex(df.index)
    # 现金日收益
    rates = json.load(open(INP / "cash-rates.json"))["oneYearDeposit"]
    rs = pd.Series({pd.Timestamp(d): v for d, v in rates}).sort_index()
    rate = rs.reindex(rs.index.union(df.index)).ffill().reindex(df.index)
    days = df.index.to_series().diff().dt.days.fillna(1).values
    df["cash"] = rate.values / 100 * days / 365
    df["r"] = df.H.pct_change().fillna(0.0)
    return df, miss_h


# ---------------- 引擎 ----------------
def run_weights(df, sig, lag=LAG, cost=COST, cash_on=True):
    """sig: 第 t 日收盘的目标仓位；第 d 日收益用 sig[d-lag]。"""
    w = sig.shift(lag).fillna(0.0)
    c = df.cash if cash_on else 0.0 * df.cash
    net = w * df.r + (1 - w) * c - cost * w.diff().abs().fillna(0.0)
    return w, net


def metrics(net, w=None):
    nav = (1 + net).cumprod()
    yrs = (net.index[-1] - net.index[0]).days / 365.25
    # 窗口首日收益也计入：起点净值 1 在首日之前
    cagr = nav.iloc[-1] ** (1 / yrs) - 1 if yrs > 0 else np.nan
    peak = np.maximum.accumulate(np.r_[1.0, nav.values])[1:]
    mdd = float((nav.values / peak - 1).min())
    out = {"cagr": float(cagr) * 100, "mdd": mdd * 100}
    if w is not None:
        out["avgW"] = float(w.mean())
        out["trades"] = int((w.diff().abs() > 1e-12).sum())
    return out


def sharpe(net, cash):
    ex = net - cash
    return float(ex.mean() / ex.std(ddof=1) * np.sqrt(244))


def window(x, a, b):
    return x.loc[a:b]


def mdd_of(net):
    nav = np.cumprod(1 + np.asarray(net))
    peak = np.maximum.accumulate(np.r_[1.0, nav])[1:]
    return float((nav / peak - 1).min()) * 100


# ---------------- 信号 ----------------
def rolling_ols(x, y, n):
    mx, my = x.rolling(n).mean(), y.rolling(n).mean()
    cov = (x * y).rolling(n).mean() - mx * my
    vx = (x * x).rolling(n).mean() - mx * mx
    vy = (y * y).rolling(n).mean() - my * my
    beta = cov / vx
    r2 = cov ** 2 / (vx * vy)
    return beta, r2


def rolling_wls(x, y, wt, n):
    sw = wt.rolling(n).sum()
    mx = (wt * x).rolling(n).sum() / sw
    my = (wt * y).rolling(n).sum() / sw
    cov = (wt * x * y).rolling(n).sum() / sw - mx * my
    vx = (wt * x * x).rolling(n).sum() / sw - mx * mx
    vy = (wt * y * y).rolling(n).sum() / sw - my * my
    return cov / vx, cov ** 2 / (vx * vy)


def zscore(b, m=600):
    return (b - b.rolling(m, min_periods=m).mean()) / b.rolling(m, min_periods=m).std(ddof=1)


def hysteresis(score, s=0.7, buy_ok=None):
    st, out = 0.0, []
    for i, v in enumerate(score.values):
        if np.isnan(v):
            st = 0.0
        elif v > s and (buy_ok is None or bool(buy_ok.iloc[i])):
            st = 1.0
        elif v < -s:
            st = 0.0
        out.append(st)
    return pd.Series(out, index=score.index)


def rsrs_parts(df, n=18, m=600, weights=None):
    if weights is None:
        beta, r2 = rolling_ols(df.low, df.high, n)
    else:
        beta, r2 = rolling_wls(df.low, df.high, weights, n)
    return beta, r2, zscore(beta, m)


def sig_c1(df):
    beta, r2, z = rsrs_parts(df)
    return hysteresis(z * r2), z * r2


def month_ends(idx):
    s = idx.to_series()
    return s.groupby([s.index.year, s.index.month]).max().values


def sig_c2(df, use=("x52", "xmax"), month_lag=0):
    c = df.close
    x52 = c / c.rolling(250, min_periods=250).max()
    xmax = c / c.cummax()
    me = pd.DatetimeIndex(month_ends(df.index))
    gross = (1 + df.r).cumprod()
    cashf = (1 + df.cash).cumprod()
    M = pd.DataFrame({"x52": x52.reindex(me), "xmax": xmax.reindex(me)}, index=me)
    M["hr"] = gross.reindex(me)
    M["cf"] = cashf.reindex(me)
    M["R_next"] = (M.hr.shift(-1) / M.hr - 1) - (M.cf.shift(-1) / M.cf - 1)
    M = M.dropna(subset=["x52"])
    pos = pd.Series(np.nan, index=M.index)
    coefs = {}
    for i, m in enumerate(M.index):
        if m < pd.Timestamp("2007-12-01"):
            continue
        tr = M.iloc[:i]  # k = 0..i-1，R_next[k] 在 m 已知（k+1 ≤ i）
        tr = tr.dropna(subset=["R_next"])
        vars_ = list(use)
        f = fit_restricted(tr, vars_)
        a, b = f
        x = M.iloc[i]
        fc = a + sum(b.get(v, 0.0) * x[v] for v in vars_)
        pos[m] = 1.0 if fc > 0 else 0.0
        coefs[str(m.date())] = {"a": a, **b, "f": fc}
    if month_lag:
        pos = pos.shift(month_lag)
    sig = pos.reindex(df.index).ffill().fillna(0.0)
    return sig, coefs


def ols(y, X):
    X1 = np.column_stack([np.ones(len(y))] + [X[:, j] for j in range(X.shape[1])])
    b, *_ = np.linalg.lstsq(X1, y, rcond=None)
    return b


def fit_restricted(tr, vars_):
    y = tr.R_next.values
    sign = {"x52": 1, "xmax": -1}
    cur = list(vars_)
    while True:
        if not cur:
            return float(y.mean()), {}
        b = ols(y, tr[cur].values)
        bad = [v for j, v in enumerate(cur) if sign[v] * b[j + 1] < 0]
        if not bad:
            return float(b[0]), {v: float(b[j + 1]) for j, v in enumerate(cur)}
        if len(bad) == len(cur):
            return float(y.mean()), {}
        cur = [v for v in cur if v not in bad]


# ---------------- 门槛 ----------------
def evaluate(df, sig, name, lag=LAG, monthly=False, sig_late=None):
    w, net = run_weights(df, sig, lag)
    a, b = WIN
    wn, nn = window(w, a, b), window(net, a, b)
    hn = window(df.r, a, b)
    cash = window(df.cash, a, b)
    C = metrics(nn, wn)
    C["sharpe"] = sharpe(nn, cash)
    H = metrics(hn)
    H["sharpe"] = sharpe(hn, cash)
    wbar = float(wn.mean())
    kn = wbar * hn + (1 - wbar) * cash
    K = metrics(kn)
    K["sharpe"] = sharpe(kn, cash)
    g = {}
    g["D1"] = {"diff": C["mdd"] - H["mdd"], "pass": C["mdd"] - H["mdd"] >= 10}
    g["D2"] = {"diff": C["cagr"] - H["cagr"], "pass": C["cagr"] - H["cagr"] >= -1.0}
    g["D3"] = {"diff": C["cagr"] - K["cagr"], "pass": C["cagr"] > K["cagr"]}
    halves = []
    ok = True
    for (x, y) in HALVES:
        c_, h_ = metrics(window(net, x, y)), metrics(window(df.r, x, y))
        dd, dc = c_["mdd"] - h_["mdd"], c_["cagr"] - h_["cagr"]
        p_ = dd > 0 and dc >= -2.0
        ok &= p_
        halves.append({"window": [x, y], "C": c_, "H": h_, "mddDiff": dd, "cagrDiff": dc, "pass": p_})
    g["R1"] = {"halves": halves, "pass": ok}
    # R2
    if sig_late is None:
        w2, n2 = run_weights(df, sig, lag + 1)
    else:
        w2, n2 = run_weights(df, sig_late, lag)
    c2 = metrics(window(n2, a, b))
    g["R2"] = {"C": c2, "mddDiff": c2["mdd"] - H["mdd"], "cagrDiff": c2["cagr"] - H["cagr"],
               "pass": c2["mdd"] - H["mdd"] >= 10 and c2["cagr"] - H["cagr"] >= -1.0}
    # R3
    g["R3"] = placebo(df, sig, lag)
    # R4
    g["R4"] = drop_best_crisis(nn, hn)
    # R5
    _, n5 = run_weights(df, sig, lag, cost=2 * COST)
    c5 = metrics(window(n5, a, b))
    g["R5"] = {"C": c5, "mddDiff": c5["mdd"] - H["mdd"], "cagrDiff": c5["cagr"] - H["cagr"],
               "pass": c5["mdd"] - H["mdd"] >= 10 and c5["cagr"] - H["cagr"] >= -1.0}
    # R6 + 分段
    seg = {}
    for lab, x in [("2015", "2015-01-05"), ("2020", "2020-01-02"), ("2023", "2023-01-03")]:
        c_, h_ = metrics(window(net, x, b), window(w, x, b)), metrics(window(df.r, x, b))
        k_ = metrics(window(w, x, b).mean() * window(df.r, x, b) + (1 - window(w, x, b).mean()) * window(df.cash, x, b))
        seg[lab] = {"C": c_, "H": h_, "K": k_, "mddDiff": c_["mdd"] - h_["mdd"], "cagrDiff": c_["cagr"] - h_["cagr"]}
    g["R6"] = {"pass": seg["2015"]["mddDiff"] > 0 and seg["2015"]["cagrDiff"] >= -2.0, **seg["2015"]}
    _, n0 = run_weights(df, sig, lag, cash_on=False)
    zero_cash = metrics(window(n0, a, b))
    main_ok = g["D1"]["pass"] and g["D2"]["pass"] and g["D3"]["pass"]
    return {"name": name, "C": C, "H": H, "K": K, "wbar": wbar, "gates": g, "segments": seg,
            "zeroCash": zero_cash, "mainPass": main_ok}, w, net


def placebo(df, sig, lag):
    a, b = WIN
    w, net = run_weights(df, sig, lag)
    wn = window(w, a, b).values
    r = window(df.r, a, b).values
    c = window(df.cash, a, b).values
    actual = mdd_of(window(net, a, b).values)
    n = len(wn)
    rng = np.random.default_rng(SEED)
    ks = rng.integers(250, n - 250 + 1, size=NSHIFT)
    hits = 0
    for k in ks:
        ws = np.roll(wn, k)
        cost = COST * np.abs(np.diff(np.r_[ws[0], ws]))
        ns = ws * r + (1 - ws) * c - cost
        if mdd_of(ns) >= actual:
            hits += 1
    return {"actualMdd": actual, "p": (1 + hits) / (NSHIFT + 1), "n": NSHIFT}


def crises(hn):
    nav = (1 + hn).cumprod().values
    idx = hn.index
    segs, peak, pi, i = [], 1.0, None, 0
    # 从窗口起点之前的净值 1 开始
    run_peak, start = 1.0, 0
    in_dd, trough = False, 1.0
    for i, v in enumerate(nav):
        if v >= run_peak:
            if in_dd and trough / run_peak - 1 <= -0.20:
                segs.append((start, i))
            run_peak, start, in_dd, trough = v, i + 1, False, v
        else:
            in_dd = True
            trough = min(trough, v)
    if in_dd and trough / run_peak - 1 <= -0.20:
        segs.append((start, len(nav) - 1))
    return [(idx[s], idx[e]) for s, e in segs]


def drop_best_crisis(nn, hn):
    segs = crises(hn)
    rows = []
    for s, e in segs:
        rows.append({"start": str(s.date()), "end": str(e.date()), "Hdd": mdd_of(hn.loc[s:e]), "Cdd": mdd_of(nn.loc[s:e])})
    if not rows:
        return {"segments": [], "pass": None}
    best = max(rows, key=lambda r: r["Cdd"] - r["Hdd"])
    mask = ~((nn.index >= best["start"]) & (nn.index <= best["end"]))
    dc, dh = mdd_of(nn[mask].values), mdd_of(hn[mask].values)
    return {"segments": rows, "dropped": best, "Cmdd": dc, "Hmdd": dh, "mddDiff": dc - dh, "pass": dc - dh > 0}


def holm(ps, alpha=0.10):
    order = sorted(range(len(ps)), key=lambda i: ps[i])
    m = len(ps)
    res = [False] * m
    for rank, i in enumerate(order):
        if ps[i] <= alpha / (m - rank):
            res[i] = True
        else:
            break
    return res


# ---------------- 探索 ----------------
def cell(df, sig, name, a=WIN[0], b=WIN[1], note=""):
    w, net = run_weights(df, sig)
    hn, cash = window(df.r, a, b), window(df.cash, a, b)
    nn, wn = window(net, a, b), window(w, a, b)
    C = metrics(nn, wn)
    C["sharpe"] = sharpe(nn, cash)
    H = metrics(hn)
    H["sharpe"] = sharpe(hn, cash)
    wbar = float(wn.mean())
    K = metrics(wbar * hn + (1 - wbar) * cash)
    seg = {}
    for lab, x in [("2015", "2015-01-05"), ("2020", "2020-01-02"), ("2023", "2023-01-03")]:
        if x < b:
            c_, h_ = metrics(window(net, x, b)), metrics(window(df.r, x, b))
            seg[lab] = {"cagrDiff": c_["cagr"] - h_["cagr"], "mddDiff": c_["mdd"] - h_["mdd"], "C": c_, "H": h_}
    return {"name": name, "window": [a, b], "C": C, "H": H, "K": K, "note": note, "segments": seg,
            "mddDiff": C["mdd"] - H["mdd"], "cagrDiff": C["cagr"] - H["cagr"], "vsK": C["cagr"] - K["cagr"]}


def icu_line(close, n=20):
    vals = close.values
    out = np.full(len(vals), np.nan)
    x = np.arange(n)
    for i in range(n - 1, len(vals)):
        res = stats.siegelslopes(vals[i - n + 1:i + 1], x, method="hierarchical")
        out[i] = res.intercept + res.slope * (n - 1)
    return pd.Series(out, index=close.index)


def explore(df, c1sig, c1score):
    E = []
    beta, r2, z = rsrs_parts(df)
    # E1 价格优化右偏标准分
    ma20 = df.close.rolling(20).mean()
    ok = ma20.shift(1) > ma20.shift(3)
    E.append(cell(df, hysteresis(z * r2 * beta, buy_ok=ok), "E1 光大 2017 价格优化右偏标准分"))
    # E2 ICU / SMA
    icu = icu_line(df.close, 20)
    E.append(cell(df, (df.close > icu).astype(float).where(icu.notna(), 0.0), "E2a ICU 均线 20 日"))
    E.append(cell(df, (df.close > ma20).astype(float).where(ma20.notna(), 0.0), "E2b 简单 20 日均线"))
    # E3 成交额加权
    wt = df.amount.where(df.amount > 0).fillna(df.volume)
    b3, r3, z3 = rsrs_parts(df, weights=wt)
    E.append(cell(df, hysteresis(z3 * r3), "E3 成交额加权回归 RSRS"))
    # E4 OBV
    me = pd.DatetimeIndex(month_ends(df.index))
    mc = df.close.reindex(me)
    vol_m = df.volume.groupby([df.index.year, df.index.month]).sum().values
    obv = pd.Series((np.sign(mc.diff().fillna(0)).values * vol_m).cumsum(), index=me)
    sigs = []
    for s in (1, 2, 3):
        for l in (9, 12):
            sigs.append((obv.rolling(s).mean() >= obv.rolling(l).mean()).astype(float).where(obv.rolling(l).mean().notna()))
    pos4 = pd.concat(sigs, axis=1).mean(axis=1, skipna=False)
    E.append(cell(df, pos4.reindex(df.index).ffill().fillna(0.0), "E4 OBV 月频 6 信号平均（Neely 等 2014）"))
    # E5 跌停潮
    ld = json.load(open(ROOT / "docs/research/divergent-cn-timing-2026-11-30/ld-series.json"))["rows"]
    lds = pd.Series({pd.Timestamp(r[0]): (r[1] if r[1] is not None else np.nan) for r in ld}).reindex(df.index)
    alarm = (lds >= 0.05).astype(float).rolling(20, min_periods=1).max().fillna(0.0)
    ldmult = 1 - 0.5 * alarm
    end5 = "2023-10-31"
    E.append(cell(df, c1sig * ldmult, "E5 RSRS × 跌停潮半仓", b=end5))
    E.append(cell(df, ldmult, "E5 参照 跌停潮单项", b=end5))
    E.append(cell(df, c1sig, "E5 参照 RSRS 同窗", b=end5))
    # E6 钝化
    std18 = df.r.rolling(18).std(ddof=1)
    q = std18.rolling(600, min_periods=600).apply(lambda a: (a <= a[-1]).mean(), raw=True)
    E.append(cell(df, hysteresis(z * r2 ** (4 * q)), "E6 钝化 RSRS（光大 2019）"))
    # E7 高阶矩
    rp = df.close.pct_change()
    m5 = (rp ** 5).rolling(20).mean()
    ema = m5.ewm(alpha=0.1, adjust=False).mean()
    E.append(cell(df, (ema > ema.shift(1)).astype(float).where(m5.notna(), 0.0), "E7 高阶矩（本站参数）"))
    # E8 国债
    y = pd.Series({pd.Timestamp(d): v for d, v in json.load(open(INP / "em-cgb10y.json"))})
    y = y.reindex(y.index.union(df.index)).ffill().reindex(df.index)
    E.append(cell(df, (1 - 0.5 * (y > y.shift(60)).astype(float)).where(y.shift(60).notna(), 1.0), "E8 10 年国债 60 日上行则半仓"))
    # E9 ERP 否决卖出
    pe = pd.Series({pd.Timestamp(d): v for d, v in json.load(open(INP / "lg-pe-csi300.json"))})
    pe.index = pe.index.to_period("M")
    ym = y.groupby([y.index.year, y.index.month]).last()
    ym.index = pd.PeriodIndex([pd.Period(year=a_, month=b_, freq="M") for a_, b_ in ym.index])
    erp = (100 / pe - ym.reindex(pe.index)).dropna()
    zz = (erp - erp.rolling(60, min_periods=60).mean()) / erp.rolling(60, min_periods=60).std(ddof=1)
    cheap_m = (zz >= 1).astype(float).where(zz.notna(), 0.0)
    me_dates = pd.Series(me, index=pd.DatetimeIndex(me).to_period("M"))
    cheap = pd.Series(cheap_m.values, index=pd.DatetimeIndex(me_dates.reindex(cheap_m.index).values))
    cheap = cheap[cheap.index.notna()].reindex(df.index).ffill().fillna(0.0)
    E.append(cell(df, np.maximum(cheap, c1sig), "E9 ERP 便宜时满仓、否则 RSRS"))
    # E10 / E11
    dl = pd.read_csv(ROOT / "docs/research/dividend-spread-cycle-2026-11-29/daily-long.csv", parse_dates=["date"]).set_index("date")
    dl = dl.reindex(df.index).ffill()
    tp, hr = dl.timingPosition.fillna(0.0), dl.highRegime.fillna(0.0)
    end10 = "2026-11-27"
    E.append(cell(df, 0.5 + 0.5 * c1sig, "E10 半底仓 + 半仓 RSRS", b=end10))
    E.append(cell(df, 0.5 + 0.5 * tp, "E10 参照 半底仓 + 半仓朋友择时", b=end10))
    E.append(cell(df, np.where(hr > 0, c1sig, 1.0) * 1.0 + 0 * c1sig, "E11 股息差高位持 RSRS", b=end10))
    E.append(cell(df, pd.Series(np.where(hr > 0, tp, 1.0), index=df.index), "E11 参照 高位持朋友择时（L-064 写法）", b=end10))
    # E12
    s12a, _ = sig_c2(df, use=("x52",))
    s12b, _ = sig_c2(df, use=("xmax",))
    E.append(cell(df, s12a, "E12a 只用 52 周高点"))
    E.append(cell(df, s12b, "E12b 只用历史高点"))
    # E13
    E.append(cell(df, hysteresis(z), "E13 RSRS 基础标准分（不乘 R²）"))
    return E


def main():
    df, miss_h = load()
    c1, c1score = sig_c1(df)
    c2, coefs = sig_c2(df)
    c2late, _ = sig_c2(df, month_lag=1)
    R1, w1, n1 = evaluate(df, c1, "C1 RSRS（z × R²）")
    R2, w2, n2 = evaluate(df, c2, "C2 52 周高点锚定", sig_late=c2late)
    ps = [R1["gates"]["R3"]["p"], R2["gates"]["R3"]["p"]]
    hm = holm(ps)
    for R, h in zip((R1, R2), hm):
        R["gates"]["R3"]["holmPass"] = h
        R["gates"]["R3"]["pass"] = h
    for R in (R1, R2):
        g = R["gates"]
        rob = all(g[k]["pass"] for k in ("R1", "R2", "R3", "R4", "R5", "R6"))
        R["verdict"] = ("历史未证伪" if rob else "部分成立（历史）") if R["mainPass"] else "不通过"
        R["failed"] = [k for k in ("D1", "D2", "D3", "R1", "R2", "R3", "R4", "R5", "R6") if not g[k]["pass"]]
    # 报告项：发表后、光大跟踪窗口
    rep = {}
    for lab, (x, y) in {"c1PostPub": ("2017-05-02", WIN[1]), "everbrightTrack": ("2017-03-31", "2019-11-13")}.items():
        rep[lab] = {"C": metrics(window(n1, x, y), window(w1, x, y)), "H": metrics(window(df.r, x, y))}
    # 价格指数口径的光大跟踪窗口（研报用价格指数）
    rp = df.close.pct_change().fillna(0.0)
    wpx = c1.shift(LAG).fillna(0.0)
    npx = wpx * rp + (1 - wpx) * df.cash - COST * wpx.diff().abs().fillna(0.0)
    rep["everbrightTrackPriceIndex"] = {"C": metrics(window(npx, "2017-03-31", "2019-11-13")),
                                       "H": metrics(window(rp, "2017-03-31", "2019-11-13"))}
    # 年度
    yearly = []
    for yr in range(2008, 2027):
        a, b = f"{yr}-01-01", f"{yr}-12-31"
        yearly.append({"year": yr, "H": float((1 + window(df.r, a, b)).prod() - 1) * 100,
                       "C1": float((1 + window(n1, a, b)).prod() - 1) * 100,
                       "C2": float((1 + window(n2, a, b)).prod() - 1) * 100,
                       "w1": float(window(w1, a, b).mean()), "w2": float(window(w2, a, b).mean())})
    E = explore(df, c1, c1score)
    # 当前读数
    last = df.index[-1]
    nav_rows = []
    hnav = (1 + window(df.r, *WIN)).cumprod()
    c1nav = (1 + window(n1, *WIN)).cumprod()
    c2nav = (1 + window(n2, *WIN)).cumprod()
    for d in hnav.index[::5].append(hnav.index[-1:]):
        nav_rows.append([str(d.date()), round(float(hnav[d]), 4), round(float(c1nav[d]), 4), round(float(c2nav[d]), 4)])
    out = {
        "study": "L-135", "prereg": "a62eebbf9", "window": WIN,
        "inputs": {p.name: sha(p) for p in sorted(INP.glob("*.json"))},
        "dataNotes": {"H00300MissingFilled": miss_h, "firstDate": str(df.index[0].date()), "lastDate": str(last.date()),
                      "c1FirstValid": str(c1score.first_valid_index().date())},
        "C1": R1, "C2": R2, "holm": {"p": ps, "pass": hm, "m": 2},
        "reports": rep, "yearly": yearly, "explore": E,
        "latest": {"date": str(last.date()), "rsrs": float(c1score.iloc[-1]), "c1Signal": float(c1.iloc[-1]),
                   "c2Signal": float(c2.iloc[-1]), "c2LastFit": list(coefs.items())[-1]},
        "nav": nav_rows,
    }
    (HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=float) + "\n")
    for R in (R1, R2):
        print(R["name"], R["verdict"], "C", {k: round(v, 2) for k, v in R["C"].items()}, "H", {k: round(v, 2) for k, v in R["H"].items()},
              "K", round(R["K"]["cagr"], 2), "failed", R["failed"])
    print("holm", ps, hm)
    for e in E:
        print(f'{e["name"]:<34} cagr {e["C"]["cagr"]:6.2f} mdd {e["C"]["mdd"]:7.2f} sh {e["C"]["sharpe"]:.3f} | H {e["H"]["cagr"]:6.2f} {e["H"]["mdd"]:7.2f} | vsK {e["vsK"]:+.2f} w {e["C"]["avgW"]:.2f}')


if __name__ == "__main__":
    main()
