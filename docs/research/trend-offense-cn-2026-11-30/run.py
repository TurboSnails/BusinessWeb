"""L-088 主实现：朋友 ETF「择时 + 只认金叉」装在创业板上（C1 规则换装、C2 大牛市才换进攻）。
用法：python3 -I run.py <本目录>  → results.json（确定性）
规则与口径见 SPEC.md（预注册 07c439a0）。历史统计，不构成投资建议。"""
import json, gzip, os, sys, hashlib
import numpy as np

D = sys.argv[1]
OUT = os.path.join(D, "results.json")
inp = json.load(gzip.open(os.path.join(D, "inputs.json.gz")))
shibor_rows = json.load(open(os.path.join(D, "../money-credit-cn-2026-11-30/inputs.json")))["series"]["shibor_3m"]["rows"]
etf_old = json.load(gzip.open(os.path.join(D, "../etf-timing-periods-2026-11-29/inputs-bars.json.gz")))

C = 0.001
W_BASE, W_END = "2010-12-31", "2026-11-27"
HALF2_BASE = "2018-12-28"

# ------------------------------------------------------------------ 日历与序列
CAL = [r[0] for r in inp["csi_000300"] if r[0] >= "2004-12-31"]
IDX = {d: i for i, d in enumerate(CAL)}
T = len(CAL)


def series(key):
    """对齐到主日历：序列开始前 NaN，开始后缺值用前一日收盘。"""
    m = {r[0]: r[1] for r in inp[key]}
    out = np.full(T, np.nan)
    last = np.nan
    started = False
    for i, d in enumerate(CAL):
        if d in m:
            last = m[d]
            started = True
        if started:
            out[i] = last
    return out


def rets(px):
    r = np.zeros(T)
    r[1:] = px[1:] / px[:-1] - 1
    return np.nan_to_num(r, nan=0.0)


PX = {k: series(k) for k in ["csi_000300", "csi_000922", "csi_H00300", "cni_399606", "csi_H00905", "csi_H00852",
                             "csi_H00993", "csi_H20184", "csi_399975", "csi_000688", "cni_399006"]
      + [f"csi_H009{n}" for n in range(86, 96)]}
R = {k: rets(v) for k, v in PX.items()}


# ------------------------------------------------------------------ 规则
def bull_from(numer, denom):
    """返回 lastBull 语义下每日 isBull（比值不足 20 个时为牛，之后按比值 > 20 日均值）。"""
    ok = ~np.isnan(numer) & ~np.isnan(denom)
    q, out, last = [], np.ones(T, dtype=bool), None
    for i in range(T):
        if ok[i]:
            q.append(numer[i] / denom[i])
            if len(q) > 20:
                q.pop(0)
            if len(q) == 20:
                last = bool(q[-1] > sum(q) / 20)  # 注意：numpy 布尔不能用 is False 判断
        out[i] = last is not False
    return out


def macd_cross(c):
    n = len(c)
    gold, dead = np.zeros(n, bool), np.zeros(n, bool)
    f = s = c[0]
    dea = 0.0
    prev = None
    for i in range(n):
        if i:
            f += 2 / 13 * (c[i] - f)
            s += 2 / 27 * (c[i] - s)
        dif = f - s
        dea += 0.2 * (dif - dea)
        if prev is not None:
            gold[i] = prev[0] <= prev[1] and dif > dea
            dead[i] = prev[0] >= prev[1] and dif < dea
        prev = (dif, dea)
    return gold, dead


def rule_pos(px, bull, warmup=120):
    """timingGold（fill=close）的持仓状态，按主日历返回（序列开始前 0）。"""
    pos = np.zeros(T, dtype=int)
    st = int(np.argmax(~np.isnan(px)))
    c = px[st:]
    gold, dead = macd_cross(c)
    units, pend, buy_idx = False, None, -1
    for j in range(len(c)):
        i = st + j
        if pend == "buy":
            units, buy_idx = True, j
        elif pend == "sell":
            units = False
        pend = None
        if j >= warmup:
            if not units and gold[j] and bull[i]:
                pend = "buy"
            elif units and dead[j]:
                if buy_idx == j:
                    pend = "sell"
                else:
                    units = False
        pos[i] = 1 if units else 0
    return pos


