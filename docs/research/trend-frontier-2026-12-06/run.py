#!/usr/bin/env python3
"""L-131 主实现：GHM 动态快慢趋势（加密确认 C1 / C2 + 探索 X1–X11）。

按 SPEC.md（预注册冻结提交 a0ab52aba）执行。标准库实现，只读冻结输入。
用法：python3 docs/research/trend-frontier-2026-12-06/run.py  → results.json
"""
import csv
import hashlib
import json
import math
import statistics
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = ROOT / "docs/research"
SRC = {
    "btc": R / "recent-health-2026-11-30/inputs/bitstamp_btcusd_daily.json",
    "eth": HERE / "inputs/cm_eth_raw.json",
    "ethb": HERE / "inputs/binance_ethusdt_1d_raw.json",
    "r2": R / "robustness-2026-11-25/inputs.json",
    "r1": R / "return-objective-2026-11-28/inputs.json",
    "cp": R / "trend-1871-2026-11-26/inputs/cp.json",
}
SHA = {
    "btc": "3e3c54a91f56a04ca9faa4cc0d15cfc5aa39eccce4414fbb1216b3c01bebdabf",
    "eth": "0f5ebc2a6c6ddd684d2b3682f7dc2c24d8021480c8bc2bbea378a66f826431f3",
    "ethb": "00c9511d6b795b08872f9bc50a675d71bb05f7fa7e4168702596979cda67ea48",
    "r2": "701bfabf4fdd329964304a5f1f6a0504ef2ea4bce2e956a7fd5fb57c3c1e7d41",
    "r1": "1152386f16137b37d65287981d7bd900c365633d21f91727169af0a00e5c4a38",
    "cp": "cf1625948843bc959524aede64a69004fb28bc9307ed49a5c785e7f111584819",
}
for k, p in SRC.items():
    assert hashlib.sha256(p.read_bytes()).hexdigest() == SHA[k], f"{k} 哈希不符"

PREREG = "a0ab52aba"
END = "2026-11-26"
COST, COST_HI = 0.001, 0.002
COUNTRIES = ["Australia", "Belgium", "Canada", "Denmark", "France", "Germany", "Italy", "Japan",
             "Netherlands", "Norway", "Spain", "Sweden", "Switzerland", "UK"]


def add_month(d, k):
    y, m = map(int, d.split("-"))
    n = y * 12 + m - 1 + k
    return f"{n // 12:04d}-{n % 12 + 1:02d}"


def month_range(a, b):
    out, d = [], a
    while d <= b:
        out.append(d)
        d = add_month(d, 1)
    return out


# ============================================================ GHM 规则
def ghm(months, ex, lag, mode="dyn", warm=36, fixed=None):
    """months: 有序月份；ex: {月: 超额收益}；信号月 d 的仓位作用于 d+lag 的收益。
    返回 {信号月: (状态, 仓位, aCo, aRe)}；估计只用 (s_j, ex_{j+lag})，j+lag ≤ d。"""
    out, pairs = {}, []
    state = {}
    for i, d in enumerate(months):
        win = months[i - 11: i + 1] if i >= 11 else None
        if win is None or len(win) < 12:
            continue
        s = 1 if sum(ex[m] for m in win) / 12 >= 0 else -1
        f = 1 if ex[d] >= 0 else -1
        st = {(1, 1): "Bu", (1, -1): "Co", (-1, -1): "Be", (-1, 1): "Re"}[(s, f)]
        state[d] = st
        j = months[i - lag] if i - lag >= 0 else None
        if j is not None and j in state:
            pairs.append((state[j], ex[d]))
        if mode == "dyn":
            aco, are = estimate(pairs, warm)
        elif mode == "med":
            aco, are = 0.5, 0.5
        else:
            aco, are = fixed
        pos = {"Bu": 1.0, "Be": 0.0, "Co": 1 - aco, "Re": are}[st]
        out[d] = (st, pos, aco, are)
    return out


def estimate(pairs, warm):
    if len(pairs) < warm:
        return 0.5, 0.5
    n = len(pairs)
    g = {k: [r for s, r in pairs if s == k] for k in ("Bu", "Co", "Be", "Re")}
    bb = g["Bu"] + g["Be"]
    mean = lambda xs: sum(xs) / len(xs)
    denom = (mean(g["Bu"]) * len(g["Bu"]) / n if g["Bu"] else 0.0) - (mean(g["Be"]) * len(g["Be"]) / n if g["Be"] else 0.0)
    if not bb or denom <= 0:
        return 0.5, 0.5
    K = mean([r * r for r in bb]) * len(bb) / n / denom
    clip = lambda x: min(1.0, max(0.0, x))
    aco = clip(0.5 * (1 - K * mean(g["Co"]) / mean([r * r for r in g["Co"]]))) if len(g["Co"]) >= 3 else 0.5
    are = clip(0.5 * (1 + K * mean(g["Re"]) / mean([r * r for r in g["Re"]]))) if len(g["Re"]) >= 3 else 0.5
    return aco, are


