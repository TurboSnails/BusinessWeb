"""L-112 主实现：QDII 场内溢价的处理（每月定投标普 500：场内照常买 / 溢价高时暂停 / 场外联接按净值申购）。
口径见 SPEC.md（预注册冻结后运行）。用法：<venv python> run.py → results.json"""
import gzip
import hashlib
import json
import re
from pathlib import Path

import numpy as np
import pandas as pd
from scipy.optimize import brentq

HERE = Path(__file__).resolve().parent
BLOB = gzip.open(HERE / "inputs.json.gz").read()
D = json.loads(BLOB)
MAN = json.load(open(HERE / "inputs-manifest.json"))
assert hashlib.sha256(BLOB).hexdigest() == MAN["_file"]["inputs.json.gz_sha256_uncompressed"], "输入快照 SHA 不符"
assert hashlib.sha256(gzip.open(HERE / "notices.json.gz").read()).hexdigest() == MAN["notices.json.gz"]["sha256_uncompressed"]

COMM = 0.00025          # 场内佣金单边
CASH = 0.015            # 现金年化
FIRST_M, LAST_M = pd.Period("2014-01", "M"), pd.Period("2026-10", "M")
TH = 0.03               # 主阈值
RED_050025 = [(7, 0.015), (730, 0.005), (1095, 0.0025), (10 ** 9, 0.0)]
RED_160213 = [(7, 0.015), (365, 0.005), (730, 0.0025), (10 ** 9, 0.0)]


def ser(key, col=1):
    return pd.Series({pd.Timestamp(r[0]): r[col] for r in D[key]}).sort_index()


def parse_fhsp(key):
    """返回 (分红 {date: 每份现金}, 拆分 {date: 折算比例})。"""
    div, split = {}, {}
    for r in D[key]:
        t = r[5]
        if not t:
            continue
        d = pd.Timestamp(r[0])
        m = re.search(r"每\s*(\d+)?\s*份派现金\s*([\d.]+)\s*元", t)
        if m:
            div[d] = float(m.group(2)) / float(m.group(1) or 1)
        m = re.search(r"(?:折算|拆分|分拆)\s*([\d.]+)\s*份", t)
        if m:
            split[d] = float(m.group(1))
        if not re.search(r"派现金|折算|拆分|分拆", t):
            raise SystemExit("未识别的分红送配文字: %s %s" % (r[0], t))
    return div, split


def cash_g(d0, d1):
    return (1 + CASH) ** ((d1 - d0).days / 365.0)


def xirr(cfs):
    d0 = cfs[0][0]
    f = lambda r: sum(a * (1 + r) ** (-(d - d0).days / 365.0) for d, a in cfs)  # noqa: E731
    return brentq(f, -0.9, 1.0, xtol=1e-14)


def red_fee(days, table):
    for lim, fee in table:
        if days < lim:
            return fee
    return 0.0


