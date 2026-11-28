"""L-059 冻结前诊断（REVIEW-1 必改 3、5、6、7、8、9、11、12 与前推门槛 c）。

只用信号数据（交易所份额重建的上交所 / 沪深宽基资金、沪深 300 价格指数「截至触发日」、factorlab 跌停标志截至 2023-10-31）、
交易日历和**模拟收益**；不读 H00300 全收益，不读任何触发日之后的真实价格用于评估。
    cd research-py && uv run python ../docs/research/etf-flow-signal-cn-2026-11-28/diag.py
输出：同目录 diag-results.json
"""
from __future__ import annotations

import csv
import glob
import json
import math
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
DER = ROOT / "data-raw/etf-flow-signal-cn/derived"
SEED = 20261128
NSIM = 2000
CASH = 0.015 / 252
FEE = 0.002 / 252
COST = 0.001
MU = 0.08 / 252                 # 模拟漂移（同 L-057）
SIG = 0.24 / math.sqrt(252)     # 年化 24%（REVIEW-1 必改 3）
ALPHA, BETA = 0.08, 0.90
HOLD, LOW, HIGH = 20, 0.8, 1.0
F5_TH, R5_TH = 0.02, -0.03
W1 = ("2014-01-02", "2023-10-31")
HALF = (("2014-01-02", "2018-12-31"), ("2019-01-02", "2023-10-31"))
W2 = ("2023-11-01", "2026-11-27")
THETAS = [-0.03 - 0.005 * i for i in range(11)]   # −3.0% … −8.0%


# ---------------------------------------------------------------- 数据
def load_idx():
    m = {}
    for f in sorted(glob.glob(str(ROOT / "data-raw/lowvol-core-cn/raw/perf-000300-full-*.json"))):
        rows = json.load(open(f))["data"]
        st = min(r["tradeDate"] for r in rows)
        for r in rows:
            if r["tradeDate"] == st and st.endswith("0101"):
                continue
            m[f"{r['tradeDate'][:4]}-{r['tradeDate'][4:6]}-{r['tradeDate'][6:]}"] = float(r["close"])
    return m


def load_agg(name):
    return {r["date"]: {k: float(v) for k, v in r.items() if k != "date"} for r in csv.DictReader(open(DER / name))}


idx = load_idx()
agg2 = load_agg("daily-agg.csv")
agg1 = load_agg("daily-agg-v1.csv")
dates = sorted(d for d in agg2 if d in idx)
assert dates[0] == "2012-01-05" and dates[-1] == "2026-11-27"
N = len(dates)
D = np.array(dates)
P_real = np.array([idx[d] for d in dates])


def series(agg, fk, ak):
    return np.array([agg[d][fk] for d in dates]), np.array([agg[d][ak] for d in dates])


F_sh, A_sh = series(agg2, "broad_sh_flow", "broad_sh_aum_prev")
F_sh1, A_sh1 = series(agg1, "broad_sh_flow", "broad_sh_aum_prev")
F_all, A_all = series(agg2, "broad_flow", "broad_aum_prev")


def f5_of(F, A):
    out = np.full(N, np.nan)
    c = np.concatenate([[0.0], np.cumsum(F)])
    for i in range(4, N):
        if A[i - 4] > 0:
            out[i] = (c[i + 1] - c[i - 4]) / A[i - 4]
    return out


def r5_of(P):
    out = np.full(P.shape, np.nan)
    out[..., 5:] = P[..., 5:] / P[..., :-5] - 1
    return out


f5_sh, f5_sh1, f5_all = f5_of(F_sh, A_sh), f5_of(F_sh1, A_sh1), f5_of(F_all, A_all)
r5_real = r5_of(P_real)


def win_mask(w):
    return (D >= w[0]) & (D <= w[1])


M1, MH1, MH2, M2 = win_mask(W1), win_mask(HALF[0]), win_mask(HALF[1]), win_mask(W2)


