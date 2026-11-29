"""L-065 启动型板块（从后面往上爬）：按 SPEC.md 计算 E1 / E2，对照 EW、MKT、L-037 S1。

用法：cd research-py && uv run python ../docs/research/sector-early-climb-2026-11-29/run.py
"""

from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
PROC = (HERE / "inputs/processed").resolve()
FF = REPO / "docs/research/trend-1871-2026-11-26/inputs/ff-factors.json"
SECTORS = ["BusEq", "Chems", "Durbl", "Enrgy", "Hlth", "Manuf", "Money", "NoDur", "Shops", "Telcm", "Utils"]
ETFS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"]
START, END = "1927-07", "2026-09"
H1_END, H2_START = "1976-12", "1977-01"
POST = "2000-01"
E_START, E_END, E_CUR = "2000-01", "2026-09", "2026-10"
TOP = 3
MIN_SHIFT = 24
EXPECTED_SHA = {
    "kf12_vw.csv": "4f27d815bb156593389e18ac8e18fb8eee964fa9a59d7ff4c2cbd71eb2231e46",
    "etf_month_end_adjclose.csv": "5dd292cad9a6273998a8fdfa5a11e55d3ac5f147ee3cde4a9a2379538c498cfb",
    "ff-factors.json": "018909a848fe11e6439f7799e2b4d989783f92b763de06d8191be288a2a629e8",
}


def load() -> tuple[pd.DataFrame, pd.Series, pd.Series, pd.DataFrame, dict]:
    sha = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in sorted(PROC.glob("*.csv"))}
    sha["ff-factors.json"] = hashlib.sha256(FF.read_bytes()).hexdigest()
    for k, v in EXPECTED_SHA.items():
        assert sha[k] == v, (k, sha[k], v)
    kf = pd.read_csv(PROC / "kf12_vw.csv", dtype={"month": str}).set_index("month")[SECTORS] / 100
    ff = json.loads(FF.read_text())
    mkt = pd.Series({m: (a + b) / 100 for m, a, b in ff["rows"]})
    rf = pd.Series({m: b / 100 for m, a, b in ff["rows"]})
    px = pd.read_csv(PROC / "etf_month_end_adjclose.csv", dtype={"month": str}).set_index("month")
    etf = (px / px.shift(1) - 1).iloc[1:]
    return kf, mkt, rf, etf, sha


def cumret(r: pd.DataFrame | pd.Series, n: int, skip_last: int = 0) -> pd.DataFrame | pd.Series:
    """过去 n 期累计收益；skip_last=1 时为 t−(n−1)…t−1（与 L-037 的 12−1 相同：shift(1)/shift(n)）。"""
    idx = (1 + r).cumprod()
    if isinstance(r, pd.Series):
        base = pd.Series([1.0], index=["base"])
        idx = pd.concat([base, idx])
        out = idx.shift(skip_last) / idx.shift(n) - 1
        return out.drop(index="base")
    base = pd.DataFrame([[1.0] * r.shape[1]], columns=r.columns, index=["base"])
    idx = pd.concat([base, idx])
    out = idx.shift(skip_last) / idx.shift(n) - 1
    return out.drop(index="base")


def cross_rank_desc(x: pd.DataFrame) -> pd.DataFrame:
    """1 = 最强。并列按列名 ASCII 打破。"""
    cols = list(x.columns)
    out = pd.DataFrame(np.nan, index=x.index, columns=cols)
    for t in x.index:
        row = x.loc[t]
        if row.isna().any():
            continue
        vals = row.to_numpy()
        base = sorted(range(len(cols)), key=lambda i: cols[i])
        order = sorted(base, key=lambda i: -vals[i])
        ranks = np.empty(len(cols))
        for rnk, i in enumerate(order, start=1):
            ranks[i] = rnk
        out.loc[t] = ranks
    return out


def above_ma10(r: pd.DataFrame) -> pd.DataFrame:
    idx = (1 + r).cumprod()
    return idx >= idx.rolling(10, min_periods=10).mean()


