"""L-134 主实现：按 SPEC.md（预注册 e9454d6d6）计算 C1 残差板块动量、C2 波动管理板块动量与探索网格 X1–X12。

用法：/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I run.py
Ken French 月度 / 日度与 F-F 因子截到 2023-10（us_kf 锁箱 2023-11-01 起），读入时断言。
"""

from __future__ import annotations

import gzip
import hashlib
import importlib.util
import json
import math
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
MAIN_REPO = Path("/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb")
KF_CSV = REPO / "docs/research/sector-rotation-2026-11-26/inputs/processed/kf12_vw.csv"
ETF_CSV = REPO / "docs/research/sector-rotation-2026-11-26/inputs/processed/etf_month_end_adjclose.csv"
ETF_RAW = REPO / "docs/research/sector-rotation-2026-11-26/inputs/raw"
FF = REPO / "docs/research/trend-1871-2026-11-26/inputs/ff-factors.json"
DAILY = REPO / "docs/research/daily-recheck-2026-11-28/inputs/raw"
GEN = REPO / "docs/research/rotation-generalize-2026-11-30/inputs.json.gz"
CTRY_DIR = REPO / "docs/research/defensive-trend-2026-11-26/inputs/processed"
BOND = MAIN_REPO / "research-py/data/processed/bond5_daily.csv"
GOLD = MAIN_REPO / "research-py/data/processed/gold_daily.csv"
L106 = REPO / "docs/research/cross-market-combo-2026-11-30/run.py"

SECTORS = ["BusEq", "Chems", "Durbl", "Enrgy", "Hlth", "Manuf", "Money", "NoDur", "Shops", "Telcm", "Utils"]
ETFS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"]
COUNTRIES = ["Australia", "Belgium", "Canada", "France", "Germany", "Italy", "Japan",
             "Netherlands", "Norway", "Spain", "Sweden", "Switzerland", "UK"]
LOCK = "2023-11"
MAIN = ("1929-07", "2023-10")
HALF2 = "1976-09"
ETFW = ("2002-01", "2026-10")
TOP = 3
TARGET = 0.15
C_MAIN, F_SEC, F_MKT = 0.001, 0.001, 0.0003
C_ETF = 0.0005
MIN_SHIFT = 24


def sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


# ---------------------------------------------------------------- 数据
def read_kf_daily(name: str) -> pd.DataFrame:
    with zipfile.ZipFile(DAILY / name) as z:
        text = z.read(z.namelist()[0]).decode("latin-1")
    lines = text.splitlines()
    i = next(k for k, l in enumerate(lines) if l.strip().startswith(","))
    header = [c.strip() for c in lines[i].split(",")][1:]
    rows = []
    for l in lines[i + 1:]:
        parts = [p.strip() for p in l.split(",")]
        if len(parts) < 2 or not parts[0].isdigit() or len(parts[0]) != 8:
            break
        rows.append([parts[0]] + [float(x) for x in parts[1:]])
    df = pd.DataFrame(rows, columns=["date"] + header)
    df["date"] = pd.to_datetime(df["date"], format="%Y%m%d")
    return df.set_index("date") / 100


def yahoo_daily(tk: str) -> pd.Series:
    d = json.loads((ETF_RAW / f"{tk}_yahoo_chart.json").read_text())["chart"]["result"][0]
    ts = [datetime.fromtimestamp(t, timezone.utc).date() for t in d["timestamp"]]
    s = pd.Series(d["indicators"]["adjclose"][0]["adjclose"], index=pd.to_datetime(ts), dtype=float)
    return s[~s.index.duplicated(keep="last")].dropna()


