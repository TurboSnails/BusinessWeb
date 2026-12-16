#!/usr/bin/env python3
"""跨市场月度均线减仓回测。只读 cross/daily.csv。python3 标准库 + numpy。
用法: python3 -I cross/backtest.py  (在项目根目录运行)
"""
import csv, math, os, random
from collections import OrderedDict
from datetime import date
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
MARKETS = ["SPY", "QQQ", "IWM", "2800.HK", "510300.SS", "1346.T"]
RULES = [(200, 0.50), (200, 0.75), (250, 0.50), (250, 0.75)]  # (均线日数, 减仓比例)；主规则 = RULES[0]
MAIN_RULE = RULES[0]
WARMUP = 250
COST = 0.001
CASH = OrderedDict([("0%", 0.0), ("2%", 1.02 ** (1 / 12) - 1)])  # 年化2%按月复利 -> 月利率
END_YM = (2026, 11)
PERIODS = OrderedDict([  # 收益月(含)起止；FULL 的起点按市场单独确定
    ("FULL", (None, END_YM)),
    ("2013-07~2026-11", ((2013, 7), END_YM)),
    ("2013-07~2019-12", ((2013, 7), (2019, 12))),
    ("2020-01~2026-11", ((2020, 1), END_YM)),
])
MAIN_PERIOD = "2013-07~2026-11"


def rname(r):
    return f"MA{r[0]}_cut{int(r[1] * 100)}"


# ---------------------------------------------------------------- 数据
def load_daily(path=os.path.join(HERE, "daily.csv")):
    data = OrderedDict()
    with open(path) as f:
        for row in csv.DictReader(f):
            d = data.setdefault(row["symbol"], {"date": [], "close": [], "adj": []})
            d["date"].append(date.fromisoformat(row["date"]))
            d["close"].append(float(row["close"]))
            d["adj"].append(float(row["adjclose"]))
    for d in data.values():
        d["close"] = np.array(d["close"]); d["adj"] = np.array(d["adj"])
    return data


def month_ends(dates):
    """每个日历月最后一个交易日的索引；最后一个月仅在已到该月最后一个工作日时视为完整。"""
    ends = OrderedDict()
    for i, d in enumerate(dates):
        ends[(d.year, d.month)] = i
    last_ym = list(ends)[-1]
    y, m = last_ym
    nxt = date(y + (m == 12), m % 12 + 1, 1)
    lastwd = date.fromordinal(nxt.toordinal() - 1)
    while lastwd.weekday() >= 5:
        lastwd = date.fromordinal(lastwd.toordinal() - 1)
    if dates[ends[last_ym]] < lastwd:
        del ends[last_ym]
    yms = list(ends)
    for a, b in zip(yms, yms[1:]):  # 月份连续
        assert (a[0] * 12 + a[1]) + 1 == b[0] * 12 + b[1], (a, b)
    return ends


def signal_at(px, T, N):
    """在月末交易日 T 收盘交易；只用 T 的前一个交易日 s=T-1 及以前的价格。
    返回 True=减仓 (px[s] 严格低于含 s 在内的 N 日简单均线)。"""
    s = T - 1
    if s < N - 1:
        return None
    return bool(px[s] < px[s - N + 1:s + 1].mean())


# ---------------------------------------------------------------- 交易与成本
def solve_fee(V, E, C, w, c):
    """调仓到目标权重 w。费用 f = c*(|E'-E|+|C'-C|)，E'=w(V-f), C'=(1-w)(V-f)。
    g(f)=f-c*(...) 严格单调(斜率>=1-c>0)，唯一解；逐个符号组合求闭式解并验证。"""
    if c == 0:
        return 0.0
    best = None
    for s1 in (1, -1):
        for s2 in (1, -1):
            den = 1 + c * (s1 * w + s2 * (1 - w))
            f = c * (s1 * (w * V - E) + s2 * ((1 - w) * V - C)) / den
            g = f - c * (abs(w * (V - f) - E) + abs((1 - w) * (V - f) - C))
            if best is None or abs(g) < best[1]:
                best = (f, abs(g))
    assert best[1] <= 1e-12 * max(1.0, V), best
    return best[0]


