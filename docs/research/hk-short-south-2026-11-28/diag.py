"""L-058 冻结前诊断（REVIEW-1 必改 3、7、8；manager 裁定 1–4）。只用 SFC 信号、港股交易日历与模拟收益，**不读盈富 / 恒指 / 任何价格**。

用法：python3 -I diag.py <data-raw/hk-short-south/raw 目录>
依赖：numpy、pandas、holidays（0.109，用其 XHKG 港交所假日表构造交易日历；不含恶劣天气停市）。
输出：同目录 diag-results.json。种子 20261128。

规则口径与 PREREG v1 第四、五节一致：
- D4VW_t：t 周与往前第 4 个 SFC 文件都出现、两周股数与港元值都 > 0 的股票（剔除疑似拆合股）的 ln(S_t/S_{t-4})，按 t-4 周做空港元值加权；匹配 < 30 只为空。
- 触发：D4VW_t 严格大于过去 156 个文件中有值者排序后第 ⌊0.9n⌋ 个（从 0 起），且 n ≥ 104。
- 公布日 = 参考日 + 7 个自然日当天或之后的第一个香港工作日；执行日 = 公布日之后的第一个交易日（收盘调仓）；
  恢复日 = 执行日 + 7×D 个自然日当天或之后的第一个交易日（收盘恢复满仓）；持续期内再次触发，从新执行日重新计时。
- pos(t) 为 t 日收盘后的仓位；承担 t 日收益的权重 w(t) = pos(t-1)。成本 0.05% × |Δpos| 记在调仓日。
"""
import csv, glob, json, math, os, sys, collections, statistics, datetime as dt
import numpy as np
import pandas as pd
import holidays

RAW = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
SEED = 20261128
out = {"note": "只用 SFC 信号、交易日历与模拟收益；未读任何价格或收益。", "seed": SEED, "holidays_version": holidays.__version__}

# ---------------- SFC 信号 ----------------
files = sorted(glob.glob(os.path.join(RAW, "sfc-spr", "Short_Position_Reporting_Aggregated_Data_*.csv")))
weeks = []
for f in files:
    recs = {}; day = None
    with open(f, newline="", encoding="utf-8-sig", errors="replace") as fh:
        for r in list(csv.reader(fh))[1:]:
            if len(r) < 5: continue
            try:
                code = r[1].strip().zfill(5); sh = float(r[3].replace(",", "")); hk = float(r[4].replace(",", ""))
            except ValueError:
                continue
            dd, mm, yy = r[0].strip().split("/"); day = f"{yy}-{mm}-{dd}"
            recs[code] = (sh, hk)
    weeks.append((day, recs))
weeks.sort()
dates = [w[0] for w in weeks]
first_seen = {}
for i, (d, recs) in enumerate(weeks):
    for c in recs:
        first_seen.setdefault(c, i)


def logratio(a, b):
    (sa, ha), (sb, hb) = a, b
    if sa <= 0 or sb <= 0 or ha <= 0 or hb <= 0: return None
    pr = (hb / sb) / (ha / sa); qr = sb / sa
    if (pr > 1.8 or pr < 1 / 1.8) and 0.8 < pr * qr < 1.25: return None
    return math.log(qr)


D4VW, D4MED, INVHHI, NEWSHARE = [None] * len(weeks), [None] * len(weeks), [None] * len(weeks), [None] * len(weeks)
for i in range(4, len(weeks)):
    a, b = weeks[i - 4][1], weeks[i][1]
    pairs = [(c, r, a[c][1]) for c in set(a) & set(b) if (r := logratio(a[c], b[c])) is not None]
    if len(pairs) < 30: continue
    ws = sum(w for _, _, w in pairs)
    D4VW[i] = sum(r * w for _, r, w in pairs) / ws
    D4MED[i] = statistics.median(r for _, r, _ in pairs)
    INVHHI[i] = 1 / sum((w / ws) ** 2 for _, _, w in pairs)
    # 「新进入」股票（SFC 首次出现距 t 不足 52 个文件）对 D4VW 的贡献
    new = sum(r * w for c, r, w in pairs if i - first_seen[c] < 52) / ws
    NEWSHARE[i] = (new, D4VW[i])