def engine(state, assets, c=C, cash=None):
    """state[t] ∈ {0 现金, 1..} 收盘 t 的持仓；assets[k-1] 为资产 k 的日收益。返回日净收益与净值。"""
    rr = np.zeros(T)
    for k, a in enumerate(assets, start=1):
        rr += np.where(np.r_[0, state[:-1]] == k, a, 0.0)
    if cash is not None:
        rr += np.where(np.r_[0, state[:-1]] == 0, cash, 0.0)
    rr[0] = 0.0
    prev = np.r_[0, state[:-1]]
    legs = (state != prev) * ((prev != 0).astype(int) + (state != 0).astype(int))
    legs[0] = 0
    g = (1 + rr) * (1 - c) ** legs
    return g - 1, np.cumprod(g)


# ------------------------------------------------------------------ 统计
def days_between(a, b):
    import datetime as dt
    return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days


def stats(daily, base, end, rf=None):
    """daily：日净收益（含成本）。起点 base 收盘净值 1，统计 (base, end]。"""
    i0, i1 = IDX[base], IDX[end]
    r = daily[i0 + 1:i1 + 1]
    eq = np.r_[1.0, np.cumprod(1 + r)]
    ddser = eq / np.maximum.accumulate(eq) - 1
    dd = float(ddser.min())
    t = int(ddser.argmin())
    p = int(eq[:t + 1].argmax())
    cagr = float(eq[-1] ** (365.25 / days_between(base, end)) - 1)
    x = r - (rf[i0 + 1:i1 + 1] if rf is not None else 0)
    sharpe = float(x.mean() / x.std(ddof=1) * np.sqrt(252))
    return {"cagr": cagr, "mdd": dd, "sharpe": sharpe, "vol": float(r.std(ddof=1) * np.sqrt(252)), "total": float(eq[-1] - 1),
            "ddPeak": CAL[i0 + p], "ddTrough": CAL[i0 + t]}


def seg(daily, start, end):
    """windowStats 口径：从 ≥start 第一个交易日收盘到 ≤end 最后一个交易日收盘。"""
    i0 = next(i for i, d in enumerate(CAL) if d >= start)
    i1 = max(i for i, d in enumerate(CAL) if d <= end)
    r = daily[i0 + 1:i1 + 1]
    eq = np.r_[1.0, np.cumprod(1 + r)]
    return {"total": float(eq[-1] - 1), "mdd": float((eq / np.maximum.accumulate(eq) - 1).min()), "from": CAL[i0], "to": CAL[i1]}


def years_table(daily):
    out = {}
    for y in range(2011, 2027):
        base = max(i for i, d in enumerate(CAL) if d < f"{y}-01-01")
        last = max(i for i, d in enumerate(CAL) if d <= f"{y}-12-31")
        out[str(y)] = float(np.prod(1 + daily[base + 1:last + 1]) - 1)
    return out


def month_end_flags():
    me = np.zeros(T, bool)
    for i in range(T - 1):
        me[i] = CAL[i][:7] != CAL[i + 1][:7]
    me[T - 1] = True
    return me


ME = month_end_flags()


def faber_effective(px, n=10):
    """月末 τ：px(τ) > 最近 n 个月末均值 → 1；从 τ 之后第一个交易日起生效（收盘 t 用严格早于 t 的最近月末值）。"""
    eff = np.zeros(T, dtype=int)
    hist, cur = [], 0
    for i in range(T):
        eff[i] = cur
        if ME[i] and not np.isnan(px[i]):
            hist.append(px[i])
            if len(hist) >= n:
                cur = 1 if px[i] > np.mean(hist[-n:]) else 0
    return eff


# ------------------------------------------------------------------ 信号
BULL = bull_from(PX["csi_000300"], PX["csi_000922"])
POS300 = rule_pos(PX["csi_H00300"], BULL)
POSCYB = rule_pos(PX["cni_399606"], BULL)
M10 = faber_effective(PX["csi_H00300"])
rH, rCyb = R["csi_H00300"], R["cni_399606"]

