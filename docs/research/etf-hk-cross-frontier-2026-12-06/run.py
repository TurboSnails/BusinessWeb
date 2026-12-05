"""L-136 主实现：按 SPEC.md（预注册 0f4853377）计算 C1 中国版 GTAA（防守型）与探索格 X1–X9c。
用法：research-py/.venv/bin/python -I run.py → results.json"""
import gzip, hashlib, json, math, os
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
P = lambda s: pd.Period(s, "M")
KAPPA = 0.0015
FEE = {"A": 0.0020, "HK": 0.0060, "US": 0.0100, "AU": 0.0060, "BD": 0.0020, "CYB": 0.0050, "NDX": 0.0080}
MAIN = (P("2005-10"), P("2026-10"))
HALVES = [(P("2005-10"), P("2016-03")), (P("2016-04"), P("2026-10"))]


def load():
    blob = gzip.open(os.path.join(HERE, "inputs.json.gz")).read()
    man = json.load(open(os.path.join(HERE, "inputs-manifest.json")))
    assert hashlib.sha256(blob).hexdigest() == man["_file"]["inputs.json.gz_sha256_uncompressed"], "快照校验失败"
    return json.loads(blob)


D = load()


def daily(key, col=1):
    s = pd.Series({pd.Timestamp(r[0]): r[col] for r in D[key] if r[col] not in (None, "", "-")}).sort_index()
    return s.astype(float)


def me(s):
    return s.groupby(s.index.to_period("M")).last()


# ---------- 月度水平（人民币） ----------
fx_cny = me(daily("dexchus"))
fx_hkd = me(daily("dexhkus"))
hsi = me(daily("hsi"))
p0, p2 = daily("p2800_fqt0"), daily("p2800_fqt2")
dv = (p2 - p0).round(6).diff()
dv = dv[dv.abs() > 1e-6]
assert (dv > 0).all()
dvm = dv.groupby(dv.index.to_period("M")).sum()
p0m = me(p0)


def hk_tr_hkd():
    idx = hsi.index
    r = pd.Series(index=idx, dtype=float)
    for i, m in enumerate(idx):
        if i == 0:
            continue
        div = (0.032 / 12) if m < P("2000-01") else dvm.get(m, 0.0) / p0m[m - 1]
        r[m] = hsi[m] / hsi[idx[i - 1]] - 1 + div
    return (1 + r.fillna(0)).cumprod()


HK_HKD = hk_tr_hkd()
LV = pd.DataFrame({
    "A": me(daily("h00300")),
    "HK": HK_HKD * (fx_cny / fx_hkd),
    "US": me(daily("sp500tr")) * fx_cny,
    "AU": me(daily("au9999")),
    "BD": me(daily("bond000012")),
})
# 纳指人民币：价格 + QQQ 分红收益
ndx = me(daily("ndx"))
qc = me(daily("qqq_close"))
qd = pd.Series({pd.Timestamp(r[0]): float(r[1]) for r in D["qqq_div"]}).sort_index()
qdm = qd.groupby(qd.index.to_period("M")).sum()
ndx_r = (ndx / ndx.shift(1) - 1) + pd.Series({m: qdm.get(m, 0.0) / qc.get(m - 1, np.nan) for m in ndx.index})
NDX_CNY = (1 + ndx_r.fillna(0)).cumprod() * fx_cny
CYB = me(daily("cyb399606"))

cn = pd.Series({pd.Timestamp(r[0]).to_period("M"): float(r[1]) for r in D["cn3m"]}).sort_index()
cn = cn.reindex(pd.period_range(cn.index[0], P("2026-10"), freq="M")).ffill()
CASH = (cn.shift(1) / 1200)

# 港元现金（X7）
hib = {P(r[0]): r[1] for r in D["hibor_me"]}
tb = {pd.Timestamp(r[0]).to_period("M"): r[1] for r in D["tb3ms"]}


def hk_cash(m):
    prev = m - 1
    return (hib[prev] if prev >= P("1996-07") else tb[prev]) / 1200


# ---------- 工具 ----------
def rng(a, b):
    return pd.period_range(a, b, freq="M")


def sma_sig(level, n=10):
    return (level > level.rolling(n).mean()).astype(float).where(level.rolling(n).mean().notna())


def tsmom_sig(level, n=12):
    cc = (1 + CASH.fillna(0)).cumprod()
    ex = level / level.shift(n) - cc / cc.shift(n)
    return (ex > 0).astype(float).where(ex.notna())