def load() -> dict:
    inputs = {}
    kf = pd.read_csv(KF_CSV, dtype={"month": str}).set_index("month")
    kf = kf.loc[kf.index < LOCK, SECTORS] / 100
    assert kf.index[-1] == "2023-10"
    ff = json.loads(FF.read_text())
    rows = [r for r in ff["rows"] if r[0] < LOCK]
    assert rows[-1][0] == "2023-10"
    mkt = pd.Series({m: (a + b) / 100 for m, a, b in rows})
    rf = pd.Series({m: b / 100 for m, a, b in rows})
    d12 = read_kf_daily("12_Industry_Portfolios_daily_CSV.zip")
    d12 = d12.loc[d12.index < "2023-11-01", SECTORS]
    assert d12.index[-1].strftime("%Y-%m") == "2023-10"
    px = pd.read_csv(ETF_CSV, dtype={"month": str}).set_index("month")
    etf_m = (px[ETFS] / px[ETFS].shift(1) - 1).loc["1999-01":"2026-10"]
    etf_d = pd.DataFrame({tk: yahoo_daily(tk) for tk in ETFS})
    etf_d = etf_d.pct_change(fill_method=None).loc[:"2026-10-31"]
    gen = json.load(gzip.open(GEN))
    dtb3 = pd.Series({r[0]: r[1] for r in gen["fred_dtb3"] if r[1] is not None}, dtype=float)
    dtb3.index = pd.to_datetime(dtb3.index)
    last = dtb3.groupby(dtb3.index.strftime("%Y-%m")).last()
    cash_etf = (last.shift(1) / 100 / 12)
    ydaily = {}
    for tk in ["SPY", "QQQ", "IWM", "EFA", "GLD", "IEF", "TLT", "SHY"]:
        rr = gen[f"yahoo_{tk}"]
        s = pd.Series({r[0]: r[2] for r in rr}, dtype=float)
        s.index = pd.to_datetime(s.index)
        ydaily[tk] = s.groupby(s.index.strftime("%Y-%m")).last()
    ymon = pd.DataFrame(ydaily)
    ymon = (ymon / ymon.shift(1) - 1)
    eq = {}
    for c in COUNTRIES:
        p = CTRY_DIR / f"{c}.csv"
        inputs[str(p.relative_to(REPO))] = sha(p)
        df = pd.read_csv(p, dtype={"month": str}).set_index("month")
        eq[c] = pd.to_numeric(df["equity_usd"], errors="coerce")
    b = pd.read_csv(BOND, dtype={"date": str})
    b = b[b["ret"].notna()]
    bond = (1 + b["ret"]).groupby(b["date"].str[:7]).prod() - 1
    g = pd.read_csv(GOLD, dtype={"date": str})
    gm = g.groupby(g["date"].str[:7])["price"].last()
    gold = gm / gm.shift(1) - 1
    for p in [KF_CSV, ETF_CSV, FF, GEN, BOND, GOLD] + sorted(DAILY.glob("12_*.zip")) + [ETF_RAW / f"{t}_yahoo_chart.json" for t in ETFS]:
        inputs[str(p.relative_to(REPO)) if p.is_relative_to(REPO) else "主仓库/" + str(p.relative_to(MAIN_REPO))] = sha(p)
    return {"kf": kf, "mkt": mkt, "rf": rf, "d12": d12, "etf_m": etf_m, "etf_d": etf_d,
            "spy": px["SPY"].pipe(lambda s: s / s.shift(1) - 1).loc["1999-01":"2026-10"],
            "cash_etf": cash_etf, "ymon": ymon, "eq": pd.DataFrame(eq), "bond": bond, "gold": gold, "inputs": inputs}


# ---------------------------------------------------------------- 引擎
def evaluate(W: pd.DataFrame, R: pd.DataFrame, c: float, fee: float) -> pd.Series:
    """W：持有月 × 资产（含 CASH）目标权重；R 同形月收益。首月不计交易成本。"""
    risky = [k for k in W.columns if k != "CASH"]
    w = W[risky].to_numpy(float)
    r = R[risky].to_numpy(float)
    wc = W["CASH"].to_numpy(float) if "CASH" in W else np.zeros(len(W))
    rc = R["CASH"].to_numpy(float) if "CASH" in W else np.zeros(len(W))
    out = np.empty(len(W))
    drift = None
    for t in range(len(W)):
        rr = np.nan_to_num(r[t]) * (w[t] != 0)
        g = float((w[t] * rr).sum() + wc[t] * rc[t])
        tc = 0.0 if drift is None else c * float(np.abs(w[t] - drift).sum())
        out[t] = g - tc - fee / 12 * float(w[t].sum())
        drift = w[t] * (1 + rr) / (1 + g)
    return pd.Series(out, index=W.index)


def stats(r: pd.Series, cash: pd.Series) -> dict:
    r = r.dropna()
    nav = np.concatenate([[1.0], np.cumprod(1 + r.to_numpy())])
    n = len(r)
    dd = nav / np.maximum.accumulate(nav) - 1
    ex = r - cash.reindex(r.index)
    return {"n": n, "start": r.index[0], "end": r.index[-1], "cagr": float(nav[-1] ** (12 / n) - 1),
            "maxDd": float(dd.min()), "vol": float(r.std(ddof=1) * math.sqrt(12)),
            "sharpe": float(ex.mean() / r.std(ddof=1) * math.sqrt(12))}


def mdd(r) -> float:
    nav = np.concatenate([[1.0], np.cumprod(1 + np.asarray(r, float))])
    return float((nav / np.maximum.accumulate(nav) - 1).min())


def cagr(r) -> float:
    r = np.asarray(r, float)
    return float(np.prod(1 + r) ** (12 / len(r)) - 1)


def top_k(score: pd.DataFrame, k: int = TOP) -> pd.DataFrame:
    """按信号月：得分最高 k 个（并列按名称）→ 0/1。缺值行全 NaN。"""
    out = pd.DataFrame(np.nan, index=score.index, columns=score.columns)
    cols = list(score.columns)
    for m, row in score.iterrows():
        if row.isna().any():
            continue
        order = sorted(cols, key=lambda a: (-row[a], a))[:k]
        out.loc[m] = 0.0
        out.loc[m, order] = 1.0
    return out