ST = {
    "C1": (POSCYB.copy(), [rCyb]),
    "C2": (np.where(POS300 == 1, np.where(M10 == 1, 2, 1), 0), [rH, rCyb]),
    "H": (np.ones(T, dtype=int), [rH]),
    "rule300": (POS300.copy(), [rH]),
    "holdCyb": (np.where(np.isnan(PX["cni_399606"]), 0, 1), [rCyb]),
}
# 一直持有：起点已持有，不收成本（只在 W 内统计，序列开始时的一次买入落在 W 之前）


def run(name, c=C, cash=None, shift=0):
    s, a = ST[name]
    if shift:
        s = np.r_[np.zeros(shift, dtype=int), s[:-shift]]
    return engine(s, a, c, cash)[0]


DAILY = {k: run(k) for k in ST}
b0 = IDX[W_BASE]
for k in ("H", "holdCyb"):
    DAILY[k] = DAILY[k].copy()

main = {k: stats(DAILY[k], W_BASE, W_END) for k in DAILY}

# 同平均仓位恒定持有
hW = lambda s: np.r_[0, s[:-1]][b0 + 1:IDX[W_END] + 1]
k1 = float((hW(ST["C1"][0]) == 1).mean())
k2h, k2c = float((hW(ST["C2"][0]) == 1).mean()), float((hW(ST["C2"][0]) == 2).mean())
k300 = float((hW(POS300) == 1).mean())
same_avg = {
    "C1": {"k": k1, **stats(k1 * rCyb, W_BASE, W_END)},
    "C2": {"kH00300": k2h, "kCyb": k2c, **stats(k2h * rH + k2c * rCyb, W_BASE, W_END)},
    "rule300": {"k": k300, **stats(k300 * rH, W_BASE, W_END)},
}


# ------------------------------------------------------------------ 门槛
def gate_main(m, h):
    return {"O1_diff": m["cagr"] - h["cagr"], "O1": m["cagr"] - h["cagr"] >= 0.02 - 1e-12,
            "O2_diff": m["mdd"] - h["mdd"], "O2": m["mdd"] >= h["mdd"] - 0.03 - 1e-12,
            "O3_diff": m["sharpe"] - h["sharpe"], "O3": m["sharpe"] >= h["sharpe"]}


def placebo(name, c=C):
    s, a = ST[name]
    i0, i1 = b0, IDX[W_END]
    h = np.r_[0, s[:-1]][i0 + 1:i1 + 1]  # 第 i 天承担收益的持仓
    A = np.vstack([np.zeros(i1 - i0)] + [x[i0 + 1:i1 + 1] for x in a])
    N = len(h)
    Dd = days_between(W_BASE, W_END)

    def cagr_of(hk):
        r = A[hk, np.arange(N)]
        prev = np.r_[0, hk[:-1]]
        legs = (hk != prev) * ((prev != 0).astype(int) + (hk != 0).astype(int))
        lg = np.log1p(r).sum() + legs.sum() * np.log(1 - c)
        return float(np.exp(lg * 365.25 / Dd) - 1)

    c0 = cagr_of(h)
    ks = range(250, N - 250 + 1)
    vals = np.array([cagr_of(np.roll(h, -k)) for k in ks])
    p = float((1 + (vals >= c0 - 1e-15).sum()) / (1 + len(vals)))
    return {"cagr0": c0, "K": len(vals), "p": p, "q05": float(np.quantile(vals, 0.05)), "median": float(np.median(vals)),
            "q95": float(np.quantile(vals, 0.95))}


def remove_best_year(dc, dh):
    yc, yh = years_table(dc), years_table(dh)
    best = max(yc, key=lambda y: yc[y] - yh[y])
    i0, i1 = b0, IDX[W_END]
    keep = np.array([CAL[i][:4] != best for i in range(i0 + 1, i1 + 1)])
    rc, rh = dc[i0 + 1:i1 + 1][keep], dh[i0 + 1:i1 + 1][keep]
    n = keep.sum()
    ac, ah = float(np.prod(1 + rc) ** (252 / n) - 1), float(np.prod(1 + rh) ** (252 / n) - 1)
    return {"year": best, "yearDiff": yc[best] - yh[best], "cagrC": ac, "cagrH": ah, "diff": ac - ah, "pass": ac - ah > 0}