class Market:
    """一组标的：场内 ETF 收盘 / 净值 + 场外基金净值 / 申购状态 / 分红拆分。"""

    def __init__(self, px_key, etf_nav_key, otc_key, otc_fee, red_table, last_m=LAST_M):
        self.px = ser(px_key)
        self.nav = ser(etf_nav_key)
        self.otc = ser(otc_key)
        self.sgzt = ser(otc_key, 3)
        self.otc_fee, self.red = otc_fee, red_table
        self.etf_div, self.etf_split = parse_fhsp(etf_nav_key)
        self.otc_div, self.otc_split = parse_fhsp(otc_key)
        self.t_end = min(self.px.index.max(), self.nav.index.max(), self.otc.index.max())
        common = self.px.index.intersection(self.nav.index).intersection(self.otc.index)
        self.t_end = common[common <= self.t_end].max()
        self.px = self.px[self.px.index <= self.t_end]
        # 拆分折算到期末口径：份额 × F（F = 之后所有拆分比例之积）
        f = pd.Series(1.0, index=self.px.index)
        for d, k in self.etf_split.items():
            if d <= self.t_end:
                f[f.index < d] *= k
        self.F = f
        pm = self.px.groupby(self.px.index.to_period("M")).apply(lambda s: s.index[-1])
        self.months = [m for m in pm.index if FIRST_M <= m <= last_m]
        self.dm = {m: pm[m] for m in pm.index}
        self.same_day_nav_missing = 0
        self.has_limits = otc_key == "nav_050025"

    def prem(self, d, lag=False):
        nv = self.nav[self.nav.index < d] if lag else self.nav[self.nav.index <= d]
        if not lag and nv.index[-1] != d:
            self.same_day_nav_missing += 1
        return self.px[d] / nv.iloc[-1] - 1

    def month_prem(self, lag=False):
        return pd.Series({m: self.prem(self.dm[m], lag) for m in self.dm})

    def sg_on(self, d):
        s = self.sgzt[self.sgzt.index >= d]
        return s.iloc[0], s.index[0]

    # ---------- 场内（S1 / S2 / S4 的场内部分） ----------
    def run_exchange(self, months, threshold=None, lag=False, comm_min5=False, end_prem=None):
        """threshold=None → S1；否则 S2（溢价 > threshold 暂停）。返回 dict。
        份额统一折算到期末口径（单位 = 期末份额）。"""
        units, cash, cash_d = 0.0, 0.0, None
        cfs, buys, pending = [], [], []   # pending: [(投入日, 金额)] 用于踏空成本
        unit_ratio = []
        for m in months:
            d = self.dm[m]
            cfs.append((d, -1.0))
            if cash_d is not None:
                cash *= cash_g(cash_d, d)
            cash += 1.0
            cash_d = d
            pending.append(d)
            p = self.prem(d, lag)
            if threshold is None or p <= threshold:
                amt = cash
                fee = max(5.0 / 10000.0, COMM * amt) if comm_min5 else COMM * amt
                padj = self.px[d] / self.F[d]
                units += (amt - fee) / padj
                buys.append((d, amt, p))
                for d0 in pending:
                    s1_units = (1 - (max(5e-4, COMM) if comm_min5 else COMM)) / (self.px[d0] / self.F[d0])
                    got = cash_g(d0, d) * (1 - fee / amt) / padj
                    if d0 != d:
                        unit_ratio.append((d0, d, got / s1_units - 1))
                cash, pending = 0.0, []
        te = self.t_end
        if cash_d is not None:
            cash *= cash_g(cash_d, te)
        pend_end = []
        pe = self.px[te]
        for d0 in pending:
            s1_units = (1 - COMM) / (self.px[d0] / self.F[d0])
            got = cash_g(d0, te) / pe
            unit_ratio.append((d0, None, got / s1_units - 1))
            pend_end.append(str(d0.date()))
        if end_prem is None:
            gross = units * pe
        else:
            gross = units * self.nav[te] * (1 + end_prem)
        sell_fee = max(5.0 / 10000.0, COMM * gross) if comm_min5 else COMM * gross
        w = gross - sell_fee + cash
        cfs.append((te, w))
        amt = np.array([b[1] for b in buys])
        pr = np.array([b[2] for b in buys])
        return {"W": w, "N": len(months), "IRR": xirr(cfs), "n_buys": len(buys),
                "avg_prem_buy_wtd": float((amt * pr).sum() / amt.sum()) if len(buys) else None,
                "max_prem_buy": float(pr.max()) if len(buys) else None,
                "max_prem_buy_date": str(buys[int(pr.argmax())][0].date()) if len(buys) else None,
                "cash_end": cash, "pending_at_end": pend_end, "_unit_ratio": unit_ratio, "_buys": buys}

    # ---------- 场外 ----------
    def run_otc(self, months, blocked, mode="otc", window=5, cap=None):
        """blocked(x, status, p) → True 表示估值日 x 场外买不到；在 D_m 起 window 个估值日里找第一个能买的日子。
        cap(x) → 当日最多能买的金额（单位：每月投入额）；None = 不限。
        mode='otc' → S3；mode='hybrid' → S4（场外买不到时，溢价 ≤ 3% 则场内买）。"""
        lots = []           # [持有起始日, 份额]
        units_x = 0.0       # S4 场内份额（期末口径）
        cash, cash_d = 0.0, None
        cfs, buys, waits = [], [], []
        cur_wait = 0
        no_buy_months = 0
        events = sorted(set(list(self.otc_div) + list(self.otc_split)))
        ev_i = 0

        def apply_events(upto):
            nonlocal ev_i
            while ev_i < len(events) and events[ev_i] <= upto:
                e = events[ev_i]
                if e in self.otc_split:
                    for lot in lots:
                        lot[1] *= self.otc_split[e]
                if e in self.otc_div:
                    tot = sum(lot[1] for lot in lots)
                    if tot > 0:
                        lots.append([e, tot * self.otc_div[e] / self.otc[e]])
                ev_i += 1

        for m in months:
            d = self.dm[m]
            cfs.append((d, -1.0))
            if cash_d is not None:
                cash *= cash_g(cash_d, d)
            cash += 1.0
            cash_d = d
            p = self.prem(d)
            cand = self.otc.index[self.otc.index >= d][:window]
            ex = next((x for x in cand if not blocked(x, self.sgzt[x], p)), None)
            amt = 0.0
            if ex is not None:
                amt = cash if cap is None else min(cash, cap(ex))
            if amt > 0:
                apply_events(ex)  # 成交日当天的除息 / 折算先作用于旧份额（成交净值已是除息后）
                lots.append([ex, amt / (1 + self.otc_fee) / self.otc[ex]])
                buys.append((d, amt, "otc", p))
                cash -= amt
            elif mode == "hybrid" and p <= TH:
                padj = self.px[d] / self.F[d]
                units_x += cash * (1 - COMM) / padj
                buys.append((d, cash, "exch", p))
                amt = cash
                cash = 0.0
            if amt <= 0:
                no_buy_months += 1
            if cash > 1e-12:
                cur_wait += 1
            else:
                cash = 0.0
                if cur_wait:
                    waits.append(cur_wait)
                cur_wait = 0
        te = self.t_end
        apply_events(te)
        if cash_d is not None:
            cash *= cash_g(cash_d, te)
        if cur_wait:
            waits.append(cur_wait)
        nv = self.otc[te]
        w_otc = sum(u * nv * (1 - red_fee((te - s).days, self.red)) for s, u in lots)
        w = w_otc + units_x * self.px[te] * (1 - COMM) + cash
        cfs.append((te, w))
        return {"W": w, "N": len(months), "IRR": xirr(cfs), "n_buys": len(buys),
                "n_buys_exch": sum(1 for b in buys if b[2] == "exch"),
                "no_buy_months": no_buy_months,
                "max_wait_months": int(max(waits)) if waits else 0, "cash_end": cash,
                "avg_same_day_exch_prem_wtd": (float(sum(b[1] * b[3] for b in buys) / sum(b[1] for b in buys))
                                               if buys else None)}


