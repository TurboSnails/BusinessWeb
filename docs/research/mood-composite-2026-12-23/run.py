"""L-160 主结果与只报告项。用法（research-py 目录，PYTHONPATH=.）：.venv/bin/python ../docs/research/mood-composite-2026-12-23/run.py [--blind]
--blind：把收益随机打乱后跑通流程，只看笔数，不看真实结果。"""
from __future__ import annotations

import hashlib
import json
import subprocess
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
ROOT, REL, OLD = HERE.parents[2], "docs/research/mood-composite-2026-12-23", "docs/research/short-term-theme-2026-12-23"
sys.path.insert(0, str(ROOT / OLD))
import engine  # noqa: E402  L-159 已冻结的逐笔引擎
from signals import Signals  # noqa: E402

import features as F  # noqa: E402
import ledger as L  # noqa: E402

CODE = [f"{REL}/{x}" for x in ("PLAN.md", "features.py", "ledger.py", "run.py")] + [f"{OLD}/{x}" for x in ("engine.py", "lib.py", "signals.py")]
LO, HI, SPLIT, HOLD, PAST, DAYS = pd.Timestamp("2010-01-04"), pd.Timestamp("2023-09-28"), pd.Timestamp("2017-01-01"), 3, 250, 242
BLIND = "--blind" in sys.argv


def frozen() -> str:
    git = lambda *a: subprocess.run(["git", *a], cwd=ROOT, capture_output=True, text=True)
    for p in CODE:
        if git("cat-file", "-e", f"origin/main:{p}").returncode:
            raise SystemExit(f"还没有冻结：{p}")
    if git("diff", "--quiet", "origin/main", "--", *CODE).returncode:
        raise SystemExit("还没有冻结：代码或计划与 origin/main 不同")
    return git("log", "-1", "--format=%H", "origin/main", "--", *CODE).stdout.strip()


