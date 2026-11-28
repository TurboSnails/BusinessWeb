"""L-057 主实现：按冻结预注册 PREREG v2（提交 3906a52a）计算历史核对、否决项与探索项。

用法（uv + Python 3.12，research-py 环境）：
  uv run --project research-py python docs/research/erp-timing-cn-2026-11-28/run.py
或 research-py/.venv/bin/python -I docs/research/erp-timing-cn-2026-11-28/run.py

输入：data-raw/erp-timing-cn/raw/（SHA-256 见 SOURCES.md，并写入 results.json 的 inputs）、
      docs/research/lowvol-core-cn-2026-11-28/counts.json（大跌段，事先已定）。
输出：本目录 results.json。字段含义见 results.schema.json。
PREREG 未写明、由本实现暂定的口径列在 .dev-team/runs/erp-cn/clarify-needed.md，并在 results.json 的 conventions 里逐条记录。
"""
import hashlib, json, pathlib
import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
RAW = ROOT / "data-raw/erp-timing-cn/raw"
COUNTS = ROOT / "docs/research/lowvol-core-cn-2026-11-28/counts.json"

RF_ANNUAL, FEE_ANNUAL, COST = 0.015, 0.002, 0.001
RF, FEE = RF_ANNUAL / 252, FEE_ANNUAL / 252
MAIN = ("2010-04-02", "2023-10-31")
H1 = ("2010-04-02", "2016-12-30")
H2 = ("2017-01-03", "2023-10-31")
HOLD = ("2023-11-01", "2026-11-27")
TRUNC_EP = ("2021-02-10", "2023-10-31")
M1_FIX = {"2018-06": 6.6, "2019-02": 2.0, "2022-12": 3.7}

INPUT_FILES = ["lg_pe_csi300.json", "em_bond_10y.json", "csindex_pe_000300.json", "csindex_pe_000985.json",
               "asset_H00300.json", "asset_000300.json", "asset_H00985.json", "sina_money_supply.json",
               "lg_ebs_csi300.json", "shibor_3m.json"]


def sha(p):
    return hashlib.sha256(pathlib.Path(p).read_bytes()).hexdigest()


def jload(name):
    return json.loads((RAW / name).read_text())


def table(name):
    d = jload(name if name.endswith(".json") else name + ".json")
    return pd.DataFrame(d["rows"], columns=d["columns"])


# ---------------- 输入 ----------------
def close_series(code):
    d = pd.DataFrame(jload(f"asset_{code}.json")["rows"])
    return pd.Series(d["close"].astype(float).values, index=pd.to_datetime(d["date"]))


px300 = close_series("000300")
CAL = px300.index  # 交易日历：沪深 300 价格指数的日期（TR 指数多出的 2018-06-18 端午节行被剔除）
tr300 = close_series("H00300").reindex(CAL)
tr985 = close_series("H00985").reindex(CAL)
assert tr300.notna().all() and tr985.notna().all()
r300 = tr300.pct_change()
r985 = tr985.pct_change()

lg = table("lg_pe_csi300")
lg.index = pd.PeriodIndex(lg["日期"].str[:7], freq="M")
pe_lg = lg["滚动市盈率"].astype(float)

em = table("em_bond_10y")
em.index = pd.to_datetime(em["日期"].str[:10])
y10 = em["中国国债收益率10年"].astype(float).dropna()
y10_m = y10.groupby(y10.index.to_period("M")).last()


def cs_pe_m(code):
    d = pd.DataFrame(jload(f"csindex_pe_{code}.json")["rows"])
    s = pd.Series(pd.to_numeric(d["peg"], errors="coerce").values, index=pd.to_datetime(d["date"]))
    s = s[s > 0].dropna()
    return s.groupby(s.index.to_period("M")).last()


pe_cs300, pe_cs985 = cs_pe_m("000300"), cs_pe_m("000985")
px300_m = px300.groupby(px300.index.to_period("M")).last()