# 附录 A：050025 A 类代销渠道单日限额（元；None = 不限；0 = 暂停）
LIMITS_050025 = [("2000-01-01", None), ("2016-01-13", 0), ("2017-07-28", 100000), ("2018-04-26", None),
                 ("2020-01-20", 1000000), ("2020-01-23", 10000), ("2020-02-21", 1000), ("2020-03-02", 10000),
                 ("2020-03-23", 100), ("2020-07-16", 10000), ("2020-08-06", 500000), ("2020-09-25", None),
                 ("2022-03-29", 10000000), ("2022-04-01", 100000), ("2022-05-27", 1000000),
                 ("2022-06-27", 10000000), ("2022-10-25", 30000000), ("2023-01-20", None),
                 ("2024-01-24", 1000000), ("2024-01-26", 100000), ("2024-02-05", 500000), ("2024-04-01", 100000),
                 ("2024-04-09", 30000), ("2024-07-05", 5000), ("2024-07-12", 1000), ("2024-07-18", 100),
                 ("2024-10-14", 1000), ("2024-11-20", 100), ("2024-12-10", 0), ("2025-04-16", 1000),
                 ("2025-05-09", 5000), ("2025-05-29", 10000), ("2025-07-02", 100000), ("2025-07-10", 50000),
                 ("2025-07-17", 10000), ("2025-08-05", 1000), ("2025-08-21", 100), ("2025-10-13", 0),
                 ("2026-04-10", 100), ("2026-05-11", 0)]