gates = {}
for name in ("C1", "C2"):
    g = gate_main(main[name], main["H"])
    halves = []
    for base, end in ((W_BASE, "2018-12-28"), (HALF2_BASE, W_END)):
        sc, sh = stats(DAILY[name], base, end), stats(DAILY["H"], base, end)
        halves.append({"base": base, "end": end, "C": sc, "H": sh, "cagrDiff": sc["cagr"] - sh["cagr"], "mddDiff": sc["mdd"] - sh["mdd"],
                       "pass": (sc["cagr"] - sh["cagr"] > 0) and (sc["mdd"] >= sh["mdd"] - 0.06 - 1e-12)})
    late = stats(run(name, shift=1), W_BASE, W_END)
    gl = gate_main(late, main["H"])
    dbl = stats(run(name, c=2 * C), W_BASE, W_END)
    gd = gate_main(dbl, main["H"])
    gates[name] = {
        **g, "mainPass": g["O1"] and g["O2"] and g["O3"],
        "R1": {"halves": halves, "pass": all(x["pass"] for x in halves)},
        "R2": {"stats": late, "O1_diff": gl["O1_diff"], "O2_diff": gl["O2_diff"], "pass": gl["O1"] and gl["O2"]},
        "R3": placebo(name),
        "R4": remove_best_year(DAILY[name], DAILY["H"]),
        "R5": {"stats": dbl, "O1_diff": gd["O1_diff"], "O2_diff": gd["O2_diff"], "pass": gd["O1"] and gd["O2"]},
    }
# Holm
ps = sorted([(gates[n]["R3"]["p"], n) for n in ("C1", "C2")])
holm_ok = {}
if ps[0][0] * 2 <= 0.10:
    holm_ok[ps[0][1]] = True
    holm_ok[ps[1][1]] = ps[1][0] <= 0.10
else:
    holm_ok = {ps[0][1]: False, ps[1][1]: False}
for n in ("C1", "C2"):
    gates[n]["R3"]["holmPass"] = holm_ok[n]
    gates[n]["R3"]["pass"] = holm_ok[n]
    rpass = all(gates[n][r]["pass"] for r in ("R1", "R2", "R3", "R4", "R5"))
    gates[n]["robustPass"] = rpass
    gates[n]["verdict"] = ("历史未证伪" if rpass else "部分成立（历史）") if gates[n]["mainPass"] else "不通过"
    gates[n]["failed"] = [x for x in ("O1", "O2", "O3") if not gates[n][x]] + [r for r in ("R1", "R2", "R3", "R4", "R5") if not gates[n][r]["pass"]]

# ------------------------------------------------------------------ 必报项
SEGS = [("crash2015", "2015 年股灾", "2015-06-12", "2016-01-28"), ("bear2018", "2018 年熊市", "2018-01-24", "2019-01-03"),
        ("bear2124", "2021–2024 熊市", "2021-02-18", "2024-09-23"), ("rally2409", "2024-09 以后反弹", "2024-09-24", "2026-11-27"),
        ("bull2015", "2015 年上半年牛市", "2014-07-01", "2015-06-12"), ("bull1921", "2019–2021 牛市", "2019-01-02", "2021-02-18"),
        ("drop2026", "2026 年下半年下跌", "2026-07-01", "2026-11-27")]
segments = [{"id": i, "label": l, **{k: seg(DAILY[k], a, b) for k in ("C1", "C2", "H", "rule300", "holdCyb")}} for i, l, a, b in SEGS]
years = {k: years_table(DAILY[k]) for k in ("C1", "C2", "H", "rule300", "holdCyb")}