def mom(r: pd.DataFrame, a: int, b: int) -> pd.DataFrame:
    """Π_{s=t−a}^{t−b}(1 + r_s) − 1。"""
    lr = np.log1p(r)
    return np.expm1(lr.shift(b).rolling(a - b + 1, min_periods=a - b + 1).sum())


def residual_score(r: pd.DataFrame, mkt_ex: pd.Series, rf: pd.Series, win: int = 36) -> pd.DataFrame:
    out = pd.DataFrame(np.nan, index=r.index, columns=r.columns)
    Y = r.sub(rf.reindex(r.index), axis=0)
    x = mkt_ex.reindex(r.index).to_numpy()
    Yv = Y.to_numpy()
    for t in range(win - 1, len(r)):
        sl = slice(t - win + 1, t + 1)
        y = Yv[sl]
        if np.isnan(y).any() or np.isnan(x[sl]).any():
            continue
        X = np.column_stack([np.ones(win), x[sl]])
        beta, *_ = np.linalg.lstsq(X, y, rcond=None)
        e = (y - X @ beta)[win - 12:win - 1]  # t−11 … t−1
        out.iloc[t] = e.sum(axis=0) / e.std(axis=0, ddof=1)
    return out


def hold(sel: pd.DataFrame, lag: int, months: list, k: int = TOP) -> pd.DataFrame:
    W = (sel.shift(lag) / k).reindex(months)
    assert W.notna().all().all(), "持有窗口内缺信号"
    W["CASH"] = 0.0
    return W


def sigma_hat(sel: pd.DataFrame, daily: pd.DataFrame, k: int = TOP, n: int = 126) -> pd.Series:
    """t 月末：最近 n 个交易日 S1 实际持仓（t 月持仓 = t−1 月信号）的日等权收益标准差 × √252。"""
    H = sel.shift(1) / k
    mon = daily.index.strftime("%Y-%m")
    port = pd.Series(np.nan, index=daily.index)
    for m in H.dropna().index:
        mask = mon == m
        if not mask.any():
            continue
        w = H.loc[m].to_numpy(float)
        port[mask] = daily.loc[mask].to_numpy() @ w
    port = port.dropna()
    sd = port.rolling(n, min_periods=n).std(ddof=1) * math.sqrt(252)
    return sd.groupby(sd.index.strftime("%Y-%m")).last()


def scaled(W: pd.DataFrame, w: pd.Series) -> pd.DataFrame:
    W2 = W.copy()
    risky = [c for c in W.columns if c != "CASH"]
    W2[risky] = W[risky].mul(w.to_numpy(), axis=0)
    W2["CASH"] = 1 - W2[risky].sum(axis=1)
    return W2


def months(a: str, b: str) -> list:
    return [str(p) for p in pd.period_range(a, b, freq="M")]


def years_drop_best(rc: pd.Series, rh: pd.Series) -> dict:
    y = rc.index.str[:4]
    inc = ((1 + rc).groupby(y).prod() - (1 + rh).groupby(y).prod())
    best = inc.idxmax()
    keep = y != best
    return {"year": best, "diff": cagr(rc[keep]) - cagr(rh[keep])}


def crash_episodes(rh: pd.Series, thr: float = -0.20) -> list:
    """H 回撤 ≥ 20% 的各段：(峰值净值下标 p, 谷底净值下标 q)，对应持有月 r[p:q]。"""
    nav = np.concatenate([[1.0], np.cumprod(1 + rh.to_numpy())])
    eps, p, n = [], 0, len(nav)
    i = 1
    while i < n:
        if nav[i] >= nav[p]:
            p = i
            i += 1
            continue
        j = i
        while j < n and nav[j] < nav[p]:
            j += 1
        q = p + int(np.argmin(nav[p:j]))
        if nav[q] / nav[p] - 1 <= thr:
            eps.append((p, q))
        if j >= n:
            break
        p, i = j, j + 1
    return eps


def r4_defense(rc: pd.Series, rh: pd.Series) -> dict:
    eps = crash_episodes(rh)
    best, bv = None, -9.0
    for a, b in eps:
        v = float(np.prod(1 + rc.iloc[a:b]) - np.prod(1 + rh.iloc[a:b]))
        if v > bv:
            best, bv = (a, b), v
    a, b = best
    keep = np.ones(len(rc), bool)
    keep[a:b] = False
    return {"episode": f"{rc.index[a]}–{rc.index[b - 1]}", "gain": bv,
            "diff": mdd(rc[keep]) - mdd(rh[keep]), "nEpisodes": len(eps)}


def holm(ps: dict, m: int | None = None) -> dict:
    items = sorted(ps.items(), key=lambda kv: kv[1])
    m = m or len(items)
    out, run = {}, 0.0
    for i, (k, p) in enumerate(items):
        run = max(run, min(1.0, (m - i) * p))
        out[k] = run
    return out