def infer(u: np.ndarray, stat: float) -> tuple[float, float]:
    """u：均值为 0 的影响值（全交易日）。HAC t（带宽 20）与圆形移动块重抽样单侧 p（块长 21，9999 次）。"""
    n, B, K = len(u), L.LAG, L.BLOCK
    v = u @ u / n + 2 * sum((1 - q / (B + 1)) * (u[q:] @ u[:-q]) / n for q in range(1, B + 1))
    st = np.random.default_rng(L.SEED).integers(0, n, (L.DRAWS, n // K + 1))
    cs, ln = np.r_[0.0, np.cumsum(np.r_[u, u[:K]])], np.r_[np.full(n // K, K), n - n // K * K]
    m = (cs[st + ln] - cs[st]).sum(1) / n
    return float(stat / np.sqrt(max(v, 1e-30) / n)), float((1 + (m >= stat).sum()) / (L.DRAWS + 1))


# ---------------------------------------------------------------- H1：同一篮子，按阶段定仓，比同样平均仓位多赚多少
def h1(q: pd.Series, b: pd.Series, cal: pd.DatetimeIndex, shift: bool = True) -> dict:
    """统计量 = cov(q, b) / q̄（只在有篮子的日子上算）。推断放回完整日历：缺篮子的日子影响值记 0，按有效日比例放大。"""
    x, y = q.reindex(cal).to_numpy(float), b.reindex(cal).to_numpy(float)
    v = np.isfinite(x) & np.isfinite(y)
    n, m = len(cal), int(v.sum())
    qb, bb = x[v].mean(), y[v].mean()
    e = (x[v] - qb) * (y[v] - bb)
    stat = e.mean() / qb
    u = np.zeros(n)
    u[v] = ((e - e.mean()) / qb - (x[v] - qb) * stat / qb) * n / m
    t, p = infer(u, stat)
    out = {"n_days": m, "n_cal": n, "last_day": str(cal[v][-1].date()), "avg_q": qb, "gain": stat, "t": t, "p_boot": p, "net_all": bb, "net_weighted": float(x[v] @ y[v] / x[v].sum())}
    if shift:
        assert np.isfinite(x).all(), "平移要求每个交易日都有仓位"
        sim = []
        for k in range(60, n - 59):
            z = np.roll(x, k)[v]
            sim.append(z @ (y[v] - bb) / m / z.mean())
        out["p_shift"] = float((1 + (np.array(sim) >= stat).sum()) / (len(sim) + 1))
    return out


# ---------------------------------------------------------------- H2：市场等权按阶段定仓，对照 = 自己过去 250 日的平均仓位
def h2(q: pd.Series, M: pd.DataFrame, mult: float = 1.0, etf: float | None = None, shift: bool = True) -> dict:
    """两臂都是「同一个等权组合放几成」，只对总仓位的变化收费；组合内部换股与权重漂移不收费（两臂相同假设）。样本按信号日取。"""
    w = q.reindex(M.index).shift(1)
    wb = w.shift(1).rolling(PAST, min_periods=PAST).mean()
    cb, cs = (M["cb"] + (mult - 1) * M["slip"], M["cs"] + (mult - 1) * M["slip"]) if etf is None else (M["cb"] * 0 + etf, M["cs"] * 0 + etf)
    leg = lambda v: v.diff().clip(lower=0) * cb - v.diff().clip(upper=0) * cs
    sig = pd.Series(M.index, M.index).shift(1)
    k = (sig >= LO) & (sig <= HI) & M["r"].notna()
    D = pd.DataFrame({"w": w, "wb": wb, "cw": leg(w), "cb": leg(wb), "r": M["r"], "b": cb, "s": cs})[k]
    D = D.dropna()
    x = ((D["w"] - D["wb"]) * D["r"] - D["cw"] + D["cb"]).to_numpy()
    own = (D["w"] * D["r"] - D["cw"]).to_numpy()
    t, p = infer(x - x.mean(), x.mean())
    out = {"n_days": len(x), "n_missing": int(k.sum() - len(D)), "first_signal": str(sig[D.index[0]].date()), "last_signal": str(sig[D.index[-1]].date()),
           "gain_ann": x.mean() * DAYS, "t": t, "p_boot": p, "resid_pos": float((D["w"] - D["wb"]).mean()), "avg_w": float(D["w"].mean()),
           "turn_ann": float(D["w"].diff().abs().sum() / len(x) * DAYS), "own": L.path_stats(own, DAYS), "hold": L.path_stats(D["r"].to_numpy(), DAYS),
           "fixed": L.path_stats((D["wb"] * D["r"] - D["cb"]).to_numpy(), DAYS)}
    if shift:
        a, c, r, fb, fs, n = *(D[z].to_numpy() for z in ("w", "wb", "r", "b", "s")), len(D)

        def val(j: int) -> float:
            """整段错开 j 天后重算：换仓费按落到的那一天的费率收，接缝也收。"""
            z = 0.0
            for v, sg in ((np.roll(a, j), 1), (np.roll(c, j), -1)):
                dv = v - np.roll(v, 1)
                z += sg * (v * r - np.maximum(dv, 0) * fb + np.minimum(dv, 0) * fs).mean()
            return z
        real, sim = val(0), np.array([val(j) for j in range(60, n - 59)])
        out["p_shift"] = float((1 + (sim >= real).sum()) / (len(sim) + 1))
    return out


def baskets(E: engine.Engine, pick: np.ndarray, off: int, H: int, late: int = 0) -> pd.DataFrame:
    """每个信号日等权篮子，至少 5 只只按信号日判：net 只算买得进的（一只都买不进则缺）；net0 买不进记 0；ex 减同类对照。
    late=1：名单和资格仍按信号日，晚一天买、晚一天卖，成交重判。"""
    rows = {}
    for t in range(pick.shape[0]):
        i = t + off
        if E.days[i] < LO or i + late + 1 + H + engine.WAIT > E.last:
            continue
        j = np.where(E.P.elig[i] & pick[t])[0]
        if len(j) < 5:
            continue
        _, n1, _, st = E.legs(np.full(len(j), i + late), j, i + late + 1 + H)
        assert np.isfinite(n1).all()
        fill = st != 1
        lb = E.lab[i, j]
        d = n1 - np.where(lb >= 0, E.control(i, H)[lb], np.nan) if not late else np.full(len(j), np.nan)
        some = np.isfinite(d) & fill
        rows[E.days[i]] = (n1[fill].mean() if fill.any() else np.nan, n1.mean(), d[some].mean() if some.any() else np.nan, len(j), fill.mean())
    return pd.DataFrame.from_dict(rows, orient="index", columns=["net", "net0", "ex", "n", "fill"])


def market(E: engine.Engine) -> pd.DataFrame:
    """r[i] = i 日开盘 → i+1 日开盘。成分 = i-1 日合格且 i 日能成交的；持有中停牌的留在组合里直到复牌（最多 250 日）。
    停牌日按前一日的最近收盘估值，所以停牌前最后一天的涨跌、复牌时的跳变都计入。"""
    live = np.isfinite(E.o)
    px = np.where(live, E.o, np.vstack([np.full(E.o.shape[1], np.nan), E.close_ff[:-1]]))
    T = len(E.days)
    r, cb, cs, sl, nn = (np.full(T, np.nan) for _ in range(5))
    m, wait = np.zeros(E.o.shape[1], bool), np.zeros(E.o.shape[1], int)
    for i in range(1, E.last):
        wait = np.where(live[i], 0, wait + 1)
        m = (E.P.elig[i - 1] & live[i]) | (m & ~live[i] & (wait <= PAST))
        k = m & np.isfinite(px[i]) & np.isfinite(px[i + 1])
        if k.sum() > 100:
            r[i], sl[i], nn[i] = (px[i + 1, k] / px[i, k] - 1).mean(), np.nanmean(E.slip[i, k & live[i]]), (k & ~live[i]).sum() / k.sum()
            cb[i], cs[i] = E.rb[i] + sl[i], E.rs[i] + sl[i]
    return pd.DataFrame({"r": r, "cb": cb, "cs": cs, "slip": sl, "halted": nn}, index=E.days)


def switch(level: pd.Series, hi: float = 60, lo: float = 40) -> pd.Series:
    s, c = [], 0.0
    for x in level:
        c = c if not np.isfinite(x) else 1.0 if x >= hi else 0.0 if x <= lo else c
        s.append(c)
    return pd.Series(s, level.index)


def ridge(R: pd.DataFrame, r: pd.Series) -> pd.Series:
    """每年第一个交易日重估；训练截到 s-10；18 个特征（9 项分位 + 各自 3 日变化）；预测高于当年模型过去 250 日预测的中位数为开。"""
    X = pd.concat([R, R.diff(3).add_suffix("_d")], axis=1)
    lr = np.log1p(r.reindex(X.index))
    y = (lr.shift(-1) + lr.shift(-2) + lr.shift(-3)).to_numpy()          # t+1 开盘 → t+4 开盘
    A, good = X.to_numpy(float), X.notna().all(axis=1).to_numpy()
    out = np.full(len(X), np.nan)
    yr = X.index.year
    for a in range(2010, 2024):
        idx = np.where(yr == a)[0]
        tr = np.where(good & np.isfinite(y))[0]
        tr = tr[tr <= idx[0] - 10]
        if len(tr) < 750:
            continue
        mu, sd = A[tr].mean(0), A[tr].std(0)
        Z = (A[tr] - mu) / sd
        k = Z.shape[1]
        beta = np.linalg.solve(Z.T @ Z + 3 * k * 99 * np.eye(k), Z.T @ (y[tr] - y[tr].mean()))
        pr = np.where(good, np.nan_to_num((A - mu) / sd) @ beta, np.nan)
        for t in idx:
            w = pr[t - PAST:t]
            if np.isfinite(pr[t]) and np.isfinite(w).sum() > 200:
                out[t] = float(pr[t] > np.nanmedian(w))
    return pd.Series(out, X.index).ffill()                                 # 个别日子特征缺失，沿用前一天的判断


def record(res: dict) -> None:
    """每条按自己的持有期、执行和对照登记，不套用首板事件的默认口径。"""
    from factorlab.guard import TrialLedger, stable_hash
    src = hashlib.sha256("".join((ROOT / c).read_text() for c in CODE if c.endswith(".py")).encode()).hexdigest()
    c1 = {"engine": "L-159 engine.py", "H": HOLD, "execution": "t+1 open, exit t+4 open", "control": "同一篮子、同样平均仓位（cov/均值）", "universe": "popular() ∩ 交易池"}
    c2 = {"engine": "L-160 run.py h2", "H": "daily", "execution": "t+1 open → t+2 open", "control": "自己过去 250 日平均仓位", "universe": "交易池等权，组合内部换股不收费"}
    c3 = {"engine": "描述", "H": "1/3/5/10", "execution": "t+1 open", "control": "无", "universe": "交易池等权与 popular()"}
    rows = [("H1", c1, res["H1"], "primary"), ("H2", c2, res["H2"], "primary")]
    for n, v in res["report"].items():
        if "H1" in v:
            rows += [(f"{n}·H1", c1, v["H1"], "report"), (f"{n}·H2", c2, v["H2"], "report")]
        else:
            rows.append((n, c1 | {"H": 1, "execution": "t+1 open, exit t+2 open", "universe": "first_board() ∩ 交易池"} if n.startswith("首板") else c3, v, "report"))
    for n, cfg, v, which in rows:
        pr = {"rule": n, "which": which, "stage_weight": F.WEIGHT}
        TrialLedger().append("cn", {"event": "evaluate", "mode": "all", "factor": f"L160_{n}", "family": "L160-mood", "motivation": "用户点名 2026-12-23：短线情绪综合算法",
                                    "source_hash": src, "params": pr, "params_hash": stable_hash(pr, 64), "config": cfg, "config_hash": stable_hash(cfg, 64), "trial_id": f"L160_{n}-{stable_hash([pr, cfg])}",
                                    "stats": json.loads(json.dumps(v, default=float)), "note": "docs/research/mood-composite-2026-12-23/PLAN.md；全部为探索"})


def main() -> None:
    tag = "BLIND" if BLIND else frozen()
    f = F.load()
    sc = F.score(f)
    q = sc["stage"].map(F.WEIGHT)
    S, E = Signals(), engine.Engine("all")
    off = int(E.pos([S.days[0]])[0])
    loc = pd.DataFrame(S.popular(), columns=S.codes).reindex(columns=E.codes)
    pop = baskets(E, loc.eq(True).to_numpy(), off, HOLD)
    late = baskets(E, loc.eq(True).to_numpy(), off, HOLD, 1)
    fb = baskets(E, pd.DataFrame(S.first_board(), columns=S.codes).reindex(columns=E.codes).eq(True).to_numpy(), off, 1)
    M = market(E)
    if BLIND:
        rng = np.random.default_rng(0)
        for D in (pop, late, fb):
            D[["net", "net0", "ex"]] = D[["net", "net0", "ex"]].to_numpy()[rng.permutation(len(D))]
        g = M["r"].notna().to_numpy()
        M.loc[g, "r"] = rng.permutation(M.loc[g, "r"].to_numpy())
    cal = E.days[(E.days >= LO) & (E.days <= pop.index[-1])]
    one = lambda w, y, shift=False: h1(w, y, cal, shift)
    idx = (1 + M["r"].fillna(0)).cumprod().shift(1)                      # i 日开盘可知的市场净值
    ma20 = (idx > idx.rolling(20).mean()).astype(float)
    m5 = switch(F.pct(idx.pct_change(5)).reindex(f.index))
    bench = m5
    before, after, no15 = pop.index < SPLIT, pop.index >= SPLIT, pop.index.year != 2015
    res: dict = {"tag": tag}
    # 主结果
    a = one(q, pop["net"], True)
    a |= {"front": one(q, pop["net"][before])["gain"], "back": one(q, pop["net"][after])["gain"], "no2015": one(q, pop["net"][no15])["gain"],
          "late": one(q, late["net"])["gain"], "with_unfilled": one(q, pop["net0"])["gain"], "ex_ctrl": one(q, pop["ex"])["gain"],
          "basket_n": float(pop["n"].mean()), "fill": float(pop["fill"].mean())}
    d = pd.concat([pop["net"], q, ma20.reindex(q.index)], axis=1, keys=["b", "q", "m"]).dropna()
    beta = np.linalg.lstsq(np.c_[np.ones(len(d)), d["q"], d["m"]], d["b"], rcond=None)[0]
    a["beta_q_given_ma20"], a["ma20_itself"] = float(beta[1]), one(ma20.reindex(q.index), pop["net"])["gain"]
    b, bm = h2(q, M), h2(bench, M, shift=False)
    assert (b["n_days"], b["last_signal"], b["n_missing"], bm["n_missing"]) == (bm["n_days"], bm["last_signal"], 0, 0)      # 同一段日期
    cut = lambda m: h2(q, M.assign(r=M["r"].where(m)), shift=False)["gain_ann"]
    b |= {"front": cut(M.index < SPLIT), "back": cut(M.index >= SPLIT), "no2015": cut(M.index.year != 2015), "late": h2(q.shift(1), M, shift=False)["gain_ann"],
          "slip2": h2(q, M, 2.0, shift=False)["gain_ann"], "etf": h2(q, M, etf=0.001, shift=False)["gain_ann"], "bench_m5": bm["gain_ann"], "own_mean_ann": b["own"]["mean_day"] * DAYS, "bench_own_mean_ann": bm["own"]["mean_day"] * DAYS, "halted": float(M["halted"].mean())}
    res["H1"], res["H2"] = a, b
    p = {"H1": max(a["p_boot"], a["p_shift"]), "H2": max(b["p_boot"], b["p_shift"])}
    first, second = sorted(p, key=p.get)
    holm = {first: p[first] <= 0.025, second: p[first] <= 0.025 and p[second] <= 0.05}
    g1 = {"主读数>0": a["gain"] > 0, "t≥2.25": a["t"] >= 2.25, "Holm": holm["H1"], "前后段都>0": min(a["front"], a["back"]) > 0, "去 2015>0": a["no2015"] > 0, "晚一天>0": a["late"] > 0, "含买不进同号": a["with_unfilled"] > 0}
    g2 = {"主读数>0": b["gain_ann"] > 0, "t≥2.25": b["t"] >= 2.25, "Holm": holm["H2"], "前后段都>0": min(b["front"], b["back"]) > 0, "去 2015>0": b["no2015"] > 0, "晚一天>0": b["late"] > 0,
          "滑点翻倍>0": b["slip2"] > 0, "高于市场 5 日涨跌基准": b["gain_ann"] > b["bench_m5"] and b["own_mean_ann"] > b["bench_own_mean_ann"]}
    res["verdict"] = {k: {"p": p[k], "gates": g, "pass": all(g.values())} for k, g in (("H1", g1), ("H2", g2))}
    # 只报告
    rep: dict = {}
    lm = np.log1p(M["r"])
    fwd = pd.DataFrame({h: np.expm1(sum(lm.shift(-k) for k in range(1, h + 1))) for h in (1, 3, 5, 10)}).reindex(sc.index)
    k = (sc.index >= LO) & (sc.index <= HI)
    st = sc["stage"][k]
    rep["四阶段"] = {s: {"days": int((st == s).sum()), **{f"mkt{h}": float(fwd[h][k][st == s].mean()) for h in fwd}, "mkt_vol1": float(fwd[1][k][st == s].std()),
                      "pop_net": float(pop["net"].reindex(st.index[st == s]).mean()), "pop_ex": float(pop["ex"].reindex(st.index[st == s]).mean()), "fb_net": float(fb["net"].reindex(st.index[st == s]).mean()),
                      "fb_ex": float(fb["ex"].reindex(st.index[st == s]).mean())} for s in F.STAGES}
    lvl = switch(sc["S"])
    up = sc["stage"].map({"冰点": 0.0, "修复": 1.0, "活跃": 1.0, "退潮": 0.0})      # 与正式规则同一个 10 分转向
    rules = {"只看高低": lvl, "只看升降": up, "滚动岭回归": ridge(F.ranks(f), M["r"]), "市场在 20 日线上": ma20.reindex(q.index), "市场 5 日涨跌": m5.reindex(q.index)}
    rules |= {f"去掉{g}": F.score(f, g)["stage"].map(F.WEIGHT) for g in F.GROUPS}
    for n, w in rules.items():
        rep[n] = {"H1": one(w, pop["net"]), "H2": h2(w, M, shift=False)}
    rep["首板次日 1 天"] = one(q, fb["net"])
    c0 = pd.Timestamp("2020-08-24")
    c1 = f.index[f.index.searchsorted(c0) + 60]
    rep["剔除创业板换制后 60 日"] = {"H1": one(q, pop["net"][(pop.index < c0) | (pop.index >= c1)]), "H2": h2(q, M.assign(r=M["r"].where((M.index <= c0) | (M.index > c1))), shift=False)}
    R = F.ranks(f)
    for c in ("zb", "amt5_share", "tov5_level"):
        R[c] = F.pct(f[c])
    y3 = fwd[3]
    rep["单项与之后 3 天"] = {c: {"市场": float(R[c][k].corr(y3[k], method="spearman")), "人气股": float(R[c][k].corr(pop["net"].reindex(R.index)[k], method="spearman"))} for c in R} | {"综合分": {"市场": float(sc["S"][k].corr(y3[k], method="spearman")), "人气股": float(sc["S"][k].corr(pop["net"].reindex(sc.index)[k], method="spearman"))}}
    res["report"] = rep
    if BLIND:
        print({x: (res[x]["n_days"], round(res[x].get("avg_q", res[x].get("avg_w")), 3)) for x in ("H1", "H2")}, {n: v["H1"]["n_days"] for n, v in rep.items() if "H1" in v}, "末日", a["last_day"], b["last_signal"], "H2 残余仓位", round(b["resid_pos"], 3), "年换手", round(b["turn_ann"], 1), "篮子", round(a["basket_n"]), round(a["fill"], 3))
        print("打乱后 p", p)
        return
    (HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1, default=float))
    record(res)
    print(json.dumps({x: res[x] for x in ("H1", "H2", "verdict")}, ensure_ascii=False, indent=1, default=float))


if __name__ == "__main__":
    main()