def activity(s):
    h = s[b0:IDX[W_END] + 1]
    ch = int((h[1:] != h[:-1]).sum())
    return {"inMarket": float((h[1:] != 0).mean()), "changes": int(ch), "changesPerYear": ch / (days_between(W_BASE, W_END) / 365.25)}


acts = {k: activity(ST[k][0]) for k in ("C1", "C2", "rule300")}
acts["C2"]["cybShare"] = float((ST["C2"][0][b0 + 1:IDX[W_END] + 1] == 2).mean())

# 近期分段（CLARIFY-2：共用任务书在预注册冻结、结果算出之后追加的 R6 近期有效要求；只作报告，只能降级不能升级）
RECENT = [("post2013", "Han-Yang-Zhou（2013）发表后", "2013-12-31"), ("since2015", "2015 年起", "2014-12-31"),
          ("since2020", "2020 年起", "2019-12-31"), ("since2023", "2023 年起", "2022-12-30")]
recent = []
for rid, label, base in RECENT:
    rr = {"id": rid, "label": label, "base": base, **{k: stats(DAILY[k], base, W_END) for k in ("C1", "C2", "H", "rule300", "holdCyb")}}
    rr["R6"] = {n: {"cagrDiff": rr[n]["cagr"] - rr["H"]["cagr"], "mddDiff": rr[n]["mdd"] - rr["H"]["mdd"],
                    "pass": (rr[n]["cagr"] - rr["H"]["cagr"] > 0) and (rr[n]["mdd"] >= rr["H"]["mdd"] - 0.03 - 1e-12)} for n in ("C1", "C2")}
    recent.append(rr)

costs = {}
for c in (0.0, 0.001, 0.002, 0.003, 0.005):
    costs[str(c)] = {k: stats(run(k, c=c), W_BASE, W_END) for k in ("C1", "C2", "rule300")}

# 现金计息（Shibor 3M）
sh = {r[0]: r[1] for r in shibor_rows}
rf = np.zeros(T)
last = None
for i, d in enumerate(CAL):
    rf[i] = (last / 100 / 252) if last is not None else 0.0
    if d in sh:
        last = sh[d]
cash_sens = {k: stats(run(k, cash=rf), W_BASE, W_END, rf=rf) for k in ("C1", "C2", "rule300")}
cash_sens["H"] = stats(DAILY["H"], W_BASE, W_END, rf=rf)
cash_sens["holdCyb"] = stats(DAILY["holdCyb"], W_BASE, W_END, rf=rf)

# ------------------------------------------------------------------ 探索（不能采用）
def explore_rule(key, bull=BULL):
    pos = rule_pos(PX[key], bull)
    return engine(pos, [R[key]])[0], pos


expl = {}
for eid, key, label, tag in [("E1", "csi_H00852", "规则 × 中证 1000 全收益", "已看过（L-004）"),
                             ("E2", "csi_H00905", "规则 × 中证 500 全收益", "已看过（L-004）"),
                             ("E3", "csi_H00993", "规则 × 全指信息技术全收益", "已看过（L-004）、事后挑出"),
                             ("E4", "csi_H20184", "规则 × 全指半导体全收益", "事后挑出"),
                             ("E5", "csi_399975", "规则 × 全指证券公司（价格）", "事后挑出、不含息")]:
    d, pos = explore_rule(key)
    expl[eid] = {"label": label, "tag": tag, "window": [W_BASE, W_END], **stats(d, W_BASE, W_END),
                 "hold": stats(R[key], W_BASE, W_END)}
# E1b 长窗口
d, _ = explore_rule("csi_H00852")
expl["E1b"] = {"label": "规则 × 中证 1000 全收益（2005-07 起）", "tag": "已看过（L-056 + L-004），2014-10 前为回填", "window": ["2005-07-06", W_END],
               **stats(d, "2005-07-06", W_END), "hold": stats(R["csi_H00852"], "2005-07-06", W_END), "H": stats(rH, "2005-07-06", W_END)}