# ---------------------------------------------------------------- 主计算
def build_universe(R: pd.DataFrame, mkt: pd.Series, cash: pd.Series, daily: pd.DataFrame, hm: list) -> dict:
    mkt_ex = mkt - cash
    sel = {"S1": top_k(mom(R, 11, 1)), "C1": top_k(residual_score(R, mkt_ex, cash)),
           "X1": top_k(mom(R, 11, 6)), "X2": top_k(mom(R, 11, 1), 5), "X5": top_k(mom(R, 5, 1) - mom(R, 11, 6))}
    sig = sigma_hat(sel["S1"], daily)
    sigC1 = sigma_hat(sel["C1"], daily)
    return {"sel": sel, "sig": sig, "sigC1": sigC1}


def wseries(sig: pd.Series, target, sig_index: list, lag: int = 1) -> pd.Series:
    s = sig.reindex(sorted(set(sig.index) | set(sig_index)))
    if target == "median":
        med = s.expanding(min_periods=1).median().where(s.notna().cumsum() >= 24)
        w = (med / s).clip(upper=1.0).fillna(1.0)
    else:
        w = (target / s).clip(upper=1.0).fillna(1.0)
    return w.shift(lag).reindex(sig_index)


def run_universe(R, mkt, cash, daily, hm, c, fee, assets, mkt_fee, mkt_cost_free=True):
    U = build_universe(R, mkt, cash, daily, hm)
    RR = R.reindex(hm).copy()
    RR["CASH"] = cash.reindex(hm)
    allm = sorted(set(R.index))
    out = {"U": U, "RR": RR}

    def ev(W, cc=c):
        return evaluate(W, RR, cc, fee)

    W = {k: hold(v, 1, hm, 5 if k == "X2" else TOP) for k, v in U["sel"].items()}
    ew = pd.DataFrame(1 / len(assets), index=hm, columns=assets)
    ew["CASH"] = 0.0
    w2 = wseries(U["sig"], TARGET, hm)
    out["w2"] = w2
    ser = {k: ev(v) for k, v in W.items()}
    ser["EW"] = ev(ew)
    ser["H"] = mkt.reindex(hm) - mkt_fee / 12
    ser["C2"] = ev(scaled(W["S1"], w2))
    wbar = float(w2.mean())
    ser["K2"] = ev(scaled(W["S1"], pd.Series(wbar, index=hm)))
    ser["X3"] = ev(scaled(W["C1"], wseries(U["sigC1"], TARGET, hm)))
    for t in (0.12, 0.18, "median"):
        ser[f"X4_{t}"] = ev(scaled(W["S1"], wseries(U["sig"], t, hm)))
    # X6：过去 24 个月大盘累计 < 0 时才缩放
    bear = (np.expm1(np.log1p(mkt).rolling(24).sum()) < 0)
    w6 = pd.Series(np.where(bear.shift(1).reindex(hm).astype(float).fillna(0).to_numpy() > 0, w2.to_numpy(), 1.0), index=hm)
    ser["X6"] = ev(scaled(W["S1"], w6))
    # 晚一个月
    hl = hm[1:]  # C1 最早信号 = 主窗口首月前一个月，晚一个月只能从第二个月起（CLARIFY-1）
    RRl = RR.loc[hl]
    lagW = {k: hold(U["sel"][k], 2, hl) for k in ("S1", "C1")}
    ser["C1_lag"] = evaluate(lagW["C1"], RRl, c, fee)
    ser["C2_lag"] = evaluate(scaled(lagW["S1"], wseries(U["sig"], TARGET, hl, lag=2)), RRl, c, fee)
    # 成本
    for cc, tag in ((2 * c, "x2"), (0.0, "c0"), (0.003, "c30")):
        ser[f"C1_{tag}"] = ev(W["C1"], cc)
        ser[f"C2_{tag}"] = ev(scaled(W["S1"], w2), cc)
        ser[f"S1_{tag}"] = ev(W["S1"], cc)
        ser[f"EW_{tag}"] = ev(ew, cc)
    out.update({"ser": ser, "W": W, "wbar": wbar, "w6": w6})
    return out


def placebo(base: dict, kind: str, c: float, fee: float) -> dict:
    RR, W = base["RR"], base["W"]
    N = len(RR)
    ks = range(MIN_SHIFT, N - MIN_SHIFT + 1)
    if kind == "C1":
        obs = cagr(base["ser"]["C1"])
        vals = []
        for k in ks:
            Wk = W["C1"].copy()
            Wk[:] = np.roll(W["C1"].to_numpy(), k, axis=0)
            vals.append(cagr(evaluate(Wk, RR, c, fee)))
        vals = np.array(vals)
        p = (np.sum(vals >= obs - 1e-12) + 1) / (len(vals) + 1)
    else:
        obs = mdd(base["ser"]["C2"])
        w = base["w2"].to_numpy()
        vals = []
        for k in ks:
            wk = pd.Series(np.roll(w, k), index=RR.index)
            vals.append(mdd(evaluate(scaled(W["S1"], wk), RR, c, fee)))
        vals = np.array(vals)
        p = (np.sum(vals >= obs - 1e-12) + 1) / (len(vals) + 1)
    return {"obs": obs, "p": float(p), "K": len(vals), "median": float(np.median(vals))}