# 每月最后一个交易日（决策日）
DEC = pd.Series(CAL, index=CAL).groupby(CAL.to_period("M")).max()
POS = {d: i for i, d in enumerate(CAL)}


# ---------------- 信号 ----------------
def zscore(erp, win):
    erp = erp.dropna()
    return (erp - erp.rolling(win).mean()) / erp.rolling(win).std(ddof=1)


def tiers(z):
    t = pd.Series(np.where(z >= 1, 1.0, np.where(z <= -1, 0.5, 0.75)), index=z.index)
    t[z.isna()] = np.nan
    return t


erp_s1 = (100 / pe_lg - y10_m.reindex(pe_lg.index)).dropna()
C1_tier = tiers(zscore(erp_s1, 60))


# ---------------- 日仓位与净值 ----------------
def daily_positions(tier_m, fill=None, first_month=None, last_month="2026-10"):
    """月度档位 → 日仓位 w(d) 与成交日成本系数 trade(d) = |新档位 − 旧档位|（记在 D+1）。
    w 从第一个决策月的 D+2 起有值；决策月范围 [first_month, last_month]；fill 为无信号月份的替代档位。"""
    months = pd.period_range(first_month or tier_m.dropna().index[0], last_month, freq="M")
    tm = tier_m.reindex(months)
    if fill is not None:
        tm = tm.fillna(fill)
    assert tm.notna().all(), "决策月出现无信号"
    w = pd.Series(np.nan, index=CAL)
    trade = pd.Series(0.0, index=CAL)
    prev = None
    for m in months:
        i = POS[DEC[m]]
        if i + 2 >= len(CAL):
            break
        w.iloc[i + 2:] = tm[m]
        if prev is not None:
            trade.iloc[i + 1] = abs(tm[m] - prev)
        prev = tm[m]
    return w, trade


def port(w, r, trade, cost=COST, rf=RF):
    return w * r + (1 - w) * rf - w * FEE - cost * trade


def window(s, a, b):
    return s[(s.index >= a) & (s.index <= b)]


def stats(R, rf=RF):
    R = np.asarray(R, float)
    nav = np.cumprod(1 + R)
    navx = np.r_[1.0, nav]
    peak = np.maximum.accumulate(navx)
    dd = navx / peak - 1
    ti = int(dd.argmin())
    pi = int(navx[: ti + 1].argmax())
    ex = R - (rf if np.isscalar(rf) else np.asarray(rf))
    return {"sigma": float(R.std(ddof=1) * np.sqrt(252)), "mdd": float(dd.min()),
            "sharpe": float(ex.mean() / ex.std(ddof=1) * np.sqrt(252)),
            "ann_return": float(nav[-1] ** (252 / len(R)) - 1), "_peak_i": pi - 1, "_trough_i": ti - 1}


def evaluate(w, trade, r, a, b, cost=COST, rf=RF):
    """返回窗口 [a, b] 内 C 与 Bc（及 B0）的度量；Bc 用该窗口的 w̄。"""
    ww, tt, rr = window(w, a, b), window(trade, a, b), window(r, a, b)
    assert ww.notna().all() and rr.notna().all(), (a, b)
    rfw = window(rf, a, b) if isinstance(rf, pd.Series) else rf
    C = port(ww, rr, tt, cost, rfw)
    wbar = float(ww.mean())
    Bc = port(wbar, rr, 0.0, cost, rfw)
    B0 = port(1.0, rr, 0.0, cost, rfw)
    out = {"window": [str(ww.index[0].date()), str(ww.index[-1].date())], "days": int(len(ww)), "wbar": wbar,
           "jensen": float(np.sqrt((ww ** 2).mean()) / wbar)}
    for name, R in (("C", C), ("Bc", Bc), ("B0", B0)):
        s = stats(R.values, rfw.values if isinstance(rfw, pd.Series) else rfw)
        pi_, ti_ = s.pop("_peak_i"), s.pop("_trough_i")
        s["mdd_peak"] = str(ww.index[pi_].date()) if pi_ >= 0 else "window_start"
        s["mdd_trough"] = str(ww.index[ti_].date()) if ti_ >= 0 else "window_start"
        out[name] = s
    out["sigma_ratio"] = out["C"]["sigma"] / out["Bc"]["sigma"]
    out["mdd_diff_pp"] = (out["C"]["mdd"] - out["Bc"]["mdd"]) * 100  # 正数 = C 更浅
    out["_series"] = (C, Bc, ww, tt, rr)
    return out