MONTHLY_YUAN = 10000.0


def cap_1w(x):
    lim = None
    for s, v in LIMITS_050025:
        if pd.Timestamp(s) <= x:
            lim = v
    return float("inf") if lim is None else lim / MONTHLY_YUAN


def blk_main(d, st, p):
    return "暂停" in st


def blk_L(d, st, p):
    return ("暂停" in st) or ("限" in st)


def blk_P5(d, st, p):
    return p > 0.05


def blk_free(d, st, p):
    return False


def strip(r):
    return {k: v for k, v in r.items() if not k.startswith("_")}


def rel(r, base):
    return {"W_vs_S1_pct": (r["W"] / base["W"] - 1) * 100, "IRR_minus_S1_pp": (r["IRR"] - base["IRR"]) * 100}


def full_set(mk, months, with_extras=True):
    s1 = mk.run_exchange(months)
    out = {"S1": strip(s1), "S2": strip(mk.run_exchange(months, TH)),
           "S3": strip(mk.run_otc(months, blk_main)),
           "S3-L": strip(mk.run_otc(months, blk_L)), "S3-free": strip(mk.run_otc(months, blk_free))}
    if mk.has_limits:
        out["S3-1w"] = strip(mk.run_otc(months, blk_main, cap=cap_1w))
    if with_extras:
        out["S3-strict"] = strip(mk.run_otc(months, blk_main, window=1))
        out["S3-P5"] = strip(mk.run_otc(months, blk_P5))
        out["S4"] = strip(mk.run_otc(months, blk_main, mode="hybrid"))
    for k, v in out.items():
        v.update(rel(v, out["S1"]))
    return out, s1


res = {"spec": "SPEC.md", "inputs_sha256": hashlib.sha256(BLOB).hexdigest()}

# ================= 主分析：513500 / 050025 =================
SP = Market("px_513500_em", "nav_513500", "nav_050025", 0.0012, RED_050025)
months = SP.months
res["window"] = {"first_month": str(months[0]), "last_month": str(months[-1]), "n_months": len(months),
                 "t_end": str(SP.t_end.date()), "etf_splits": {str(k.date()): v for k, v in SP.etf_split.items()},
                 "otc_dividends": {str(k.date()): v for k, v in SP.otc_div.items()},
                 "otc_splits": {str(k.date()): v for k, v in SP.otc_split.items()}}
main, s1raw = full_set(SP, months)
s2raw = SP.run_exchange(months, TH)
res["main"] = main
res["window"]["same_day_nav_missing_calls"] = SP.same_day_nav_missing

