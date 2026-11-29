"""L-073 轮动族发散再研究：按 SPEC.md（预注册 03a6ffdf）计算 C1 动量崩溃开关、C2 弱势才轮动与探索网格 X1–X12。

用法：cd research-py && uv run python ../docs/research/divergent-rotation-2026-11-30/run.py

KF 12 行业与 F-F 因子属于 factorlab us_kf 锁箱（2023-11-01 至 2026-11-30），读入时截到 2023-10 并断言。
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
KF_CSV = REPO / "docs/research/sector-rotation-2026-11-26/inputs/processed/kf12_vw.csv"
ETF_CSV = REPO / "docs/research/sector-rotation-2026-11-26/inputs/processed/etf_month_end_adjclose.csv"
FF = REPO / "docs/research/trend-1871-2026-11-26/inputs/ff-factors.json"
TIERS = REPO / "docs/research/tier-switch-tilt-2026-11-28/inputs/tiers.json"
CTRY_DIR = REPO / "docs/research/defensive-trend-2026-11-26/inputs/processed"
SHA = {
    KF_CSV: "4f27d815bb156593389e18ac8e18fb8eee964fa9a59d7ff4c2cbd71eb2231e46",
    ETF_CSV: "5dd292cad9a6273998a8fdfa5a11e55d3ac5f147ee3cde4a9a2379538c498cfb",
    FF: "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8",
    TIERS: "bd45aa482151dc85e9587a686dae2b71ca5438af1f592120d9c261110c423c5e",
}
COUNTRIES = ["Australia", "Belgium", "Canada", "France", "Germany", "Italy", "Japan",
             "Netherlands", "Norway", "Spain", "Sweden", "Switzerland", "UK"]
SECTORS = ["BusEq", "Chems", "Durbl", "Enrgy", "Hlth", "Manuf", "Money", "NoDur", "Shops", "Telcm", "Utils"]
ETFS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"]
DEF4 = ["Hlth", "NoDur", "Telcm", "Utils"]
LOCK_START = "2023-11"
START, END = "1927-07", "2023-10"
E_START, E_END = "2000-01", "2026-10"
TOP = 3
MIN_SHIFT = 24


# ---------------------------------------------------------------- 数据
def load() -> dict:
    for p, h in SHA.items():
        got = hashlib.sha256(p.read_bytes()).hexdigest()
        assert got == h, (p, got)
    kf = pd.read_csv(KF_CSV, dtype={"month": str}).set_index("month")
    kf = kf.loc[kf.index < LOCK_START, SECTORS] / 100  # us_kf 锁箱：丢弃 2023-11 以后
    assert kf.index[-1] == END
    ff = json.loads(FF.read_text())
    rows = [r for r in ff["rows"] if r[0] < LOCK_START]
    assert rows[-1][0] == END
    mkt = pd.Series({m: (a + b) / 100 for m, a, b in rows})
    rf = pd.Series({m: b / 100 for m, a, b in rows})
    px = pd.read_csv(ETF_CSV, dtype={"month": str}).set_index("month")
    etf = (px / px.shift(1) - 1).iloc[1:]
    t = json.loads(TIERS.read_text())
    tier = pd.Series(dict(t["holdout"] + t["realtime"]))
    cash = pd.Series(dict(t["cash"]))
    ctry_sha, fx, eq = {}, {}, {}
    for c in COUNTRIES:
        p = CTRY_DIR / f"{c}.csv"
        ctry_sha[c] = hashlib.sha256(p.read_bytes()).hexdigest()
        df = pd.read_csv(p, dtype={"month": str}).set_index("month")
        eq[c] = pd.to_numeric(df["equity_usd"], errors="coerce")
        fx[c] = pd.to_numeric(df["fx"], errors="coerce")
    inputs = {str(p.relative_to(REPO)): h for p, h in SHA.items()}
    inputs.update({f"docs/research/defensive-trend-2026-11-26/inputs/processed/{c}.csv": h for c, h in ctry_sha.items()})
    return {"kf": kf, "mkt": mkt, "rf": rf, "etf": etf, "tier": tier, "cash": cash,
            "eq": pd.DataFrame(eq), "fx": pd.DataFrame(fx), "inputs": inputs}


def prev(m: str, k: int = 1) -> str:
    return str(pd.Period(m, "M") - k)


# ---------------------------------------------------------------- 信号
def index_with_base(r: pd.DataFrame | pd.Series) -> pd.DataFrame | pd.Series:
    idx = (1 + r).cumprod()
    base_label = prev(r.index[0])
    if isinstance(r, pd.Series):
        return pd.concat([pd.Series({base_label: 1.0}), idx])
    base = pd.DataFrame([[1.0] * r.shape[1]], columns=r.columns, index=[base_label])
    return pd.concat([base, idx])


def mom_121(r: pd.DataFrame) -> pd.DataFrame:
    idx = index_with_base(r)
    return (idx.shift(1) / idx.shift(12) - 1).iloc[1:]


def ret_n(r: pd.DataFrame | pd.Series, n: int) -> pd.DataFrame | pd.Series:
    """t−n+1 … t 的累计收益（含 t 月）。"""
    idx = index_with_base(r)
    return (idx / idx.shift(n) - 1).iloc[1:]


def ranked(row: pd.Series) -> list[str]:
    cols = list(row.index)
    base = sorted(range(len(cols)), key=lambda i: cols[i])
    vals = row.to_numpy()
    return [cols[i] for i in sorted(base, key=lambda i: -vals[i])]


def picks_top(mom: pd.DataFrame, top: int = TOP) -> dict[str, list[str]]:
    out = {}
    for t in mom.index:
        row = mom.loc[t]
        if row.isna().any():
            continue
        out[t] = ranked(row)[:top]
    return out


def bear_state(mkt: pd.Series, n: int, min_n: int = 12) -> pd.Series:
    """月末 t：过去 n 个月（不足时用全部已有月份，至少 min_n）大盘累计收益 < 0。"""
    lr = np.log1p(mkt)
    s = lr.rolling(n, min_periods=min_n).sum()
    return (s < 0).where(s.notna())


def ret_window(mkt: pd.Series, n: int, min_n: int = 12) -> pd.Series:
    return np.expm1(np.log1p(mkt).rolling(n, min_periods=min_n).sum())


def below_ma(mkt: pd.Series, n: int) -> pd.Series:
    idx = (1 + mkt).cumprod()
    ma = idx.rolling(n, min_periods=n).mean()
    return (idx < ma).where(ma.notna())


def expanding_prior_median(x: pd.Series, min_n: int) -> pd.Series:
    """t 月的阈值 = t 之前全部有值月份的中位数（至少 min_n 个），不足为 NaN。"""
    vals, out = [], {}
    for t, v in x.items():
        out[t] = float(np.median(vals)) if len(vals) >= min_n else np.nan
        if not np.isnan(v):
            vals.append(v)
    return pd.Series(out)


# ---------------------------------------------------------------- 组合引擎
class Universe:
    """assets：列名；R：持有月 × 资产收益；fees：年持有费；c：单边成本；CASH 不计交易成本。"""

    def __init__(self, R: pd.DataFrame, fees: dict, c: float, rf: pd.Series):
        self.R, self.c, self.rf = R, c, rf
        self.assets = list(R.columns)
        self.fee = np.array([fees.get(a, 0.0) for a in self.assets])
        self.trade_mask = np.array([a != "CASH" for a in self.assets])

    def weights(self, hold: list[str], fn) -> np.ndarray:
        W = np.zeros((len(hold), len(self.assets)))
        pos = {a: i for i, a in enumerate(self.assets)}
        for k, h in enumerate(hold):
            for a, w in fn(h).items():
                W[k, pos[a]] += w
        assert np.allclose(W.sum(axis=1), 1.0), "权重和不为 1"
        return W

    def run(self, hold: list[str], W: np.ndarray, c: float | None = None) -> pd.Series:
        c = self.c if c is None else c
        R = self.R.loc[hold].to_numpy()
        assert not np.isnan((W * np.nan_to_num(R, nan=0.0)).sum()) and not np.isnan(R[W > 0]).any()
        Rz = np.nan_to_num(R, nan=0.0)
        gross = (W * Rz).sum(axis=1)
        drift = W[:-1] * (1 + Rz[:-1])
        drift = drift / drift.sum(axis=1, keepdims=True)
        tc = np.zeros(len(hold))
        tc[1:] = c * (np.abs(W[1:] - drift) * self.trade_mask).sum(axis=1)
        fee = (W * self.fee).sum(axis=1) / 12
        return pd.Series(gross - tc - fee, index=hold)

    def turnover(self, hold: list[str], W: np.ndarray) -> float:
        Rz = np.nan_to_num(self.R.loc[hold].to_numpy(), nan=0.0)
        drift = W[:-1] * (1 + Rz[:-1])
        drift = drift / drift.sum(axis=1, keepdims=True)
        t = np.r_[0.0, (np.abs(W[1:] - drift) * self.trade_mask).sum(axis=1) / 2]
        return float(t.mean() * 12)


def stats(net: pd.Series, rf: pd.Series, lo: str | None = None, hi: str | None = None) -> dict:
    x = net.loc[lo:hi]
    ex = x - rf.reindex(x.index)
    assert not ex.isna().any()
    nav = (1 + x).cumprod()
    return {"n": int(len(x)), "cagr": float(nav.iloc[-1] ** (12 / len(x)) - 1),
            "maxDd": float((nav / np.maximum.accumulate(np.maximum(nav, 1.0)) - 1).min()),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * np.sqrt(12)), "vol": float(x.std(ddof=1) * np.sqrt(12))}


def sharpe_only(x: pd.Series, rf: pd.Series) -> float:
    ex = x - rf.reindex(x.index)
    return float(ex.mean() / ex.std(ddof=1) * np.sqrt(12))


def cagr_only(x: pd.Series) -> float:
    return float(np.prod(1 + x.to_numpy()) ** (12 / len(x)) - 1)


def holm(ps: dict) -> dict:
    order = sorted(ps, key=ps.get)
    out, run = {}, 0.0
    for i, k in enumerate(order):
        run = max(run, min(1.0, ps[k] * (len(order) - i)))
        out[k] = run
    return out


# ---------------------------------------------------------------- 主程序
def main() -> None:
    D = load()
    kf, mkt, rf = D["kf"], D["mkt"], D["rf"]
    hold = list(kf.loc[START:END].index)
    assert len(hold) == 1156
    R = kf.assign(MKT=mkt, CASH=rf)
    fees = {**{s: 0.001 for s in SECTORS}, "MKT": 0.0003}
    U = Universe(R, fees, 0.001, rf)

    mom = mom_121(kf)
    pk = picks_top(mom)
    st = {
        "bear24": bear_state(mkt, 24), "bear12": bear_state(mkt, 12), "bear36": bear_state(mkt, 36),
        "ma10": below_ma(mkt, 10), "ma6": below_ma(mkt, 6), "ma12": below_ma(mkt, 12),
        "ret24": ret_window(mkt, 24),
    }

    def sig(h: str, lag: int = 1) -> str:
        return prev(h, lag)

    def rot(sel: dict, lag: int = 1, top: int = TOP):
        return lambda h: {s: 1 / top for s in sel[sig(h, lag)]}

    def switch(state: pd.Series, sel: dict, lag: int = 1, other=None, invert: bool = False):
        other = other or {"MKT": 1.0}

        def f(h: str) -> dict:
            v = state.loc[sig(h, lag)]
            assert v == v, ("状态缺值", h)
            on = bool(v) != invert
            return {s: 1 / TOP for s in sel[sig(h, lag)]} if on else other
        return f

    ew_fn = lambda h: {s: 1 / len(SECTORS) for s in SECTORS}  # noqa: E731
    mkt_fn = lambda h: {"MKT": 1.0}  # noqa: E731
    # C1：熊市 → 大盘；C2：跌破均线 → 轮动
    c1_state = (st["bear24"] == False).where(st["bear24"].notna())  # noqa: E712  1 = 轮动
    c2_state = st["ma10"]
    W = {
        "S1": U.weights(hold, rot(pk)), "EW": U.weights(hold, ew_fn), "MKT": U.weights(hold, mkt_fn),
        "C1": U.weights(hold, switch(c1_state, pk)), "C2": U.weights(hold, switch(c2_state, pk)),
    }
    net = {k: U.run(hold, w) for k, w in W.items()}
    rot_months = {k: int(sum(c1_state.loc[sig(h)] == 1 for h in hold)) if k == "C1" else int(sum(c2_state.loc[sig(h)] == 1 for h in hold)) for k in ("C1", "C2")}

    # 核对：S1 在 1927-07–1976-12 与 L-037 results.json 逐位一致（净收益不依赖之后的数据）
    l037 = json.loads((REPO / "docs/research/sector-rotation-2026-11-26/results.json").read_text())
    ref = l037["main"]["S1"]["vsEW"]["half1"]["cand"]
    chk = stats(net["S1"], rf, START, "1976-12")
    assert abs(chk["sharpe"] - ref["sharpe"]) < 1e-9 and abs(chk["cagr"] - ref["cagr"]) < 1e-9, (chk, ref)

    PER = [("full", START, END), ("pre2000", START, "1999-12"), ("post2000", "2000-01", END), ("post2011", "2011-01", END),
           ("half1", START, "1975-08"), ("half2", "1975-09", END)]
    table = {k: {p: stats(net[k], rf, lo, hi) for p, lo, hi in PER} for k in net}
    turn = {k: U.turnover(hold, w) for k, w in W.items()}

    # ---------------- G3 晚一个月
    hold_lag = hold[1:]
    W_lag = {"S1": U.weights(hold_lag, rot(pk, 2)), "C1": U.weights(hold_lag, switch(c1_state, pk, 2)),
             "C2": U.weights(hold_lag, switch(c2_state, pk, 2))}
    net_lag = {k: U.run(hold_lag, w) for k, w in W_lag.items()}
    mkt_lag = stats(net["MKT"], rf, hold_lag[0], END)
    lag = {k: stats(v, rf) for k, v in net_lag.items()}

    # ---------------- G4 时点安慰剂
    Rh = R.loc[hold]
    s1W = W["S1"]
    mktW = W["MKT"]
    placebo = {}
    for k, state in (("C1", c1_state), ("C2", c2_state)):
        s = np.array([float(state.loc[sig(h)]) for h in hold])
        sh_c, cg_c = table[k]["full"]["sharpe"], table[k]["full"]["cagr"]
        vals_s, vals_c = [], []
        for kk in range(MIN_SHIFT, len(hold) - MIN_SHIFT + 1):
            ss = np.roll(s, kk)[:, None]
            Wk = ss * s1W + (1 - ss) * mktW
            x = U.run(hold, Wk)
            vals_s.append(sharpe_only(x, rf))
            vals_c.append(cagr_only(x))
        vals_s, vals_c = np.array(vals_s), np.array(vals_c)
        placebo[k] = {"shifts": int(len(vals_s)),
                      "pSharpe": float(((vals_s >= sh_c - 1e-12).sum() + 1) / (len(vals_s) + 1)),
                      "pCagr": float(((vals_c >= cg_c - 1e-12).sum() + 1) / (len(vals_c) + 1)),
                      "medianSharpe": float(np.median(vals_s)), "p95Sharpe": float(np.quantile(vals_s, 0.95)),
                      "medianCagr": float(np.median(vals_c))}
    ph = holm({k: placebo[k]["pSharpe"] for k in placebo})
    for k in placebo:
        placebo[k]["pHolm"] = ph[k]

    # ---------------- G5 去掉最好一年
    def drop_best(c: pd.Series, b: pd.Series) -> tuple[str, pd.Series, pd.Series]:
        d = (np.log1p(c) - np.log1p(b)).groupby(lambda m: m[:4]).sum()
        y = str(d.idxmax())
        keep = [m for m in c.index if m[:4] != y]
        return y, c.loc[keep], b.loc[keep]

    g5 = {}
    for k in ("C1", "C2"):
        ya, ca, ma = drop_best(net[k], net["MKT"])
        yb, cb, sb = drop_best(net[k], net["S1"])
        g5[k] = {"yearVsMkt": ya, "cagrC": cagr_only(ca), "cagrMkt": cagr_only(ma),
                 "yearVsS1": yb, "sharpeC": sharpe_only(cb, rf), "sharpeS1": sharpe_only(sb, rf)}

    # ---------------- ETF 段
    etf, cash = D["etf"], D["cash"]
    ehold = list(etf.loc[E_START:E_END].index)
    assert len(ehold) == 322
    ER = etf[ETFS + ["SPY"]].assign(CASH=cash.reindex(etf.index))
    EU = Universe(ER, {}, 0.0005, cash)
    e_sec = etf.loc["1999-01":, ETFS]
    e_mom = mom_121(e_sec)
    e_pk = picks_top(e_mom)
    spy = etf["SPY"].dropna()
    e_st = {"bear24": bear_state(spy, 24), "bear12": bear_state(spy, 12), "bear36": bear_state(spy, 36),
            "ma10": below_ma(spy, 10), "ma6": below_ma(spy, 6), "ma12": below_ma(spy, 12), "ret24": ret_window(spy, 24)}
    e_c1 = (e_st["bear24"] == False).where(e_st["bear24"].notna())  # noqa: E712
    e_c2 = e_st["ma10"]

    def e_switch(state, sel, lag=1, other=None, invert=False):
        other = other or {"SPY": 1.0}

        def f(h):
            v = state.loc[prev(h, lag)]
            assert v == v
            return {s: 1 / TOP for s in sel[prev(h, lag)]} if (bool(v) != invert) else other
        return f

    EW_ = {"S1": EU.weights(ehold, lambda h: {s: 1 / TOP for s in e_pk[prev(h)]}),
           "EW": EU.weights(ehold, lambda h: {s: 1 / 9 for s in ETFS}),
           "SPY": EU.weights(ehold, lambda h: {"SPY": 1.0}),
           "C1": EU.weights(ehold, e_switch(e_c1, e_pk)), "C2": EU.weights(ehold, e_switch(e_c2, e_pk))}
    enet = {k: EU.run(ehold, w) for k, w in EW_.items()}
    EPER = [("full", E_START, E_END), ("post2011", "2011-01", E_END), ("to2023", E_START, "2023-10")]
    etable = {k: {p: stats(enet[k], cash, lo, hi) for p, lo, hi in EPER} for k in enet}
    eturn = {k: EU.turnover(ehold, w) for k, w in EW_.items()}
    # 核对：ETF S1 2000-01–2026-09 年化与 L-037 一致
    ref_e = l037["main"]["S1"]["etf"]["vsSPY"]["full"]["cand"]
    assert abs(stats(enet["S1"], cash, E_START, "2026-09")["cagr"] - ref_e["cagr"]) < 1e-9
    e_cur = {"state": {"C1": "轮动" if e_c1.loc[E_END] == 1 else "大盘", "C2": "轮动" if e_c2.loc[E_END] == 1 else "大盘"},
             "picks": e_pk[E_END], "spy24m": float(e_st["ret24"].loc[E_END]), "kfPicks2023_10": pk[END]}

    # ---------------- 门槛
    gates, verdict = {}, {}
    for k in ("C1", "C2"):
        T, M, S, E = table[k]["full"], table["MKT"]["full"], table["S1"]["full"], table["EW"]["full"]
        g = {
            "G1": T["cagr"] > M["cagr"] and T["maxDd"] > M["maxDd"],
            "G2": T["sharpe"] - S["sharpe"] > 0 and T["sharpe"] - E["sharpe"] > 0,
            "G3": lag[k]["cagr"] > mkt_lag["cagr"] and lag[k]["maxDd"] > mkt_lag["maxDd"] and lag[k]["sharpe"] > lag["S1"]["sharpe"],
            "G4": placebo[k]["pHolm"] <= 0.10,
            "G5": g5[k]["cagrC"] > g5[k]["cagrMkt"] and g5[k]["sharpeC"] > g5[k]["sharpeS1"],
            "G6": (etable[k]["full"]["cagr"] > etable["SPY"]["full"]["cagr"] and etable[k]["full"]["maxDd"] > etable["SPY"]["full"]["maxDd"]
                   and etable[k]["post2011"]["cagr"] > etable["S1"]["post2011"]["cagr"]),
        }
        g = {a: bool(b) for a, b in g.items()}
        gates[k] = g
        failed = [a for a, b in g.items() if not b]
        verdict[k] = "历史未证伪" if not failed else "证伪：不通过（" + "、".join(failed) + " 不过）"

    # ---------------- 探索网格
    def summ(net_x: pd.Series, lo=START, hi=END, base=None) -> dict:
        base = base or {"S1": net["S1"], "MKT": net["MKT"]}
        x = stats(net_x, rf, lo, hi)
        out = {**x}
        for b, bn in base.items():
            y = stats(bn, rf, lo, hi)
            out[f"dSharpe_{b}"] = x["sharpe"] - y["sharpe"]
            out[f"dCagr_{b}"] = x["cagr"] - y["cagr"]
            out[f"dMaxDd_{b}"] = x["maxDd"] - y["maxDd"]
        sub = stats(net_x, rf, "2011-01", hi) if hi >= "2011-01" else None
        if sub:
            out["post2011"] = {"cagr": sub["cagr"], "sharpe": sub["sharpe"], "maxDd": sub["maxDd"],
                               "dCagr_MKT": sub["cagr"] - stats(base["MKT"], rf, "2011-01", hi)["cagr"],
                               "dCagr_S1": sub["cagr"] - stats(base["S1"], rf, "2011-01", hi)["cagr"]}
        return out

    def esumm(net_x: pd.Series) -> dict:
        x = stats(net_x, cash)
        y, s = stats(enet["SPY"], cash), stats(enet["S1"], cash)
        p = stats(net_x, cash, "2011-01", E_END)
        return {**x, "dCagr_SPY": x["cagr"] - y["cagr"], "dMaxDd_SPY": x["maxDd"] - y["maxDd"],
                "dSharpe_S1": x["sharpe"] - s["sharpe"], "post2011Cagr": p["cagr"],
                "post2011dCagr_SPY": p["cagr"] - stats(enet["SPY"], cash, "2011-01", E_END)["cagr"],
                "post2011dCagr_S1": p["cagr"] - stats(enet["S1"], cash, "2011-01", E_END)["cagr"]}

    X: dict = {}
    EX: dict = {}

    def add(name: str, label: str, fn_kf=None, fn_etf=None, W_kf=None, W_etf=None):
        row = {"label": label}
        if fn_kf is not None or W_kf is not None:
            Wk = W_kf if W_kf is not None else U.weights(hold, fn_kf)
            row["kf"] = summ(U.run(hold, Wk))
            row["kf"]["turnover"] = U.turnover(hold, Wk)
        if fn_etf is not None or W_etf is not None:
            We = W_etf if W_etf is not None else EU.weights(ehold, fn_etf)
            row["etf"] = esumm(EU.run(ehold, We))
        X[name] = row

    nb = lambda s: (s == False).where(s.notna())  # noqa: E731,E712
    # X1
    add("X1_bear12", "熊市回看 12 个月", switch(nb(st["bear12"]), pk), e_switch(nb(e_st["bear12"]), e_pk))
    add("X1_bear36", "熊市回看 36 个月", switch(nb(st["bear36"]), pk), e_switch(nb(e_st["bear36"]), e_pk))
    add("X1_bearEW", "熊市时改持等权", switch(c1_state, pk, other={s: 1 / 11 for s in SECTORS}),
        e_switch(e_c1, e_pk, other={s: 1 / 9 for s in ETFS}))
    add("X1_bearCash", "熊市时改持国库券", switch(c1_state, pk, other={"CASH": 1.0}), e_switch(e_c1, e_pk, other={"CASH": 1.0}))

    def dm_state(mk: pd.Series, bear: pd.Series) -> pd.Series:
        v6 = mk.rolling(6, min_periods=6).std(ddof=1)
        thr = expanding_prior_median(v6, 60)
        hv = (v6 > thr)
        crash = bear.astype(float).copy()
        has = thr.notna() & v6.notna()
        crash[has] = ((bear[has] == 1) & hv[has]).astype(float)
        crash[bear.isna()] = np.nan
        return (crash == 0).where(crash.notna())

    add("X1_bearHighVol", "熊市且高波动才暂停（Daniel–Moskowitz）", switch(dm_state(mkt, st["bear24"]), pk),
        e_switch(dm_state(spy, e_st["bear24"]), e_pk))
    # X2
    add("X2_ma6", "均线 6 个月", switch(st["ma6"], pk), e_switch(e_st["ma6"], e_pk))
    add("X2_ma12", "均线 12 个月", switch(st["ma12"], pk), e_switch(e_st["ma12"], e_pk))
    add("X2_upOnly", "反向：强势才轮动", switch(st["ma10"], pk, invert=True), e_switch(e_st["ma10"], e_pk, invert=True))

    def ma_cash(state):
        return lambda h: {"CASH": 1.0} if state.loc[prev(h)] == 1 else {"MKT": 1.0}

    add("X2_maTiming", "参照：跌破均线持国库券、其余大盘（纯均线择时）", ma_cash(st["ma10"]),
        lambda h: {"CASH": 1.0} if e_st["ma10"].loc[prev(h)] == 1 else {"SPY": 1.0})
    # X3 离散度
    disp = mom.std(axis=1, ddof=1)
    thr = expanding_prior_median(disp, 120)
    hi_disp = ((disp >= thr) | thr.isna()).astype(float)
    lo_disp = ((disp < thr) | thr.isna()).astype(float)
    e_disp = e_mom.std(axis=1, ddof=1)
    e_thr = expanding_prior_median(e_disp, 120)
    e_hi = ((e_disp >= e_thr) | e_thr.isna()).astype(float)
    e_lo = ((e_disp < e_thr) | e_thr.isna()).astype(float)
    add("X3_dispHigh", "离散度高才轮动", switch(hi_disp, pk), e_switch(e_hi, e_pk))
    add("X3_dispLow", "反向：离散度低才轮动", switch(lo_disp, pk), e_switch(e_lo, e_pk))

    def avg_corr(r: pd.DataFrame, n: int = 36) -> pd.Series:
        out = {}
        a = r.to_numpy()
        for i, t in enumerate(r.index):
            if i + 1 < n:
                out[t] = np.nan
                continue
            c = np.corrcoef(a[i + 1 - n:i + 1].T)
            out[t] = float(c[np.triu_indices_from(c, 1)].mean())
        return pd.Series(out)

    cor = avg_corr(kf)
    cthr = expanding_prior_median(cor, 120)
    lo_cor = ((cor < cthr) | cthr.isna()).astype(float)
    ecor = avg_corr(e_sec)
    ecthr = expanding_prior_median(ecor, 120)
    e_locor = ((ecor < ecthr) | ecthr.isna()).astype(float)
    add("X3_corrLow", "板块相关低才轮动（36 个月）", switch(lo_cor, pk), e_switch(e_locor, e_pk))
    # X4 宏观档位（1950-02–2023-10）
    thold = list(kf.loc["1950-02":END].index)
    tier = D["tier"]
    defensive = tier.isin(["lean-defense", "defense"]).astype(float)
    base_t = {"S1": net["S1"].loc[thold], "MKT": net["MKT"].loc[thold]}
    Wt1 = U.weights(thold, switch(defensive, pk))
    def4 = picks_top(mom[DEF4], 2)

    def def_fn(h):
        return {s: 0.5 for s in def4[prev(h)]} if defensive.loc[prev(h)] == 1 else {"MKT": 1.0}

    Wt2 = U.weights(thold, def_fn)
    X["X4_tierDefRotate"] = {"label": "宏观偏防守 / 防守时轮动（1950–2023）", "kf": summ(U.run(thold, Wt1), "1950-02", END, base_t)}
    X["X4_tierDef4"] = {"label": "宏观偏防守 / 防守时持防守 4 板块动量前 2（1950–2023）", "kf": summ(U.run(thold, Wt2), "1950-02", END, base_t)}
    X["X4_tierDefRotate"]["kf"]["defMonths"] = int(sum(defensive.loc[prev(h)] == 1 for h in thold))
    X["X4_tierDefRotate"]["kf"]["turnover"] = U.turnover(thold, Wt1)
    X["X4_tierDef4"]["kf"]["turnover"] = U.turnover(thold, Wt2)
    X["X4_tierDefRotate"]["kf"]["window"] = X["X4_tierDef4"]["kf"]["window"] = ["1950-02", END]
    X["X4_tierDefRotate"]["kf"]["baseline1950"] = {k: stats(v, rf, "1950-02", END) for k, v in base_t.items()}
    # X5 低波双筛
    def lowvol_sel(r: pd.DataFrame, mo: pd.DataFrame) -> dict:
        v36 = r.rolling(36, min_periods=36).std(ddof=1)
        out = {}
        for t in mo.index:
            row = mo.loc[t]
            if row.isna().any():
                continue
            top5 = ranked(row)[:5]
            if v36.loc[t].isna().any():
                out[t] = ranked(row)[:3]
                continue
            vv = v36.loc[t]
            base = sorted(top5)
            out[t] = sorted(base, key=lambda s: vv[s])[:3]
        return out

    lv, elv = lowvol_sel(kf, mom), lowvol_sel(e_sec, e_mom)
    add("X5_momLowVol", "动量前 5 中取低波 3 个", rot(lv), lambda h: {s: 1 / 3 for s in elv[prev(h)]})
    # X6 短期反转
    def rev_sel(r: pd.DataFrame, mo: pd.DataFrame) -> dict:
        out = {}
        for t in mo.index:
            row = mo.loc[t]
            if row.isna().any():
                continue
            order = ranked(row)
            hot = ranked(r.loc[t])[0]
            top = order[:3]
            if hot in top:
                top = [s for s in order if s != hot][:3]
            out[t] = top
        return out

    rv, erv = rev_sel(kf, mom), rev_sel(e_sec, e_mom)
    add("X6_skipHot", "前 3 里剔除上月涨幅最大者", rot(rv), lambda h: {s: 1 / 3 for s in erv[prev(h)]})
    # X7 渐进
    add("X7_core50", "一半大盘 + 一半动量", lambda h: {"MKT": 0.5, **{s: 0.5 / 3 for s in pk[prev(h)]}},
        lambda h: {"SPY": 0.5, **{s: 0.5 / 3 for s in e_pk[prev(h)]}})

    def partial_W(Uv: Universe, hh: list[str], target: np.ndarray, step: float = 1 / 3) -> np.ndarray:
        Rz = np.nan_to_num(Uv.R.loc[hh].to_numpy(), nan=0.0)
        Wp = np.zeros_like(target)
        Wp[0] = target[0]
        for i in range(1, len(hh)):
            d = Wp[i - 1] * (1 + Rz[i - 1])
            d = d / d.sum()
            Wp[i] = d + (target[i] - d) * step
        return Wp

    add("X7_partial", "每月只向目标走 1/3", W_kf=partial_W(U, hold, W["S1"]), W_etf=partial_W(EU, ehold, EW_["S1"]))

    def volscale_W(Uv: Universe, hh: list[str], sW: np.ndarray, mW: np.ndarray, mcol: str, target: float = 0.06) -> np.ndarray:
        # 主动毛收益序列：用全部可得持有月（hh 的前面不足 12 个月时 a = 1）
        Rz = np.nan_to_num(Uv.R.loc[hh].to_numpy(), nan=0.0)
        act = (sW * Rz).sum(axis=1) - Rz[:, Uv.assets.index(mcol)]
        out = np.zeros_like(sW)
        for i in range(len(hh)):
            if i < 12:
                a = 1.0
            else:
                sd = np.std(act[i - 12:i], ddof=1) * np.sqrt(12)
                a = min(1.0, target / sd) if sd > 0 else 1.0
            out[i] = (1 - a) * mW[i] + a * sW[i]
        return out

    add("X7_volScale", "主动部分按跟踪波动缩放（目标 6%）", W_kf=volscale_W(U, hold, W["S1"], W["MKT"], "MKT"),
        W_etf=volscale_W(EU, ehold, EW_["S1"], EW_["SPY"], "SPY"))
    # X8 双动量
    r12 = ret_n(kf, 12)
    rf12 = ret_n(rf, 12)
    e_r12 = ret_n(e_sec, 12)
    cash12 = ret_n(cash.loc["1999-01":], 12)

    def dual(sel, r12_, rf12_):
        def f(h):
            t = prev(h)
            w = {}
            for s in sel[t]:
                k = s if r12_.loc[t, s] > rf12_.loc[t] else "CASH"
                w[k] = w.get(k, 0) + 1 / 3
            return w
        return f

    add("X8_dual", "双动量：板块 12 个月收益须高于国库券", dual(pk, r12, rf12), dual(e_pk, e_r12, cash12))
    # X10 早熊
    early = ((st["ma10"] == 1) & (st["ret24"] >= 0)).astype(float).where(st["ma10"].notna() & st["ret24"].notna())
    e_early = ((e_st["ma10"] == 1) & (e_st["ret24"] >= 0)).astype(float).where(e_st["ma10"].notna() & e_st["ret24"].notna())
    add("X10_earlyBear", "跌破均线且过去 24 个月仍 ≥ 0 才轮动", switch(early, pk), e_switch(e_early, e_pk))
    # X11 成本
    cost_sens = {}
    for c in (0.0, 0.003):
        nets_c = {k: U.run(hold, W[k], c) for k in ("S1", "C1", "C2", "EW")}
        cost_sens[str(c)] = {k: {"cagr": stats(v, rf)["cagr"], "sharpe": stats(v, rf)["sharpe"],
                                 "dCagr_MKT": stats(v, rf)["cagr"] - table["MKT"]["full"]["cagr"],
                                 "dSharpe_S1": stats(v, rf)["sharpe"] - stats(nets_c["S1"], rf)["sharpe"]}
                             for k, v in nets_c.items()}
    # X9 美元趋势（1978-01–2023-10）
    eq, fx = D["eq"], D["fx"]
    for_ret = eq.mean(axis=1)  # 13 国等权（每月再平衡）
    chold = list(pd.period_range("1978-01", END, freq="M").astype(str))
    assert not eq.loc["1977-01":END].isna().any().any() and not fx.loc["1976-01":END].isna().any().any()
    dsig = np.log(fx / fx.shift(12)).mean(axis=1)
    CR = pd.DataFrame({"US": mkt, "FOR": for_ret}).assign(CASH=rf)
    CU = Universe(CR, {}, 0.002, rf)

    def dollar_fn(h):
        v = dsig.loc[prev(h)]
        return {"US": 1.0} if v > 0.05 else ({"FOR": 1.0} if v < -0.05 else {"US": 0.5, "FOR": 0.5})

    m12 = pd.DataFrame({"US": mom_121(mkt.to_frame("US"))["US"], "FOR": mom_121(for_ret.dropna().to_frame("FOR"))["FOR"]})

    def mom_fn(h):
        t = prev(h)
        return {"US": 1.0} if m12.loc[t, "US"] >= m12.loc[t, "FOR"] else {"FOR": 1.0}

    cw = {"dollar": CU.weights(chold, dollar_fn), "half": CU.weights(chold, lambda h: {"US": 0.5, "FOR": 0.5}),
          "us": CU.weights(chold, lambda h: {"US": 1.0}), "mom": CU.weights(chold, mom_fn)}
    cnet = {k: CU.run(chold, w) for k, w in cw.items()}
    X["X9_dollar"] = {"label": "美元趋势明确才切换美国 / 海外（1978–2023）",
                      "rows": {k: {**{p: stats(v, rf, lo, hi) for p, lo, hi in [("full", "1978-01", END), ("post2002", "2002-01", END), ("post2014", "2014-01", END)]},
                                   "turnover": CU.turnover(chold, cw[k])} for k, v in cnet.items()},
                      "monthsUS": int(sum(dsig.loc[prev(h)] > 0.05 for h in chold)),
                      "monthsFOR": int(sum(dsig.loc[prev(h)] < -0.05 for h in chold))}
    # X12 状态分组：S1 相对 MKT 月超额
    exc = net["S1"] - net["MKT"]

    def grp(state: pd.Series, name_on: str, name_off: str, hh=hold) -> dict:
        s = pd.Series({h: state.loc[prev(h)] for h in hh})
        out = {}
        for nm, mask in ((name_on, s == 1), (name_off, s == 0)):
            e = exc.loc[[h for h in hh if mask.loc[h]]]
            out[nm] = {"months": int(len(e)), "meanMonthly": float(e.mean()), "annualized": float(e.mean() * 12)}
        return out

    X["X12_states"] = {"label": "S1 相对大盘的月超额按状态分组（描述）",
                       "bear24": grp(st["bear24"], "熊市（24 个月为负）", "非熊市"),
                       "ma10": grp(st["ma10"], "跌破十个月均线", "均线之上"),
                       "disp": grp(hi_disp, "离散度高", "离散度低"),
                       "tier": grp(defensive, "宏观偏防守 / 防守", "其余档位", thold),
                       "early": grp(early, "早熊（跌破均线且 24 个月 ≥ 0）", "其余")}
    # 按年代的 S1 − MKT 与 C 的差（描述）
    decades = {}
    for d0 in range(1930, 2030, 10):
        lo, hi = (f"{d0}-01" if d0 > 1930 else START), min(f"{d0 + 9}-12", END)
        decades[str(d0)] = {k: stats(net[k], rf, lo, hi)["cagr"] for k in ("S1", "MKT", "C1", "C2", "EW")}

    def pack(nets_: dict, idx: list[str]) -> dict:
        return {"months": idx, **{k: [round(float(v), 8) for v in (1 + s).cumprod().to_numpy()] for k, s in nets_.items()}}

    out = {
        "study": "L-073 轮动族发散再研究", "prereg": "03a6ffdf", "inputs": D["inputs"],
        "windows": {"main": [START, END, len(hold)], "etf": [E_START, E_END, len(ehold)], "kfLockboxCut": LOCK_START},
        "main": {"table": table, "turnover": turn, "rotateMonths": rot_months},
        "lag": {"stats": lag, "mkt": mkt_lag},
        "placebo": placebo, "g5": g5,
        "etf": {"table": etable, "turnover": eturn, "current": e_cur},
        "gates": gates, "verdict": verdict,
        "explore": X, "costSens": cost_sens, "decades": decades,
        "series": {"kf": pack({k: net[k] for k in ("S1", "MKT", "C1", "C2")}, hold),
                   "etf": pack({k: enet[k] for k in ("S1", "SPY", "C1", "C2")}, ehold)},
    }
    (HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    for k in ("S1", "EW", "MKT", "C1", "C2"):
        t = table[k]["full"]
        print(f"{k:4s} cagr {t['cagr']:.4f} mdd {t['maxDd']:.4f} sh {t['sharpe']:.3f} turn {turn[k]:.2f}  post2011 cagr {table[k]['post2011']['cagr']:.4f}")
    for k in ("S1", "EW", "SPY", "C1", "C2"):
        t = etable[k]["full"]
        print(f"ETF {k:4s} cagr {t['cagr']:.4f} mdd {t['maxDd']:.4f} sh {t['sharpe']:.3f} post2011 {etable[k]['post2011']['cagr']:.4f}")
    print("lag", {k: (round(v['cagr'], 4), round(v['maxDd'], 4), round(v['sharpe'], 3)) for k, v in lag.items()}, mkt_lag["cagr"], mkt_lag["maxDd"])
    print("placebo", placebo)
    print("g5", g5)
    print("gates", gates)
    print("verdict", verdict)
    print("rot months", rot_months, "etf current", e_cur)


if __name__ == "__main__":
    main()