def strip(d):
    return {k: v for k, v in d.items() if not k.startswith("_")}


results = {"study": "L-057", "prereg_commit": "3906a52a", "ledger_commit": "a293f8f3",
           "inputs": {f: sha(RAW / f) for f in INPUT_FILES} | {"counts.json(lowvol)": sha(COUNTS)},
           "conventions": [
               "交易日历 = 000300 价格指数日期；H00300 / H00985 在 2018-06-18（端午节）多出的一行被剔除，其收益并入 2018-06-19",
               "日收益 r(d) = close(d) / close(前一交易日) − 1",
               "σ、夏普的标准差用样本标准差（ddof = 1）；σ = std × √252；夏普 = mean(R − rf) / std(R − rf) × √252",
               "MDD 的净值从 1.0 起算（窗口首日之前的 1.0 计入峰值）；ann_return = nav_end^(252/天数) − 1",
               "循环平移 w_k = np.roll(w, k)，即 w_k[i] = w[(i − k) mod N]；k = 250, 271, …, ≤ N − 250；平移后成本 = 0.1%·|w_k[i+1] − w_k[i]| 记在第 i 天（i = 0…N−2）",
               "V2′ 与 E6 在 60 个月 z 尚无值的决策月按 75% 计（与 V3 同）",
               "V1、E5 的 z 按 60 个有值月末滚动（中证官网缺 2012-01、2012-02），首个决策月 2016-07，窗口从其 D+2（2016-08-02）到 2023-10-31；PREREG 写的「z 分数 2016-06 起」得不到，见 clarify-needed #2",
               "E4 用乐咕日频股债利差，750 日滚动均值 ± 2 倍总体标准差（最少 375 个点）；状态在乐咕日期上计算，再按交易日历前向填充；第 d 日收盘的状态从 d+2 起生效，变动在 d+1 计成本",
               "Shibor 敏感性：第 m 月各交易日的 rf = 上一月最后一个有值日的 3 个月 Shibor ÷ 100 ÷ 252",
               "2015 两段合并 = 2015-06-08 至 2016-01-28 的一个连续区间",
               "大跌段跌幅 = 区间 (峰日, 谷日] 内日收益的累计乘积 − 1",
           ]}

# ---------------- C1 主窗口 ----------------
w1, t1 = daily_positions(C1_tier)
main = evaluate(w1, t1, r300, *MAIN)
h1 = evaluate(w1, t1, r300, *H1)
h2 = evaluate(w1, t1, r300, *H2)

# G5 循环平移
C, Bc, ww, tt, rr = main["_series"]
W, Rr = ww.values, rr.values
N = len(W)
sigBc = Bc.std(ddof=1)
ks = list(range(250, N - 250 + 1, 21))
ratios = []
for k in ks:
    wk = np.roll(W, k)
    tk = np.zeros(N); tk[:-1] = np.abs(np.diff(wk))
    Ck = wk * Rr + (1 - wk) * RF - wk * FEE - COST * tk
    ratios.append(Ck.std(ddof=1) / sigBc)
ratios = np.array(ratios)
p_g5 = (int((ratios <= main["sigma_ratio"]).sum()) + 1) / (len(ks) + 1)

# G6 大跌段
eps_all = json.loads(COUNTS.read_text())["series"]["H00300"]["zigzag20"]
EPS = [("2010-11-08", "2012-12-03"), ("2013-02-06", "2014-03-20"), ("2015-06-08", "2015-08-26"),
       ("2015-12-22", "2016-01-28"), ("2018-01-24", "2019-01-03")]
