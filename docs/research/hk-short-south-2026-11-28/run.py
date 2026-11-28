"""L-058 主实现：港股卖空持仓急升时降仓（C1）——已用数据上的规则核对（只能证伪）。

按冻结预注册 PREREG v2（f5683d76）实现。用法：
    python run.py <data-raw/hk-short-south 目录>
输入（全部先校验 SHA-256，不符即退出）：
  - raw/sfc-spr/*.csv            ← sfc-manifest.csv
  - raw/em-south-deal-006.json   ← SOURCES.md 文件清单（E1 用）
  - raw/prices/*.json            ← inputs-manifest.json（冻结后取数，fetch_inputs.py）
输出：同目录 results.json（字段说明见 results.schema.json）。
口径选择（PREREG 未逐字写明处）在 results.json 的 `implementation_choices` 与
.dev-team/runs/hk-short-south/clarify-needed.md 中列出。
"""
import csv, glob, hashlib, json, math, os, re, statistics, sys, collections, datetime as dt
import numpy as np
import pandas as pd
import warnings
warnings.filterwarnings("ignore", category=DeprecationWarning)

DR = os.path.abspath(sys.argv[1]); RAW = os.path.join(DR, "raw")
HERE = os.path.dirname(os.path.abspath(__file__))
COST = 0.0005
out = {"study": "L-058", "prereg_commit": "f5683d76", "implementation": "main (run.py)"}


def sha(p): return hashlib.sha256(open(p, "rb").read()).hexdigest()


# ---------------- 0. 输入校验 ----------------
check = {"sfc_files": 0, "mismatch": []}
man = {r["file"]: r for r in csv.DictReader(open(os.path.join(DR, "sfc-manifest.csv")))}
files = sorted(glob.glob(os.path.join(RAW, "sfc-spr", "Short_Position_Reporting_Aggregated_Data_*.csv")))
if len(files) != len(man): sys.exit(f"SFC 文件数 {len(files)} ≠ manifest {len(man)}")
for f in files:
    b = os.path.basename(f)
    if sha(f) != man[b]["sha256"]: check["mismatch"].append(b)
    check["sfc_files"] += 1
src = open(os.path.join(DR, "SOURCES.md"), encoding="utf-8").read()
m = re.search(r"`em-south-deal-006\.json`.*?`([0-9a-f]{64})`", src)
p006 = os.path.join(RAW, "em-south-deal-006.json")
if not m or sha(p006) != m.group(1): check["mismatch"].append("em-south-deal-006.json")
inman = json.load(open(os.path.join(DR, "inputs-manifest.json")))
for name, meta in inman.items():
    p = os.path.join(RAW, "prices", name)
    if os.path.exists(p) and sha(p) != meta["sha256"]: check["mismatch"].append(name)
if check["mismatch"]: sys.exit(f"SHA-256 不符：{check['mismatch']}")
check["inputs_manifest"] = {k: v["sha256"] for k, v in inman.items()}
out["input_check"] = check

# ---------------- 1. 盈富日收益 ----------------
def em_series(fq):
    k = json.load(open(os.path.join(RAW, "prices", f"em-2800-fqt{fq}.json")))["data"]["klines"]
    return pd.Series({pd.Timestamp(x.split(",")[0]): float(x.split(",")[2]) for x in k}).sort_index()

raw0, adj2 = em_series(0), em_series(2)
cumdiv = (adj2 - raw0).round(4)
div = cumdiv.diff().fillna(0.0)
div[div.abs() < 1e-3] = 0.0
tr_em = (raw0 + div) / raw0.shift(1) - 1
divs_em = div[div != 0]