# 月末溢价序列
pm = SP.month_prem()
pml = SP.month_prem(lag=True)
res["premium_month_end"] = {str(m): float(v) for m, v in pm.items()}
res["premium_month_end_lag"] = {str(m): float(v) for m, v in pml.items()}
inwin = pm[[m for m in pm.index if FIRST_M <= m <= LAST_M]]
res["premium_summary"] = {"mean_2014_2026": float(inwin.mean()), "median_2014_2026": float(inwin.median()),
                          "max": float(inwin.max()), "max_month": str(inwin.idxmax()),
                          "mean_2014_2024": float(inwin[inwin.index <= pd.Period("2024-12", "M")].mean()),
                          "median_2014_2024": float(inwin[inwin.index <= pd.Period("2024-12", "M")].median()),
                          "mean_since_2025": float(inwin[inwin.index >= pd.Period("2025-01", "M")].mean()),
                          "share_gt": {str(k): float((inwin > k / 100).mean()) for k in (2, 3, 5, 8)},
                          "t_end_premium": float(SP.px[SP.t_end] / SP.nav[SP.t_end] - 1)}

# ---------- 报告 1：一次性买入 ----------
pe = res["premium_summary"]["t_end_premium"]
ls = pd.Series({m: (1 + pe) / (1 + pm[m]) - 1 for m in months})


def dist(s):
    s = pd.Series(s).dropna()
    return {"n": int(len(s)), "mean": float(s.mean()), "median": float(s.median()),
            "p05": float(s.quantile(0.05)), "p25": float(s.quantile(0.25)), "p75": float(s.quantile(0.75)),
            "p95": float(s.quantile(0.95)), "min": float(s.min()), "max": float(s.max())}


lump = {"to_end": dist(ls), "to_end_worst_month": str(ls.idxmin()), "horizons": {}}
allm = list(pm.index)
for h in (12, 36, 60):
    rows = []
    for m in months:
        if m + h in pm.index and m + h <= pd.Period(SP.t_end, "M"):
            rows.append((m, pm[m], (1 + pm[m + h]) / (1 + pm[m]) - 1))
    df = pd.DataFrame(rows, columns=["m", "p", "x"])
    buckets = {}
    for name, lo, hi in (("le3", -1, 0.03), ("3to5", 0.03, 0.05), ("5to8", 0.05, 0.08), ("gt8", 0.08, 9)):
        sub = df[(df.p > lo) & (df.p <= hi)]
        buckets[name] = {"n": int(len(sub)), "mean": float(sub.x.mean()) if len(sub) else None}
    lump["horizons"][str(h)] = {"all": dist(df.x), "by_buy_premium": buckets}
res["lump_sum"] = lump

# ---------- 报告 2：S2 现金滞留与踏空成本 ----------
eps, cur = [], None
for m in months:
    if pm[m] > TH:
        if cur is None:
            cur = [m, m, 0]
        cur[1] = m
        cur[2] += 1
    elif cur is not None:
        eps.append(cur)
        cur = None
if cur is not None:
    eps.append(cur)
ur = s2raw["_unit_ratio"]
res["s2_wait"] = {"episodes": [{"from": str(a), "to": str(b), "months": n,
                                "bought_at": str(b + 1) if b < months[-1] else "未买（期末仍为现金）"} for a, b, n in eps],
                  "n_episodes": len(eps), "deferred_contributions": len(ur),
                  "max_months": max(e[2] for e in eps) if eps else 0,
                  "unit_ratio_vs_S1": dist([x[2] for x in ur]) if ur else None,
                  "unit_ratio_by_contribution": [[str(a.date()), str(b.date()) if b is not None else None, float(x)]
                                                 for a, b, x in ur],
                  "cash_at_end": s2raw["cash_end"], "pending_at_end": s2raw["pending_at_end"]}

# ---------- 报告 3–6：敏感性 ----------
sens = {}
for th in (0.02, 0.05, 0.08):
    sens["S2_th%d" % round(th * 100)] = strip(SP.run_exchange(months, th))
sens["S2_lagNAV"] = strip(SP.run_exchange(months, TH, lag=True))
sens["S1_C5"] = strip(SP.run_exchange(months, comm_min5=True))
sens["S2_C5"] = strip(SP.run_exchange(months, TH, comm_min5=True))
p_med = res["premium_summary"]["median_2014_2024"]
for tag, pstar in (("p0", 0.0), ("pmed2014_2024", p_med)):
    sens["S1_endprem_" + tag] = strip(SP.run_exchange(months, end_prem=pstar))
    sens["S2_endprem_" + tag] = strip(SP.run_exchange(months, TH, end_prem=pstar))