listed = {(e["peak"], e["trough"]) for e in eps_all}
assert all(e in listed for e in EPS), "大跌段与 counts.json 不一致"


def ep_loss(R, a, b):
    s = R[(R.index > a) & (R.index <= b)]
    return float(np.prod(1 + s.values) - 1)


ep_rows = []
for a, b in EPS:
    lc, lb = ep_loss(C, a, b), ep_loss(Bc, a, b)
    ep_rows.append({"peak": a, "trough": b, "C": lc, "Bc": lb, "B0": ep_loss(main["_series"][4] - FEE, a, b), "delta": abs(lb) - abs(lc)})
L = sum(e["C"] for e in ep_rows) / sum(e["Bc"] for e in ep_rows)
loo = {f'{e["peak"]}~{e["trough"]}': sum(x["C"] for x in ep_rows if x is not e) / sum(x["Bc"] for x in ep_rows if x is not e) for e in ep_rows}
m15 = ("2015-06-08", "2016-01-28")
merged = [e for e in ep_rows if not e["peak"].startswith("2015")]
mc, mb = ep_loss(C, *m15), ep_loss(Bc, *m15)
L_merged = (sum(e["C"] for e in merged) + mc) / (sum(e["Bc"] for e in merged) + mb)
pos_sum = sum(max(e["delta"], 0) for e in ep_rows)
top = max(ep_rows, key=lambda e: e["delta"])
share_top = top["delta"] / pos_sum if pos_sum > 0 else None
L_without_top = loo[f'{top["peak"]}~{top["trough"]}']
trunc = {"C": ep_loss(C, *TRUNC_EP), "Bc": ep_loss(Bc, *TRUNC_EP)}


def in_trunc(d):
    return d != "window_start" and TRUNC_EP[0] <= d <= TRUNC_EP[1]


G = {
    "G1": main["sigma_ratio"] <= 0.95,
    "G2": main["mdd_diff_pp"] >= 3.0,
    "G3": main["C"]["sharpe"] >= main["Bc"]["sharpe"],
    "G4": all(x["sigma_ratio"] < 1.0 and x["C"]["mdd"] >= x["Bc"]["mdd"] for x in (h1, h2)),
    "G5": p_g5 <= 0.10,
    "G6": L <= 0.90,
}

# ---------------- 否决项 ----------------
# V1 中证官网 PE
erp_v1 = (100 / pe_cs300 - y10_m.reindex(pe_cs300.index)).dropna()
v1_tier = tiers(zscore(erp_v1, 60))
w_v1, t_v1 = daily_positions(v1_tier)
v1_start = CAL[POS[DEC[v1_tier.dropna().index[0]]] + 2]
V1 = evaluate(w_v1, t_v1, r300, str(v1_start.date()), MAIN[1])

# V2′ 盈利滞后 4 个月
idx = pe_lg.index
eps4 = (px300_m.reindex(idx).shift(4) / pe_lg.shift(4))
ey2 = eps4 / px300_m.reindex(idx) * 100
erp_v2 = (ey2 - y10_m.reindex(idx)).dropna()
v2_tier = tiers(zscore(erp_v2, 60))
w_v2, t_v2 = daily_positions(v2_tier, fill=0.75, first_month="2010-03")
V2 = evaluate(w_v2, t_v2, r300, *MAIN)

# V3 窗口长度
V3 = {}
for win in (36, 48, 72, 84, 120):
    tw = tiers(zscore(erp_s1, win))
    w_, t_ = daily_positions(tw, fill=0.75, first_month="2010-03")
    V3[str(win)] = evaluate(w_, t_, r300, *MAIN)
v3_over = sum(1 for v in V3.values() if v["sigma_ratio"] > 1.0)

# ---------------- 结论 ----------------
downgrades = []
if V1["sigma_ratio"] > 1.0:
    downgrades.append("V1：中证官网 PE 版本 σ 比 > 1.00")
if V2["sigma_ratio"] > 1.0:
    downgrades.append("V2′：盈利滞后 4 个月版本 σ 比 > 1.00")