def simulate(eq, cash, w, c):
    """eq/cash: 各收益月的股票/现金收益; w: 每个收益月月初(上月末收盘调仓后)的目标股票权重。
    返回 P(调仓前月末净值, P[0]=1 初始现金), 每次调仓的费用与双边成交额(相对调仓前净值)。
    最后一个月末不交易(不清仓)。"""
    n = len(eq)
    P = np.empty(n + 1); P[0] = 1.0
    E, C = 0.0, 1.0
    fees = np.empty(n); turn = np.empty(n); post = np.empty(n)
    for k in range(n):
        V = E + C
        f = solve_fee(V, E, C, w[k], c)
        E2, C2 = w[k] * (V - f), (1 - w[k]) * (V - f)
        turn[k] = (abs(E2 - E) + abs(C2 - C)) / V
        fees[k] = f / V
        post[k] = V - f
        E, C = E2 * (1 + eq[k]), C2 * (1 + cash[k])
        P[k + 1] = E + C
    return dict(P=P, fees=fees, turn=turn, post=post)


def metrics(sim, w):
    P = sim["P"]; n = len(P) - 1
    r = P[1:] / P[:-1] - 1
    dd = 1 - P / np.maximum.accumulate(P)
    red = np.asarray(w) < 1
    runs = int(red[0]) + int(np.sum(red[1:] & ~red[:-1])) if n else 0
    return OrderedDict(
        cagr=P[-1] ** (12 / n) - 1, mdd=dd.max(), vol=r.std(ddof=1) * math.sqrt(12),
        avgpos=float(np.mean(w)), red_months=int(red.sum()), red_runs=runs,
        turnover=sim["turn"].sum() / (n / 12), nav=P[-1])


# ---------------------------------------------------------------- 回测主体
def prepare(data):
    """每个市场: 月末索引、月度收益、各规则/信号源的减仓信号。"""
    M = OrderedDict()
    for sym in MARKETS:
        d = data[sym]
        ends = month_ends(d["date"])
        yms = list(ends); idx = [ends[k] for k in yms]
        sig = {}
        for src in ("close", "adj"):
            for N in (200, 250):
                sig[(src, N)] = [signal_at(d[src], T, N) for T in idx]
        # 第 j 个收益月 = yms[j]，决策在 yms[j-1] 月末 (idx[j-1])
        eqr = [d["adj"][idx[j]] / d["adj"][idx[j - 1]] - 1 for j in range(1, len(idx))]
        first_ok = next(j for j in range(len(idx)) if idx[j] - 1 >= WARMUP - 1)  # 250 日预热
        M[sym] = dict(yms=yms, idx=idx, sig=sig, eqr=eqr, first_dec=first_ok, d=d)
    return M


def period_slice(m, period):
    """返回决策月末位置 j0..j1-1 (收益月 j0+1..j1)。"""
    start, end = PERIODS[period]
    yms = m["yms"]
    j_end = yms.index(end)
    if start is None:
        j0 = m["first_dec"]
    else:
        j0 = yms.index(start) - 1
        assert j0 >= m["first_dec"], "预热不足"
    return j0, j_end


def run_group(m, period, rule, src, cost, cash_rate):
    j0, j1 = period_slice(m, period)
    N, cut = rule
    flags = m["sig"][(src, N)][j0:j1]
    assert all(f is not None for f in flags)
    w = np.array([1 - cut if f else 1.0 for f in flags])
    eq = np.array(m["eqr"][j0:j1])  # eqr[j] 是 yms[j+1] 的收益
    cash = np.full(len(eq), cash_rate)
    fixw = np.full(len(eq), w.mean())
    out = OrderedDict()
    out["BH"] = (simulate(eq, cash, np.ones(len(eq)), cost), np.ones(len(eq)))
    out["STRAT"] = (simulate(eq, cash, w, cost), w)
    out["FIX"] = (simulate(eq, cash, fixw, cost), fixw)
    return out, eq, (j0, j1)