def book(W, R, fees, cash, kappa=KAPPA):
    """W：DataFrame（行 = 收益月，列 = 资产）当月权重；R：同形资产收益（未扣费）；现金 = 1 − ΣW。"""
    W = W.values.astype(float); Rv = R.values.astype(float); c = cash.values.astype(float)
    f = np.array([fees[k] for k in R.columns]) / 12
    out = np.zeros(len(W)); wprev = None
    for t in range(len(W)):
        w = W[t]; wc = 1 - w.sum()
        cost = 0.0
        if wprev is not None:
            cost = kappa * np.abs(w - wprev).sum()
        gross_assets = w * (Rv[t] - f)
        rp = gross_assets.sum() + wc * c[t] - cost
        out[t] = rp
        # 漂移（按毛收益，费用视为从资产中扣除）
        grow = w * (1 + Rv[t] - f)
        wprev = grow / (1 + rp + cost) if (1 + rp + cost) != 0 else w
        # 注：漂移用不含本期成本的净值做分母，成本在调仓时一次扣
    return pd.Series(out, index=R.index)


def cagr(r):
    r = np.asarray(r); return float(np.prod(1 + r) ** (12 / len(r)) - 1)


def mdd(r):
    v = np.concatenate([[1.0], np.cumprod(1 + np.asarray(r))])
    return float(np.min(v / np.maximum.accumulate(v) - 1))


def sharpe(r, c):
    x = np.asarray(r) - np.asarray(c)
    return float(np.mean(x) / np.std(r, ddof=1) * math.sqrt(12))


def stats(r, c, W=None):
    o = {"cagr": cagr(r), "mdd": mdd(r), "sharpe": sharpe(r, c), "vol": float(np.std(r, ddof=1) * math.sqrt(12)), "n": len(r)}
    if W is not None:
        tot = W.sum(axis=1).values
        o["avg_exposure"] = float(tot.mean())
        ch = (np.abs(np.diff(W.values, axis=0)) > 1e-12).any(axis=1).sum()
        o["switches_per_year"] = float(ch / (len(W) / 12))
    return o


def segs(r, a, b):
    s = r.loc[a:b]
    return s


def segments(r, depth=-0.10):
    v = np.concatenate([[1.0], np.cumprod(1 + np.asarray(r))])
    out, peak, trough = [], 0, 0
    for i in range(1, len(v)):
        if v[i] >= v[peak]:
            if trough > peak and v[trough] / v[peak] - 1 <= depth:
                out.append((peak, trough))
            peak, trough = i, i
        elif v[i] < v[trough]:
            trough = i
    if trough > peak and v[trough] / v[peak] - 1 <= depth:
        out.append((peak, trough))
    return out


ASSETS = ["A", "HK", "US", "AU", "BD"]
RET = LV[ASSETS] / LV[ASSETS].shift(1) - 1
SIG = pd.DataFrame({k: sma_sig(LV[k]) for k in ASSETS})


def gtaa_weights(sig, months, lag=1, base=None, out_frac=0.0):
    base = base if base is not None else pd.DataFrame(0.2, index=months, columns=sig.columns)
    s = sig.shift(lag).reindex(months)
    assert s.notna().all().all(), "窗口内信号缺失"
    return base * (s + (1 - s) * out_frac)


def static_w(months, cols, w=0.2):
    return pd.DataFrame(w, index=months, columns=cols)


def run_pair(Wc, Wb, R, fees, cash, kappa=KAPPA):
    rc = book(Wc, R, fees, cash, kappa); rb = book(Wb, R, fees, cash, kappa)
    return rc, rb


def seg_table(series_map, cash, starts=("2015-01", "2020-01", "2023-01", "2007-04")):
    out = {}
    for st in starts:
        a = P(st)
        out[st] = {k: {"cagr": cagr(v.loc[a:]), "mdd": mdd(v.loc[a:]), "sharpe": sharpe(v.loc[a:], cash.loc[a:])}
                   for k, v in series_map.items() if a >= v.index[0]}
    return out