# E6 科创 50
d, _ = explore_rule("csi_000688")
st688 = int(np.argmax(~np.isnan(PX["csi_000688"])))
b688 = CAL[st688 + 120]
expl["E6"] = {"label": "规则 × 科创 50（价格）", "tag": "样本短、事后挑出", "window": [b688, W_END], **stats(d, b688, W_END),
              "hold": stats(R["csi_000688"], b688, W_END), "H": stats(rH, b688, W_END)}
# E7 创业板择时过滤
bull_cyb = bull_from(PX["cni_399006"], PX["csi_000922"])
d, _ = explore_rule("cni_399606", bull_cyb)
expl["E7"] = {"label": "C1 改用创业板择时过滤（399006 ÷ 000922）", "tag": "参数变体", "window": [W_BASE, W_END], **stats(d, W_BASE, W_END)}
# E8 C2 用 200 日均线确认
h300 = PX["csi_H00300"]
ma200 = np.array([np.nan if i < 199 else h300[i - 199:i + 1].mean() for i in range(T)])
m200 = np.r_[0, (h300 > ma200)[:-1].astype(int)]
d = engine(np.where(POS300 == 1, np.where(m200 == 1, 2, 1), 0), [rH, rCyb])[0]
expl["E8"] = {"label": "C2 确认改为 200 日均线", "tag": "参数变体", "window": [W_BASE, W_END], **stats(d, W_BASE, W_END)}
# E9 C2 进攻腿换中证 1000
d = engine(np.where(POS300 == 1, np.where(M10 == 1, 2, 1), 0), [rH, R["csi_H00852"]])[0]
expl["E9"] = {"label": "C2 进攻腿换成中证 1000", "tag": "已看过的数据", "window": [W_BASE, W_END], **stats(d, W_BASE, W_END)}
# E10 C2 去掉确认
d = engine(np.where(POS300 == 1, 1, 0), [rCyb])[0]
expl["E10"] = {"label": "C2 去掉确认（沪深 300 信号持仓时一直拿创业板）", "tag": "拆解", "window": [W_BASE, W_END], **stats(d, W_BASE, W_END)}
# E11 大主线
SECT = [f"csi_H009{n}" for n in range(86, 96)]
pick = np.zeros(T, dtype=int)
cur = 0
for i in range(T):
    pick[i] = cur
    if ME[i] and i >= 126:
        mom = [PX[k][i] / PX[k][i - 126] - 1 for k in SECT]
        cur = int(np.argmax(mom)) + 1
d = engine(np.where((POS300 == 1) & (pick > 0), pick, 0), [R[k] for k in SECT])[0]
expl["E11"] = {"label": "大主线：沪深 300 信号持仓时拿 6 个月最强的中证一级行业", "tag": "行业动量，文献弱", "window": [W_BASE, W_END], **stats(d, W_BASE, W_END)}
for e in expl.values():
    hh = e.get("H") or main["H"]
    e["cagrDiffVsH"] = e["cagr"] - hh["cagr"]
    e["mddDiffVsH"] = e["mdd"] - hh["mdd"]


# ------------------------------------------------------------------ ETF 描述性对照（影子口径：510300÷510880、次日开盘成交）
# 主口径（CLARIFY-1）：用东财不复权 + 推出的分红 / 拆分还原「按比例复权」的含息价格（tr）；
# 另报 SPEC 字面口径（东财前复权快照，qfq），前复权是减法复权，早年百分比涨跌被放大，只作对照。
ETF_RAW = json.load(gzip.open(os.path.join(D, "inputs-etf.json.gz")))
DIV_ETF = {"510300", "510880", "159915", "588000", "512880"}  # 前复权差额分段恒定（只有现金分红、没有拆分）的 ETF