def seg(s: pd.Series, a: str, b: str | None = None) -> pd.Series:
    return s.loc[a:b] if b else s.loc[a:]


def main() -> None:
    D = load()
    cash_m = D["rf"]
    hm = months(*MAIN)
    M = run_universe(D["kf"], D["mkt"], cash_m, D["d12"], hm, C_MAIN, F_SEC, SECTORS, F_MKT)
    S = M["ser"]
    # L-037 S1 复现（1927-07 至 2023-10）
    hm37 = months("1927-07", "2023-10")
    RR37 = D["kf"].reindex(hm37).copy()
    RR37["CASH"] = cash_m.reindex(hm37)
    s1_37 = evaluate(hold(M["U"]["sel"]["S1"], 1, hm37), RR37, C_MAIN, F_SEC)
    repro = stats(s1_37, cash_m)

    # ETF
    he = months(*ETFW)
    cash_e = D["cash_etf"]
    E = run_universe(D["etf_m"], D["spy"], cash_e, D["etf_d"], he, C_ETF, 0.0, ETFS, 0.0)
    SE = E["ser"]

    keys = ["C1", "C2", "S1", "EW", "H", "K2"]
    tab_main = {k: stats(S[k], cash_m) for k in keys}
    tab_half = {h: {k: stats(seg(S[k], a, b), cash_m) for k in keys}
                for h, (a, b) in {"h1": (MAIN[0], "1976-08"), "h2": (HALF2, MAIN[1])}.items()}
    etf_segs = {"full": ETFW[0], "2012": "2012-01", "2015": "2015-01", "2016": "2016-01", "2020": "2020-01", "2023": "2023-01"}
    tab_etf = {s: {k: stats(seg(SE[k], a), cash_e) for k in keys} for s, a in etf_segs.items()}

    pl1 = placebo(M, "C1", C_MAIN, F_SEC)
    pl2 = placebo(M, "C2", C_MAIN, F_SEC)
    ps = {"C1": pl1["p"], "C2": pl2["p"]}
    h2, h4 = holm(ps), holm(ps, 4)

    H, C1, C2, S1, EW, K2 = (tab_main[k] for k in ("H", "C1", "C2", "S1", "EW", "K2"))
    st = lambda s: stats(s, cash_m)
    c1lag, c1x2 = st(S["C1_lag"]), st(S["C1_x2"])
    c2lag, c2x2 = st(S["C2_lag"]), st(S["C2_x2"])
    Hl = st(S["H"].loc[hm[1]:])
    r4c1 = years_drop_best(S["C1"], S["H"])
    r4c2 = r4_defense(S["C2"], S["H"])
    e15 = tab_etf["2015"]
    g1 = {
        "O1": {"v": C1["cagr"] - H["cagr"], "ok": C1["cagr"] - H["cagr"] >= 0.02},
        "O2": {"v": C1["maxDd"] - H["maxDd"], "ok": C1["maxDd"] - H["maxDd"] >= -0.03},
        "O3": {"v": C1["sharpe"] - H["sharpe"], "ok": C1["sharpe"] >= H["sharpe"]},
        "O4": {"v": [C1["sharpe"] - S1["sharpe"], C1["cagr"] - EW["cagr"]], "ok": C1["sharpe"] > S1["sharpe"] and C1["cagr"] > EW["cagr"]},
        "R1": {"v": [[tab_half[h]["C1"]["cagr"] - tab_half[h]["H"]["cagr"], tab_half[h]["C1"]["maxDd"] - tab_half[h]["H"]["maxDd"]] for h in ("h1", "h2")],
               "ok": all(tab_half[h]["C1"]["cagr"] > tab_half[h]["H"]["cagr"] and tab_half[h]["C1"]["maxDd"] - tab_half[h]["H"]["maxDd"] >= -0.06 for h in ("h1", "h2"))},
        "R2": {"v": [c1lag["cagr"] - Hl["cagr"], c1lag["maxDd"] - Hl["maxDd"]], "ok": c1lag["cagr"] - Hl["cagr"] >= 0.02 and c1lag["maxDd"] - Hl["maxDd"] >= -0.03},
        "R3": {"v": [pl1["p"], h2["C1"]], "ok": h2["C1"] <= 0.10},
        "R4": {"v": r4c1, "ok": r4c1["diff"] > 0},
        "R5": {"v": [c1x2["cagr"] - H["cagr"], c1x2["maxDd"] - H["maxDd"]], "ok": c1x2["cagr"] - H["cagr"] >= 0.02 and c1x2["maxDd"] - H["maxDd"] >= -0.03},
        "R6": {"v": [e15["C1"]["cagr"] - e15["H"]["cagr"], e15["C1"]["maxDd"] - e15["H"]["maxDd"]],
               "ok": e15["C1"]["cagr"] > e15["H"]["cagr"] and e15["C1"]["maxDd"] - e15["H"]["maxDd"] >= -0.06},
    }
    g2 = {
        "D1": {"v": C2["maxDd"] - H["maxDd"], "ok": C2["maxDd"] - H["maxDd"] >= 0.10},
        "D2": {"v": C2["cagr"] - H["cagr"], "ok": C2["cagr"] - H["cagr"] >= -0.01},
        "D3": {"v": C2["cagr"] - K2["cagr"], "ok": C2["cagr"] > K2["cagr"]},
        "D4": {"v": [C2["maxDd"] - S1["maxDd"], C2["sharpe"] - S1["sharpe"]], "ok": C2["maxDd"] - S1["maxDd"] >= 0.10 and C2["sharpe"] >= S1["sharpe"]},
        "R1": {"v": [[tab_half[h]["C2"]["maxDd"] - tab_half[h]["H"]["maxDd"], tab_half[h]["C2"]["cagr"] - tab_half[h]["H"]["cagr"]] for h in ("h1", "h2")],
               "ok": all(tab_half[h]["C2"]["maxDd"] > tab_half[h]["H"]["maxDd"] and tab_half[h]["C2"]["cagr"] - tab_half[h]["H"]["cagr"] >= -0.02 for h in ("h1", "h2"))},
        "R2": {"v": [c2lag["maxDd"] - Hl["maxDd"], c2lag["cagr"] - Hl["cagr"]], "ok": c2lag["maxDd"] - Hl["maxDd"] >= 0.10 and c2lag["cagr"] - Hl["cagr"] >= -0.01},
        "R3": {"v": [pl2["p"], h2["C2"]], "ok": h2["C2"] <= 0.10},
        "R4": {"v": r4c2, "ok": r4c2["diff"] > 0},
        "R5": {"v": [c2x2["maxDd"] - H["maxDd"], c2x2["cagr"] - H["cagr"]], "ok": c2x2["maxDd"] - H["maxDd"] >= 0.10 and c2x2["cagr"] - H["cagr"] >= -0.01},
        "R6": {"v": [e15["C2"]["maxDd"] - e15["H"]["maxDd"], e15["C2"]["cagr"] - e15["H"]["cagr"]],
               "ok": e15["C2"]["maxDd"] > e15["H"]["maxDd"] and e15["C2"]["cagr"] - e15["H"]["cagr"] >= -0.02},
    }

    def verdict(g, main_keys, imp):
        if not all(g[k]["ok"] for k in main_keys):
            return "不通过"
        rob = [k for k in ("R1", "R2", "R3", "R4", "R5", "R6") if not g[k]["ok"]]
        if rob:
            return "部分成立（历史）"
        return "历史未证伪" + ("" if g[imp]["ok"] else "（但不是 S1 的改进）")

    v1 = verdict(g1, ["O1", "O2", "O3"], "O4")
    v2 = verdict(g2, ["D1", "D2", "D3"], "D4")

    # ---------------- 探索
    xkeys = ["X1", "X2", "X3", "X4_0.12", "X4_0.18", "X4_median", "X5", "X6"]
    explore = {"sector": {k: {"main": stats(S[k], cash_m), "etf2015": stats(seg(SE[k], "2015-01"), cash_e),
                              "etfFull": stats(SE[k], cash_e)} for k in xkeys}}
    explore["cost"] = {k: {"main": stats(S[k], cash_m), "etf2015": stats(seg(SE[k], "2015-01"), cash_e)}
                       for k in ["C1_c0", "C2_c0", "S1_c0", "EW_c0", "C1_c30", "C2_c30", "S1_c30", "EW_c30"]}
    explore.update(explore_multi(D))
    explore["X11"] = explore_erc()

    nav = lambda s: [[m, round(float(v), 6)] for m, v in zip(s.index, np.cumprod(1 + s.to_numpy()))]
    out = {
        "study": "L-134 轮动族前沿复查", "prereg": "e9454d6d6", "inputs": D["inputs"],
        "windows": {"main": MAIN, "etf": ETFW, "halves": [[MAIN[0], "1976-08"], [HALF2, MAIN[1]]]},
        "reproL037": {"S1_1927_2023": repro, "L073_reported_cagr": 0.12836939396739044},
        "main": tab_main, "halves": tab_half, "etf": tab_etf,
        "wbar": {"main": M["wbar"], "etf": E["wbar"]},
        "wMin": {"main": float(M["w2"].min()), "etf": float(E["w2"].min())},
        "turnover": {k: float((M["W"][k].diff().abs().sum(axis=1) / 2).iloc[1:].mean() * 12) for k in ("S1", "C1")},
        "overlapC1S1": float((M["W"]["C1"].drop(columns="CASH") * M["W"]["S1"].drop(columns="CASH") > 0).sum(axis=1).mean()),
        "lag": {"C1": c1lag, "C2": c2lag}, "cost2x": {"C1": c1x2, "C2": c2x2},
        "placebo": {"C1": pl1, "C2": pl2, "holm2": h2, "holm4": h4},
        "gates": {"C1": g1, "C2": g2}, "verdict": {"C1": v1, "C2": v2},
        "crisis": crisis_table(S, ["H", "S1", "C1", "C2"]),
        "explore": explore,
        "series": {"main": {k: nav(S[k]) for k in ("H", "S1", "C1", "C2")},
                   "etf": {k: nav(SE[k]) for k in ("H", "S1", "C1", "C2", "EW")},
                   "w2etf": [[m, round(float(v), 4)] for m, v in E["w2"].items()]},
    }
    (HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=str) + "\n", encoding="utf-8")
    print(json.dumps({"verdict": out["verdict"], "main": {k: {kk: round(vv, 4) for kk, vv in v.items() if isinstance(vv, float)} for k, v in tab_main.items()},
                      "etf2015": {k: {kk: round(vv, 4) for kk, vv in v.items() if isinstance(vv, float)} for k, v in tab_etf["2015"].items()},
                      "placebo": out["placebo"], "repro": repro["cagr"], "wbar": out["wbar"]}, ensure_ascii=False, indent=1, default=str))
    for g in ("C1", "C2"):
        print(g, {k: (v["ok"], v["v"]) for k, v in out["gates"][g].items()})