if v3_over >= 3:
    downgrades.append("V3：依赖窗口长度")
if (L_without_top > 0.95) or (share_top is not None and share_top > 0.5):
    downgrades.append(f"单一事件：依赖 {top['peak'][:4]} 年这一段")
if all(G.values()) and not downgrades:
    verdict = "历史核对未证伪"
elif G["G1"] and G["G2"] and G["G4"]:
    verdict = "历史核对部分成立"
elif main["sigma_ratio"] < 1.0:
    verdict = "不稳定"
else:
    verdict = "不通过"

# ---------------- 探索项 ----------------
E = {}
# E1 只用盈利收益率
e1_tier = tiers(zscore((100 / pe_lg).dropna(), 60))
w_e1, t_e1 = daily_positions(e1_tier)
E1 = evaluate(w_e1, t_e1, r300, *MAIN)
e1_rule = E1["sigma_ratio"] <= main["sigma_ratio"]

# E2′ M1−M2 剪刀差
sina = table("sina_money_supply")
sina.index = pd.PeriodIndex([f"{x.split('.')[0]}-{int(x.split('.')[1]):02d}" for x in sina["统计时间"]], freq="M")
sina = sina.sort_index()
m1 = sina["货币(狭义货币M1)同比增长"].astype(float).copy()
m2 = sina["货币和准货币（广义货币M2）同比增长"].astype(float)
for k, v in M1_FIX.items():
    m1[pd.Period(k, "M")] = v
sc = (m1 - m2).dropna()
sc_adj = sc.copy()
for yr in sorted(set(sc.index.year)):
    ja, fe = pd.Period(f"{yr}-01", "M"), pd.Period(f"{yr}-02", "M")
    if ja in sc.index and fe in sc.index:
        sc_adj[ja] = sc_adj[fe] = (sc[ja] + sc[fe]) / 2
d = {}
for t in pd.period_range("2009-01", "2026-10", freq="M"):
    if t.month == 2:
        d[t] = d.get(t - 1, np.nan)  # 2 月末决策沿用 1 月末决策时的 d
    else:
        a_, b_ = t - 1, t - 13
        d[t] = sc_adj[a_] - sc_adj[b_] if (a_ in sc_adj.index and b_ in sc_adj.index) else np.nan
d = pd.Series(d)
e2_tier = (C1_tier.reindex(d.index) + 0.25 * np.sign(d)).clip(0.5, 1.0)
e2_tier[C1_tier.reindex(d.index).isna() | d.isna()] = np.nan
w_e2, t_e2 = daily_positions(e2_tier)
E2 = evaluate(w_e2, t_e2, r300, *MAIN)

# E3 扩张窗口分位（主窗口无事件）
vals = erp_s1.values; pct = np.full(len(vals), np.nan)
for i in range(len(vals)):
    if i + 1 >= 36:
        pct[i] = (vals[: i + 1] <= vals[i]).mean()
pct = pd.Series(pct, index=erp_s1.index)
state, cur = [], 1.0
for x in pct.values:
    if np.isnan(x):
        state.append(np.nan); continue
    if cur == 1.0 and x <= 0.2:
        cur = 0.5
    elif cur == 0.5 and x >= 0.4:
        cur = 1.0
    state.append(cur)
e3 = pd.Series(state, index=pct.index)
e3_main = e3[(e3.index >= pd.Period("2010-03", "M")) & (e3.index <= pd.Period("2023-09", "M"))]
E3 = {"reduced_months_in_main_decisions": int((e3_main < 1).sum()), "decision_months": int(len(e3_main)),
      "note": "主窗口内 0 次触发，仓位一直 100%，与 B0 相同"}