# ============================================================ 加密：数据与日度引擎
def load_btc():
    rows = json.loads(SRC["btc"].read_text())["rows"]
    return {r[0]: float(r[2]) for r in rows if r[0] <= END}


def load_eth():
    rows = json.loads(SRC["eth"].read_text())["data"]
    return {r["time"][:10]: float(r["PriceUSD"]) for r in rows if r["time"][:10] <= END}


def load_ethb():
    import datetime as dt
    rows = json.loads(SRC["ethb"].read_text())
    out = {}
    for r in rows:
        d = dt.datetime.fromtimestamp(r[0] / 1000, dt.timezone.utc).strftime("%Y-%m-%d")
        if d <= END:
            out[d] = float(r[4])
    return out


class Crypto:
    def __init__(self, closes):
        self.dates = sorted(closes)
        self.c = [closes[d] for d in self.dates]
        self.idx = {d: i for i, d in enumerate(self.dates)}
        me = {}
        for d in self.dates:
            me[d[:7]] = d                         # 每月最后一个有数据的日子
        self.month_end = me
        ms = sorted(me)
        self.months = ms
        self.mclose = {m: closes[me[m]] for m in ms}
        self.ret = {m: self.mclose[m] / self.mclose[ms[i - 1]] - 1 for i, m in enumerate(ms) if i > 0}
        self.rmonths = ms[1:]
        # 执行日：月末之后的第一个数据日（不含数据末尾仍未结束的月）
        self.exec_day = {}
        for m in ms:
            i = self.idx[me[m]]
            if i + 1 < len(self.dates):
                self.exec_day[m] = self.dates[i + 1]

    def signals(self, mode="dyn", fixed=None):
        return ghm(self.rmonths, self.ret, 1, mode, fixed=fixed)

    def schedule(self, pos_by_month, lag_months=0):
        """{执行日: 目标仓位}；lag_months=1 表示用上一个月末的信号（晚一期）。"""
        sched = {}
        sig_months = sorted(pos_by_month)
        for k, m in enumerate(sig_months):
            if m not in self.exec_day:
                continue
            src = sig_months[k - lag_months] if k - lag_months >= 0 else None
            if src is None:
                continue
            sched[self.exec_day[m]] = pos_by_month[src]
        return sched

    def run(self, sched, start, end=END, cost=COST):
        """start = 首个执行日（当日收盘建仓）。返回 (日期列表, 净值列表, 调仓次数)。"""
        i0, i1 = self.idx[start], self.idx[end]
        target = sched[start]
        V = 1.0
        asset = target * V * (1 - cost * target)
        cash = V - target * V
        asset = target * V - cost * target * V
        dates, vals, trades = [start], [asset + cash], 0
        for i in range(i0 + 1, i1 + 1):
            asset *= self.c[i] / self.c[i - 1]
            d = self.dates[i]
            V = asset + cash
            if d in sched:
                tgt = sched[d]
                trade = abs(tgt * V - asset)
                if trade > 1e-12:
                    trades += 1
                V -= cost * trade
                asset, cash = tgt * V, V - tgt * V
            dates.append(d)
            vals.append(asset + cash)
        return dates, vals, trades


def metrics(dates, vals, a=None, b=None):
    import datetime as dt
    if a is not None:
        keep = [i for i, d in enumerate(dates) if d >= a and (b is None or d <= b)]
        i0 = max(keep[0] - 1, 0)                   # 以前一日收盘为基点
        dates, vals = dates[i0: keep[-1] + 1], vals[i0: keep[-1] + 1]
    d0 = dt.date.fromisoformat(dates[0])
    d1 = dt.date.fromisoformat(dates[-1])
    days = (d1 - d0).days
    rets = [vals[i] / vals[i - 1] - 1 for i in range(1, len(vals))]
    peak, mdd = vals[0], 0.0
    for v in vals:
        peak = max(peak, v)
        mdd = min(mdd, v / peak - 1)
    sd = statistics.stdev(rets)
    return {"from": dates[0], "to": dates[-1], "cagr": (vals[-1] / vals[0]) ** (365.25 / days) - 1, "mdd": mdd,
            "sharpe": statistics.mean(rets) / sd * math.sqrt(365), "vol": sd * math.sqrt(365)}