def crisis_table(S: dict, keys: list) -> dict:
    spans = {"1929–32": ("1929-09", "1932-06"), "1937–38": ("1937-03", "1938-03"), "1973–74": ("1973-01", "1974-09"),
             "2000–02": ("2000-09", "2002-09"), "2007–09": ("2007-11", "2009-02"), "2020": ("2020-01", "2020-03"), "2022": ("2022-01", "2022-09")}
    return {n: {k: float(np.prod(1 + S[k].loc[a:b]) - 1) for k in keys} for n, (a, b) in spans.items()}


# ---------------------------------------------------------------- 探索：多资产 / 国家 / 跨市场
def w13612(r: pd.DataFrame) -> pd.DataFrame:
    return (12 * mom(r, 0, 0) + 4 * mom(r, 2, 0) + 2 * mom(r, 5, 0) + mom(r, 11, 0)) / 4


def daa(r: pd.DataFrame, risky: list, canary: list, top: int, cash_pick: list | None, hm: list, c: float, cash: pd.Series) -> pd.Series:
    allc = sorted(set(risky + canary + (cash_pick or [])))
    sc = w13612(r[allc])
    W = pd.DataFrame(0.0, index=hm, columns=allc + ["CASH"])
    for m in hm:
        s = sc.loc[str(pd.Period(m, "M") - 1)]
        b = int((s[canary] < 0).sum())
        cf = min(1.0, b / 2)
        best = sorted(risky, key=lambda a: (-s[a], a))[:top]
        for a in best:
            W.loc[m, a] += (1 - cf) / top
        if cash_pick:
            W.loc[m, max(cash_pick, key=lambda a: (s[a], a))] += cf
        else:
            W.loc[m, "CASH"] += cf
    RR = r.reindex(hm)[allc].copy()
    RR["CASH"] = cash.reindex(hm)
    return evaluate(W, RR, c, 0.0)