def pick_with_fill(score: pd.DataFrame, pool: pd.DataFrame, top: int = TOP) -> tuple[pd.DataFrame, pd.Series]:
    """在 pool 内按 score 取前 top；不足则等权合格者，剩余权重均分给全部列（EW 填充）。返回权重与填充权重。"""
    cols = list(score.columns)
    w = pd.DataFrame(0.0, index=score.index, columns=cols)
    fill = pd.Series(0.0, index=score.index)
    for t in score.index:
        sc = score.loc[t]
        pl = pool.loc[t]
        if sc.isna().any() or pl.isna().any():
            w.loc[t] = np.nan
            fill.loc[t] = np.nan
            continue
        elig = [c for c in cols if bool(pl[c])]
        if not elig:
            w.loc[t] = 1.0 / len(cols)
            fill.loc[t] = 1.0
            continue
        base = sorted(elig, key=lambda c: c)
        order = sorted(base, key=lambda c: -float(sc[c]))
        chosen = order[:top]
        k = len(chosen)
        for c in chosen:
            w.loc[t, c] = 1.0 / top
        if k < top:
            rem = 1.0 - k / top
            w.loc[t] = w.loc[t] + rem / len(cols)
            fill.loc[t] = rem
    return w, fill


def select_s1(r: pd.DataFrame) -> pd.DataFrame:
    mom = cumret(r, 12, skip_last=1)
    cols = list(r.columns)
    out = pd.DataFrame(np.nan, index=mom.index, columns=cols)
    for t in mom.index:
        row = mom.loc[t]
        if row.isna().any():
            continue
        vals = row.to_numpy()
        base = sorted(range(len(cols)), key=lambda i: cols[i])
        order = sorted(base, key=lambda i: -vals[i])
        out.loc[t] = 0.0
        out.loc[t, [cols[i] for i in order[:TOP]]] = 1.0
    return out


def evaluate(w: pd.DataFrame, r: pd.DataFrame, cost: float, fee: float) -> pd.Series:
    R = r.loc[w.index, w.columns].to_numpy()
    W = w.to_numpy()
    gross = (W * R).sum(axis=1)
    tc = np.zeros(len(w))
    for t in range(1, len(w)):
        drift = W[t - 1] * (1 + R[t - 1])
        drift = drift / drift.sum()
        tc[t] = cost * np.abs(W[t] - drift).sum()
    feev = fee / 12 * (W[:, [c != "CASH" for c in w.columns]].sum(axis=1))
    return pd.Series(gross - tc - feev, index=w.index)


def turnover(w: pd.DataFrame, r: pd.DataFrame) -> float:
    R = r.loc[w.index, w.columns].to_numpy()
    W = w.to_numpy()
    t_ = [0.0]
    for t in range(1, len(w)):
        drift = W[t - 1] * (1 + R[t - 1])
        drift = drift / drift.sum()
        t_.append(np.abs(W[t] - drift).sum() / 2)
    return float(np.mean(t_) * 12)


def stats(net: pd.Series, rf: pd.Series, lo=None, hi=None) -> dict:
    x = net.loc[lo:hi]
    ex = x - rf.reindex(x.index)
    nav = (1 + x).cumprod()
    return {
        "n": len(x),
        "sharpe": float(ex.mean() / ex.std(ddof=1) * np.sqrt(12)),
        "cagr": float(nav.iloc[-1] ** (12 / len(x)) - 1),
        "vol": float(x.std(ddof=1) * np.sqrt(12)),
        "maxDd": float((nav / np.maximum.accumulate(np.maximum(nav, 1.0)) - 1).min()),
    }


def cmp(c: pd.Series, b: pd.Series, rf: pd.Series, periods) -> dict:
    out = {}
    for name, lo, hi in periods:
        x, y = stats(c, rf, lo, hi), stats(b, rf, lo, hi)
        out[name] = {"cand": x, "bench": y, "dS": x["sharpe"] - y["sharpe"], "dCagr": x["cagr"] - y["cagr"]}
    return out


def holm(ps: dict) -> dict:
    order = sorted(ps, key=ps.get)
    out, run = {}, 0.0
    for i, k in enumerate(order):
        run = max(run, min(1.0, ps[k] * (len(order) - i)))
        out[k] = run
    return out


def build_e1(r: pd.DataFrame, use_ma: bool = True, score_mode: str = "climb") -> tuple[pd.DataFrame, pd.Series, dict]:
    mom12 = cumret(r, 12, skip_last=1)
    mom3 = cumret(r, 3, skip_last=0)
    r12 = cross_rank_desc(mom12)
    r3 = cross_rank_desc(mom3)
    climb = r12 - r3
    ma = above_ma10(r)
    # 并列时用 mom3 作次级键：把 mom3 缩到很小加到主分数
    if score_mode == "climb":
        score = climb + mom3 * 1e-6
    else:
        score = (mom3 - mom12) + mom3 * 1e-6
    pool = (r12 >= 4) & (mom3 > 0)
    if use_ma:
        pool = pool & ma
    # 对齐到三者都有值的月份
    ok = mom12.notna().all(axis=1) & mom3.notna().all(axis=1) & ma.notna().all(axis=1)
    pool = pool.where(ok, other=np.nan)
    score = score.where(ok, other=np.nan)
    pool_bool = pool.where(ok, other=False).astype(bool)
    w, fill = pick_with_fill(score, pool_bool)
    meta = {
        "avgEligible": float(pool_bool.sum(axis=1).loc[ok].mean()) if ok.any() else float("nan"),
        "avgFill": float(fill.loc[ok].mean()) if ok.any() else float("nan"),
        "monthsOk": int(ok.sum()),
    }
    return w, fill, meta