def main():
    res = {"spec": "0f4853377", "kappa": KAPPA, "fees": FEE}
    M = rng(*MAIN)
    R = RET.reindex(M); c = CASH.reindex(M)
    assert R.notna().all().all() and c.notna().all()
    Wc = gtaa_weights(SIG, M)
    Wb = static_w(M, ASSETS)
    rc, rb = run_pair(Wc, Wb, R, FEE, c)
    abar = float(Wc.sum(axis=1).mean())
    rk = book(static_w(M, ASSETS, 0.2 * abar), R, FEE, c)
    rh = R["A"] - FEE["A"] / 12
    S = {"C1": stats(rc, c, Wc), "B": stats(rb, c, Wb), "K": stats(rk, c), "H": stats(rh, c)}
    S["K"]["exposure"] = abar
    res["main"] = S
    res["window"] = [str(M[0]), str(M[-1])]
    dd = S["C1"]["mdd"] - S["B"]["mdd"]; dc = S["C1"]["cagr"] - S["B"]["cagr"]
    g = {}
    g["D1"] = {"diff_pp": dd * 100, "pass": dd >= 0.10}
    g["D2"] = {"diff_pp": dc * 100, "pass": dc >= -0.01}
    g["D3"] = {"c1": S["C1"]["cagr"], "k": S["K"]["cagr"], "pass": S["C1"]["cagr"] > S["K"]["cagr"]}
    # R1
    halves = []
    for a, b in HALVES:
        x, y, cc = rc.loc[a:b], rb.loc[a:b], c.loc[a:b]
        halves.append({"win": [str(a), str(b)], "mdd_diff_pp": (mdd(x) - mdd(y)) * 100, "cagr_diff_pp": (cagr(x) - cagr(y)) * 100,
                       "c1": stats(x, cc), "b": stats(y, cc)})
    g["R1"] = {"halves": halves, "pass": all(h["mdd_diff_pp"] > 0 and h["cagr_diff_pp"] >= -2.0 for h in halves)}
    # R2
    M2 = rng(P("2005-11"), MAIN[1])
    W2 = gtaa_weights(SIG, M2, lag=2)
    r2c, r2b = run_pair(W2, static_w(M2, ASSETS), RET.reindex(M2), FEE, CASH.reindex(M2))
    d1, d2 = mdd(r2c) - mdd(r2b), cagr(r2c) - cagr(r2b)
    g["R2"] = {"mdd_diff_pp": d1 * 100, "cagr_diff_pp": d2 * 100, "pass": d1 >= 0.10 and d2 >= -0.01}
    # R3
    S_used = SIG.shift(1).reindex(M).values
    N = len(M); shifts = list(range(12, N - 11))
    mdds = []
    for k in shifts:
        Sk = np.roll(S_used, k, axis=0)
        rk_ = book(pd.DataFrame(0.2 * Sk, index=M, columns=ASSETS), R, FEE, c)
        mdds.append(mdd(rk_))
    mdds = np.array(mdds)
    p = (1 + int(np.sum(mdds >= S["C1"]["mdd"] - 1e-15))) / (1 + len(shifts))
    g["R3"] = {"p": p, "n_shifts": len(shifts), "shift_mdd_median": float(np.median(mdds)), "pass": p <= 0.10}
    # R4
    sg = segments(rb.values, -0.10)
    contrib = []
    for (pk, tr) in sg:
        lc = float(np.sum(np.log1p(rc.values[pk:tr]))); lb = float(np.sum(np.log1p(rb.values[pk:tr])))
        contrib.append({"peak": str(M[pk - 1]) if pk > 0 else "start", "trough": str(M[tr - 1]), "b_loss": math.expm1(lb), "c1_loss": math.expm1(lc), "contrib": lc - lb})
    best = max(range(len(contrib)), key=lambda i: contrib[i]["contrib"])
    pk, tr = sg[best]
    keep = np.ones(N, bool); keep[pk:tr] = False
    d4 = mdd(rc.values[keep]) - mdd(rb.values[keep])
    g["R4"] = {"segments": contrib, "removed": contrib[best], "mdd_diff_pp": d4 * 100, "pass": d4 > 0}
    # R5
    r5c, r5b = run_pair(Wc, Wb, R, FEE, c, kappa=2 * KAPPA)
    d1, d2 = mdd(r5c) - mdd(r5b), cagr(r5c) - cagr(r5b)
    g["R5"] = {"mdd_diff_pp": d1 * 100, "cagr_diff_pp": d2 * 100, "pass": d1 >= 0.10 and d2 >= -0.01}
    # R6
    a = P("2015-01")
    d1, d2 = mdd(rc.loc[a:]) - mdd(rb.loc[a:]), cagr(rc.loc[a:]) - cagr(rb.loc[a:])
    g["R6"] = {"mdd_diff_pp": d1 * 100, "cagr_diff_pp": d2 * 100, "pass": d1 > 0 and d2 >= -2.0 / 100}
    res["gates"] = g
    res["segments_recent"] = seg_table({"C1": rc, "B": rb, "K": rk, "H": rh}, c)
    main_pass = g["D1"]["pass"] and g["D2"]["pass"] and g["D3"]["pass"]
    rob = all(g[k]["pass"] for k in ["R1", "R2", "R3", "R4", "R5", "R6"])
    res["grade_by_gates"] = "历史未证伪" if (main_pass and rob) else ("部分成立（历史）" if main_pass else "不通过")
    res["final_label"] = res["grade_by_gates"] + "；超预算 · 只按探索（规则 7，待 manager 决定）"
    # 各资产信号在场比例与逐年
    res["asset_in_market"] = {k: float(SIG[k].shift(1).reindex(M).mean()) for k in ASSETS}
    yrs = {}
    for y in range(2006, 2027):
        sl = slice(P(f"{y}-01"), P(f"{y}-12"))
        yrs[str(y)] = {"C1": float(np.prod(1 + rc.loc[sl]) - 1), "B": float(np.prod(1 + rb.loc[sl]) - 1), "H": float(np.prod(1 + rh.loc[sl]) - 1)}
    res["yearly"] = yrs
    # 净值曲线（年末）
    res["curve"] = {"months": [str(m) for m in M], "C1": list(np.cumprod(1 + rc.values)), "B": list(np.cumprod(1 + rb.values)), "H": list(np.cumprod(1 + rh.values))}
    res["exploration"] = explore()
    json.dump(res, open(os.path.join(HERE, "results.json"), "w"), ensure_ascii=False, indent=1, default=float)
    return res