yahoo_p = os.path.join(RAW, "prices", "yahoo-2800HK.json")
price_source = "yahoo"
if os.path.exists(yahoo_p):
    y = json.load(open(yahoo_p))["chart"]["result"][0]
    idx = pd.DatetimeIndex([pd.Timestamp(dt.datetime.fromtimestamp(t, dt.UTC).date()) for t in y["timestamp"]])
    adj = pd.Series(y["indicators"]["adjclose"][0]["adjclose"], index=idx, dtype=float)
    close_y = pd.Series(y["indicators"]["quote"][0]["close"], index=idx, dtype=float)
    adj = adj[~adj.index.duplicated(keep="last")].dropna()
    close_y = close_y[~close_y.index.duplicated(keep="last")].dropna()
    r_main = (adj / adj.shift(1) - 1).dropna()
    level_raw = close_y
else:
    price_source = "eastmoney_derived_tr"
    r_main = tr_em.dropna(); level_raw = raw0
r = r_main.copy()
days = r.index  # 交易日历 = 主来源有收益的日子（首日为第二个有收盘价的日子）
# 第二来源核对
cmp_ = pd.concat([r_main.rename("main"), tr_em.rename("em")], axis=1).dropna()
diff = (cmp_["main"] - cmp_["em"]).abs()
out["price_check"] = {
    "primary": price_source, "secondary": "eastmoney fqt0 收盘 + 由 fqt2−fqt0 跳变推出的每股分红（总收益）",
    "primary_days": int(len(r_main)), "first": str(r_main.index[0].date()), "last": str(r_main.index[-1].date()),
    "common_days": int(len(cmp_)), "only_primary": int(len(r_main.index.difference(tr_em.dropna().index))),
    "only_secondary": int(len(tr_em.dropna().index.difference(r_main.index))),
    "days_abs_diff_gt_0.5pct": [[str(d.date()), round(float(cmp_.loc[d, "main"]), 6), round(float(cmp_.loc[d, "em"]), 6)] for d in diff[diff > .005].index],
    "eastmoney_dividends": [[str(d.date()), round(float(v), 4)] for d, v in divs_em.items()],
}

# 第三来源：恒生指数 factsheet（截至 2026-10-30）的 HSI TRI 1 / 3 / 5 年收益（3、5 年为年化）；只核对分红调整的量级
FS = {"1y": -0.0716, "3y_ann": 0.1505, "5y_ann": 0.0193}
tri_full = (1 + r_main).cumprod()
def tr_between(y):
    end = tri_full[:pd.Timestamp("2026-10-30")]; e = end.iloc[-1]
    st = tri_full[:pd.Timestamp("2026-10-30") - pd.DateOffset(years=y)].iloc[-1]
    return float((e / st) ** (1 / y) - 1)
third = {k: {"tracker_TR": tr_between(y), "HSI_TRI_factsheet": FS[k]} for k, y in (("1y", 1), ("3y_ann", 3), ("5y_ann", 5))}
for v in third.values(): v["diff_pp"] = (v["tracker_TR"] - v["HSI_TRI_factsheet"]) * 100
out["price_check"]["third_source_hsi_tri_factsheet"] = {"values": third, "tolerance_pp_per_year": 0.5,
    "within_tolerance": all(abs(v["diff_pp"]) <= 0.5 for v in third.values()),
    "note": "factsheet 只给截至 2026-10-30 的 1 / 3 / 5 年，无逐年数据；未注明净 / 总股息（见 clarify-needed）"}

# 现金：HIBOR 1M，t 日现金收益 = HIBOR(t−1 当日或之前最近值)/100/365 × 自然日间隔
hib = json.load(open(os.path.join(RAW, "prices", "hkma-hibor-1m.json")))
hs = pd.Series({pd.Timestamp(x["date"]): x["hibor_fixing_1m"] for x in hib if x["hibor_fixing_1m"] is not None}, dtype=float).sort_index()
prev_days = pd.DatetimeIndex([level_raw.index[level_raw.index.get_loc(d) - 1] for d in days])
h_prev = hs.reindex(hs.index.union(prev_days)).ffill().reindex(prev_days).values
gap = np.array([(d - p).days for d, p in zip(days, prev_days)])
RF = pd.Series(h_prev / 100 / 365 * gap, index=days)
R = r.values; RFv = RF.values