def t1_l036(r: pd.DataFrame, risky: list, hm: list, c: float, cash: pd.Series) -> pd.Series:
    m3 = (mom(r, 2, 0) + mom(r, 5, 0) + mom(r, 11, 0)) / 3
    idx = (1 + r[risky].fillna(0)).cumprod()
    above = idx >= idx.rolling(10).mean()
    W = pd.DataFrame(0.0, index=hm, columns=risky + ["CASH"])
    for m in hm:
        p = str(pd.Period(m, "M") - 1)
        best = sorted(risky, key=lambda a: (-m3.loc[p, a], a))[:2]
        for a in best:
            W.loc[m, a if above.loc[p, a] else "CASH"] += 0.5
    RR = r.reindex(hm)[risky].copy()
    RR["CASH"] = cash.reindex(hm)
    return evaluate(W, RR, c, 0.0)


def ew_fixed(r: pd.DataFrame, cols: list, hm: list, c: float) -> pd.Series:
    W = pd.DataFrame(1 / len(cols), index=hm, columns=cols)
    W["CASH"] = 0.0
    RR = r.reindex(hm)[cols].copy()
    RR["CASH"] = 0.0
    return evaluate(W, RR, c, 0.0)


def explore_multi(D: dict) -> dict:
    rf = D["rf"]
    out = {}
    # X7 四资产
    four = pd.DataFrame({"US": D["mkt"], "EXUS": D["eq"][COUNTRIES].mean(axis=1, skipna=False),
                         "BOND": D["bond"], "GOLD": D["gold"]}).loc["1975-01":"2023-10"]
    hm = months("1978-01", "2023-10")
    s7 = daa(four, ["US", "EXUS", "BOND", "GOLD"], ["EXUS", "BOND"], 2, None, hm, 0.001, rf)
    t1 = t1_l036(four, ["US", "EXUS", "BOND", "GOLD"], hm, 0.001, rf)
    ew4 = ew_fixed(four, ["US", "EXUS", "BOND", "GOLD"], hm, 0.001)
    us = four["US"].reindex(hm)
    out["X7"] = {k: {"full": stats(v, rf), "2015": stats(v.loc["2015-01":], rf)} for k, v in
                 {"DAA": s7, "T1_L036": t1, "EW4": ew4, "US": us}.items()}
    # X8 ETF DAA
    y = D["ymon"]
    he = months("2006-01", "2026-10")
    cash_e = D["cash_etf"]
    risky = ["SPY", "QQQ", "IWM", "EFA", "GLD", "TLT"]
    s8 = daa(y, risky, ["EFA", "IEF"], 3, ["SHY", "IEF"], he, 0.0005, cash_e)
    ew6 = ew_fixed(y, risky, he, 0.0005)
    spy = y["SPY"].reindex(he)
    out["X8"] = {k: {"full": stats(v, cash_e), "2015": stats(v.loc["2015-01":], cash_e), "2020": stats(v.loc["2020-01":], cash_e),
                     "2023": stats(v.loc["2023-01":], cash_e), "y2022": float(np.prod(1 + v.loc["2022-01":"2022-12"]) - 1)}
                 for k, v in {"DAA": s8, "EW6": ew6, "SPY": spy}.items()}
    # X9 / X10 国家
    ctry = D["eq"][COUNTRIES].copy()
    ctry["US"] = D["mkt"]
    ctry = ctry.loc["1975-01":"2023-10"]
    hc = months("1980-01", "2023-10")  # 加拿大 1977 起才有数，残差需 36 个月（CLARIFY-1）
    sel9 = top_k(ctry, 5)
    RRc = ctry.reindex(hc).copy()
    RRc["CASH"] = rf.reindex(hc)
    s9 = evaluate(hold(sel9, 1, hc, 5), RRc, 0.001, 0.0)
    ewc = ctry.mean(axis=1)
    sel10 = top_k(residual_score(ctry, ewc - rf.reindex(ctry.index), rf), 5)
    s10 = evaluate(hold(sel10, 1, hc, 5), RRc, 0.001, 0.0)
    s_mom = evaluate(hold(top_k(mom(ctry, 11, 1), 5), 1, hc, 5), RRc, 0.001, 0.0)
    ew14 = ew_fixed(ctry, list(ctry.columns), hc, 0.001)
    out["X9_X10"] = {k: {"full": stats(v, rf), "2002": stats(v.loc["2002-01":], rf), "2015": stats(v.loc["2015-01":], rf)}
                     for k, v in {"X9_1m": s9, "X10_resid": s10, "mom12_1_ref": s_mom, "EW14": ew14, "US": ctry["US"].reindex(hc)}.items()}
    return out