# ---------- 探索 ----------
def summarize(name, series_map, cash, note, W=None):
    o = {"name": name, "note": note, "window": [str(next(iter(series_map.values())).index[0]), str(next(iter(series_map.values())).index[-1])]}
    o["stats"] = {k: stats(v, cash.reindex(v.index), W.get(k) if W else None) for k, v in series_map.items()}
    o["recent"] = seg_table(series_map, cash, ("2015-01", "2020-01", "2023-01"))
    return o


def explore():
    X = {}
    # X1 风险平价
    M1 = rng(P("2006-01"), MAIN[1])
    vol = RET[ASSETS].rolling(12).std()
    inv = (1 / vol); rp = inv.div(inv.sum(axis=1), axis=0)
    base = rp.shift(1).reindex(M1)
    assert base.notna().all().all()
    W1t = gtaa_weights(SIG, M1, base=base); W1s = base
    R1, c1 = RET.reindex(M1), CASH.reindex(M1)
    X["X1"] = summarize("风险平价（静态 vs 过滤）", {"X1t": book(W1t, R1, FEE, c1), "X1s": book(W1s, R1, FEE, c1),
                                               "B": book(static_w(M1, ASSETS), R1, FEE, c1)}, CASH, "Clare 等 2016 的对照方法", {"X1t": W1t, "X1s": W1s})
    # X2 12 个月动量过滤
    SIG2 = pd.DataFrame({k: tsmom_sig(LV[k]) for k in ASSETS})
    W2 = gtaa_weights(SIG2, M1)
    X["X2"] = summarize("12 个月动量过滤", {"X2": book(W2, R1, FEE, c1), "C1": book(gtaa_weights(SIG, M1), R1, FEE, c1), "B": book(static_w(M1, ASSETS), R1, FEE, c1)}, CASH, "MOP 2012", {"X2": W2})
    # X3 场外放国债
    M = rng(*MAIN); R, c = RET.reindex(M), CASH.reindex(M)
    s = SIG.shift(1).reindex(M)
    W3 = 0.2 * s.copy()
    out_risky = (1 - s[["A", "HK", "US", "AU"]]).sum(axis=1) * 0.2
    W3["BD"] = W3["BD"] + out_risky
    X["X3"] = summarize("离场放国债", {"X3": book(W3, R, FEE, c), "C1": book(0.2 * s, R, FEE, c), "B": book(static_w(M, ASSETS), R, FEE, c)}, CASH, "Faber / Antonacci 场外资产", {"X3": W3})
    # X4 半仓离场
    W4 = gtaa_weights(SIG, M, out_frac=0.5)
    X["X4"] = summarize("离场只减一半", {"X4": book(W4, R, FEE, c), "B": book(static_w(M, ASSETS), R, FEE, c)}, CASH, "", {"X4": W4})
    # X5 创业板换装
    M5 = rng(P("2011-04"), MAIN[1])
    LV5 = LV[ASSETS].copy(); LV5["A"] = CYB
    R5 = (LV5 / LV5.shift(1) - 1).reindex(M5); R5 = R5.rename(columns={"A": "CYB"})
    SIG5 = pd.DataFrame({k: sma_sig(LV5[k]) for k in ASSETS}).rename(columns={"A": "CYB"})
    W5 = gtaa_weights(SIG5, M5); c5 = CASH.reindex(M5)
    Rm5 = RET.reindex(M5)
    X["X5"] = summarize("A 股一格换创业板", {"X5": book(W5, R5, FEE, c5), "X5s": book(static_w(M5, R5.columns), R5, FEE, c5),
                                          "C1": book(gtaa_weights(SIG, M5), Rm5, FEE, c5), "B": book(static_w(M5, ASSETS), Rm5, FEE, c5)}, CASH, "", {"X5": W5})
    # X6 L-092 原池各自过滤
    LV6 = pd.DataFrame({"A": LV["A"], "CYB": CYB, "NDX": NDX_CNY, "AU": LV["AU"], "BD": LV["BD"]})
    R6 = (LV6 / LV6.shift(1) - 1).reindex(M5)
    SIG6 = pd.DataFrame({k: sma_sig(LV6[k]) for k in ["A", "CYB", "NDX", "AU"]})
    s6 = SIG6.shift(1).reindex(M5)
    W6 = 0.25 * s6.copy(); W6["BD"] = 0.25 * (1 - s6).sum(axis=1)
    W6s = pd.DataFrame(0.25, index=M5, columns=["A", "CYB", "NDX", "AU"]); W6s["BD"] = 0.0
    X["X6"] = summarize("L-092 原池各自过滤（国债兜底）", {"X6": book(W6, R6, FEE, c5), "EW4": book(W6s, R6, FEE, c5), "H": R6["A"] - FEE["A"] / 12}, CASH, "", {"X6": W6[["A", "CYB", "NDX", "AU"]]})
    # X7 美股领先港股（港元）
    M7 = rng(P("1988-11"), MAIN[1])
    usd = me(daily("sp500tr"))
    sig7 = sma_sig(usd).shift(1).reindex(M7)
    assert sig7.notna().all()
    Rhk = (HK_HKD / HK_HKD.shift(1) - 1).reindex(M7)
    ch = pd.Series([hk_cash(m) for m in M7], index=M7)
    out = {}
    for nm, of in [("X7", 0.0), ("X7b", 0.5)]:
        W7 = pd.DataFrame({"HK": sig7 + (1 - sig7) * of})
        out[nm] = (book(W7, Rhk.to_frame("HK"), {"HK": 0.0}, ch), W7)
    Hh = Rhk.copy()
    ab = float(out["X7"][1]["HK"].mean()); abb = float(out["X7b"][1]["HK"].mean())
    K7 = book(pd.DataFrame({"HK": ab}, index=M7), Rhk.to_frame("HK"), {"HK": 0.0}, ch)
    K7b = book(pd.DataFrame({"HK": abb}, index=M7), Rhk.to_frame("HK"), {"HK": 0.0}, ch)
    X["X7"] = summarize("美股趋势领先港股（港元）", {"X7": out["X7"][0], "X7b": out["X7b"][0], "H": Hh, "K7": K7, "K7b": K7b}, ch,
                        "RSZ 2013；港股不另扣费（同 L-083）", {"X7": out["X7"][1], "X7b": out["X7b"][1]})
    # X8 A / 美各半，各腿过滤
    M8 = rng(*MAIN); R8 = RET[["A", "US"]].reindex(M8); c8 = CASH.reindex(M8)
    W8 = 0.5 * SIG[["A", "US"]].shift(1).reindex(M8)
    W8s = pd.DataFrame(0.5, index=M8, columns=["A", "US"])
    X["X8"] = summarize("A 股 / 美股各半，每腿各自过滤", {"X8": book(W8, R8, FEE, c8), "B50": book(W8s, R8, FEE, c8)}, CASH, "", {"X8": W8})
    M8b = rng(P("2007-04"), MAIN[1])
    X["X8_l102win"] = summarize("同上，L-102 窗口", {"X8": book(W8.reindex(M8b), R8.reindex(M8b), FEE, CASH.reindex(M8b)),
                                                 "B50": book(W8s.reindex(M8b), R8.reindex(M8b), FEE, CASH.reindex(M8b))}, CASH, "")
    volAU = RET[["A", "US"]].rolling(12).std(); inv = 1 / volAU; w = inv.div(inv.sum(axis=1), axis=0).shift(1).reindex(M1)
    X["X8b"] = summarize("A 股 / 美股波动倒数（静态风险平价）", {"X8b": book(w, RET[["A", "US"]].reindex(M1), FEE, c1),
                                                       "B50": book(pd.DataFrame(0.5, index=M1, columns=["A", "US"]), RET[["A", "US"]].reindex(M1), FEE, c1)}, CASH, "")
    X.update(friend_rule())
    return X