# ---------------- 2. SFC 信号 ----------------
weeks = []
for f in files:
    recs = {}; day = None
    with open(f, newline="", encoding="utf-8-sig", errors="replace") as fh:
        for row in list(csv.reader(fh))[1:]:
            if len(row) < 5: continue
            try:
                code = row[1].strip().zfill(5); s_ = float(row[3].replace(",", "")); v_ = float(row[4].replace(",", ""))
            except ValueError:
                continue
            dd, mm, yy = row[0].strip().split("/"); day = f"{yy}-{mm}-{dd}"
            recs[code] = (s_, v_)
    weeks.append((day, recs))
weeks.sort()
wdates = [w[0] for w in weeks]


def logratio(a, b):
    (sa, ha), (sb, hb) = a, b
    if sa <= 0 or sb <= 0 or ha <= 0 or hb <= 0: return None
    pr = (hb / sb) / (ha / sa); qr = sb / sa
    if (pr > 1.8 or pr < 1 / 1.8) and 0.8 < pr * qr < 1.25: return None
    return math.log(qr)


def dseries(lag):
    vw, med, top20 = [None] * len(weeks), [None] * len(weeks), [None] * len(weeks)
    for i in range(lag, len(weeks)):
        a, b = weeks[i - lag][1], weeks[i][1]
        pairs = [(c, x, a[c][1]) for c in set(a) & set(b) if (x := logratio(a[c], b[c])) is not None]
        if len(pairs) < 30: continue
        ws = sum(w for _, _, w in pairs)
        vw[i] = sum(x * w for _, x, w in pairs) / ws
        med[i] = statistics.median(x for _, x, _ in pairs)
        top = set(sorted(b, key=lambda c: b[c][1], reverse=True)[:20])   # CLARIFY-1 第 10 条：以 t 周做空港元值排名
        top20[i] = sum(x * w for c, x, w in pairs if c in top) / ws         # 贡献仍按 t−4 权重
    return vw, med, top20


D4VW, D4MED, TOP20 = dseries(4)
D1VW, _, _ = dseries(1)


def flags(series, q=0.9):
    fl = [None] * len(series)
    for i, v in enumerate(series):
        hist = [x for x in series[max(0, i - 156):i] if x is not None]
        if v is None or len(hist) < 104: continue
        fl[i] = v > sorted(hist)[int(q * len(hist))]
    return fl


FL = {"C1": flags(D4VW), "D4MED": flags(D4MED), "E2_q80": flags(D4VW, .8), "E2_q95": flags(D4VW, .95)}
# E2b：链式水平 + 过去 156 个文件的线性回归残差
Lc = [0.0] * len(weeks)
for i in range(1, len(weeks)): Lc[i] = Lc[i - 1] + (D1VW[i] if D1VW[i] is not None else 0.0)
resid = [None] * len(weeks)
for i in range(len(weeks)):
    lo = max(0, i - 156); xs = np.arange(lo, i); ys = np.array(Lc[lo:i])
    if len(xs) < 104: continue
    b1, b0 = np.polyfit(xs, ys, 1); resid[i] = Lc[i] - (b0 + b1 * i)
FL["E2b"] = flags(resid)


def episodes(fl, gap=8):
    eps, cur, last = [], None, None
    for i, f in enumerate(fl):
        if f:
            if cur is not None and i - last < gap: cur[1] = i
            else:
                if cur is not None: eps.append(cur)
                cur = [i, i]
            last = i
    if cur is not None: eps.append(cur)
    return eps


# ---------------- 3. 日仓位 ----------------
def idx_on_or_after(ts): return int(days.searchsorted(pd.Timestamp(ts)))


def positions_from_execs(execs, hold_days=56):
    """execs：执行日下标列表。执行日收盘降到 0.5；恢复日 = 执行日 + hold_days 自然日当天或之后的第一个交易日，收盘回到 1。"""
    ev = collections.defaultdict(list)
    for e in execs:
        if e < len(days): ev[e].append(idx_on_or_after(days[e] + pd.Timedelta(days=hold_days)))
    pos = np.ones(len(days)); red = False; rst = -1
    for t in range(len(days)):
        if t in ev: red = True; rst = max(ev[t])
        elif red and t == rst: red = False
        pos[t] = .5 if red else 1.0
    return pos