def explore_erc() -> dict:
    spec = importlib.util.spec_from_file_location("l106", L106)
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    p = m.BASE
    base = m.build(p)
    rets = base["rets"]
    long = pd.period_range("2005-01", "2026-10", freq="M")
    us = m.engine(long, m.comp_targets("US", p), rets, p["kappa"])
    a = m.engine(long, m.comp_targets("A", p), rets, p["kappa"])
    hk = rets["HKHD"].combine_first(rets["HKPROXY"])
    comp = pd.DataFrame({"US": us, "A": a, "HK": hk})

    def W(t):
        win = pd.period_range(t - 36, t - 1, freq="M")
        X = comp.reindex(win)
        assert X.notna().all().all()
        S = X.cov().to_numpy()
        w = np.ones(3) / 3
        for _ in range(500):
            mrc = S @ w
            w_new = 1 / mrc
            w_new = w_new / w_new.sum()
            w = 0.5 * w + 0.5 * w_new
        return dict(zip(["US", "A", "HK"], w))

    ms = list(m.MAIN)
    Wt = {t: W(t) for t in ms}
    erc = m.engine(ms, m.combo_targets(lambda t: Wt[t], p), rets, p["kappa"])
    res = {"ERC": m.stats(erc, ms), "C2_invvol": m.stats(base["C2"].reindex(ms), ms), "C1_eq": m.stats(base["C1"], ms), "B": m.stats(base["B"], ms),
           "ERC_2020": m.stats(erc.loc[pd.Period("2020-01", "M"):]), "B_2020": m.stats(base["B"].loc[pd.Period("2020-01", "M"):]),
           "wMean": {k: float(np.mean([Wt[t][k] for t in ms])) for k in ("US", "A", "HK")}}
    return res


if __name__ == "__main__":
    main()