# ---------- 朋友规则（X9） ----------
def macd_cross(close):
    gold, dead = [], []; f = s = close[0]; dea = 0.0; prev = None
    for i, x in enumerate(close):
        if i:
            f += 2 / 13 * (x - f); s += 2 / 27 * (x - s)
        dif = f - s; dea += 0.2 * (dif - dea)
        gold.append(prev is not None and prev[0] <= prev[1] and dif > dea)
        dead.append(prev is not None and prev[0] >= prev[1] and dif < dea)
        prev = (dif, dea)
    return gold, dead


def timing_gold(dates, close, bull, idle=None, warmup=120, cost=0.001):
    """收盘成交版 timingGold；idle：空仓时持有的资产水平（与 close 同日期），None 为 0 收益现金。返回每日净值与持仓。"""
    gold, dead = macd_cross(close)
    cash, units, iu, pend, buy_i, last_bull = 1.0, 0.0, 0.0, None, -1, None
    if idle is not None:
        iu = cash / idle[0]; cash = 0.0
    eq, pos = [], []
    for i in range(len(close)):
        t = bull.get(dates[i])
        if t is not None:
            last_bull = t
        is_bull = last_bull is not False
        px = close[i]
        if pend == "buy":
            if idle is not None:
                cash = iu * idle[i] * (1 - cost); iu = 0.0
            units = cash * (1 - cost) / px; cash = 0.0; buy_i = i
        elif pend == "sell":
            cash = units * px * (1 - cost); units = 0.0
            if idle is not None:
                iu = cash * (1 - cost) / idle[i]; cash = 0.0
        pend = None
        if i >= warmup:
            if not units and gold[i] and is_bull:
                pend = "buy"
            elif units and dead[i]:
                if buy_i == i:
                    pend = "sell"
                else:
                    cash = units * px * (1 - cost); units = 0.0
                    if idle is not None:
                        iu = cash * (1 - cost) / idle[i]; cash = 0.0
        val = units * px if units else (iu * idle[i] if idle is not None else cash)
        eq.append(val); pos.append(1 if units else 0)
    return np.array(eq), np.array(pos)