def flags_of(series):
    fl = [None] * len(series)
    for i, v in enumerate(series):
        hist = [x for x in series[max(0, i - 156):i] if x is not None]
        if v is None or len(hist) < 104: continue
        q = sorted(hist)[int(0.9 * len(hist))]
        fl[i] = v > q
    return fl


FL = {"D4VW": flags_of(D4VW), "D4MED": flags_of(D4MED)}


def episodes(fl, gap=8):
    eps = []; cur = None; last = None
    for i, f in enumerate(fl):
        if f:
            if cur is not None and i - last < gap: cur[1] = i
            else:
                if cur is not None: eps.append(cur)
                cur = [i, i]
            last = i
    if cur is not None: eps.append(cur)
    return eps


# ---------------- 交易日历与日仓位 ----------------
hk_cal = holidays.financial_holidays("XHKG", years=range(2012, 2028))
days = pd.DatetimeIndex([d for d in pd.bdate_range("2012-08-01", "2027-06-30") if d.date() not in hk_cal])
dayset = set(days)
weather_closed_ref_fridays = [d for d in dates if pd.Timestamp(d) not in dayset]
out["calendar"] = {"source": "holidays.financial_holidays('XHKG')，工作日去掉港交所假日；不含恶劣天气停市（计算时以盈富实际交易日为准）",
                   "sfc_reference_dates_not_in_calendar": weather_closed_ref_fridays,
                   "check_vs_eastmoney_ccass_dates": "东财 472 个持股日期全部在日历内；日历多出的 20 天都是内地假期（南向停开）"}


def next_on_or_after(ts):
    i = days.searchsorted(ts); return i  # index into days


def exec_index(ref, delay_days=0):
    pub = pd.Timestamp(ref) + pd.Timedelta(days=7 + delay_days)
    i = days.searchsorted(pub)          # 公布日：当天或之后的第一个工作日（按交易日历近似）
    return i + 1                         # 执行日：公布日之后的第一个交易日


def positions(fl, dur_weeks=8, delay_days=0):
    pos = np.ones(len(days))
    trig = [exec_index(dates[i], delay_days) for i, f in enumerate(fl) if f]
    restore_at = -1
    events = []
    for e in trig:
        r = days.searchsorted(days[e] + pd.Timedelta(days=7 * dur_weeks))
        events.append((e, r))
    # 逐日：执行日收盘降到 0.5，恢复日收盘回到 1；重新触发则延后恢复日
    cur_restore = -1
    ev = dict()
    for e, r in events: ev.setdefault(e, []).append(r)
    reduced = False
    for t in range(len(days)):
        if t in ev:
            reduced = True; cur_restore = max(ev[t])
        elif reduced and t == cur_restore:
            reduced = False
        pos[t] = 0.5 if reduced else 1.0
    return pos


first_eval = next(i for i, f in enumerate(FL["D4VW"]) if f is not None)
start_i = exec_index(dates[first_eval]) + 1              # 主窗口首日：第一个可评估周执行日的次日
main_end = days.searchsorted(pd.Timestamp("2023-10-31"), side="right") - 1
hold_s = days.searchsorted(pd.Timestamp("2023-11-01")); hold_e = days.searchsorted(pd.Timestamp("2026-11-27"), side="right") - 1
half_split = days.searchsorted(pd.Timestamp("2019-03-31"), side="right")
WIN = {"main": (start_i, main_end), "H1": (start_i, half_split - 1), "H2": (half_split, main_end), "holdout": (hold_s, hold_e)}
out["windows"] = {k: [str(days[a].date()), str(days[b].date()), int(b - a + 1)] for k, (a, b) in WIN.items()}

POS = {"C1": positions(FL["D4VW"]), "D4MED": positions(FL["D4MED"]), "delay1w": positions(FL["D4VW"], delay_days=7)}
for D in (4, 6, 13, 26):
    POS[f"dur{D}"] = positions(FL["D4VW"], dur_weeks=D)


def w_of(pos, a, b):
    """承担 a..b 日收益的权重 pos(t-1)，与当日成交量 |pos(t)-pos(t-1)|"""
    w = pos[a - 1:b]; tr = np.abs(pos[a:b + 1] - pos[a - 1:b])
    return w, tr