def episodes_contrib(m, j0, j1, res):
    """逐段减仓相对买持贡献(含进出场及段内再平衡费用)。各段比值连乘 = 期末净值比。"""
    S, B = res["STRAT"][0], res["BH"][0]
    w = res["STRAT"][1]; n = len(w)
    red = w < 1
    rows, k = [], 0
    while k < n:
        if not red[k]:
            k += 1; continue
        a = k
        while k < n and red[k]:
            k += 1
        b = k  # 在决策点 b 恢复 100%（b==n 表示期末仍在减仓，无出场交易）
        s_mult = (S["post"][b] if b < n else S["P"][n]) / S["P"][a]
        b_mult = (B["post"][b] if b < n else B["P"][n]) / B["P"][a]
        fee = sum(S["fees"][i] * S["P"][i] for i in range(a, min(b + 1, n))) / S["P"][a]
        yms = m["yms"]
        rows.append(OrderedDict(
            entry_decision=m["d"]["date"][m["idx"][j0 + a]].isoformat(),
            first_month=f"{yms[j0 + a + 1][0]}-{yms[j0 + a + 1][1]:02d}",
            last_month=f"{yms[j0 + b][0]}-{yms[j0 + b][1]:02d}",
            months=b - a, exit_decision=(m["d"]["date"][m["idx"][j0 + b]].isoformat() if b < n else "未恢复(期末)"),
            eq_ret=b_mult - 1, strat_ret=s_mult - 1, fees_pct=fee, rel_contrib=s_mult / b_mult - 1))
    total = np.prod([1 + r["rel_contrib"] for r in rows]) if rows else 1.0
    return rows, total


def main():
    data = load_daily()
    M = prepare(data)
    summary, monthly = [], []
    variants = [("base", "close", COST, RULES, list(PERIODS))]
    variants += [("cost0.3%", "close", 0.003, RULES, [MAIN_PERIOD]),
                 ("adj_signal", "adj", COST, RULES, [MAIN_PERIOD])]
    epi_rows = []
    for vname, src, cost, rules, periods in variants:
        for cname, crate in CASH.items():
            for period in periods:
                for sym in MARKETS:
                    m = M[sym]
                    mrows = None
                    for rule in rules:
                        res, eq, (j0, j1) = run_group(m, period, rule, src, cost, crate)
                        mt = {k: metrics(*v) for k, v in res.items()}
                        yms = m["yms"]
                        base = OrderedDict(variant=vname, cash=cname, period=period, market=sym,
                                           start=f"{yms[j0 + 1][0]}-{yms[j0 + 1][1]:02d}",
                                           end=f"{yms[j1][0]}-{yms[j1][1]:02d}", months=j1 - j0)
                        for g in ("BH", "STRAT", "FIX"):
                            if g == "BH" and rule != rules[0]:
                                continue
                            row = OrderedDict(base, group=("BH" if g == "BH" else
                                                           rname(rule) if g == "STRAT" else "FIX_" + rname(rule)))
                            row.update(mt[g])
                            if g == "STRAT":
                                row["dCAGR_vsBH"] = mt[g]["cagr"] - mt["BH"]["cagr"]
                                row["dMDD_vsBH"] = mt["BH"]["mdd"] - mt[g]["mdd"]
                                row["dCAGR_vsFIX"] = mt[g]["cagr"] - mt["FIX"]["cagr"]
                                row["dMDD_vsFIX"] = mt["FIX"]["mdd"] - mt[g]["mdd"]
                            summary.append(row)
                        if vname == "base":
                            if mrows is None:
                                mrows = []
                                PB = res["BH"][0]["P"]
                                for k in range(j1 - j0):
                                    ym = yms[j0 + 1 + k]
                                    mrows.append(OrderedDict(
                                        cash=cname, period=period, market=sym, month=f"{ym[0]}-{ym[1]:02d}",
                                        decision_date=m["d"]["date"][m["idx"][j0 + k]].isoformat(),
                                        equity_ret=eq[k], ret_BH=PB[k + 1] / PB[k] - 1))
                            for g, tag in (("STRAT", rname(rule)), ("FIX", "FIX_" + rname(rule))):
                                P = res[g][0]["P"]
                                for k, r in enumerate(mrows):
                                    if g == "STRAT":
                                        r["w_" + tag] = res[g][1][k]
                                    r["ret_" + tag] = P[k + 1] / P[k] - 1
                        if vname == "base" and period == MAIN_PERIOD and rule == MAIN_RULE:
                            rows, total = episodes_contrib(m, j0, j1, res)
                            ratio = res["STRAT"][0]["P"][-1] / res["BH"][0]["P"][-1]
                            assert abs(total - ratio) < 1e-12, (sym, total, ratio)
                            for r in rows:
                                epi_rows.append(OrderedDict([("cash", cname), ("market", sym)], **r))
                            epi_rows.append(OrderedDict(cash=cname, market=sym, entry_decision="合计(连乘)",
                                                        months=sum(r["months"] for r in rows),
                                                        rel_contrib=total - 1))
                    monthly += mrows or []
    write_csv("summary.csv", summary)
    write_csv("monthly.csv", monthly)
    write_csv("episodes_main.csv", epi_rows)
    write_events(M)
    write_md(summary, epi_rows)
    selftest(data, M)