def ratio_timing(a, b):
    out, q = {}, []
    for d in b.index:
        if d not in a.index:
            continue
        q.append(a[d] / b[d])
        if len(q) > 20:
            q.pop(0)
        if len(q) == 20:
            out[d] = bool(q[-1] > sum(q) / 20)  # 必须是 Python bool：下面用 `is not False` 判断（numpy.bool_ 会误判为牛）
    return out


def psr(sr_hat, sr_star, n, skew, kurt):
    from math import erf, sqrt
    z = (sr_hat - sr_star) * sqrt(n - 1) / sqrt(1 - skew * sr_hat + (kurt - 1) / 4 * sr_hat ** 2)
    return 0.5 * (1 + erf(z / sqrt(2)))


def port_check():
    """移植核对：在 L-056 冻结输入上重算 H00300 的 W 段年化与平均持仓，应与 L-056 的 0.27248 / 0.378 一致（JS 原版 0.2724799 / 0.37743）。"""
    j = json.load(open(os.path.join(os.path.dirname(HERE), "etf-timing-confirm-2005-2026-11-28", "inputs-clean.json")))["series"]
    S = {k: pd.Series({pd.Timestamp(r[0]): float(r[1]) for r in j[k]}) for k in ("H00300", "000300", "000922")}
    eq, pos = timing_gold(list(S["H00300"].index), S["H00300"].values, ratio_timing(S["000300"], S["000922"]))
    E = pd.Series(eq, S["H00300"].index); a, z = pd.Timestamp("2005-07-06"), pd.Timestamp("2010-12-31")
    w = E[a:z]
    cg = float((w.iloc[-1] / w.iloc[0]) ** (365.25 / (z - a).days) - 1)
    ap = float(pd.Series(pos, E.index)[a:z].mean())
    assert abs(cg - 0.2724798767540455) < 1e-9 and abs(ap - 0.3774289985052317) < 1e-9, (cg, ap)
    return {"cagr_W": cg, "avgpos_W": ap, "js_cagr_W": 0.2724798767540455, "js_avgpos_W": 0.3774289985052317}