jen = {}
for name in ("C1", "D4MED", "dur4", "dur6", "dur13", "dur26", "delay1w"):
    jen[name] = {}
    for k, (a, b) in WIN.items():
        w, tr = w_of(POS[name], a, b)
        jen[name][k] = {"p_reduced": round(float((w == .5).mean()), 4), "Ew": round(float(w.mean()), 4),
                        "jensen": round(float(np.sqrt((w ** 2).mean()) / w.mean()), 4), "trades": int((tr > 0).sum())}
out["daily_positions"] = jen

# 段数（聚合，不列日期）
ep = {k: episodes(v) for k, v in FL.items()}
out["episodes"] = {k: {"total": len(v), "main": sum(1 for a, _ in v if dates[a] < "2023-11-01"),
                       "holdout": sum(1 for a, _ in v if dates[a] >= "2023-11-01"),
                       "single_week_main": sum(1 for a, b in v if a == b and dates[a] < "2023-11-01"),
                       "by_year": dict(sorted(collections.Counter(dates[a][:4] for a, _ in v).items()))} for k, v in ep.items()}

# ---------------- 必改 7：机制诊断（只用信号） ----------------
trig_idx = [i for i, f in enumerate(FL["D4VW"]) if f]
def newshare_stats(sel):
    xs = [NEWSHARE[i][0] / NEWSHARE[i][1] for i in sel if NEWSHARE[i] and NEWSHARE[i][1] > 0]
    return {"n_trigger_weeks": len(xs), "median_share_of_D4VW_from_new_listings": round(statistics.median(xs), 3) if xs else None,
            "mean_share": round(statistics.mean(xs), 3) if xs else None, "weeks_share_gt_50pct": sum(1 for x in xs if x > .5)}
out["mechanism"] = {
    "reporting_threshold": "SFC FAQ（2023-05-29 版）问 4：0.02% × 市值（Rule 3(2)(b)：已发行的指定股份总数 × 收盘价）或 HK$30 百万，取较低者；"
                           "2017-03-15 起适用于全部指定证券（不含 ETF / REIT，CIS 为 HK$30 百万）。问 15：淡仓跌破门槛无须申报。"
                           "含义：市值 > HK$1,500 亿的股票适用港元门槛，股价上涨会让更多持仓越过门槛而被计入，股价下跌则相反——申报淡仓股数与股价机械正相关；"
                           "市值 ≤ HK$1,500 亿的股票门槛按股数比例，与价格无关。",
    "trigger_weeks_new_listing_contribution": {"main": newshare_stats([i for i in trig_idx if dates[i] < "2023-11-01"]),
                                               "holdout": newshare_stats([i for i in trig_idx if dates[i] >= "2023-11-01"]),
                                               "note": "「新进入」= SFC 首次出现距当周不足 52 个文件；2017-03-17 扩容的约 800 只在 2017-03 至 2018-03 也算新进入"},
}
eff = collections.defaultdict(list)
for i, v in enumerate(INVHHI):
    if v is not None: eff[dates[i][:4]].append(v)
out["mechanism"]["effective_n_inv_hhi_by_year_median"] = {y: round(statistics.median(v), 1) for y, v in sorted(eff.items())}
out["mechanism"]["post_freeze_required"] = "冻结后必报（不判定）：D4VW_t 与同期 4 周盈富收益的相关；触发前 4 周盈富上涨的触发段占比；按市值 > / ≤ HK$1,500 亿拆分 D4VW 的贡献"