for k, v in sens.items():
    base = sens["S1_C5"] if k == "S2_C5" else (sens[k.replace("S2_", "S1_")] if k.startswith("S2_endprem") else main["S1"])
    v.update(rel(v, base))
    v["baseline"] = "S1_C5" if k == "S2_C5" else (k.replace("S2_", "S1_") if k.startswith("S2_endprem") else "S1")
# S3 对照期末溢价归零下的 S1
for tag in ("p0", "pmed2014_2024"):
    b = sens["S1_endprem_" + tag]
    sens["S3_vs_S1_endprem_" + tag] = rel(main["S3"], b)
    sens["S3-free_vs_S1_endprem_" + tag] = rel(main["S3-free"], b)
res["sensitivity"] = sens

# ---------- 最差情形：不同起点 ----------
starts = {}
for y in range(2014, 2026):
    ms = [m for m in months if m >= pd.Period("%d-01" % y, "M")]
    st, _ = full_set(SP, ms, with_extras=False)
    starts[str(y)] = {k: {"W": v["W"], "N": v["N"], "IRR": v["IRR"], **rel(v, st["S1"])} for k, v in st.items()}
res["by_start_year"] = starts
wc = {}
for k in ("S2", "S3", "S3-L", "S3-free", "S3-1w"):
    irr_d = {y: starts[y][k]["IRR_minus_S1_pp"] for y in starts}
    w_d = {y: starts[y][k]["W_vs_S1_pct"] for y in starts}
    wc[k] = {"min_IRR_minus_S1_pp": min(irr_d.values()), "min_at": min(irr_d, key=irr_d.get),
             "max_IRR_minus_S1_pp": max(irr_d.values()), "max_at": max(irr_d, key=irr_d.get),
             "median_IRR_minus_S1_pp": float(np.median(list(irr_d.values()))),
             "min_W_vs_S1_pct": min(w_d.values()), "max_W_vs_S1_pct": max(w_d.values())}
res["worst_case_start_year"] = wc

# ---------- 报告 8：当前状态 ----------
sg = SP.sgzt
sg = sg[sg.index <= SP.t_end]
last_open = sg[~sg.str.contains("暂停")]
cur_susp_from = None
if "暂停" in sg.iloc[-1]:
    after = sg[sg.index > last_open.index[-1]] if len(last_open) else sg
    cur_susp_from = str(after.index[0].date())
hi = []
for m in pm.index:
    if pm[m] >= 0.08:
        row = {"month": str(m), "p": float(pm[m])}
        for h in (3, 6, 12):
            row["p+%d" % h] = float(pm[m + h]) if (m + h) in pm.index else None
        hi.append(row)
res["now"] = {"t_end": str(SP.t_end.date()), "premium_t_end": pe, "otc_status_t_end": sg[sg.index <= SP.t_end].iloc[-1],
              "otc_current_suspension_since": cur_susp_from, "month_ends_premium_ge_8pct": hi,
              "otc_status_counts_by_year": {str(y): g.value_counts().to_dict() for y, g in sg.groupby(sg.index.year)}}

# ---------- 事后解释（不在 SPEC 里，只用于解释 S3 为什么落后）----------
# (a) 联接基金净值（分红再投资）与 513500 净值（累计净值，含拆分）的逐年涨幅差
etf_acc = ser("nav_513500", 2)
fd = SP.otc.copy()
fac, adj = 1.0, {}
for d0, v in fd.items():
    if d0 in SP.otc_div:
        fac *= (v + SP.otc_div[d0]) / v
    adj[d0] = v * fac