def sfc_execs(fl, delay=0):
    ex = []
    for i, f in enumerate(fl):
        if f:
            pub = idx_on_or_after(pd.Timestamp(wdates[i]) + pd.Timedelta(days=7 + delay))
            ex.append(pub + 1)
    return ex


POS = {"C1": positions_from_execs(sfc_execs(FL["C1"])), "D4MED": positions_from_execs(sfc_execs(FL["D4MED"])),
       "delay1w": positions_from_execs(sfc_execs(FL["C1"], delay=7)),
       "E2_q80": positions_from_execs(sfc_execs(FL["E2_q80"])), "E2_q95": positions_from_execs(sfc_execs(FL["E2_q95"])),
       "E2b": positions_from_execs(sfc_execs(FL["E2b"]))}
for D in (4, 6, 13, 26):
    POS[f"dur{D}"] = positions_from_execs(sfc_execs(FL["C1"]), hold_days=7 * D)

# E1 南向净流出（东财 006）：20 日累计 < 0 的信号日 t 收盘后可得 → t 之后第一个盈富交易日收盘降到 0.5；累计 ≥ 0 → 同样次一交易日恢复
sb = json.load(open(p006))["data"]
sbs = pd.Series({pd.Timestamp(x["TRADE_DATE"][:10]): x.get("NET_DEAL_AMT") for x in sb}).sort_index().astype(float).ffill()
s20 = sbs.rolling(20).sum()
pos_e1 = np.ones(len(days)); state = 1.0; ch = {}
for d, v in s20.dropna().items():
    tgt = .5 if v < 0 else 1.0
    if tgt != state:
        k = int(days.searchsorted(d, side="right"))
        if k < len(days): ch[k] = tgt
        state = tgt
st = 1.0
for t in range(len(days)):
    if t in ch: st = ch[t]
    pos_e1[t] = st
POS["E1"] = pos_e1

# E5 简单波动规则：每周最后一个交易日的 20 日已实现波动（样本标准差 × √252）> 过去 156 周 90% 分位 → 次一交易日收盘降仓 8 周
vol20 = r.rolling(20).std(ddof=1) * math.sqrt(252)
wk_last = r.groupby(r.index.to_period("W-FRI")).apply(lambda s: s.index[-1])
wv = [(d, vol20.loc[d]) for d in wk_last.values if not np.isnan(vol20.loc[d])]
e5x = []
for i, (d, v) in enumerate(wv):
    hist = [x for _, x in wv[max(0, i - 156):i]]
    if len(hist) >= 156 and v > sorted(hist)[int(.9 * len(hist))]:   # CLARIFY-1 第 7 条：等满 156 周
        e5x.append(int(days.get_loc(pd.Timestamp(d))) + 1)
POS["E5"] = positions_from_execs(e5x)

# E6 十个月均线：月末（总收益指数）< 最近 10 个月末均值（含当月）→ 次一交易日收盘起 50%，至下一个月末信号翻转
tri = (1 + r).cumprod()
me = tri.groupby(tri.index.to_period("M")).apply(lambda s: s.index[-1])
mser = pd.Series([tri.loc[d] for d in me.values], index=[pd.Timestamp(d) for d in me.values])
sma = mser.rolling(10).mean()
pos_e6 = np.ones(len(days)); ch6 = {}
for d in mser.index:
    if np.isnan(sma.loc[d]): continue
    k = int(days.get_loc(d)) + 1
    if k < len(days): ch6[k] = .5 if mser.loc[d] < sma.loc[d] else 1.0
st = 1.0
for t in range(len(days)):
    if t in ch6: st = ch6[t]
    pos_e6[t] = st
POS["E6"] = pos_e6