# ---------------------------------------------------------------- 仓位
def weights(trig, lag=2):
    """trig[i]=t 日收盘后触发 → 目标仓位 target[i] = 1 若 i − last ≤ 19；返回「承担第 j 日收益」的仓位 w[j] = target[j − lag]。
    lag=2：t 日决策、t+1 日收盘调仓、t+2 日起承担收益（V2 用 lag=3）。支持二维（模拟 × 日）。"""
    trig = np.atleast_2d(trig)
    S, n = trig.shape
    idxs = np.where(trig, np.arange(n)[None, :], -10**9)
    last = np.maximum.accumulate(idxs, axis=1)
    target = np.where(np.arange(n)[None, :] - last < HOLD, HIGH, LOW)
    w = np.full((S, n), LOW)
    w[:, lag:] = target[:, :-lag]
    return w


def episodes_of(trig_days_idx):
    eps, last = [], None
    for i in trig_days_idx:
        if last is None or i - last >= 20:
            eps.append(i)
        last = i
    return eps


def trig_of(f5, r5, f5_th=F5_TH, r5_th=R5_TH):
    return (f5 >= f5_th) & (r5 <= r5_th)


# ---------------------------------------------------------------- 评估（向量化：S × T）
def port(w, r):
    """w, r: S×T（同一窗口）；成本记在成交日（承担新仓位前一日）。"""
    dw = np.abs(np.diff(w, axis=1))
    cost = np.zeros_like(w)
    cost[:, :-1] = COST * dw
    return w * (r - FEE) + (1 - w) * CASH - cost


def bstar(w, r):
    k = w.mean(axis=1, keepdims=True)
    return k * (r - FEE) + (1 - k) * CASH, k[:, 0]


def sharpe(x):
    ex = x - CASH
    return ex.mean(axis=1) / ex.std(axis=1, ddof=1) * math.sqrt(252)


def mdd(x):
    nav = np.cumprod(1 + x, axis=1)
    return (nav / np.maximum.accumulate(nav, axis=1) - 1).min(axis=1)


def zigzag(nav, th=0.20):
    """20% 交替峰谷：返回 [(peak_i, trough_i)]；窗口末仍在熊市则截至末日。"""
    out, mode, pk, tr = [], "up", 0, 0
    for i in range(1, len(nav)):
        if mode == "up":
            if nav[i] > nav[pk]:
                pk = i
            elif nav[i] <= nav[pk] * (1 - th):
                mode, tr = "down", i
        else:
            if nav[i] < nav[tr]:
                tr = i
            elif nav[i] >= nav[tr] * (1 + th):
                out.append((pk, tr)); mode, pk = "up", i
    if mode == "down":
        out.append((pk, tr))
    return out


def loss_ratio(c, b, b100):
    """L = Σ 候选同区间跌幅 ÷ Σ 对照同区间跌幅（区间按 B100 划分）。"""
    segs = zigzag(np.cumprod(1 + b100))
    if not segs:
        return np.nan
    nc, nb = np.cumprod(1 + c), np.cumprod(1 + b)
    num = sum(nc[t] / nc[p] - 1 for p, t in segs)
    den = sum(nb[t] / nb[p] - 1 for p, t in segs)
    return num / den if den < 0 else np.nan


def evaluate(w_full, r_full, mask):
    """返回 dict of arrays（S,）：dS, sig_ratio, mdd_diff (C − B*), sharpe_c, sharpe_b。"""
    w, r = w_full[:, mask], r_full[:, mask]
    c = port(w, r)
    b, k = bstar(w, r)
    return {"dS": sharpe(c) - sharpe(b), "sig": c.std(axis=1, ddof=1) / b.std(axis=1, ddof=1),
            "mdd_diff": mdd(c) - mdd(b), "k": k, "c": c, "b": b}