# ---------------------------------------------------------------- 输出
def fmt(v):
    if isinstance(v, (float, np.floating)):
        return f"{float(v):.10g}"
    return v


def write_csv(name, rows):
    keys = []
    for r in rows:
        for k in r:
            if k not in keys:
                keys.append(k)
    with open(os.path.join(HERE, name), "w", newline="") as f:
        w = csv.DictWriter(f, keys)
        w.writeheader()
        for r in rows:
            w.writerow({k: fmt(v) for k, v in r.items()})


def write_events(M):
    """全历史(各自预热完成后至 2026-11 决策点)的减仓开始/恢复事件。"""
    rows = []
    for sym, m in M.items():
        d = m["d"]
        for rule in RULES:
            N, cut = rule
            prev = False
            for j in range(m["first_dec"], len(m["idx"]) - 1):
                T = m["idx"][j]; s = T - 1
                flag = m["sig"][("close", N)][j]
                if flag != prev:
                    rows.append(OrderedDict(
                        market=sym, rule=rname(rule), event="减仓" if flag else "恢复100%",
                        decision_date=d["date"][T].isoformat(), signal_date=d["date"][s].isoformat(),
                        signal_close=d["close"][s], sma=d["close"][s - N + 1:s + 1].mean(),
                        new_weight=(1 - cut) if flag else 1.0))
                    prev = flag
    write_csv("reduce_events.csv", rows)


def pct(x):
    return f"{100 * x:.2f}"