def etf_tr(code):
    r0, r1 = ETF_RAW[code + "_fqt0"], ETF_RAW[code + "_fqt1"]
    assert [x[0] for x in r0] == [x[0] for x in r1]
    dates = [x[0] for x in r0]
    ro, rc = np.array([x[1] for x in r0]), np.array([x[2] for x in r0])
    ao, ac = np.array([x[1] for x in r1]), np.array([x[2] for x in r1])
    P, O = np.ones(len(rc)), np.ones(len(rc))
    O[0] = ro[0] / rc[0]
    gap = rc - ac
    for t in range(1, len(rc)):
        div = gap[t - 1] - gap[t] if code in DIV_ETF and gap[t - 1] - gap[t] > 0.0015 else 0.0
        if abs(rc[t] / rc[t - 1] - 1) > 0.25:  # 拆分 / 合并日：用前复权的比例
            P[t] = P[t - 1] * ac[t] / ac[t - 1]
            O[t] = P[t - 1] * ao[t] / ac[t - 1]
        else:
            P[t] = P[t - 1] * (rc[t] + div) / rc[t - 1]
            O[t] = P[t - 1] * (ro[t] + div) / rc[t - 1]
    return dates, O, P


def etf_qfq(code):
    rows = etf_old[code] if code in etf_old else inp["em_etf_" + code]
    return [r[0] for r in rows], np.array([r[1] for r in rows]), np.array([r[2] for r in rows])


def etf_bull(dates, src):
    d3, _, c3 = src("510300")
    d8, _, c8 = src("510880")
    a = dict(zip(d3, c3))
    q, m = [], {}
    for d, c in zip(d8, c8):
        if d not in a:
            continue
        q.append(a[d] / c)
        if len(q) > 20:
            q.pop(0)
        if len(q) == 20:
            m[d] = bool(q[-1] > sum(q) / 20)
    out, last = [], None
    for d in dates:
        if d in m:
            last = m[d]
        out.append(last is not False)
    return out


def timing_gold_open(dates, op, cl, bull, warmup=120, c=C):
    gold, dead = macd_cross(cl)
    cash, units, pend, buy_idx = 1.0, 0.0, None, -1
    eq, st = [], []
    for i in range(len(cl)):
        if pend == "buy":
            units, cash, buy_idx = cash * (1 - c) / op[i], 0.0, i
        elif pend == "sell":
            cash, units = units * op[i] * (1 - c), 0.0
        pend = None
        if i >= warmup:
            if not units and gold[i] and bull[i]:
                pend = "buy"
            elif units and dead[i]:
                if buy_idx == i:
                    pend = "sell"
                else:
                    cash, units = units * cl[i] * (1 - c), 0.0
        eq.append(units * cl[i] if units else cash)
        st.append(1 if units else 0)
    return np.array(eq), st


def wstats(dates, eq, start, end=W_END):
    i0 = next(i for i, d in enumerate(dates) if d >= start)
    i1 = max(i for i, d in enumerate(dates) if d <= end)
    e = eq[i0:i1 + 1] / eq[i0]
    yrs = days_between(dates[i0], dates[i1]) / 365.25
    r = e[1:] / e[:-1] - 1
    return {"from": dates[i0], "years": yrs, "total": float(e[-1] - 1), "cagr": float(e[-1] ** (1 / yrs) - 1) if yrs >= 1 else None,
            "mdd": float((e / np.maximum.accumulate(e) - 1).min()), "sharpe": float(r.mean() / r.std(ddof=1) * np.sqrt(252))}


ETF_NAMES = {"510300": "沪深300ETF", "159915": "创业板ETF", "512100": "中证1000ETF", "510500": "中证500ETF", "588000": "科创50ETF",
             "512480": "半导体ETF", "512880": "证券ETF"}