# E4 站内页面写法（日频）
eb = table("lg_ebs_csi300")
eb.index = pd.to_datetime(eb["日期"].str[:10])
ebs = eb["股债利差"].astype(float) * 100
roll = ebs.rolling(750, min_periods=375)
mid, sd = roll.mean(), roll.std(ddof=0)
lower = mid - 2 * sd
st, cur = [], np.nan
for v, lo, m in zip(ebs.values, lower.values, mid.values):
    if np.isnan(lo):
        st.append(np.nan); continue
    if np.isnan(cur):
        cur = 1.0
    if cur == 1.0 and v <= lo:
        cur = 0.5
    elif cur == 0.5 and v >= m:
        cur = 1.0
    st.append(cur)
e4_state = pd.Series(st, index=ebs.index).reindex(CAL.union(ebs.index)).ffill().reindex(CAL)
w_e4 = e4_state.shift(2)
t_e4 = pd.Series(0.0, index=CAL)
chg = e4_state.diff().abs().fillna(0.0)
t_e4.iloc[1:] = chg.values[:-1]  # 第 d 日状态变化 → 第 d+1 日成交
E4 = evaluate(w_e4, t_e4, r300, *MAIN)
c1_month = C1_tier
e4_month = e4_state.groupby(CAL.to_period("M")).last()
jj = pd.DataFrame({"c1": c1_month, "e4": e4_month}).dropna()
jj = jj[(jj.index >= pd.Period("2010-03", "M")) & (jj.index <= pd.Period("2023-10", "M"))]
E4_overlap = {"months": int(len(jj)), "e4_reduced": int((jj.e4 < 1).sum()), "c1_50": int((jj.c1 == 0.5).sum()),
              "both": int(((jj.e4 < 1) & (jj.c1 == 0.5)).sum())}

# E5 中证全指
erp_e5 = (100 / pe_cs985 - y10_m.reindex(pe_cs985.index)).dropna()
e5_tier = tiers(zscore(erp_e5, 60))
w_e5, t_e5 = daily_positions(e5_tier)
e5_start = CAL[POS[DEC[e5_tier.dropna().index[0]]] + 2]
E5 = evaluate(w_e5, t_e5, r985, str(e5_start.date()), MAIN[1])

# E6 信号晚一个月
e6_tier = C1_tier.shift(1)
w_e6, t_e6 = daily_positions(e6_tier, fill=0.75, first_month="2010-03")
E6 = evaluate(w_e6, t_e6, r300, *MAIN)

# E7 同波动对照 Bc*
rr_main = window(r300, *MAIN)
k_star = main["C"]["sigma"] / float(rr_main.std(ddof=1) * np.sqrt(252))
Bstar = k_star * rr_main + (1 - k_star) * RF - k_star * FEE
E7 = {"k": k_star} | strip({kk: vv for kk, vv in stats(Bstar.values).items()})

# 敏感性：Shibor 现金、成本 0.3%
sh = pd.DataFrame(jload("shibor_3m.json")["rows"], columns=["date", "rate"])
sh.index = pd.to_datetime(sh["date"]); shm = sh["rate"].astype(float).groupby(sh.index.to_period("M")).last()
rf_sh = pd.Series([shm.get(p - 1, np.nan) / 100 / 252 for p in CAL.to_period("M")], index=CAL)
S_shibor = evaluate(w1, t1, r300, *MAIN, rf=rf_sh)
S_cost3 = evaluate(w1, t1, r300, *MAIN, cost=0.003)

# 留出段（只报告）
HOLDOUT = evaluate(w1, t1, r300, *HOLD)

# 档位计数（聚合）
c1m = C1_tier[(C1_tier.index >= pd.Period("2010-03", "M")) & (C1_tier.index <= pd.Period("2023-09", "M"))]
tier_counts = {str(k): int(v) for k, v in c1m.value_counts().sort_index().items()}
switches = int((c1m.diff().fillna(0) != 0).sum())
entries = int(sum(1 for i in range(1, len(c1m)) if c1m.iloc[i] == 0.5 and c1m.iloc[i - 1] != 0.5))