def mdd_of_returns(rets):
    w = peak = 1.0
    out = 0.0
    for r in rets:
        w *= 1 + r
        peak = max(peak, w)
        out = min(out, w / peak - 1)
    return out


def holm(ps):
    order = sorted(range(len(ps)), key=lambda i: ps[i])
    adj, run = [0.0] * len(ps), 0.0
    for rank, i in enumerate(order):
        run = max(run, min(1.0, (len(ps) - rank) * ps[i]))
        adj[i] = run
    return adj


def crypto_candidate(name, closes):
    X = Crypto(closes)
    sig = X.signals("dyn")
    pos = {m: v[1] for m, v in sig.items()}
    sched = X.schedule(pos)
    start = min(sched)
    hold = {d: 1.0 for d in sched}
    dc, vc, tr = X.run(sched, start)
    dh, vh, _ = X.run(hold, start)
    win_months = [m for m in sorted(pos) if m in X.exec_day and X.exec_day[m] in sched]
    avg_pos = sum(pos[m] for m in win_months) / len(win_months)
    dk, vk, _ = X.run({d: avg_pos for d in sched}, start)
    mc, mh, mk = metrics(dc, vc), metrics(dh, vh), metrics(dk, vk)
    years = (len(dc) - 1) / 365.25
    out = {"asset": name, "start": start, "end": END, "cand": mc, "hold": mh, "const": mk, "avgPos": avg_pos,
           "tradesPerYear": tr / years}
    gates = {}
    gates["D1"] = {"diff": mc["mdd"] - mh["mdd"], "pass": mc["mdd"] - mh["mdd"] >= 0.10}
    gates["D2"] = {"diff": mc["cagr"] - mh["cagr"], "pass": mc["cagr"] - mh["cagr"] >= -0.01}
    gates["D3"] = {"diff": mc["cagr"] - mk["cagr"], "pass": mc["cagr"] > mk["cagr"]}
    # R1 两半
    mid = dc[len(dc) // 2][:7] + "-01"
    segs = [(start, prev_day(dc, mid)), (mid, END)]
    r1 = []
    for a, b in segs:
        c_, h_ = metrics(dc, vc, a, b), metrics(dh, vh, a, b)
        r1.append({"from": a, "to": b, "cand": c_, "hold": h_, "mddDiff": c_["mdd"] - h_["mdd"], "cagrDiff": c_["cagr"] - h_["cagr"]})
    gates["R1"] = {"halves": r1, "pass": all(x["mddDiff"] > 0 and x["cagrDiff"] >= -0.02 for x in r1)}
    # R2 晚一期
    s2 = X.schedule(pos, 1)
    s2 = {d: v for d, v in s2.items() if d >= start}
    s2.setdefault(start, pos[sorted(pos)[0]])
    d2, v2, _ = X.run(s2, start)
    m2 = metrics(d2, v2)
    gates["R2"] = {"cand": m2, "mddDiff": m2["mdd"] - mh["mdd"], "cagrDiff": m2["cagr"] - mh["cagr"],
                   "pass": m2["mdd"] - mh["mdd"] >= 0.10 and m2["cagr"] - mh["cagr"] >= -0.01}
    # R3 循环平移
    seq = [pos[m] for m in win_months]
    days = [X.exec_day[m] for m in win_months]
    n = len(seq)
    cnt = 0
    for k in range(1, n):
        sk = {days[i]: seq[(i + k) % n] for i in range(n)}
        _, vv, _ = X.run(sk, start)
        if metrics(dc, vv)["mdd"] >= mc["mdd"]:
            cnt += 1
    gates["R3"] = {"p": (1 + cnt) / n, "shifts": n - 1}
    # R4 去掉最好一段
    rc = [vc[i] / vc[i - 1] - 1 for i in range(1, len(vc))]
    rh = [vh[i] / vh[i - 1] - 1 for i in range(1, len(vh))]
    eps = episodes(vh, 0.50)
    best = None
    for p_, t_ in eps:
        contrib = (vc[t_] / vc[p_]) - (vh[t_] / vh[p_])
        if best is None or contrib > best[2]:
            best = (p_, t_, contrib)
    if best:
        keep = [i for i in range(len(rc)) if not (best[0] <= i < best[1])]
        c4, h4 = mdd_of_returns([rc[i] for i in keep]), mdd_of_returns([rh[i] for i in keep])
        gates["R4"] = {"episode": [dc[best[0]], dc[best[1]]], "contrib": best[2], "episodes": len(eps),
                       "mddCand": c4, "mddHold": h4, "diff": c4 - h4, "pass": c4 - h4 > 0}
    else:
        gates["R4"] = {"episodes": 0, "pass": True}
    # R5 成本翻倍
    d5, v5, _ = X.run(sched, start, cost=COST_HI)
    dh5, vh5, _ = X.run(hold, start, cost=COST_HI)
    m5, mh5 = metrics(d5, v5), metrics(dh5, vh5)
    gates["R5"] = {"cand": m5, "hold": mh5, "mddDiff": m5["mdd"] - mh5["mdd"], "cagrDiff": m5["cagr"] - mh5["cagr"],
                   "pass": m5["mdd"] - mh5["mdd"] >= 0.10 and m5["cagr"] - mh5["cagr"] >= -0.01}
    # R6 近期
    rec = {}
    for a in ("2015-01-01", "2020-01-01", "2023-01-01"):
        c_, h_ = metrics(dc, vc, max(a, start)), metrics(dh, vh, max(a, start))
        rec[a[:4]] = {"cand": c_, "hold": h_, "mddDiff": c_["mdd"] - h_["mdd"], "cagrDiff": c_["cagr"] - h_["cagr"]}
    gates["R6"] = {"segments": rec, "pass": rec["2015"]["mddDiff"] > 0 and rec["2015"]["cagrDiff"] >= -0.02}
    out["gates"] = gates
    out["states"] = state_freq(sig, win_months)
    out["aLast"] = {"aCo": sig[sorted(sig)[-1]][2], "aRe": sig[sorted(sig)[-1]][3]}
    out["aPath"] = {m: [round(sig[m][2], 4), round(sig[m][3], 4)] for m in sorted(sig) if m.endswith("-12")}
    out["equity"] = thin(dc, vc, vh)
    return out, X, sig


def prev_day(dates, d):
    i = max(k for k, x in enumerate(dates) if x < d)
    return dates[i]


def episodes(vals, depth):
    """持有净值从高点跌 ≥ depth 的各段：(高点索引, 低点索引)。"""
    out, i, n = [], 0, len(vals)
    peak_i = 0
    while i < n:
        if vals[i] >= vals[peak_i]:
            peak_i = i
            i += 1
            continue
        j = i
        while j < n and vals[j] < vals[peak_i]:
            j += 1
        seg = range(i, j)
        t = min(seg, key=lambda k: vals[k])
        if vals[t] / vals[peak_i] - 1 <= -depth:
            out.append((peak_i, t))
        i = j
        if j < n:
            peak_i = j
    return out


def state_freq(sig, months):
    f = {}
    for m in months:
        f[sig[m][0]] = f.get(sig[m][0], 0) + 1
    return {k: v / len(months) for k, v in f.items()}


def thin(dates, *series):
    keep = [i for i, d in enumerate(dates) if i == 0 or i == len(dates) - 1 or dates[i][:7] != dates[i + 1][:7]]
    return [[dates[i]] + [round(s[i], 6) for s in series] for i in keep]


def crypto_simple(X, sched, start):
    hold = {d: 1.0 for d in sched}
    dc, vc, tr = X.run(sched, start)
    dh, vh, _ = X.run(hold, start)
    res = {"cand": metrics(dc, vc), "hold": metrics(dh, vh), "tradesPerYear": tr / ((len(dc) - 1) / 365.25)}
    for a in ("2015-01-01", "2020-01-01", "2023-01-01"):
        if a > start:
            res[a[:4]] = {"cand": metrics(dc, vc, a), "hold": metrics(dh, vh, a)}
    return res


def daily_rule_sched(X, fn, start):
    """日度规则：t 日收盘出信号 → t+1 日收盘执行。fn(i) 返回仓位或 None。"""
    sched = {}
    for i in range(len(X.dates) - 1):
        p = fn(i)
        if p is not None and X.dates[i + 1] >= start:
            sched[X.dates[i + 1]] = p
    return sched


def ma(c, i, L):
    return sum(c[i - L + 1: i + 1]) / L if i >= L - 1 else None


def crypto_explore(X, start):
    c = X.c
    out = {}
    s1 = daily_rule_sched(X, lambda i: (1.0 if c[i] >= ma(c, i, 200) else 0.0) if i >= 199 else None, start)
    out["MA200"] = crypto_simple(X, s1, start)
    sc = X.schedule({m: v[1] for m, v in X.signals("fixed", (0.0, 0.81)).items()})
    out["DYNCommon"] = crypto_simple(X, sc, start)
    sm = X.schedule({m: v[1] for m, v in X.signals("med").items()})
    out["MED"] = crypto_simple(X, sm, start)
    Ls = (20, 60, 120, 250, 365)
    s3 = daily_rule_sched(X, lambda i: sum(c[i] >= ma(c, i, L) for L in Ls) / len(Ls) if i >= 364 else None, start)
    out["Ensemble"] = crypto_simple(X, s3, start)
    return out


# ============================================================ 美国月度（L-071 主口径）
R2 = json.loads(SRC["r2"].read_text())
R1 = json.loads(SRC["r1"].read_text())
CP = {m: v / 1200 for m, v in json.loads(SRC["cp"].read_text())["rows"]}
RET = {}
for d, r, c in R2["returns"]:
    RET[d] = (r, c if c is not None else CP[d])
PRICE = dict(R2["price"])
SHARE = [1.0, 0.85, 0.7, 0.5, 0.3]
TIER0 = {d: R1["tierOrder"].index(t) for d, t in R1["monthly"]["timeline"]}


class _Tier(dict):
    def __getitem__(self, d):                      # 1973-01 之前（晚一期 / 分批的首月）沿用 1973-01 档位
        return dict.__getitem__(self, max(d, "1973-01"))


TIER = _Tier(TIER0)
US_MONTHS = month_range("1871-02", "2026-10")
US_EX = {d: RET[d][0] - RET[d][1] for d in US_MONTHS}
US_SIG = ghm(US_MONTHS, US_EX, 2, "dyn")
US_SIG_COMMON = ghm(US_MONTHS, US_EX, 2, "fixed", fixed=(0.0, 0.81))


def below10(d):
    p = PRICE[d]
    return p < sum(PRICE[add_month(d, -k)] for k in range(10)) / 10


def us_series(expo, a, b, lag=2):
    rows = []
    for d in month_range(a, b):
        e = expo(add_month(d, -lag))
        r, c = RET[d]
        rows.append((d, r, c, e))
    return rows


def us_sim(rows, cost=COST):
    out, prev = [], None
    for d, r, c, e in rows:
        turn = 0.0 if prev is None else abs(e - prev)
        out.append(e * r + (1 - e) * c - cost * turn)
        prev = e
    return out


def cagr_m(rp):
    w = 1.0
    for x in rp:
        w *= 1 + x
    return w ** (12 / len(rp)) - 1


def us_stats(rows, cost=COST):
    rp = us_sim(rows, cost)
    ex = [x - row[2] for x, row in zip(rp, rows)]
    sd = statistics.stdev(ex)
    return {"cagr": cagr_m(rp), "mdd": mdd_of_returns(rp), "sharpe": statistics.mean(ex) / sd * math.sqrt(12),
            "avgExposure": sum(r[3] for r in rows) / len(rows), "months": len(rows)}


def us_compare(expo, base, a, b, kind="single"):
    """kind single：对持有（D1 ≥ 10、D2 ≥ −1）；kind combo：对 v2.2（D1 ≥ 3、D2 ≥ −0.5）。"""
    t1, t2 = (0.10, -0.01) if kind == "single" else (0.03, -0.005)
    rc, rb = us_series(expo, a, b), us_series(base, a, b)
    sc, sb = us_stats(rc), us_stats(rb)
    avg = sc["avgExposure"]
    if kind == "single":
        sk = us_stats(us_series(lambda d: avg, a, b))
    else:
        bavg = sb["avgExposure"]
        sk = us_stats(us_series(lambda d: base(d) * avg / bavg, a, b))
    res = {"cand": sc, "base": sb, "const": sk,
           "D1": sc["mdd"] - sb["mdd"], "D2": sc["cagr"] - sb["cagr"], "D3": sc["cagr"] - sk["cagr"]}
    res["passD"] = res["D1"] >= t1 and res["D2"] >= t2 and res["D3"] > 0
    # 两半、晚一期、成本翻倍、近期
    ms = month_range(a, b)
    mid = ms[len(ms) // 2]
    res["halves"] = []
    for x, y in ((a, add_month(mid, -1)), (mid, b)):
        c_, b_ = us_stats(us_series(expo, x, y)), us_stats(us_series(base, x, y))
        res["halves"].append({"from": x, "to": y, "D1": c_["mdd"] - b_["mdd"], "D2": c_["cagr"] - b_["cagr"]})
    c3 = us_stats(us_series(expo, a, b, lag=3))
    res["late"] = {"D1": c3["mdd"] - sb["mdd"], "D2": c3["cagr"] - sb["cagr"]}
    c5, b5 = us_stats(rc, COST_HI), us_stats(rb, COST_HI)
    res["cost2"] = {"D1": c5["mdd"] - b5["mdd"], "D2": c5["cagr"] - b5["cagr"]}
    # 循环平移（回撤）
    es = [r[3] for r in rc]
    n, cnt = len(es), 0
    for k in range(1, n):
        rows = [(r[0], r[1], r[2], es[(i + k) % n]) for i, r in enumerate(rc)]
        if mdd_of_returns(us_sim(rows)) >= sc["mdd"]:
            cnt += 1
    res["placeboP"] = (1 + cnt) / n
    res["recent"] = {}
    for x in ("2015-01", "2020-01", "2023-01"):
        if a < x < b:
            c_, b_ = us_stats(us_series(expo, x, b)), us_stats(us_series(base, x, b))
            res["recent"][x[:4]] = {"cand": c_, "base": b_, "D1": c_["mdd"] - b_["mdd"], "D2": c_["cagr"] - b_["cagr"]}
    return res


def us_explore():
    gh = lambda d: US_SIG[d][1]
    ghc = lambda d: US_SIG_COMMON[d][1]
    hold = lambda d: 1.0
    ma10 = lambda d: 0.0 if below10(d) else 1.0
    v22 = lambda d: SHARE[TIER[d]]
    out = {}
    A, B = "1973-03", "2026-10"
    out["X4"] = {"vsHold": us_compare(gh, hold, A, B), "ma10VsHold": us_compare(ma10, hold, A, B),
                 "commonVsHold": us_compare(ghc, hold, A, B),
                 "aAt1973": US_SIG["1973-01"][2:], "aLast": US_SIG["2026-10"][2:]}
    out["X5"] = us_compare(lambda d: SHARE[TIER[d]] * gh(d), v22, A, B, "combo")
    out["X9"] = us_compare(lambda d: 0.5 * (SHARE[TIER[d]] + SHARE[TIER[add_month(d, -1)]]),
                           v22, A, B, "combo")
    out["X6"] = {"vsHold": us_compare(gh, hold, "1873-03", "1934-12"),
                 "ma10VsHold": us_compare(ma10, hold, "1873-03", "1934-12"),
                 "aAt1934": US_SIG["1934-10"][2:]}
    # X11 条件收益（状态 d → 收益月 d+2 的超额收益）
    def cond(a, b):
        g = {}
        for d in month_range(a, b):
            s = US_SIG.get(add_month(d, -2))
            if s:
                g.setdefault(s[0], []).append(US_EX[d])
        tot = sum(len(v) for v in g.values())
        return {k: {"mean": statistics.mean(v) * 12, "vol": statistics.stdev(v) * math.sqrt(12), "freq": len(v) / tot, "n": len(v)}
                for k, v in g.items()}
    out["X11us"] = {"1872-1972": cond("1873-03", "1972-12"), "1973-2026": cond("1973-03", "2026-10")}
    return out


# ============================================================ 14 国（X7）
def country_explore():
    P = R / "defensive-trend-2026-11-26/inputs/processed"
    out = {}
    for name in COUNTRIES:
        rows = [r for r in csv.DictReader((P / f"{name}.csv").open()) if r["equity_local"] and r["cash_ret"]]
        ms = [r["month"] for r in rows]
        rr = {r["month"]: float(r["equity_local"]) for r in rows}
        cc = {r["month"]: float(r["cash_ret"]) for r in rows}
        ex = {m: rr[m] - cc[m] for m in ms}
        dyn, com = ghm(ms, ex, 1, "dyn"), ghm(ms, ex, 1, "fixed", fixed=(0.0, 0.81))
        idx, w = {}, 1.0
        for m in ms:
            w *= 1 + rr[m]
            idx[m] = w
        ma = {ms[i]: (0.0 if idx[ms[i]] < sum(idx[ms[i - k]] for k in range(10)) / 10 else 1.0) for i in range(9, len(ms))}
        eval_ms = [m for i, m in enumerate(ms) if i >= 13]

        def st(expo, cost=COST):
            rp, prev = [], None
            for i, m in enumerate(eval_ms):
                e = expo(ms[ms.index(m) - 1])
                turn = 0.0 if prev is None else abs(e - prev)
                rp.append(e * rr[m] + (1 - e) * cc[m] - cost * turn)
                prev = e
            return {"cagr": cagr_m(rp), "mdd": mdd_of_returns(rp)}
        h = st(lambda m: 1.0)
        res = {"from": eval_ms[0], "to": eval_ms[-1], "hold": h}
        for k, f in (("dyn", lambda m: dyn[m][1]), ("common", lambda m: com[m][1]), ("ma10", lambda m: ma[m])):
            s = st(f)
            res[k] = {**s, "mddDiff": s["mdd"] - h["mdd"], "cagrDiff": s["cagr"] - h["cagr"]}
        res["aLast"] = dyn[ms[-1]][2:]
        out[name] = res
    summ = {}
    for k in ("dyn", "common", "ma10"):
        md = [v[k]["mddDiff"] for v in out.values()]
        cd = [v[k]["cagrDiff"] for v in out.values()]
        summ[k] = {"shallower": sum(x > 0 for x in md), "shallower10": sum(x >= 0.10 for x in md),
                   "medMddDiff": statistics.median(md), "medCagrDiff": statistics.median(cd),
                   "higherCagr": sum(x > 0 for x in cd)}
    return {"countries": out, "summary": summ}


# ============================================================ 美国日度（X8、X10）
def us_daily():
    rows = [(d, c) for d, c, _ in R1["daily"]["rows"] if d <= "2026-10-31"]
    dates = [d for d, _ in rows]
    cl = [c for _, c in rows]
    n_in = {}
    for d in dates:
        n_in[d[:7]] = n_in.get(d[:7], 0) + 1
    div = {}
    for m in n_in:
        if m in RET and add_month(m, -1) in PRICE:
            div[m] = RET[m][0] - (PRICE[m] / PRICE[add_month(m, -1)] - 1)
    return dates, cl, n_in, div


def daily_run(dates, cl, n_in, div, weight, a, b, cost=COST):
    """weight[i]：第 i 日收益（i−1 收盘 → i 收盘）所持仓位。"""
    w, vals, prev = 1.0, [1.0], None
    rets = []
    i0 = dates.index(a)
    i1 = max(i for i, d in enumerate(dates) if d <= b)
    for i in range(i0 + 1, i1 + 1):
        m = dates[i][:7]
        e = weight[i]
        r = cl[i] / cl[i - 1] - 1 + div[m] / n_in[m]
        c = RET[m][1] / n_in[m]
        turn = 0.0 if prev is None else abs(e - prev)
        x = e * r + (1 - e) * c - cost * turn
        prev = e
        w *= 1 + x
        vals.append(w)
        rets.append(x)
    years = (i1 - i0) / 252
    sd = statistics.stdev(rets)
    return {"cagr": w ** (1 / years) - 1, "mdd": mdd_of_returns(rets), "sharpe": statistics.mean(rets) / sd * math.sqrt(252)}


def us_daily_explore():
    dates, cl, n_in, div = us_daily()
    N = len(dates)
    A, B = "1974-01-02", "2026-10-30"
    out = {}

    def sig_ma10(i):
        if i < 189:
            return None
        return 1.0 if cl[i] >= sum(cl[i - 21 * k] for k in range(10)) / 10 else 0.0

    def apply(decisions):
        """decisions {i: 仓位}：i 日收盘出信号 → i+1 日收盘执行 → 作用于 i+2 日起的收益。"""
        wt, cur = [], 1.0
        for k in range(N):
            if k - 2 in decisions:
                cur = decisions[k - 2]
            wt.append(cur)
        return wt

    def tranche(j):
        return apply({i: sig_ma10(i) for i in range(189, N) if i % 21 == j})

    singles = [daily_run(dates, cl, n_in, div, tranche(j), A, B) for j in range(21)]
    t4 = [tranche(j) for j in (0, 5, 10, 15)]
    w4 = [sum(t[i] for t in t4) / 4 for i in range(N)]
    t21 = [tranche(j) for j in range(21)]
    w21 = [sum(t[i] for t in t21) / 21 for i in range(N)]
    hold = daily_run(dates, cl, n_in, div, [1.0] * N, A, B)

    def summ(xs, k):
        v = sorted(x[k] for x in xs)
        return {"min": v[0], "median": v[len(v) // 2], "max": v[-1]}
    out["X8"] = {"singles": {k: summ(singles, k) for k in ("cagr", "mdd", "sharpe")},
                 "singlesAll": singles,
                 "tranche4": daily_run(dates, cl, n_in, div, w4, A, B),
                 "tranche21": daily_run(dates, cl, n_in, div, w21, A, B), "hold": hold}
    sma = apply({i: (1.0 if cl[i] >= sum(cl[i - 199: i + 1]) / 200 else 0.0) for i in range(199, N)})
    al = 2 / 61
    llt = [cl[0], cl[1]]
    for i in range(2, N):
        llt.append((al - al * al / 4) * cl[i] + (al * al / 2) * cl[i - 1] - (al - 3 * al * al / 4) * cl[i - 2]
                   + 2 * (1 - al) * llt[i - 1] - (1 - al) ** 2 * llt[i - 2])
    lw = apply({i: (1.0 if llt[i] > llt[i - 1] else 0.0) for i in range(60, N)})
    # 月度十个月均线：月内第 k 个交易日（k ≥ 3，从 0 起）用上月信号，否则上上月（L-071 daily_engine）
    pos_in_month, cnt = [], {}
    for d in dates:
        cnt[d[:7]] = cnt.get(d[:7], -1) + 1
        pos_in_month.append(cnt[d[:7]])
    mw = []
    for i, d in enumerate(dates):
        m = d[:7]
        sm = add_month(m, -1) if pos_in_month[i] >= 3 else add_month(m, -2)
        mw.append(0.0 if below10(sm) else 1.0)
    out["X10"] = {"sma200": daily_run(dates, cl, n_in, div, sma, A, B), "llt60": daily_run(dates, cl, n_in, div, lw, A, B),
                  "ma10m": daily_run(dates, cl, n_in, div, mw, A, B), "hold": hold,
                  "switchesPerYear": {k: sum(abs(w[i] - w[i - 1]) > 0 for i in range(dates.index(A) + 1, N)) / ((N - dates.index(A)) / 252)
                                      for k, w in (("sma200", sma), ("llt60", lw), ("ma10m", mw))}}
    for k, w in (("sma200", sma), ("llt60", lw), ("ma10m", mw)):
        out["X10"][k + "_2015"] = daily_run(dates, cl, n_in, div, w, "2015-01-02", B)
    out["X10"]["hold_2015"] = daily_run(dates, cl, n_in, div, [1.0] * N, "2015-01-02", B)
    return out


# ============================================================ 主程序
def main():
    res = {"prereg": PREREG, "end": END}
    c1, BX, bsig = crypto_candidate("BTC", load_btc())
    c2, EX, esig = crypto_candidate("ETH", load_eth())
    ps = holm([c1["gates"]["R3"]["p"], c2["gates"]["R3"]["p"]])
    for c, p in zip((c1, c2), ps):
        c["gates"]["R3"]["holm"] = p
        c["gates"]["R3"]["pass"] = p <= 0.10
        g = c["gates"]
        d_ok = g["D1"]["pass"] and g["D2"]["pass"] and g["D3"]["pass"]
        r_ok = all(g[k]["pass"] for k in ("R1", "R2", "R3", "R4", "R5", "R6"))
        c["verdict"] = "历史未证伪" if d_ok and r_ok else ("部分成立（历史）" if d_ok else "不通过")
    res["C1"], res["C2"] = c1, c2
    # C2 交叉核对：Binance 收盘
    XB = Crypto(load_ethb())
    sb = XB.schedule({m: v[1] for m, v in XB.signals("dyn").items()})
    st = min(sb)
    res["C2binance"] = crypto_simple(XB, sb, st)
    se = EX.schedule({m: v[1] for m, v in esig.items()})
    res["C2cmSameWindow"] = crypto_simple(EX, {d: v for d, v in se.items() if d >= st}, st)
    res["X1to3"] = {"BTC": crypto_explore(BX, c1["start"]), "ETH": crypto_explore(EX, c2["start"])}
    res["X11crypto"] = {"BTC": crypto_cond(BX, bsig), "ETH": crypto_cond(EX, esig)}
    res.update(us_explore())
    res["X7"] = country_explore()
    res.update(us_daily_explore())
    (HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
    for c in (c1, c2):
        g = c["gates"]
        print(c["asset"], c["verdict"], f"cand {c['cand']['cagr']:.4f}/{c['cand']['mdd']:.4f}/{c['cand']['sharpe']:.3f}",
              f"hold {c['hold']['cagr']:.4f}/{c['hold']['mdd']:.4f}/{c['hold']['sharpe']:.3f}",
              {k: g[k].get("pass") for k in g})


def prev_month_key(X, day):
    m = add_month(day[:7], -1)
    return m


def crypto_cond(X, sig):
    g = {}
    ms = sorted(sig)
    for m in ms:
        nxt = add_month(m, 1)
        if nxt in X.ret:
            g.setdefault(sig[m][0], []).append(X.ret[nxt])
    tot = sum(len(v) for v in g.values())
    return {k: {"mean": statistics.mean(v) * 12, "vol": statistics.stdev(v) * math.sqrt(12) if len(v) > 1 else None,
                "freq": len(v) / tot, "n": len(v)} for k, v in g.items()}


if __name__ == "__main__":
    main()