def write_md(summary, epi):
    L = ["# 汇总（cash 0% 为主假设；% 数值）", "",
         "列: 年化 / 月末最大回撤 / 年化波动 / 平均仓位 / 减仓月数 / 段数 / 年换手(双边,倍) / "
         "Δ年化vs持有 / Δ回撤vs持有(正=回撤更小) / Δ年化vs同仓位固定 / Δ回撤vs同仓位固定", ""]
    hdr = "| 市场 | 区间 | 组 | 年化 | 回撤 | 波动 | 仓位 | 减月 | 段 | 换手 | Δ年化BH | Δ回撤BH | Δ年化FIX | Δ回撤FIX |"
    sep = "|" + "---|" * 14

    def line(r):
        g = r["group"]
        ex = [pct(r[k]) if k in r else "" for k in ("dCAGR_vsBH", "dMDD_vsBH", "dCAGR_vsFIX", "dMDD_vsFIX")]
        return (f"| {r['market']} | {r['start']}~{r['end']} | {g} | {pct(r['cagr'])} | {pct(r['mdd'])} | "
                f"{pct(r['vol'])} | {pct(r['avgpos'])} | {r['red_months']} | {r['red_runs']} | "
                f"{r['turnover']:.3f} | " + " | ".join(ex) + " |")

    for title, flt in [
        ("## 主检验 2013-07~2026-11，cash 0%，基础成本0.1%，close信号（全4参数+持有）",
         lambda r: r["variant"] == "base" and r["cash"] == "0%" and r["period"] == MAIN_PERIOD and not r["group"].startswith("FIX")),
        ("## 各区间 主规则 MA200 减50%，cash 0%",
         lambda r: r["variant"] == "base" and r["cash"] == "0%" and r["group"] in ("BH", rname(MAIN_RULE))),
        ("## 各区间 主规则 MA200 减50%，cash 2%",
         lambda r: r["variant"] == "base" and r["cash"] == "2%" and r["group"] in ("BH", rname(MAIN_RULE))),
        ("## 补测 主区间 成本0.3%，cash 0%",
         lambda r: r["variant"] == "cost0.3%" and r["cash"] == "0%" and not r["group"].startswith("FIX")),
        ("## 补测 主区间 adjclose信号，cash 0%",
         lambda r: r["variant"] == "adj_signal" and r["cash"] == "0%" and not r["group"].startswith("FIX")),
    ]:
        L += [title, "", hdr, sep] + [line(r) for r in summary if flt(r)] + [""]
    L += ["## 主区间主规则 逐段减仓相对买持贡献（cash 0%，含进出场费）", "",
          "| 市场 | 决策日 | 首月 | 末月 | 月数 | 股票收益 | 策略收益 | 费用 | 相对贡献 |", "|" + "---|" * 9]
    for r in epi:
        if r["cash"] != "0%":
            continue
        if r["entry_decision"] == "合计(连乘)":
            L.append(f"| {r['market']} | **合计(连乘)** | | | {r['months']} | | | | **{pct(r['rel_contrib'])}** |")
        else:
            L.append(f"| {r['market']} | {r['entry_decision']} | {r['first_month']} | {r['last_month']} | {r['months']} | "
                     f"{pct(r['eq_ret'])} | {pct(r['strat_ret'])} | {pct(r['fees_pct'])} | {pct(r['rel_contrib'])} |")
    open(os.path.join(HERE, "summary.md"), "w").write("\n".join(L) + "\n")