# ---------------- 必改 8：Wayback 修订核对（读已存结果） ----------------
try:
    cmp_ = json.load(open(os.path.join(RAW, "wayback-sfc", "compare.json")))
    samp = json.load(open(os.path.join(RAW, "wayback-sfc", "sample-compare.json")))
    lags = sorted(r[2] for r in cmp_)
    out["wayback_revision_check"] = {
        "captures_compared_by_digest": len(cmp_), "identical": sum(1 for r in cmp_ if r[3]),
        "distinct_reference_files": len({r[0] for r in cmp_}), "reference_range": [min(r[0] for r in cmp_), max(r[0] for r in cmp_)],
        "capture_lag_days_min_median_max": [lags[0], lags[len(lags) // 2], lags[-1]],
        "captures_within_28_days": sum(1 for r in cmp_ if r[2] <= 28),
        "downloaded_and_compared": len(samp), "downloaded_identical_sha256": sum(1 for s in samp if s["sha256_equal"]),
        "conclusion": "所有存档版本与现有文件逐字节相同；但存档多在 2017 年抓取（中位滞后 938 天），参考日后 4 周内的存档只有 5 个（2017–2018 年），"
                      "所以只能证明 2017 年以来文件未被修订，不能排除 2012–2016 年文件在 2017 年前被修订。2020-05-08 等文件的 Last-Modified 晚于参考日，原因未知。"}
except FileNotFoundError:
    out["wayback_revision_check"] = None

# ---------------- 必改 3：模拟 ----------------
MU, SIG, RF, COST = .08 / 252, .22 / math.sqrt(252), .015 / 252, .0005
NS = int(os.environ.get("L058_NS", "2000"))
a0, b0 = start_i, hold_e   # 模拟整段：主窗口首日至留出段末
T = b0 - a0 + 1
reducedC1 = (POS["C1"][a0 - 1:b0] == .5)


def sim_paths(kind, rng, n_days, n=NS):
    z = rng.standard_normal((n, n_days + 500))
    if kind == "iid":
        return MU + SIG * z[:, 500:]
    al, be = .08, .90; om = SIG ** 2 * (1 - al - be); h = np.full(n, SIG ** 2); e = np.zeros(n)
    o = np.empty((n, n_days + 500))
    for t in range(n_days + 500):
        h = om + al * e ** 2 + be * h; e = np.sqrt(h) * z[:, t]; o[:, t] = e
    return MU + o[:, 500:]


def apply_h1(r, mask, h1):
    if h1 is None: return r
    kind, val = h1
    if kind == "vol": return np.where(mask, MU + (r - MU) * val, r)
    return np.where(mask, r - val / 252, r)


def mdd(x):
    nav = np.cumprod(1 + x); return float((nav / np.maximum.accumulate(nav) - 1).min())


def sharpe(x): return (x - RF).mean() / x.std() * math.sqrt(252)   # 年化（日超额均值 ÷ 标准差 × √252）


def dd_episodes(r):
    """B100 净值上的下跌段：从高点回撤 ≥ 15% 进入，自低点反弹 ≥ 20% 结束（之后的新高起算下一段）"""
    nav = np.cumprod(1 + r); eps = []; pk = 0; tr = 0; bear = False
    for i in range(1, len(nav)):
        if not bear:
            if nav[i] > nav[pk]: pk = i
            elif nav[i] / nav[pk] - 1 <= -.15: bear = True; tr = i
        else:
            if nav[i] < nav[tr]: tr = i
            elif nav[i] / nav[tr] - 1 >= .20: eps.append((pk, tr)); bear = False; pk = i
    if bear: eps.append((pk, tr))
    return eps


def segret(x, a, z): return float(np.prod(1 + x[a + 1:z + 1]) - 1)


# 主窗口的平移安慰剂矩阵（步长 20 个交易日，k = 1 … ⌊Tm/20⌋ − 1，在窗口内循环）
wm, trm = w_of(POS["C1"], *WIN["main"])
Tm = len(wm); Ks = list(range(1, Tm // 20))
Wk = np.stack([np.roll(wm, 20 * k) for k in Ks])
Tk = np.abs(np.diff(np.concatenate([Wk[:, -1:], Wk], axis=1), axis=1))   # 循环序列的成交（首日与尾日相接）
out["placebo"] = {"step": 20, "K": len(Ks), "window_days": Tm}


def port(w, r, tr): return w * r + (1 - w) * RF - COST * tr


def win_slice(name, key, r_full):
    a, b = WIN[key]; w, tr = w_of(POS[name], a, b)
    r = r_full[a - a0:b - a0 + 1]
    return w, tr, r


def evaluate(r_full):
    res = {}
    def stats(name, key):
        w, tr, r = win_slice(name, key, r_full)
        c = port(w, r, tr); wb = w.mean(); bb = wb * r + (1 - wb) * RF
        return c, bb, r, w
    c, bb, r, w = stats("C1", "main")
    sr = c.std() / bb.std(); shc, shb = sharpe(c), sharpe(bb); b100 = r
    res["sr_main"] = sr
    res["G1"] = (sr <= .97) and (shc >= shb)
    eps = dd_episodes(b100)
    sav = [segret(c, a, z) - segret(bb, a, z) for a, z in eps]   # 正数 = C1 少跌
    lc = sum(segret(c, a, z) for a, z in eps); lb = sum(segret(bb, a, z) for a, z in eps)
    Lrel = lc / lb if lb < 0 else float("nan")
    res["G2"] = (mdd(c) - mdd(bb) >= .03) and (Lrel <= .90)
    ck = Wk * r + (1 - Wk) * RF - COST * Tk
    p = ((ck.std(axis=1) / bb.std() <= sr).sum() + 1) / (len(Ks) + 1)
    res["G3"] = p <= .10
    ok4 = True
    for key in ("H1", "H2"):
        ch, bh, _, _ = stats("C1", key); ok4 &= (ch.std() / bh.std() < 1) and (mdd(ch) >= mdd(bh))
    res["G4"] = bool(ok4)
    cd, bd, _, _ = stats("delay1w", "main"); cm, bm, _, _ = stats("D4MED", "main")
    res["G5"] = (cd.std() / bd.std() < 1) and (cm.std() / bm.std() < 1)
    res["G6"] = shc >= sharpe(b100)
    res["dsharpe_ann"] = shc - shb
    # 降级
    pos_sav = [s for s in sav if s > 0]
    conc = (max(sav) / sum(pos_sav) > .5) if pos_sav else False
    loo = False
    if len(eps) >= 2 and lb < 0:
        k = int(np.argmax(sav)); rest = [e for j, e in enumerate(eps) if j != k]
        lb2 = sum(segret(bb, a, z) for a, z in rest)
        loo = (sum(segret(c, a, z) for a, z in rest) / lb2 > .95) if lb2 < 0 else True
    v1bad = 0
    for D in (4, 6, 13, 26):
        cv, bv, _, _ = stats(f"dur{D}", "main"); v1bad += (cv.std() / bv.std() >= 1) or (sharpe(cv) < sharpe(bv))
    chh, bhh, _, _ = stats("C1", "holdout")
    hold_veto = (chh.std() / bhh.std() >= 1) or (sharpe(chh) < sharpe(bhh) - .05) or (mdd(chh) < mdd(bhh))
    res.update({"downgrade_concentration": conc or loo, "downgrade_V1": v1bad >= 3, "holdout_veto": hold_veto,
                "fail": (sr >= 1) or (shc < shb - .05), "n_eps": len(eps), "sr_hold": chh.std() / bhh.std()})
    g = [res[f"G{i}"] for i in range(1, 7)]
    if res["fail"]: tier = "不通过"
    elif all(g) and not (res["downgrade_concentration"] or res["downgrade_V1"]): tier = "历史核对未证伪"
    elif res["G1"]: tier = "历史核对部分成立"
    else: tier = "不稳定"
    if hold_veto and tier in ("历史核对未证伪", "历史核对部分成立"): tier = "不稳定"
    res["tier"] = tier
    # 补充提案（审稿未提出）：σ 比 ≥ 1 但年化夏普比 Bavg 高 ≥ 0.15 → 不判「不通过」，记「不稳定（收益择时）」
    t2 = tier
    if tier == "不通过" and sr >= 1 and (shc - shb) >= .15: t2 = "不稳定（收益择时）"
    res["tier_exempt"] = t2
    return res


SCEN = {"H0": None, "H1_vol1.3": ("vol", 1.3), "H1_vol1.5": ("vol", 1.5), "H1_mean-10pp": ("mean", .10), "H1_mean-20pp": ("mean", .20)}
sim = {}
for kind in ("iid", "garch"):
    for sname, h1 in SCEN.items():
        rng = np.random.default_rng(SEED)
        R = apply_h1(sim_paths(kind, rng, T), reducedC1[None, :], h1)
        cnt = collections.Counter(); srs = []; srh = []; neps = []; dsh = []
        for j in range(NS):
            res = evaluate(R[j]); srs.append(res["sr_main"]); srh.append(res["sr_hold"]); neps.append(res["n_eps"]); dsh.append(res["dsharpe_ann"])
            for k in ("G1", "G2", "G3", "G4", "G5", "G6", "downgrade_concentration", "downgrade_V1", "holdout_veto", "fail"):
                cnt[k] += bool(res[k])
            cnt["joint_G1_G6"] += all(res[f"G{i}"] for i in range(1, 7))
            cnt["tier:" + res["tier"]] += 1
            cnt["tier_exempt:" + res["tier_exempt"]] += 1
        sim[f"{kind}_{sname}"] = {k: round(v / NS, 4) for k, v in sorted(cnt.items())} | {
            "sigma_ratio_main_median": round(float(np.median(srs)), 4), "sigma_ratio_main_p05": round(float(np.quantile(srs, .05)), 4),
            "sigma_ratio_main_p95": round(float(np.quantile(srs, .95)), 4), "sigma_ratio_holdout_median": round(float(np.median(srh)), 4),
            "dd_episodes_median": float(np.median(neps)),
            "dsharpe_ann_median": round(float(np.median(dsh)), 4), "dsharpe_ann_p90": round(float(np.quantile(dsh, .9)), 4),
            "dsharpe_ann_p95": round(float(np.quantile(dsh, .95)), 4),
            "P_dsharpe_ge_0.10": round(float(np.mean(np.array(dsh) >= .10)), 4), "P_dsharpe_ge_0.15": round(float(np.mean(np.array(dsh) >= .15)), 4)}
        print(kind, sname, json.dumps(sim[f"{kind}_{sname}"], ensure_ascii=False), flush=True)
# G1 门槛校准：H0 下 G1 通过率 > 0.10 则收紧（按 0.005）
def g1_rate_at(c, kind):
    rng = np.random.default_rng(SEED); R = sim_paths(kind, rng, T); n = 0
    for j in range(NS):
        w, tr, r = win_slice("C1", "main", R[j]); cc = port(w, r, tr); wb = w.mean(); bb = wb * r + (1 - wb) * RF
        n += (cc.std() / bb.std() <= c) and (sharpe(cc) >= sharpe(bb))
    return n / NS
g1h0 = max(sim["iid_H0"]["G1"], sim["garch_H0"]["G1"])
g1_thr = .97
if g1h0 > .10:
    for c in np.round(np.arange(.965, .80, -.005), 3):
        if max(g1_rate_at(c, "iid"), g1_rate_at(c, "garch")) <= .10: g1_thr = float(c); break
out["simulation_C1"] = {"n": NS, "seed": SEED, "mu_annual": .08, "vol_annual": .22, "rf": .015, "cost_per_unit": COST,
                        "garch": {"alpha": .08, "beta": .90}, "span": [str(days[a0].date()), str(days[b0].date()), int(T)],
                        "H1": "按 C1 主口径的降仓日：vol = 收益偏离均值部分乘以倍数；mean = 年化收益减 10 / 20 个百分点",
                        "dd_episodes": "模拟路径上按 B100 折线法自行分段（回撤 ≥ 15% 进入、反弹 ≥ 20% 结束）",
                        "tier_exempt_note": "tier_exempt 为 PREREG v1 的「补充豁免」口径，REVIEW-2 与 manager 未采纳，v2 已删去，仅留记录；判定只用 tier",
                        "G1_threshold": g1_thr, "G1_H0_pass_rate_at_0.97": g1h0, "results": sim}

# ---------------- 前推门槛 c 的校准 ----------------
fullw = POS["C1"]
ep_main = ep["D4VW"]
ep_exec = [exec_index(dates[a]) for a, _ in ep_main]
def restore_of(ep_):
    a, b = ep_; e = exec_index(dates[b]); return days.searchsorted(days[e] + pd.Timedelta(days=56))
cands = []
for i in range(len(ep_main) - 8):
    s = ep_exec[i]; e = restore_of(ep_main[i + 8])
    e36 = days.searchsorted(days[s] + pd.DateOffset(months=36)) - 1
    ee = max(e, e36)
    if ee > hold_e: continue           # 代理区段必须完全落在已有历史内（至 2026-11-27）
    n9 = sum(1 for x in ep_exec if s <= x <= ee)
    if n9 != 9: continue               # 延长到 36 个月后仍须恰好 9 段
    cands.append((e - s, i, s, e, ee))
cands.sort()
n_cands_all = len(ep_main) - 8
_, i0, s_, e_, e_ext = cands[0]
min_span_days = e_ - s_ + 1
n_in = sum(1 for x in ep_exec if s_ <= x <= e_ext)
Wf = fullw[s_ - 1:e_ext]          # 承担 s_..e_ext 日收益的权重
Tf = np.abs(fullw[s_:e_ext + 1] - fullw[s_ - 1:e_ext])
Nf = len(Wf)
fwd = {}
for kind in ("iid", "garch"):
    for sname, h1 in SCEN.items():
        rng = np.random.default_rng(SEED)
        R = apply_h1(sim_paths(kind, rng, Nf), (Wf == .5)[None, :], h1)
        C = Wf * R + (1 - Wf) * RF - COST * Tf; wb = Wf.mean(); B = wb * R + (1 - wb) * RF
        sr = C.std(axis=1) / B.std(axis=1)
        navc = np.cumprod(1 + C, axis=1); navb = np.cumprod(1 + B, axis=1)
        mc = (navc / np.maximum.accumulate(navc, axis=1) - 1).min(axis=1); mb = (navb / np.maximum.accumulate(navb, axis=1) - 1).min(axis=1)
        fwd[(kind, sname)] = (sr, mc >= mb)
sr0, ok0 = fwd[("garch", "H0")]
c_thr = None
for c in np.round(np.arange(1.00, 0.70, -0.005), 3):
    if ((sr0 <= c) & ok0).mean() <= .10:
        c_thr = float(c); break
rate = lambda k, s, c: round(float(((fwd[(k, s)][0] <= c) & fwd[(k, s)][1]).mean()), 4)
out["forward_threshold"] = {
    "proxy_segment": {"candidates_total": int(n_cands_all), "candidates_within_history": len(cands), "start": str(days[s_].date()), "end": str(days[e_ext].date()), "days": int(Nf), "minimal_span_trading_days": int(min_span_days),
                      "extended_to_36_months": bool(e_ext > e_), "episodes_in_segment": int(n_in), "avg_w": round(float(Wf.mean()), 4),
                      "p_reduced": round(float((Wf == .5).mean()), 4), "jensen": round(float(np.sqrt((Wf ** 2).mean()) / Wf.mean()), 4)},
    "rule": "c = 使 P(σ比 ≤ c 且 MDD(C1) 不深于 MDD(Bavg) | GARCH H0) ≤ 0.10 的最大值，按 0.005 向下取，c ≤ 1.00",
    "c": c_thr,
    "pass_rates_at_c": {f"{k}_{s}": rate(k, s, c_thr) for k in ("iid", "garch") for s in SCEN},
    "pass_rates_at_1.00": {f"{k}_{s}": rate(k, s, 1.0) for k in ("iid", "garch") for s in SCEN},
    "sigma_ratio_median": {f"{k}_{s}": round(float(np.median(fwd[(k, s)][0])), 4) for k in ("iid", "garch") for s in SCEN},
    "mdd_not_deeper_rate": {f"{k}_{s}": round(float(fwd[(k, s)][1].mean()), 4) for k in ("iid", "garch") for s in SCEN},
    "settings": "同 simulation_C1（漂移 8%、波动 22%、现金 1.5%、成本 0.05% 记在调仓日），各 2,000 次，种子 20261128",
}
# REVIEW-2 必改 4：全部「第 i 至 i+8 段、不短于 36 个月、完全落在已有历史内」的代理区段（不加「延长后恰好 9 段」限制）各自校准
def calib(Wseg, Tseg):
    n = len(Wseg); res = {}
    for kind, sname in (("iid", "H0"), ("garch", "H0"), ("garch", "H1_vol1.3"), ("garch", "H1_vol1.5")):
        rng = np.random.default_rng(SEED)
        R = apply_h1(sim_paths(kind, rng, n), (Wseg == .5)[None, :], SCEN[sname])
        C = Wseg * R + (1 - Wseg) * RF - COST * Tseg; wb = Wseg.mean(); B = wb * R + (1 - wb) * RF
        sr = C.std(axis=1) / B.std(axis=1)
        nc = np.cumprod(1 + C, axis=1); nb = np.cumprod(1 + B, axis=1)
        ok = (nc / np.maximum.accumulate(nc, axis=1) - 1).min(axis=1) >= (nb / np.maximum.accumulate(nb, axis=1) - 1).min(axis=1)
        res[(kind, sname)] = (sr, ok)
    sr0, ok0 = res[("garch", "H0")]; cc = None
    for c in np.round(np.arange(1.00, 0.70, -0.005), 3):
        if ((sr0 <= c) & ok0).mean() <= .10: cc = float(c); break
    r1 = lambda k, sn: round(float(((res[(k, sn)][0] <= 1.0) & res[(k, sn)][1]).mean()), 4)
    return {"c": cc, "iid_H0_at_1.00": r1("iid", "H0"), "garch_H0_at_1.00": r1("garch", "H0"),
            "garch_vol1.3_at_1.00": r1("garch", "H1_vol1.3"), "garch_vol1.5_at_1.00": r1("garch", "H1_vol1.5")}
sens = []
for i in range(len(ep_main) - 8):
    s = ep_exec[i]; e = restore_of(ep_main[i + 8])
    e36 = days.searchsorted(days[s] + pd.DateOffset(months=36)) - 1; ee = max(e, e36)
    if ee > hold_e: continue
    Wseg = fullw[s - 1:ee]; Tseg = np.abs(fullw[s:ee + 1] - fullw[s - 1:ee])
    r_ = calib(Wseg, Tseg)
    sens.append({"segment_index": i, "within_main": bool(ee <= main_end), "days": int(len(Wseg)),
                 "episodes_in_segment": int(sum(1 for x in ep_exec if s <= x <= ee)),
                 "p_reduced": round(float((Wseg == .5).mean()), 4), "jensen": round(float(np.sqrt((Wseg ** 2).mean()) / Wseg.mean()), 4)} | r_)
# 参照：主窗口最后 36 个月
s36 = days.searchsorted(days[main_end] - pd.DateOffset(months=36)) + 1
W36 = fullw[s36 - 1:main_end]; T36 = np.abs(fullw[s36:main_end + 1] - fullw[s36 - 1:main_end])
ref36 = {"days": int(len(W36)), "p_reduced": round(float((W36 == .5).mean()), 4), "jensen": round(float(np.sqrt((W36 ** 2).mean()) / W36.mean()), 4)} | calib(W36, T36)
def rng_of(xs, k): v = [x[k] for x in xs]; return [min(v), max(v)] if v else None
grp = {g: [x for x in sens if x["within_main"] == (g == "within_main")] for g in ("within_main", "spans_holdout")}
out["forward_threshold"]["sensitivity_all_segments"] = {
    "rule": "全部「第 i 段首个执行日至第 i+8 段恢复日、不足 36 个月向后延长、完全落在已有历史内」的区段（不要求延长后恰好 9 段）；各自按同一规则校准 c（REVIEW-2 必改 4）",
    "n_segments": len(sens),
    "summary": {g: {"n": len(v), "p_reduced": rng_of(v, "p_reduced"), "jensen": rng_of(v, "jensen"), "c_values": sorted({x["c"] for x in v}),
                    "garch_H0_at_1.00": rng_of(v, "garch_H0_at_1.00"), "iid_H0_at_1.00": rng_of(v, "iid_H0_at_1.00"),
                    "garch_vol1.3_at_1.00": rng_of(v, "garch_vol1.3_at_1.00"), "garch_vol1.5_at_1.00": rng_of(v, "garch_vol1.5_at_1.00")} for g, v in grp.items()},
    "reference_last_36m_of_main": ref36,
    "segments": sens}
print("forward_threshold", json.dumps(out["forward_threshold"], ensure_ascii=False), flush=True)
json.dump(out, open(os.path.join(HERE, "diag-results.json"), "w"), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in out.items() if k not in ("simulation_C1",)}, ensure_ascii=False, indent=1)[:6000])