# ---------------- 4. 窗口 ----------------
first_eval = next(i for i, f in enumerate(FL["C1"]) if f is not None)
fe_exec = idx_on_or_after(pd.Timestamp(wdates[first_eval]) + pd.Timedelta(days=7)) + 1
main_s = fe_exec + 1
def last_le(ts): return int(days.searchsorted(pd.Timestamp(ts), side="right")) - 1
main_e = last_le("2023-10-31"); h_split = last_le("2019-03-31")
hold_s = idx_on_or_after("2023-11-01"); hold_e = last_le("2026-11-27")
e1_s = idx_on_or_after("2015-01-01")
WIN = {"main": (main_s, main_e), "H1": (main_s, h_split), "H2": (h_split + 1, main_e), "holdout": (hold_s, hold_e), "E1_main": (e1_s, main_e)}
out["windows"] = {k: [str(days[a].date()), str(days[b].date()), int(b - a + 1)] for k, (a, b) in WIN.items()}

# ---------------- 5. 度量 ----------------
def nav(x): return np.concatenate([[1.0], np.cumprod(1 + x)])


def mdd_info(x, a):
    n = nav(x); pk = np.maximum.accumulate(n); ddv = n / pk - 1; j = int(np.argmin(ddv)); i = int(np.argmax(n[:j + 1]))
    d = lambda k: str(days[a + k - 1].date()) if k > 0 else str(days[a - 1].date())   # nav 下标 k 对应窗口第 k 日收盘（k=0 为窗口首日前一日）
    return float(ddv[j]), d(i), d(j)


def sharpe(x, rf): e = x - rf; return float(e.mean() / e.std() * math.sqrt(252))


def series(name, a, b, cost=COST):
    pos = POS[name]; w = pos[a - 1:b]; tr = np.abs(pos[a:b + 1] - pos[a - 1:b])
    rr = R[a:b + 1]; rf = RFv[a:b + 1]
    c = w * rr + (1 - w) * rf - cost * tr; wb = float(w.mean()); bb = wb * rr + (1 - wb) * rf
    return c, bb, rr, rf, w, tr


def summary(name, key, cost=COST):
    a, b = WIN[key]; c, bb, rr, rf, w, tr = series(name, a, b, cost)
    mc, mb, m1 = mdd_info(c, a), mdd_info(bb, a), mdd_info(rr, a)
    return {"sigma_ratio": float(c.std() / bb.std()), "vol_C": float(c.std() * math.sqrt(252)), "vol_Bavg": float(bb.std() * math.sqrt(252)),
            "vol_B100": float(rr.std() * math.sqrt(252)),
            "sharpe_C": sharpe(c, rf), "sharpe_Bavg": sharpe(bb, rf), "sharpe_B100": sharpe(rr, rf),
            "ann_ret_C": float(np.prod(1 + c) ** (252 / len(c)) - 1), "ann_ret_Bavg": float(np.prod(1 + bb) ** (252 / len(c)) - 1),
            "ann_ret_B100": float(np.prod(1 + rr) ** (252 / len(c)) - 1),
            "mdd_C": mc[0], "mdd_C_peak_trough": mc[1:], "mdd_Bavg": mb[0], "mdd_Bavg_peak_trough": mb[1:], "mdd_B100": m1[0], "mdd_B100_peak_trough": m1[1:],
            "w_bar": float(w.mean()), "p_reduced": float((w == .5).mean()), "jensen": float(np.sqrt((w ** 2).mean()) / w.mean()),
            "trade_days": int((tr > 0).sum()), "days": int(len(c))}


def dd_episodes(x):
    n = nav(x); eps = []; pk = 0; tr_ = 0; bear = False
    for i in range(1, len(n)):
        if not bear:
            if n[i] > n[pk]: pk = i
            elif n[i] / n[pk] - 1 <= -.15: bear = True; tr_ = i
        else:
            if n[i] < n[tr_]: tr_ = i
            elif n[i] / n[tr_] - 1 >= .20: eps.append((pk, tr_)); bear = False; pk = i
    if bear: eps.append((pk, tr_, True))
    return [e if len(e) == 3 else (e[0], e[1], False) for e in eps]