def build_e2(r: pd.DataFrame, mkt: pd.Series, use_median: bool = True) -> tuple[pd.DataFrame, pd.Series, dict]:
    ret12 = cumret(r, 12, skip_last=0)
    ret3 = cumret(r, 3, skip_last=0)
    mkt_a = mkt.reindex(r.index)
    mkt3 = cumret(mkt_a, 3, skip_last=0)
    rs3 = ret3.sub(mkt3, axis=0)
    ma = above_ma10(r)
    if use_median:
        med = ret12.median(axis=1)
        pos = ret12.lt(med, axis=0)
    else:
        r12 = cross_rank_desc(ret12)
        pos = r12 >= 4
    pool = pos & (rs3 > 0) & ma
    ok = ret12.notna().all(axis=1) & ret3.notna().all(axis=1) & ma.notna().all(axis=1) & mkt3.notna()
    pool = pool.where(ok, other=np.nan)
    score = rs3.where(ok, other=np.nan)
    pool_bool = pool.where(ok, other=False).astype(bool)
    w, fill = pick_with_fill(score, pool_bool)
    meta = {
        "avgEligible": float(pool_bool.sum(axis=1).loc[ok].mean()) if ok.any() else float("nan"),
        "avgFill": float(fill.loc[ok].mean()) if ok.any() else float("nan"),
        "monthsOk": int(ok.sum()),
    }
    return w, fill, meta


def placebo_p(w: pd.DataFrame, rr: pd.DataFrame, ew: pd.Series, rf: pd.Series, cost: float, fee: float) -> dict:
    hold = w.index
    base_s = stats(ew, rf)["sharpe"]
    dS = stats(evaluate(w, rr, cost, fee), rf)["sharpe"] - base_s
    W0 = w.to_numpy()
    vals = []
    for kk in range(MIN_SHIFT, len(hold) - MIN_SHIFT + 1):
        ws = pd.DataFrame(np.roll(W0, kk, axis=0), index=hold, columns=w.columns)
        vals.append(stats(evaluate(ws, rr, cost, fee), rf)["sharpe"] - base_s)
    vals = np.array(vals)
    return {
        "dS": float(dS),
        "pUpper": float(((vals >= dS - 1e-12).sum() + 1) / (len(vals) + 1)),
        "shifts": len(vals),
        "median": float(np.median(vals)),
        "p95": float(np.quantile(vals, 0.95)),
    }


def package(net, ew, mk, rf, w, rr, cost, fee, periods, hold):
    out = {
        "vsEW": cmp(net, ew, rf, periods),
        "vsMKT": cmp(net, mk, rf, periods),
        "turnoverPerYear": turnover(w, rr),
        "picks": {c: int(w[c].gt(1e-12).sum()) for c in w.columns},
    }
    wd = w.shift(1).dropna(how="all")
    # 晚一个月：持有月从第二个开始，信号再延迟一月 → 相对原 w 再 shift 1（合计相对信号 shift 2）
    # 主权重已是信号.shift(1)；delay = 信号.shift(2) = 主权重.shift(1)
    delay_w = w.shift(1).loc[hold[1:]]
    out["delay"] = cmp(evaluate(delay_w, rr, cost, fee), ew.loc[hold[1:]], rf, [("full", hold[1], END)])["full"]
    return out