def etf_block(src):
    d300, o300, c300 = src("510300")
    eq300, st300 = timing_gold_open(d300, o300, c300, etf_bull(d300, src))
    rows = []
    for code in ETF_NAMES:
        dd_, oo, cc = src(code)
        eq, _ = timing_gold_open(dd_, oo, cc, etf_bull(dd_, src))
        ready = dd_[120]
        rows.append({"code": code, "name": ETF_NAMES[code], "listed": dd_[0], "ready": ready,
                     "rule": wstats(dd_, eq, ready), "hold": wstats(dd_, cc, ready),
                     "hold510300": wstats(d300, c300, ready), "rule510300": wstats(d300, eq300, ready)})
    # ETF 版 C2（收盘成交近似）：核心 510300 规则在收盘时的持仓状态，确认（H00300 月末 > 10 月均线）时换 159915
    d15, _, c15 = src("159915")
    s15 = set(d15)
    common = [d for d in d300 if d in s15]
    s300 = dict(zip(d300, st300))
    m10d = {CAL[i]: int(M10[i]) for i in range(T)}
    p300, p15 = dict(zip(d300, c300)), dict(zip(d15, c15))
    eqc2, e, prev = [], 1.0, 0
    for j, d in enumerate(common):
        if j:
            r = (p300[d] / p300[common[j - 1]] - 1) if prev == 1 else (p15[d] / p15[common[j - 1]] - 1) if prev == 2 else 0.0
            e *= 1 + r
        stt = 0 if not s300[d] else (2 if m10d.get(d, 0) == 1 else 1)
        if stt != prev:
            e *= (1 - C) ** ((prev != 0) + (stt != 0))
        prev = stt
        eqc2.append(e)
    ready15 = d15[120]
    c2 = {"from": ready15, "C2etf": wstats(common, np.array(eqc2), ready15), "hold510300": wstats(d300, c300, ready15),
          "rule510300": wstats(d300, eq300, ready15), "note": "收盘成交近似：核心为 510300 开盘成交规则在收盘时的持仓状态，换仓按收盘价"}
    return rows, c2


etf, etf_c2 = etf_block(etf_tr)
etf_qfq_rows, etf_qfq_c2 = etf_block(etf_qfq)
# 前复权失真诊断：510300 各年对 H00300 全收益的日收益 β
hmap = {CAL[i]: PX["csi_H00300"][i] for i in range(T)}
qfq_beta = {}
for name, src in (("qfq", etf_qfq), ("tr", etf_tr)):
    dd_, _, cc = src("510300")
    out = {}
    for y in ("2013", "2015", "2018", "2021", "2024"):
        ix = [i for i, d in enumerate(dd_) if d[:4] == y and i > 0 and d in hmap and dd_[i - 1] in hmap]
        er = np.array([cc[i] / cc[i - 1] - 1 for i in ix])
        hr = np.array([hmap[dd_[i]] / hmap[dd_[i - 1]] - 1 for i in ix])
        out[y] = float(np.polyfit(hr, er, 1)[0])
    qfq_beta[name] = out


# ------------------------------------------------------------------ 输出
def clean(o):
    if isinstance(o, dict):
        return {k: clean(v) for k, v in o.items()}
    if isinstance(o, (list, tuple)):
        return [clean(v) for v in o]
    if isinstance(o, (np.bool_,)):
        return bool(o)
    if isinstance(o, (np.integer,)):
        return int(o)
    if isinstance(o, (np.floating, float)):
        return round(float(o), 12)
    return o


res = {
    "id": "L-088", "spec": "07c439a0", "window": {"base": W_BASE, "end": W_END, "half2Base": HALF2_BASE},
    "inputs": {"inputs.json.gz": hashlib.sha256(open(os.path.join(D, "inputs.json.gz"), "rb").read()).hexdigest()},
    "main": main, "sameAvg": same_avg, "gates": gates, "segments": segments, "years": years, "activity": acts,
    "costs": costs, "cashShibor": cash_sens, "explore": expl, "etf": etf, "etfC2": etf_c2, "recent": recent,
    "etfQfqLiteral": {"rows": etf_qfq_rows, "c2": etf_qfq_c2}, "qfqBeta510300": qfq_beta,
}
json.dump(clean(res), open(OUT, "w"), ensure_ascii=False, indent=1)
for k in ("C1", "C2", "H", "rule300", "holdCyb"):
    m = main[k]
    print(f"{k:8s} CAGR {m['cagr']*100:6.2f}%  MDD {m['mdd']*100:7.2f}%  Sharpe {m['sharpe']:.3f}")
for n in ("C1", "C2"):
    g = gates[n]
    print(n, g["verdict"], "failed:", g["failed"], "O1 %.2f O2 %.2f O3 %.3f p %.4f" % (g["O1_diff"] * 100, g["O2_diff"] * 100, g["O3_diff"], g["R3"]["p"]))