def friend_rule():
    h = daily("h00300"); i3 = daily("i000300"); i9 = daily("i000922"); bd = daily("bond000012")
    dates = h.index
    bull = ratio_timing(i3, i9)
    eq, pos = timing_gold(list(dates), h.values, bull)
    bdx = bd.reindex(dates).ffill()
    eqb, posb = timing_gold(list(dates), h.values, bull, idle=bdx.values)
    E = pd.Series(eq, index=dates); Eb = pd.Series(eqb, index=dates); Pz = pd.Series(pos, index=dates)
    Mx = rng(P("2006-01"), MAIN[1])
    rm = me(E).pct_change().reindex(Mx); rmb = me(Eb).pct_change().reindex(Mx); hm = me(h).pct_change().reindex(Mx)
    # 平均仓位（窗口内交易日）
    win = (dates >= pd.Timestamp("2006-01-01")) & (dates <= pd.Timestamp("2026-10-31"))
    ab = float(Pz[win].mean())
    rk = ab * hm + (1 - ab) * 0.0  # 月度调回的同平均仓位恒定持有（空仓 0 收益，与规则同口径）
    c = pd.Series(0.0, index=Mx)  # 夏普按 0 无风险（与规则空仓 0 收益同口径）
    sr_rule = sharpe(rm, c) / math.sqrt(12); sr_k = sharpe(rk, c) / math.sqrt(12)  # 月度夏普
    x = rm.values; n = len(x)
    sk = float(pd.Series(x).skew()); ku = float(pd.Series(x).kurt() + 3)
    se = math.sqrt((1 - sk * sr_rule + (ku - 1) / 4 * sr_rule ** 2) / (n - 1))
    from statistics import NormalDist
    nd = NormalDist(); gamma = 0.5772156649
    dsr = {}
    for N in (10, 30):
        emax = se * ((1 - gamma) * nd.inv_cdf(1 - 1 / N) + gamma * nd.inv_cdf(1 - 1 / (N * math.e)))
        dsr[str(N)] = psr(sr_rule, sr_k + emax, n, sk, ku)
    out = {}
    zero = pd.Series(0.0, index=rng(P("1988-01"), MAIN[1]))
    out["X9a"] = summarize("朋友规则 × 沪深 300 全收益 对 同平均仓位恒定持有", {"rule": rm, "K": rk, "H": hm}, zero, "空仓 0 收益；夏普按 0 无风险")
    out["X9a"]["port_check_L056"] = port_check()
    out["X9a"]["avg_position"] = ab
    out["X9a"]["psr_vs_K"] = psr(sr_rule, sr_k, n, sk, ku)
    out["X9a"]["dsr_vs_K"] = dsr
    out["X9a"]["sr_monthly"] = {"rule": sr_rule, "K": sr_k, "se": se, "skew": sk, "kurt": ku}
    out["X9b"] = summarize("同一规则，空仓持上证国债", {"rule_bond": rmb, "rule": rm, "H": hm}, zero, "")
    out["X9c"] = {"name": "朋友规则分段（对同平均仓位恒定持有）", "recent": out["X9a"]["recent"]}
    return out


if __name__ == "__main__":
    r = main()
    S = r["main"]
    for k, v in S.items():
        print(k, {a: round(b, 4) for a, b in v.items()})
    for k, v in r["gates"].items():
        print(k, v.get("pass"), {a: (round(b, 3) if isinstance(b, float) else b) for a, b in v.items() if a not in ("halves", "segments", "removed")})
    print(r["grade_by_gates"])