def main() -> None:
    kf, mkt, rf, etf, sha = load()
    kf = kf.loc[:END]
    hold = kf.loc[START:END].index
    assert len(hold) == 1191
    rr = kf.assign(MKT=mkt, CASH=rf)
    COST, FEE = 0.001, 0.001
    ew_w = pd.DataFrame(1 / len(SECTORS), index=hold, columns=SECTORS)
    ew = evaluate(ew_w, rr, COST, FEE)
    mk = evaluate(pd.DataFrame({"MKT": 1.0}, index=hold), rr, COST, 0.0003)
    periods = [
        ("full", START, END),
        ("half1", START, H1_END),
        ("half2", H2_START, END),
        ("post2000", POST, END),
        ("post1977", H2_START, END),
        ("post2011", "2011-01", END),
    ]

    # L-037 S1 对照
    s1_sel = select_s1(kf)
    s1_w = (s1_sel.shift(1).loc[hold] / TOP)
    s1_net = evaluate(s1_w, rr, COST, FEE)

    specs = {}
    e1_w_raw, e1_fill, e1_meta = build_e1(kf, use_ma=True, score_mode="climb")
    e2_w_raw, e2_fill, e2_meta = build_e2(kf, mkt, use_median=True)
    specs["E1"] = {"raw": e1_w_raw, "fill": e1_fill, "meta": e1_meta}
    specs["E2"] = {"raw": e2_w_raw, "fill": e2_fill, "meta": e2_meta}

    res, nets, weights = {}, {}, {}
    for k, sp in specs.items():
        w = sp["raw"].shift(1).loc[hold]
        assert not w.isna().any().any(), k
        net = evaluate(w, rr, COST, FEE)
        nets[k] = net
        weights[k] = w
        m = package(net, ew, mk, rf, w, rr, COST, FEE, periods, hold)
        m["meta"] = sp["meta"]
        m["avgFillHold"] = float(sp["fill"].shift(1).loc[hold].mean())
        m["vsS1"] = cmp(net, s1_net, rf, periods)
        m["placebo"] = placebo_p(w, rr, ew, rf, COST, FEE)
        res[k] = m

    adj = holm({k: res[k]["placebo"]["pUpper"] for k in res})
    for k in res:
        m = res[k]
        m["placebo"]["pHolm"] = adj[k]
        e, km = m["vsEW"], m["vsMKT"]
        g = {
            "G1": e["full"]["dS"] > 0 and adj[k] <= 0.05,
            "G2": e["half1"]["dS"] > 0 and e["half2"]["dS"] > 0,
            "G3": e["post2000"]["dS"] > 0,
            "G4": km["full"]["dS"] > 0 and km["post2000"]["dS"] > 0,
            "G5": m["delay"]["dS"] > 0,
            "G6": None,  # filled after ETF
        }
        m["gates"] = g
        # 当前入选：看信号月 END 的 raw（未 shift）
        raw = specs[k]["raw"].loc[END]
        m["current"] = [c for c in SECTORS if raw[c] > 1.0 / TOP - 1e-12 and raw[c] >= 1.0 / TOP - 1e-9]
        # 更稳：权重大于均权填充的部分
        m["current"] = [c for c in SECTORS if specs[k]["raw"].loc[END, c] >= 1.0 / TOP - 1e-12]

    # ETF
    ehold = etf.loc[E_START:E_END].index
    assert len(ehold) == 321
    er = etf.assign(CASH=rf.reindex(etf.index))
    e_ew = evaluate(pd.DataFrame(1 / 9, index=ehold, columns=ETFS), er, 0.0005, 0.0)
    e_spy = evaluate(pd.DataFrame({"SPY": 1.0}, index=ehold), er, 0.0005, 0.0)
    EP = [("full", E_START, E_END), ("post2011", "2011-01", E_END)]
    etf_r = etf.loc["1999-01":, ETFS]
    etf_mkt = etf.loc["1999-01":, "SPY"]

    e1e_w, _, e1e_meta = build_e1(etf_r, use_ma=True, score_mode="climb")
    e2e_w, _, e2e_meta = build_e2(etf_r, etf_mkt, use_median=True)
    for k, raw_w, meta in (("E1", e1e_w, e1e_meta), ("E2", e2e_w, e2e_meta)):
        w = raw_w.shift(1).loc[ehold]
        assert not w.isna().any().any(), k
        net = evaluate(w, er, 0.0005, 0.0)
        res[k]["etf"] = {
            "vsEW9": cmp(net, e_ew, rf, EP),
            "vsSPY": cmp(net, e_spy, rf, EP),
            "turnoverPerYear": turnover(w, er),
            "meta": meta,
            "current": [c for c in ETFS if raw_w.loc[E_CUR, c] >= 1.0 / TOP - 1e-12],
        }
        res[k]["gates"]["G6"] = (
            res[k]["etf"]["vsEW9"]["full"]["dS"] > 0 and res[k]["etf"]["vsSPY"]["full"]["dS"] > 0
        )
        g = res[k]["gates"]
        # 探索：只报告门槛是否字面满足，不裁定采用
        res[k]["gatesPassCount"] = sum(1 for v in g.values() if v)
        res[k]["note"] = "探索，不判定"

    # S1 摘要对照
    s1_pack = package(s1_net, ew, mk, rf, s1_w, rr, COST, FEE, periods, hold)

    # 探索变体
    explore = {}
    for name, kwargs in (
        ("E1_noMA", {"use_ma": False, "score_mode": "climb"}),
        ("E1_deltaMom", {"use_ma": True, "score_mode": "delta"}),
    ):
        rw, _, meta = build_e1(kf, **kwargs)
        w = rw.shift(1).loc[hold]
        net = evaluate(w, rr, COST, FEE)
        explore[name] = {"vsEW": cmp(net, ew, rf, periods[:4]), "vsS1": cmp(net, s1_net, rf, periods[:4]), "meta": meta}

    rw, _, meta = build_e2(kf, mkt, use_median=False)
    w = rw.shift(1).loc[hold]
    net = evaluate(w, rr, COST, FEE)
    explore["E2_rank12ge4"] = {"vsEW": cmp(net, ew, rf, periods[:4]), "vsS1": cmp(net, s1_net, rf, periods[:4]), "meta": meta}

    for top in (2,):
        # TOP=2：临时改 pick
        def build_top2(builder):
            # reuse by re-picking — patch via local TOP
            pass

        # E1 top2
        mom12 = cumret(kf, 12, skip_last=1)
        mom3 = cumret(kf, 3, skip_last=0)
        r12 = cross_rank_desc(mom12)
        r3 = cross_rank_desc(mom3)
        climb = r12 - r3 + mom3 * 1e-6
        ma = above_ma10(kf)
        pool = ((r12 >= 4) & (mom3 > 0) & ma).fillna(False).astype(bool)
        ok = mom12.notna().all(axis=1) & mom3.notna().all(axis=1)
        pool = pool & ok.to_numpy()[:, None]
        rw, fill = pick_with_fill(climb.where(ok, other=np.nan), pool, top=2)
        w = rw.shift(1).loc[hold]
        net = evaluate(w, rr, COST, FEE)
        explore["E1_top2"] = {"vsEW": cmp(net, ew, rf, periods[:4]), "vsS1": cmp(net, s1_net, rf, periods[:4]),
                              "avgFill": float(fill.shift(1).loc[hold].mean())}

    for c in (0.0, 0.003):
        explore[f"cost{c}"] = {
            k: cmp(evaluate(weights[k], rr, c, FEE), evaluate(ew_w, rr, c, FEE), rf, periods[:4]) for k in weights
        }

    out = {
        "study": "L-065",
        "inputSha256": sha,
        "main": res,
        "S1ref": {
            "vsEW": s1_pack["vsEW"],
            "vsMKT": s1_pack["vsMKT"],
            "turnoverPerYear": s1_pack["turnoverPerYear"],
            "delay": s1_pack["delay"],
        },
        "explore": explore,
        "series": {
            "months": list(hold),
            "E1": nets["E1"].round(10).tolist(),
            "E2": nets["E2"].round(10).tolist(),
            "S1": s1_net.round(10).tolist(),
            "EW": ew.round(10).tolist(),
            "MKT": mk.round(10).tolist(),
        },
    }
    (HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=2, default=float) + "\n", encoding="utf-8")

    for k in ("E1", "E2"):
        m = res[k]
        print(k, "gates", m["gates"], "pass", m["gatesPassCount"], "turn", round(m["turnoverPerYear"], 2),
              "elig", round(m["meta"]["avgEligible"], 2), "fill", round(m["avgFillHold"], 3))
        for b in ("vsEW", "vsMKT", "vsS1"):
            print("  ", b, {p: (round(v["dS"], 3), round(v["cand"]["sharpe"], 3), round(v["bench"]["sharpe"], 3), round(v["dCagr"], 4))
                            for p, v in m[b].items()})
        print("   placebo", {kk: (round(vv, 4) if isinstance(vv, float) else vv) for kk, vv in m["placebo"].items()},
              "delay", round(m["delay"]["dS"], 3))
        print("   etf", {b: {p: round(v["dS"], 3) for p, v in m["etf"][b].items()} for b in ("vsEW9", "vsSPY")},
              "cur", m["etf"]["current"], "kf", m["current"])
    print("S1ref", {p: round(v["dS"], 3) for p, v in s1_pack["vsEW"].items()})
    for k, v in explore.items():
        if "vsEW" in v:
            print("explore", k, {p: round(x["dS"], 3) for p, x in v["vsEW"].items()})
        else:
            print("explore", k, {s: {p: round(x["dS"], 3) for p, x in vv.items()} for s, vv in v.items()})


if __name__ == "__main__":
    main()