def seg(x, p, t): return float(np.prod(1 + x[p:t]) - 1)   # nav 下标 p→t：窗口第 p+1 日至第 t 日（高点次日至谷底）


res = {}
for name in POS:
    res[name] = {k: summary(name, k) for k in (("E1_main", "holdout") if name == "E1" else ("main", "H1", "H2", "holdout"))}
out["summaries"] = res

# 主窗口 C1 的判定
a, b = WIN["main"]; c, bb, rr, rf, w, tr = series("C1", a, b)
S = res["C1"]["main"]
sr = S["sigma_ratio"]
G = {}
G["G1"] = sr <= .97 and S["sharpe_C"] >= S["sharpe_Bavg"]
eps = dd_episodes(rr)
eplist = []
for p, t, is_open in eps:
    lc, lb, l1 = seg(c, p, t), seg(bb, p, t), seg(rr, p, t)
    eplist.append({"peak": str(days[a + p - 1].date()) if p > 0 else str(days[a - 1].date()), "trough": str(days[a + t - 1].date()),
                   "B100": l1, "C1": lc, "Bavg": lb, "delta": lc - lb, "open_at_window_end": bool(is_open)})
LC = sum(e["C1"] for e in eplist); LB = sum(e["Bavg"] for e in eplist); L1 = sum(e["B100"] for e in eplist)
L_rel = LC / LB if LB < 0 else float("nan")
G["G2"] = (S["mdd_C"] - S["mdd_Bavg"] >= .03) and (L_rel <= .90)
# G3 循环平移
T = len(w); Ks = list(range(1, T // 20))
ratios = []
for k in Ks:
    wk = np.roll(w, 20 * k); tk = np.abs(wk - np.roll(wk, 1))
    ck = wk * rr + (1 - wk) * rf - COST * tk
    ratios.append(float(ck.std() / bb.std()))
p_g3 = (sum(1 for x in ratios if x <= sr) + 1) / (len(Ks) + 1)
G["G3"] = p_g3 <= .10
G["G4"] = all(res["C1"][h]["sigma_ratio"] < 1 and res["C1"][h]["mdd_C"] >= res["C1"][h]["mdd_Bavg"] for h in ("H1", "H2"))
G["G5"] = res["delay1w"]["main"]["sigma_ratio"] < 1 and res["D4MED"]["main"]["sigma_ratio"] < 1
G["G6"] = S["sharpe_C"] >= S["sharpe_B100"]
deltas = [e["delta"] for e in eplist]; posd = [d for d in deltas if d > 0]
conc_share = max(deltas) / sum(posd) if posd else None
loo = None
if len(eplist) >= 2 and LB < 0:
    kmax = int(np.argmax(deltas)); rest = [e for j, e in enumerate(eplist) if j != kmax]
    lb2 = sum(e["Bavg"] for e in rest); loo = sum(e["C1"] for e in rest) / lb2 if lb2 < 0 else None
loo_all = []
for j in range(len(eplist)):
    rest = [e for i, e in enumerate(eplist) if i != j]; lb2 = sum(e["Bavg"] for e in rest)
    loo_all.append(sum(e["C1"] for e in rest) / lb2 if lb2 < 0 else None)
down_conc = bool((conc_share is not None and conc_share > .5) or (loo is not None and loo > .95))
v1 = {D: {"sigma_ratio": res[f"dur{D}"]["main"]["sigma_ratio"], "sharpe_C": res[f"dur{D}"]["main"]["sharpe_C"], "sharpe_Bavg": res[f"dur{D}"]["main"]["sharpe_Bavg"]} for D in (4, 6, 13, 26)}
v1_bad = sum(1 for x in v1.values() if x["sigma_ratio"] >= 1 or x["sharpe_C"] < x["sharpe_Bavg"])
down_v1 = v1_bad >= 3
Hd = res["C1"]["holdout"]
veto = bool(Hd["sigma_ratio"] >= 1 or Hd["sharpe_C"] < Hd["sharpe_Bavg"] - .05 or Hd["mdd_C"] < Hd["mdd_Bavg"])
fail = bool(sr >= 1 or S["sharpe_C"] < S["sharpe_Bavg"] - .05)
if fail: tier = "不通过"
elif all(G.values()) and not (down_conc or down_v1): tier = "历史核对未证伪"
elif G["G1"]: tier = "历史核对部分成立"
else: tier = "不稳定"
if veto and tier in ("历史核对未证伪", "历史核对部分成立"): tier = "不稳定"
kmax = int(np.argmax(deltas)) if deltas else None
out["verdict"] = {
    "tier": tier, "fail_condition": fail, "G": G, "G3_p": p_g3, "G3_K": len(Ks), "G3_ratio_median": float(np.median(ratios)),
    "L_rel": L_rel, "L_vs_B100_report_only": LC / L1 if L1 < 0 else None, "drawdown_episodes": eplist,
    "concentration_share": conc_share, "leave_max_out_L_rel": loo, "leave_one_out_L_rel": loo_all, "downgrade_concentration": down_conc,
    "max_delta_episode_year": eplist[kmax]["trough"][:4] if kmax is not None else None,
    "V1": v1, "V1_bad_count": v1_bad, "downgrade_V1": down_v1,
    "holdout_veto": veto, "holdout": {k: Hd[k] for k in ("sigma_ratio", "sharpe_C", "sharpe_Bavg", "mdd_C", "mdd_Bavg", "w_bar", "p_reduced", "jensen")},
    "first_sentence_numbers": {"X_sigma_ratio_main": sr, "jensen_main": S["jensen"], "Y_mdd_shallower_pp": (S["mdd_C"] - S["mdd_Bavg"]) * 100,
                               "Z_episode_year_max_saving": eplist[kmax]["trough"][:4] if kmax is not None else None,
                               "holdout_p_reduced": Hd["p_reduced"], "holdout_w_bar": Hd["w_bar"]},
}
# 报告项
cost20 = summary("C1", "main", cost=.002)
red_year = collections.Counter(str(days[t].year) for t in range(len(days)) if POS["C1"][t - 1] == .5 and t >= 1)
roll52 = (pd.Series(POS["C1"], index=days).shift(1) == .5).astype(float).rolling(252).mean()   # CLARIFY-1 第 9 条：按 w(t) = pos(t−1)
out["reports"] = {
    "cost_0.20pct_main": {k: cost20[k] for k in ("sigma_ratio", "sharpe_C", "sharpe_Bavg", "mdd_C", "mdd_Bavg")},
    "reduced_days_by_year": dict(sorted(red_year.items())),
    "rolling_252d_reduced_share": {"max": float(roll52.max()), "max_date": str(roll52.idxmax().date()), "last": float(roll52.iloc[-1]), "last_date": str(days[-1].date())},
    "episodes": {k: {"total": len(episodes(v)), "main": sum(1 for s_, _ in episodes(v) if wdates[s_] < "2023-11-01"),
                     "holdout": sum(1 for s_, _ in episodes(v) if wdates[s_] >= "2023-11-01")} for k, v in FL.items()},
}
# 机制报告（8.7）：周度，按参考日对齐的 4 周盈富收益
def tri_on_or_before(ts):
    k = int(tri.index.searchsorted(pd.Timestamp(ts), side="right")) - 1
    return float(tri.iloc[k]) if k >= 0 else None
r4 = [None] * len(weeks)
for i in range(4, len(weeks)):
    x0, x1 = tri_on_or_before(wdates[i - 4]), tri_on_or_before(wdates[i])
    if x0 and x1: r4[i] = x1 / x0 - 1
def corr_in(cond):
    xs = [(D4VW[i], r4[i]) for i in range(len(weeks)) if D4VW[i] is not None and r4[i] is not None and cond(wdates[i])]
    if len(xs) < 3: return None
    a_, b_ = zip(*xs); return {"corr": float(np.corrcoef(a_, b_)[0, 1]), "n_weeks": len(xs)}
epsC = episodes(FL["C1"])
def up_share(cond):
    sel = [s_ for s_, _ in epsC if cond(wdates[s_]) and r4[s_] is not None]
    return {"episodes": len(sel), "up_before": sum(1 for s_ in sel if r4[s_] > 0), "share": (sum(1 for s_ in sel if r4[s_] > 0) / len(sel)) if sel else None}
def top20_share(cond):
    xs = [TOP20[i] / D4VW[i] for i, f in enumerate(FL["C1"]) if f and cond(wdates[i]) and D4VW[i]]
    return {"trigger_weeks": len(xs), "median_share_of_D4VW_from_top20": float(np.median(xs)) if xs else None}
inmain = lambda d: d < "2023-11-01" and d >= wdates[first_eval]; inhold = lambda d: d >= "2023-11-01"
mech = {"corr_D4VW_vs_4w_tracker_return": {"main": corr_in(inmain), "holdout": corr_in(inhold), "all_evaluable": corr_in(lambda d: d >= wdates[first_eval])},
        "trigger_episodes_up_4w_before": {"main": up_share(inmain), "holdout": up_share(inhold)},
        "top20_proxy_contribution": {"main": top20_share(inmain), "holdout": top20_share(inhold)},
        "supplementary_factorlab_mcap_split": "not_computed"}
mc_ = mech["corr_D4VW_vs_4w_tracker_return"]["main"]; mu_ = mech["trigger_episodes_up_4w_before"]["main"]
mech["prereg_7_5_mechanism_wording_triggered"] = bool((mu_["share"] is not None and mu_["share"] > .5) or (mc_ is not None and mc_["corr"] > 0))
out["mechanism"] = mech
out["not_computed"] = {"E4": "CLARIFY-1 第 3 条", "mechanism_supplementary_factorlab_mcap_split": "CLARIFY-1 第 3 条", "yahoo_second_source": "Yahoo 429 不可用，缺第二独立来源（CLARIFY-1 第 1 条）", "note_7_5_window": "7.5 机制措辞按主窗口判断，留出段只报告（CLARIFY-1 第 4 条）"}
out["implementation_choices"] = [
    "交易日历 = 主来源有收益的日子（CLARIFY-1 第 1 条：主来源为东财不复权收盘 + 推出的分红；Yahoo 429 不可用）；公布日 = 参考日 + 7 天当天或之后的第一个盈富交易日（不另用香港工作日历）",
    "σ 用总体标准差（ddof=0），对日收益序列；夏普分母为日超额收益的标准差（ddof=0）",
    "MDD 的净值序列在窗口首日前补 1.0（窗口首日的跌幅计入）；下跌段同样在补 1.0 的 B100 净值上划分",
    "G3 平移序列的成交按平移后权重序列逐日差分（首日对末日循环），实际 C1 的成交记在仓位变动日",
    "E1：东财 006 缺失净买入沿用前值；信号日 t 的状态变化在 t 之后第一个盈富交易日收盘执行",
    "E5：周度取值日为每周（W-FRI）最后一个盈富交易日；20 日波动用样本标准差（ddof=1）；阈值等过去 156 周满 156 个值后才计算（CLARIFY-1 第 7 条）",
    "滚动 252 日降仓占比按 w(t) = pos(t−1)（CLARIFY-1 第 9 条）；大盘股前 20 以 t 周做空港元值排名、贡献按 t−4 权重（CLARIFY-1 第 10 条）；HIBOR 取前一交易日或之前最近定盘（第 6 条）；E6 月末取值、次一交易日收盘调仓（第 8 条）",
    "E6：月末取值日为每月最后一个盈富交易日，次一交易日收盘调仓；均线含当月",
    "E2b：D1VW 为空（匹配 < 30 只）的周链式指数不变；回归用过去最多 156 个文件、至少 104 个",
]
json.dump(out, open(os.path.join(HERE, "results.json"), "w"), ensure_ascii=False, indent=1, default=float)
print(json.dumps({"tier": tier, "G": G, "sr": sr, "veto": veto, "price_source": price_source}, ensure_ascii=False))