def placebo_p(w_full, r_full, mask):
    w, r = w_full[:, mask], r_full[:, mask]
    T = w.shape[1]
    ks = [k * 21 for k in range(1, T // 21 + 1) if (k * 21) % T != 0]
    c0 = port(w, r); b0, _ = bstar(w, r)
    actual = sharpe(c0) - sharpe(b0)
    cnt = np.zeros(w.shape[0])
    for s in ks:
        ws = np.roll(w, s, axis=1)
        c = port(ws, r); b, _ = bstar(ws, r)
        cnt += (sharpe(c) - sharpe(b)) >= actual
    return (1 + cnt) / (1 + len(ks)), len(ks)


def loo_flags(w_full, r_full, mask, trig_full):
    """集中度降级：去掉贡献最大的一段后夏普差 < 0，或单段贡献 > 总超额的 50%。逐模拟循环（只对需要的路径）。"""
    S = w_full.shape[0]
    flag = np.zeros(S, bool)
    widx = np.flatnonzero(mask)
    for s in range(S):
        w = w_full[s].copy(); r = r_full[s]
        tdays = np.flatnonzero(trig_full[s])
        # 每个承担收益日归属于决定它的最近一次触发所在的段
        eps = episodes_of(list(tdays))
        if not eps:
            continue
        ep_id = np.full(N, -1)
        last_trig = -10**9; cur_ep = -1; e_ptr = 0
        target_ep = np.full(N, -1)
        for i in range(N):
            if e_ptr < len(eps) and i == eps[e_ptr]:
                cur_ep = e_ptr; e_ptr += 1
            if trig_full[s, i]:
                last_trig = i
            if i - last_trig < HOLD:
                target_ep[i] = cur_ep
        ep_id[2:] = target_ep[:-2]
        ww, rr, ee = w[widx], r[widx], ep_id[widx]
        k = ww.mean()
        ex_days = (ww - k) * (rr - FEE - CASH)
        tot = ex_days.sum() - COST * np.abs(np.diff(ww)).sum()
        contrib = {}
        for e in np.unique(ee[(ee >= 0) & (ww == HIGH)]):
            contrib[e] = ((1 - k) * (rr[(ee == e) & (ww == HIGH)] - FEE - CASH)).sum()
        if not contrib:
            continue
        emax = max(contrib, key=contrib.get)
        w2 = ww.copy(); w2[(ee == emax) & (ww == HIGH)] = LOW
        ev = evaluate(w2[None, :], rr[None, :], np.ones(len(ww), bool))
        if ev["dS"][0] < 0 or (tot > 0 and contrib[emax] > 0.5 * tot):
            flag[s] = True
    return flag


# ---------------------------------------------------------------- 一、真实信号的描述（不涉及收益）
res = {"meta": {"seed": SEED, "nsim": NSIM, "mu_annual": 0.08, "sigma_annual": 0.24, "garch": {"alpha": ALPHA, "beta": BETA},
                "windows": {"W1": W1, "H1": HALF[0], "H2": HALF[1], "W2": W2}, "dates": [dates[0], dates[-1], N]}}

trig_v2 = trig_of(f5_sh, r5_real)
trig_v1 = trig_of(f5_sh1, r5_real)


def describe_trig(trig, label):
    out = {}
    for wn, m in [("W1", M1), ("H1", MH1), ("H2", MH2), ("W2", M2)]:
        td = np.flatnonzero(trig & m)
        eps = episodes_of(list(np.flatnonzero(trig)))
        eps_w = [e for e in eps if m[e]]
        w = weights(trig)[0][m]
        Ew, Ew2 = w.mean(), (w ** 2).mean()
        out[wn] = {"trigger_days": int(len(td)), "episodes": len(eps_w), "p_full": round(float((w == HIGH).mean()), 4),
                   "E_w": round(float(Ew), 4), "jensen_sigma_ratio": round(float(math.sqrt(Ew2) / Ew), 4),
                   "switches": int((np.diff(w) != 0).sum())}
    return out


res["real_signal"] = {"C1_sh_v2": describe_trig(trig_v2, "v2"), "C1_sh_v1_residual_split": describe_trig(trig_v1, "v1")}
res["real_signal"]["v1_vs_v2_trigger_days_identical_W1"] = bool(np.array_equal(trig_v1 & M1, trig_v2 & M1))
res["real_signal"]["v1_vs_v2_trigger_days_identical_all"] = bool(np.array_equal(trig_v1, trig_v2))
res["real_signal"]["v1_vs_v2_trigger_day_diffs"] = int((trig_v1 != trig_v2).sum())

# 段长与触发日 f5 分布（W1）
eps_all = episodes_of(list(np.flatnonzero(trig_v2)))
ep_len = []
for j, e in enumerate(eps_all):
    nxt = eps_all[j + 1] if j + 1 < len(eps_all) else N
    ep_len.append(int(trig_v2[e:nxt].sum()))
w1_eps = [j for j, e in enumerate(eps_all) if M1[e]]
lens = [ep_len[j] for j in w1_eps]
res["real_signal"]["W1_episode_trigger_days"] = {"1": sum(1 for x in lens if x == 1), "2": sum(1 for x in lens if x == 2),
                                                 "3-6": sum(1 for x in lens if 3 <= x <= 6), ">=7": sum(1 for x in lens if x >= 7)}
fz = f5_sh[trig_v2 & M1]
res["real_signal"]["W1_trigger_f5"] = {"min": round(float(fz.min()), 4), "median": round(float(np.median(fz)), 4),
                                       "share_below_2.5pct": round(float((fz < 0.025).mean()), 3), "max": round(float(fz.max()), 3)}
# 2015 救市段（以 2015-06-23 为段首的一段）去掉后的覆盖
e15 = [e for e in eps_all if D[e] == "2015-06-23"]
if e15:
    j = eps_all.index(e15[0]); end = eps_all[j + 1] if j + 1 < len(eps_all) else N
    t2 = trig_v2.copy(); t2[e15[0]:end] = False
    res["real_signal"]["W1_without_2015_rescue_episode"] = describe_trig(t2, "x")["W1"]

# 二、价格对照 P(θ*)：W1 满仓占比最接近 C1；同样接近取更严
pC = res["real_signal"]["C1_sh_v2"]["W1"]["p_full"]
theta_tab = []
for th in THETAS:
    tp = r5_real <= th
    w = weights(tp)[0]
    theta_tab.append({"theta": round(th, 4), "p_full_W1": round(float((w[M1] == HIGH).mean()), 4),
                      "episodes_W1": len([e for e in episodes_of(list(np.flatnonzero(tp))) if M1[e]])})
best = min(theta_tab, key=lambda x: (abs(x["p_full_W1"] - pC), x["theta"]))
THETA = best["theta"]
wC = weights(trig_v2)[0]; wP = weights(r5_real <= THETA)[0]
both = ((wC == HIGH) & (wP == HIGH) & M1).sum()
res["price_control"] = {"theta_grid": theta_tab, "theta_star": THETA, "C1_p_full_W1": pC,
                        "overlap_full_days_W1": int(both), "C1_full_days_W1": int(((wC == HIGH) & M1).sum()),
                        "P_full_days_W1": int(((wP == HIGH) & M1).sum()),
                        "jensen_P": describe_trig(r5_real <= THETA, "P")}

# 三、稳健口径 V1（沪深合并）、V3（门槛 1.5% / 3%）、V2（t+2 执行）的信号覆盖
trig_all = trig_of(f5_all, r5_real)
mm = (D >= "2016-11-29") & (D <= W1[1])
a, b = trig_v2 & mm, trig_all & mm
res["robust_signal"] = {
    "V1_all_exchanges": describe_trig(trig_all, "all"),
    "V1_trigger_day_overlap_2016-11-29_to_2023-10": {"sh": int(a.sum()), "all": int(b.sum()), "both": int((a & b).sum())},
    "V3_f5_1.5pct": describe_trig(trig_of(f5_sh, r5_real, 0.015), "v3a"),
    "V3_f5_3pct": describe_trig(trig_of(f5_sh, r5_real, 0.03), "v3b"),
}
wv2 = weights(trig_v2, lag=3)[0][M1]
res["robust_signal"]["V2_tplus2"] = {"E_w_W1": round(float(wv2.mean()), 4)}

# 四、未核实条目：去掉核实清单里「需人工判读」的条目后 f5 是否跌破 2%（verify-jumps.json）
vj = json.load(open(HERE / "verify-jumps.json"))
unver = [it for it in vj["items"] if it["verdict"] != "无折算类公告：按真实申赎处理"]
res["verify_jumps"] = {"n_items": len(vj["items"]), "n_unverified": len(unver),
                       "trigger_f5_below_2pct_after_removing_unverified": 0 if not unver else None}

# 五、L-047 C1（跌停潮 ≥ 5% → t+2 至 t+21 降到 50%）与本 C1 的冲突（W1 内，L-047 数据截至 2023-10-31）
try:
    import pandas as pd
    SRC = ROOT / "research-py/factor-data/cn/prices.parquet"
    cols = ["date", "code", "close_adj", "amount", "limit_down", "is_st", "is_suspended"]
    d = pd.read_parquet(SRC, columns=cols, filters=[("date", ">=", pd.Timestamp("2012-01-01")), ("date", "<=", pd.Timestamp("2023-10-31"))])
    wd = {c: d.pivot(index="date", columns="code", values=c) for c in cols[2:]}
    px = wd["close_adj"].astype(float); amt = wd["amount"].astype(float)
    age = px.notna().cumsum()
    elig = (~wd["is_st"].fillna(False).astype(bool)) & (~wd["is_suspended"].fillna(False).astype(bool)) & (amt > 0) & (age > 60)
    ld = (wd["limit_down"].fillna(False).astype(bool) & elig).sum(1) / elig.sum(1)
    ld.index = [x.strftime("%Y-%m-%d") for x in ld.index]
    ldv = np.array([ld.get(x, np.nan) for x in dates])
    t47 = np.nan_to_num(ldv) >= 0.05
    e47 = np.ones(N)
    for i in np.flatnonzero(t47):
        e47[i + 2:min(N, i + 22)] = 0.5
    m = M1 & (D <= "2023-10-31")
    conflict = int(((e47 == 0.5) & (wC == HIGH) & m).sum())
    eps47 = [e for e in episodes_of(list(np.flatnonzero(t47))) if m[e]]
    eps59 = [e for e in eps_all if m[e]]
    near = sum(1 for e in eps59 if any(abs(e - x) <= 5 for x in eps47))
    res["L047_conflict_W1"] = {"days_L047_50pct_and_L059_100pct": conflict, "L047_reduced_days_W1": int(((e47 == 0.5) & m).sum()),
                               "L059_full_days_W1": int(((wC == HIGH) & m).sum()), "L047_episodes_W1": len(eps47),
                               "L059_episodes_W1": len(eps59), "L059_episode_starts_within_5d_of_L047_episode_start": near,
                               "note": "L-047 首次触发口径按 20 个交易日分段；数据为 factorlab cn prices 截至 2023-10-31 的跌停标志，未读收益"}
except Exception as e:  # noqa: BLE001
    res["L047_conflict_W1"] = {"error": str(e)}


# ---------------------------------------------------------------- 六、模拟
rng = np.random.default_rng(SEED)


def sim_iid(S):
    return MU + SIG * rng.standard_normal((S, N))


def sim_garch(S, burn=250):
    var_l = SIG ** 2
    omega = var_l * (1 - ALPHA - BETA)
    z = rng.standard_normal((S, N + burn))
    v = np.full(S, var_l); eps = np.zeros(S)
    out = np.empty((S, N + burn))
    for t in range(N + burn):
        v = omega + ALPHA * eps ** 2 + BETA * v
        eps = np.sqrt(v) * z[:, t]
        out[:, t] = eps
    return out[:, burn:]          # 冲击 ε（不含漂移）


def tiers(rs):
    """按 PREREG v2 第七节把各条件合成结论。rs: dict of arrays。返回 tier 数组：3 未证伪、2 部分成立、1 不稳定、0 不通过。"""
    G1 = (rs["dS"] >= rs["g1_th"]) & (rs["dS_h1"] >= 0) & (rs["dS_h2"] >= 0)
    G2 = rs["sig"] <= 1.00
    G3 = (rs["mdd_diff"] >= -0.01) & ~(rs["L"] > 1.00)
    G4 = rs["p"] <= 0.10
    G5 = (rs["mdd_diff_h1"] >= -0.01) & (rs["mdd_diff_h2"] >= -0.01)
    fail = (rs["dS"] < 0) | (rs["sig"] >= 1.03) | (rs["mdd_diff"] < -0.02)
    degrade = rs["loo"] | rs["price_deg"] | rs["v1_deg"] | rs["v2_deg"] | rs["v3_deg"]
    t = np.where(G1 & G2 & G3 & G4 & G5 & ~degrade, 3, np.where(G1 & G2, 2, 1))
    t = np.where(rs["w2_veto"], np.minimum(t, 1), t)
    t = np.where(fail, 0, t)
    return t, {"G1": G1, "G2": G2, "G3": G3, "G4": G4, "G5": G5, "fail": fail, "degrade": degrade}


def run_scenario(name, kind, h1=None, g1_th=0.05, S=NSIM):
    """kind: iid（真实触发、真实仓位）或 garch（触发 = 真实 f5 ∧ 模拟 r5，按模拟收益重新生成）。
    h1: None / ('mu', Δ年化) / ('vol', 倍数)：只作用于 C1 满仓日（评估用，不再改写触发）。"""
    if kind == "iid":
        r = sim_iid(S)
        P = None
        tC = np.broadcast_to(trig_v2, (S, N)); tP = np.broadcast_to(r5_real <= THETA, (S, N))
        tV1 = np.broadcast_to(trig_all, (S, N))
        tV3a = np.broadcast_to(trig_of(f5_sh, r5_real, 0.015), (S, N)); tV3b = np.broadcast_to(trig_of(f5_sh, r5_real, 0.03), (S, N))
        shock = r - MU
    else:
        shock = sim_garch(S)
        r = MU + shock
        P = np.cumprod(1 + r, axis=1)
        r5 = r5_of(P)
        tC = trig_of(f5_sh[None, :], r5); tP = r5 <= THETA
        tV1 = trig_of(f5_all[None, :], r5)
        tV3a = trig_of(f5_sh[None, :], r5, 0.015); tV3b = trig_of(f5_sh[None, :], r5, 0.03)
    wC_ = weights(tC); wP_ = weights(tP); wV1 = weights(tV1); wV2 = weights(tC, lag=3)
    wV3a = weights(tV3a); wV3b = weights(tV3b)

    def apply_h1(w, rr):
        if h1 is None:
            return rr
        rr = rr.copy()
        full = w == HIGH
        if h1[0] == "mu":
            rr = rr + full * (h1[1] / 252)
        else:
            rr = np.where(full, MU + h1[1] * (rr - MU), rr)
        return rr

    rC = apply_h1(wC_, r)
    # 价格对照与稳健口径在同一条（H1 改写后的）收益路径上评估：H1 只改 C1 满仓日的收益
    ev = evaluate(wC_, rC, M1); e1 = evaluate(wC_, rC, MH1); e2 = evaluate(wC_, rC, MH2); ew2 = evaluate(wC_, rC, M2)
    eP = evaluate(wP_, rC, M1); eV1 = evaluate(wV1, rC, M1); eV2 = evaluate(wV2, rC, M1)
    eV3a = evaluate(wV3a, rC, M1); eV3b = evaluate(wV3b, rC, M1)
    b100 = rC[:, M1] - FEE
    L = np.array([loss_ratio(ev["c"][s], ev["b"][s], b100[s]) for s in range(S)])
    p, K = placebo_p(wC_, rC, M1)
    need_loo = (ev["dS"] >= g1_th)  # 只在可能「未证伪」的路径上算去一法（其余路径的结论不受它影响）
    loo = np.zeros(S, bool)
    if need_loo.any():
        ii = np.flatnonzero(need_loo)
        loo[ii] = loo_flags(wC_[ii], rC[ii], M1, np.asarray(tC)[ii] if np.asarray(tC).shape[0] == S else np.broadcast_to(trig_v2, (len(ii), N)))
    rs = {"dS": ev["dS"], "sig": ev["sig"], "mdd_diff": ev["mdd_diff"], "L": L, "p": p, "g1_th": g1_th,
          "dS_h1": e1["dS"], "dS_h2": e2["dS"], "mdd_diff_h1": e1["mdd_diff"], "mdd_diff_h2": e2["mdd_diff"],
          "loo": loo,
          "price_deg": ((ev["dS"] - eP["dS"]) <= 0) | (ev["sig"] >= eP["sig"]),
          "v1_deg": (eV1["dS"] < 0) | (eV1["sig"] > 1.00),
          "v2_deg": (eV2["dS"] < 0) | (eV2["sig"] > 1.00),
          "v3_deg": (eV3a["dS"] < 0) & (eV3b["dS"] < 0),
          "w2_veto": (ew2["dS"] < -0.05) | (ew2["sig"] >= 1.03) | (ew2["mdd_diff"] < -0.02)}
    t, G = tiers(rs)
    q = lambda x: [round(float(np.nanpercentile(x, 5)), 4), round(float(np.nanmedian(x)), 4), round(float(np.nanpercentile(x, 95)), 4)]
    out = {"kind": kind, "h1": h1, "g1_threshold": g1_th, "placebo_K": K,
           "rates": {k: round(float(v.mean()), 4) for k, v in G.items()},
           "rate_price_degrade": round(float(rs["price_deg"].mean()), 4), "rate_w2_veto": round(float(rs["w2_veto"].mean()), 4),
           "rate_loo_degrade_given_dS_ge_g1": round(float(loo[need_loo].mean()), 4) if need_loo.any() else None,
           "tier_prob": {"未证伪": round(float((t == 3).mean()), 4), "部分成立": round(float((t == 2).mean()), 4),
                         "不稳定": round(float((t == 1).mean()), 4), "不通过": round(float((t == 0).mean()), 4)},
           "sigma_ratio_q05_med_q95": q(ev["sig"]), "dS_q05_med_q95": q(ev["dS"]),
           "P_sigma_ratio_q05_med_q95": q(eP["sig"]), "P_dS_q05_med_q95": q(eP["dS"]),
           "mean_E_w_W1": round(float(ev["k"].mean()), 4), "mean_episodes_W1": None}
    if kind == "garch":
        ne = [len([e for e in episodes_of(list(np.flatnonzero(tC[s]))) if M1[e]]) for s in range(min(S, 500))]
        out["mean_episodes_W1"] = round(float(np.mean(ne)), 2)
    print(name, out["tier_prob"], "sig", out["sigma_ratio_q05_med_q95"], flush=True)
    return out, rs


sims = {}
for name, kind, h1 in [("iid_H0", "iid", None), ("garch_H0", "garch", None),
                       ("iid_H1_mu10", "iid", ("mu", 0.10)), ("iid_H1_mu20", "iid", ("mu", 0.20)), ("iid_H1_vol0.8", "iid", ("vol", 0.8)),
                       ("garch_H1_mu10", "garch", ("mu", 0.10)), ("garch_H1_mu20", "garch", ("mu", 0.20)), ("garch_H1_vol0.8", "garch", ("vol", 0.8))]:
    rng = np.random.default_rng(SEED)   # 每个情形同一随机流，H0 / H1 成对可比
    sims[name], _ = run_scenario(name, kind, h1)
res["simulation"] = sims

# G1 校准：若 GARCH H0 下「未证伪」> 5%，收紧 G1
g = sims["garch_H0"]["tier_prob"]["未证伪"]
res["g1_calibration"] = {"garch_H0_untested_at_0.05": g, "tightened": g > 0.05}


# ---------------------------------------------------------------- 七、前推门槛 c
eps_w1 = [e for e in eps_all if M1[e]]
T36 = None
best_win = None
for i in range(len(eps_w1) - 8):
    s0 = eps_w1[i]
    j9 = eps_w1[i + 8]
    end = min(N - 1, j9 + HOLD + 1)                      # 第 9 段首次触发后的承担收益期末
    d0 = np.datetime64(D[s0]); d_end_min = d0 + np.timedelta64(365 * 3 + 1, "D")
    end36 = int(np.searchsorted(D.astype("datetime64[D]"), d_end_min))
    end = max(end, end36)
    if end > int(np.flatnonzero(M1)[-1]):     # 代理区段必须落在 W1 内
        continue
    n_in = len([e for e in eps_all if s0 <= e <= end - 2])
    if n_in != 9:
        continue
    L_ = end - s0
    if best_win is None or L_ < best_win[2]:
        best_win = (s0, end, L_)
fw = {}
if best_win:
    s0, end, _ = best_win
    FM = np.zeros(N, bool); FM[s0:end + 1] = True
    w_real = weights(trig_v2)[0][FM]
    fw["proxy"] = {"start": str(D[s0])[:7], "end": str(D[end])[:7], "trading_days": int(FM.sum()), "episodes": 9,
                   "E_w": round(float(w_real.mean()), 4), "jensen": round(float(math.sqrt((w_real ** 2).mean()) / w_real.mean()), 4)}
    grid = [round(0.90 + 0.005 * i, 3) for i in range(21)]

    def fwd_rates(kind, h1):
        global rng
        rng = np.random.default_rng(SEED)
        if kind == "iid":
            r = sim_iid(NSIM); tC = np.broadcast_to(trig_v2, (NSIM, N))
        else:
            r = MU + sim_garch(NSIM); r5 = r5_of(np.cumprod(1 + r, axis=1)); tC = trig_of(f5_sh[None, :], r5)
        w = weights(tC)
        if h1 is not None:
            full = w == HIGH
            r = r + full * (h1[1] / 252) if h1[0] == "mu" else np.where(full, MU + h1[1] * (r - MU), r)
        ev = evaluate(w, r, FM)
        base = (ev["dS"] >= 0) & (ev["mdd_diff"] >= -0.01)
        return {str(c): round(float((base & (ev["sig"] <= c)).mean()), 4) for c in grid}, ev

    rates = {}
    for nm, kind, h1 in [("iid_H0", "iid", None), ("garch_H0", "garch", None), ("garch_H1_mu10", "garch", ("mu", 0.10)),
                         ("garch_H1_mu20", "garch", ("mu", 0.20)), ("garch_H1_vol0.8", "garch", ("vol", 0.8)),
                         ("iid_H1_mu10", "iid", ("mu", 0.10)), ("iid_H1_vol0.8", "iid", ("vol", 0.8))]:
        rates[nm], ev = fwd_rates(kind, h1)
        if nm == "garch_H0":
            fw["garch_H0_sigma_ratio_q05_med_q95"] = [round(float(np.percentile(ev["sig"], q)), 4) for q in (5, 50, 95)]
    ok = [c for c in grid if rates["garch_H0"][str(c)] <= 0.10]
    c_star = max(ok) if ok else None
    fw["pass_rate_by_c"] = rates
    fw["c_star"] = c_star
    fw["pass_rate_at_c_star"] = {k: v[str(c_star)] for k, v in rates.items()} if c_star else None
res["forward_threshold"] = fw

json.dump(res, open(HERE / "diag-results.json", "w"), ensure_ascii=False, indent=1, default=lambda o: o.tolist() if hasattr(o, "tolist") else str(o))
print(json.dumps({k: res[k] for k in ("real_signal", "price_control", "robust_signal", "L047_conflict_W1", "g1_calibration")}, ensure_ascii=False)[:4000])
print(json.dumps(res["forward_threshold"], ensure_ascii=False)[:3000])