fd_adj = pd.Series(adj)
cm = etf_acc.index.intersection(fd_adj.index)
cm = cm[(cm >= SP.dm[FIRST_M]) & (cm <= SP.t_end)]
ea, fa = etf_acc[cm], fd_adj[cm]
ye, yf = ea.groupby(ea.index.year).last(), fa.groupby(fa.index.year).last()
ye.loc[cm[0].year - 1], yf.loc[cm[0].year - 1] = ea.iloc[0], fa.iloc[0]
ye, yf = ye.sort_index(), yf.sort_index()
yrs = (cm[-1] - cm[0]).days / 365.25
res["posthoc_feeder_vs_etf_nav"] = {
    "from": str(cm[0].date()), "to": str(cm[-1].date()),
    "etf_nav_ann": float((ea.iloc[-1] / ea.iloc[0]) ** (1 / yrs) - 1),
    "feeder_nav_ann": float((fa.iloc[-1] / fa.iloc[0]) ** (1 / yrs) - 1),
    "by_year_pp": {str(y): float((yf[y] / yf[y - 1] - ye[y] / ye[y - 1]) * 100) for y in ye.index[1:]},
    "note": "联接 A 净值（分红再投资）年涨幅 − 513500 累计净值年涨幅；首年从 2014-01 月末起算"}
# (b) S3 / S3-1万 买不到的月份
blocked = []
for m in months:
    d0 = SP.dm[m]
    cand = SP.otc.index[SP.otc.index >= d0][:5]
    if all("暂停" in SP.sgzt[x] for x in cand):
        blocked.append(str(m))
res["posthoc_s3_blocked_months"] = blocked
res["posthoc_s3_1w_cap_months"] = [str(m) for m in months
                                   if cap_1w(SP.otc.index[SP.otc.index >= SP.dm[m]][0]) < 1.0]

# ================= 旁证：513100 / 160213 =================
NQ = Market("px_513100_qq", "nav_513100", "nav_160213", 0.0015, RED_160213)
nq, _ = full_set(NQ, NQ.months, with_extras=False)
pmq = NQ.month_prem()
iw = pmq[[m for m in pmq.index if FIRST_M <= m <= LAST_M]]
res["nasdaq"] = {"t_end": str(NQ.t_end.date()), "n_months": len(NQ.months), "results": nq,
                 "S2_th5": {**strip(NQ.run_exchange(NQ.months, 0.05))},
                 "premium": {"mean": float(iw.mean()), "max": float(iw.max()), "max_month": str(iw.idxmax()),
                             "mean_since_2025": float(iw[iw.index >= pd.Period("2025-01", "M")].mean()),
                             "t_end": float(NQ.px[NQ.t_end] / NQ.nav[NQ.t_end] - 1)},
                 "etf_splits": {str(k.date()): v for k, v in NQ.etf_split.items()},
                 "otc_dividends": {str(k.date()): v for k, v in NQ.otc_div.items()},
                 "otc_status_t_end": NQ.sgzt[NQ.sgzt.index <= NQ.t_end].iloc[-1]}
res["nasdaq"]["S2_th5"].update(rel(res["nasdaq"]["S2_th5"], nq["S1"]))


def clean(o):
    if isinstance(o, dict):
        return {str(k): clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (np.floating,)):
        return float(o)
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, pd.Timestamp):
        return str(o.date())
    return o


json.dump(clean(res), open(HERE / "results.json", "w"), ensure_ascii=False, indent=1)
for k, v in main.items():
    print("%-8s W %.4f  W/N %.4f  IRR %.3f%%  dW %+.2f%%  dIRR %+.3f  avgprem %s" % (
        k, v["W"], v["W"] / v["N"], v["IRR"] * 100, v["W_vs_S1_pct"], v["IRR_minus_S1_pp"],
        v.get("avg_prem_buy_wtd", v.get("avg_same_day_exch_prem_wtd"))))
print("nasdaq", {k: (round(v["W"], 3), round(v["IRR"] * 100, 3)) for k, v in nq.items()})