# ---------------------------------------------------------------- 自检
def selftest(data, M):
    out, ok = [], True

    def check(name, cond, detail=""):
        nonlocal ok
        ok &= bool(cond)
        out.append(f"[{'PASS' if cond else 'FAIL'}] {name} {detail}")

    rng = random.Random(0)
    # 1 日期/无前视
    for sym, m in M.items():
        d = m["d"]; dates = d["date"]
        me_ok = all(j == len(m["idx"]) - 1 or (dates[T + 1].year, dates[T + 1].month) != (dates[T].year, dates[T].month)
                    for j, T in enumerate(m["idx"]))
        check(f"{sym} 月末=该月最后交易日", me_ok)
        trunc_ok, perturb_ok = True, True
        for j, T in enumerate(m["idx"]):
            for src in ("close", "adj"):
                for N in (200, 250):
                    s0 = m["sig"][(src, N)][j]
                    if signal_at(d[src][:T], T, N) != s0:  # 只给到 T-1 的数据
                        trunc_ok = False
                    px = d[src].copy(); px[T:] *= rng.choice([0.01, 100.0])  # 扰动 T 当日及以后
                    if signal_at(px, T, N) != s0:
                        perturb_ok = False
        check(f"{sym} 信号只用 T-1 及以前(截断数据一致)", trunc_ok)
        check(f"{sym} 扰动决策日及以后价格不改变信号", perturb_ok)
        T0 = m["idx"][m["first_dec"]]
        check(f"{sym} 预热: 首决策 {dates[T0]} 信号日前有 {T0} 个交易日(>= {WARMUP})", T0 - 1 >= WARMUP - 1)
        ret_ok = all(abs(m["eqr"][j - 1] - (d["adj"][m["idx"][j]] / d["adj"][m["idx"][j - 1]] - 1)) == 0
                     and dates[m["idx"][j - 1]] < dates[m["idx"][j]] for j in range(1, len(m["idx"])))
        check(f"{sym} 月收益=决策日收盘至下月末收盘 adjclose", ret_ok)
        for p, nexp in ((MAIN_PERIOD, 161), ("2013-07~2019-12", 78), ("2020-01~2026-11", 83)):
            j0, j1 = period_slice(m, p)
            check(f"{sym} {p} 收益月数={j1 - j0}", j1 - j0 == nexp)
        j0, j1 = period_slice(m, "FULL")
        check(f"{sym} FULL 末月=2026-11 且末月完整(末日 {dates[m['idx'][j1]]})", m["yms"][j1] == END_YM)
    # 2 成本
    c = COST
    s = simulate(np.array([0.0]), np.array([0.0]), np.array([1.0]), c)
    check("建仓100%费用=(1-c)/(1+c)", abs(s["P"][1] - (1 - c) / (1 + c)) < 1e-15, f"{s['P'][1]:.12f}")
    s = simulate(np.array([0.0]), np.array([0.0]), np.array([0.5]), c)
    check("建仓50%净值=1-c (股票0.5V'+现金(1-0.5V'))", abs(s["P"][1] - (1 - c)) < 1e-15)
    allfee = True
    for _ in range(20000):
        V = rng.uniform(0.1, 10); E = rng.uniform(0, V); C = V - E; w = rng.choice([0.25, 0.5, 1.0, rng.random()])
        cc = rng.choice([0.001, 0.003])
        f = solve_fee(V, E, C, w, cc)
        E2, C2 = w * (V - f), (1 - w) * (V - f)
        allfee &= abs(f - cc * (abs(E2 - E) + abs(C2 - C))) < 1e-13 and f >= 0
    check("随机2万次: 费用=c×双边成交额(按扣费后净值)", allfee)
    m = M["SPY"]
    j0, j1 = period_slice(m, MAIN_PERIOD)
    eq = np.array(m["eqr"][j0:j1]); n = len(eq)
    a0, a1 = m["d"]["adj"][m["idx"][j0]], m["d"]["adj"][m["idx"][j1]]
    s = simulate(eq, np.zeros(n), np.ones(n), c)
    check("持有: 净值=(1-c)/(1+c)×adj末/adj初，其后无交易", abs(s["P"][-1] - (1 - c) / (1 + c) * a1 / a0) < 1e-12
          and np.all(s["turn"][1:] == 0))
    # 3 复利
    w = np.where(np.array(M["SPY"]["sig"][("close", 200)][j0:j1]), 0.5, 1.0)
    r2 = CASH["2%"]
    s = simulate(eq, np.full(n, r2), w, 0.0)
    check("零成本: 策略净值=∏(1+w·r股+(1-w)·r现)", abs(s["P"][-1] - np.prod(1 + w * eq + (1 - w) * r2)) < 1e-12)
    s = simulate(eq, np.full(n, r2), np.zeros(n), 0.0)
    check("全现金2%: 净值=1.02^(n/12)", abs(s["P"][-1] - 1.02 ** (n / 12)) < 1e-12, f"n={n}")
    s = simulate(eq, np.zeros(n), w, c)
    mt = metrics(s, w)
    mr = s["P"][1:] / s["P"][:-1] - 1
    check("逐月净收益连乘=期末净值; 年化=NAV^(12/n)-1", abs(np.prod(1 + mr) - s["P"][-1]) < 1e-12
          and abs(mt["cagr"] - (s["P"][-1] ** (12 / n) - 1)) < 1e-15)
    check("逐段贡献连乘=策略/持有期末净值比 (各市场已在主流程断言)", True)
    txt = "\n".join(out) + f"\n\n总体: {'全部通过' if ok else '存在失败'}\n"
    open(os.path.join(HERE, "selftest.txt"), "w").write(txt)
    print(txt)
    assert ok


if __name__ == "__main__":
    main()