results |= {
    "verdict": verdict,
    "gates": G,
    "downgrades": downgrades,
    "C1": {"main": strip(main), "H1": strip(h1), "H2": strip(h2),
           "decision_months_main": int(len(c1m)), "tier_months_main": tier_counts, "switches_main": switches,
           "expensive_entries_main": entries},
    "G5": {"K": len(ks), "k_first": ks[0], "k_last": ks[-1], "p": p_g5, "ratio_min": float(ratios.min()),
           "ratio_median": float(np.median(ratios)), "ratio_max": float(ratios.max())},
    "G6": {"episodes": ep_rows, "L": L, "leave_one_out": loo, "L_2015_merged": L_merged,
           "merged_2015": {"C": mc, "Bc": mb}, "top_episode": f'{top["peak"]}~{top["trough"]}',
           "top_share": share_top, "L_without_top": L_without_top, "truncated_2021": trunc},
    "mdd_attribution": {"C_peak": main["C"]["mdd_peak"], "C_trough": main["C"]["mdd_trough"],
                        "Bc_peak": main["Bc"]["mdd_peak"], "Bc_trough": main["Bc"]["mdd_trough"],
                        "C_in_truncated_2021": in_trunc(main["C"]["mdd_trough"]),
                        "Bc_in_truncated_2021": in_trunc(main["Bc"]["mdd_trough"])},
    "vetoes": {"V1": strip(V1), "V2prime": strip(V2), "V3": {k: strip(v) for k, v in V3.items()}, "V3_count_over_1": v3_over},
    "E1": strip(E1) | {"rule_7_4_triggered": bool(e1_rule)},
    "E2prime": strip(E2), "E3": E3, "E4": strip(E4) | {"overlap_with_C1": E4_overlap}, "E5": strip(E5), "E6": strip(E6), "E7": E7,
    "sensitivity": {"cash_shibor3m": strip(S_shibor), "cost_0.3pct": strip(S_cost3)},
    "holdout_2023_11_2026_11": strip(HOLDOUT),
}

# ---------------- 待澄清口径的替代算法（只报告，不影响判定） ----------------
ALT = {}
# A. V1 / E5：中证官网 PE 缺 2012-01、2012-02 两个月。主算法按「60 个有值月末」滚动；替代算法按「60 个日历月、缺月则不给信号」
def zscore_calendar(erp, win):
    full = erp.reindex(pd.period_range(erp.index[0], erp.index[-1], freq="M"))
    return (full - full.rolling(win, min_periods=win).mean()) / full.rolling(win, min_periods=win).std(ddof=1)
for name, erp_, r_ in (("V1", erp_v1, r300), ("E5", erp_e5, r985)):
    tz = tiers(zscore_calendar(erp_, 60))
    w_, t_ = daily_positions(tz)
    st_ = CAL[POS[DEC[tz.dropna().index[0]]] + 2]
    ev = evaluate(w_, t_, r_, str(st_.date()), MAIN[1])
    ALT[f"{name}_calendar_months"] = {"first_decision": str(tz.dropna().index[0]), "window": ev["window"], "sigma_ratio": ev["sigma_ratio"], "mdd_diff_pp": ev["mdd_diff_pp"]}
# B. H00300 保留 2018-06-18 行（交易日历改用 TR 指数自己的日期）——只算主窗口 σ 比
tr_raw = close_series("H00300")
ALT["keep_2018_06_18_row_note"] = "2018-06-18 的 TR 日收益为 %.6f%%，并入 2018-06-19 后对 σ 的影响可忽略" % ((tr_raw["2018-06-18"] / tr_raw["2018-06-15"] - 1) * 100)
results["clarify_alternatives"] = ALT


def clean(o):
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (np.bool_,)):
        return bool(o)
    if isinstance(o, (np.floating,)):
        return float(o)
    if isinstance(o, (np.integer,)):
        return int(o)
    return o


(HERE / "results.json").write_text(json.dumps(clean(results), ensure_ascii=False, indent=1))
print("verdict:", verdict, "| σ比", round(main["sigma_ratio"], 4), "| MDD 差(pp)", round(main["mdd_diff_pp"], 2), "| gates", G, "| downgrades", downgrades)
