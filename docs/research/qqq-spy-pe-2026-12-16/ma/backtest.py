"""SPY 200 日均线风控回测。只读同目录 daily.csv / rf.csv，输出 CSV 到同目录。
用法: python3 -I ma/backtest.py
"""
import csv, math, os
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
COST = 0.001
FULL = ("1994-03", "2026-11")
PERIODS = [("全期", "1994-03", "2026-11"), ("段1", "1994-03", "2006-11"), ("段2", "2006-12", "2016-12"),
           ("段3", "2017-01", "2026-11"), ("复核前轮", "2006-12", "2026-11")]
CRISES = [("2000-02", "2000-01", "2002-12"), ("2007-09", "2007-01", "2009-12"),
          ("2020", "2020-01", "2020-12"), ("2022", "2022-01", "2022-12")]


# ---------------- 数据 ----------------
def load(here=HERE):
    d = list(csv.DictReader(open(os.path.join(here, "daily.csv"))))
    dates = [x["date"] for x in d]
    close = np.array([float(x["close"]) for x in d])
    adj = np.array([float(x["adjclose"]) for x in d])
    rf = {x["month"]: float(x["rf"]) for x in csv.DictReader(open(os.path.join(here, "rf.csv")))}
    me = [i for i in range(len(dates)) if i == len(dates) - 1 or dates[i][:7] != dates[i + 1][:7]]  # 月末交易日
    months = [dates[i][:7] for i in me]
    return dict(dates=dates, close=close, adj=adj, rf=rf, me=me, months=months)


def sma(px, n):
    """sma[j] = 含第 j 日在内的 n 日简单均线；不足 n 日为 nan。"""
    cs = np.concatenate([[0.0], np.cumsum(px)])
    out = np.full(len(px), np.nan)
    out[n - 1:] = (cs[n:] - cs[:-n]) / n
    return out


def weights(D, n=200, cut=0.5, rec="A", px=None):
    """返回 {月末序号 j: 在该月末收盘成交后的目标股票权重}，覆盖全期所有成交日（1994-02..2026-10）。
    信号 = 月末前一交易日 close 与含该日的 n 日均线比较；严格低于 -> 减仓。
    恢复: A 当次不低于均线; B 连续 2 个月末不低于; C 达到均线 101%。"""
    px = D["close"] if px is None else px
    s = sma(px, n)
    j0 = D["months"].index(FULL[0]) - 1; j1 = D["months"].index(FULL[1]) - 1
    full, cnt, out, sig = True, 0, {}, {}
    for j in range(j0, j1 + 1):
        i = D["me"][j] - 1                    # 前一交易日
        p, m = px[i], s[i]
        assert not math.isnan(m)
        below = p < m
        if full:
            if below:
                full, cnt = False, 0
        else:
            if rec == "A":
                full = not below
            elif rec == "B":
                cnt = cnt + 1 if not below else 0
                full = cnt >= 2
            elif rec == "C":
                full = p >= 1.01 * m
            else:
                raise ValueError(rec)
        out[j] = 1.0 if full else 1.0 - cut
        sig[j] = (D["dates"][i], p, m)
    return out, sig


def mret(D):
    adj, me, months = D["adj"], D["me"], D["months"]
    spy = {j: adj[me[j]] / adj[me[j - 1]] - 1.0 for j in range(1, len(me))}
    rf = {j: D["rf"][months[j]] for j in range(1, len(me)) if months[j] in D["rf"]}
    return spy, rf


def rebalance(E, B, V, w, c):
    """以总值 V（当前 SPY 市值 E、短债 B，或 E=B=0 全现金）调到权重 w，买卖每 1 美元扣 c。返回 (新值, 成交额)。"""
    Vn = V
    for _ in range(200):
        Vx = V - c * (abs(w * Vn - E) + abs((1 - w) * Vn - B))
        if abs(Vx - Vn) < 1e-15:
            break
        Vn = Vx
    Vn = Vx
    return Vn, abs(w * Vn - E) + abs((1 - w) * Vn - B)


def simulate(D, R, w, a, b, c=COST):
    """收益月 a..b（含）。成交日为月末 j=ja-1..jb-1，w 为 dict 或常数。返回逐月路径。"""
    spy, rf = R
    ja, jb = D["months"].index(a), D["months"].index(b)
    js = list(range(ja - 1, jb))           # 成交日月末序号
    E = B = 0.0; V = 1.0
    Vpre, Vpost, turn, cost, W, Es, Bs = [1.0], [], [], [], [], [], []
    for k, j in enumerate(js):
        wt = w[j] if isinstance(w, dict) else float(w)
        Vn, tr = rebalance(E, B, V, wt, c)
        Vpost.append(Vn); turn.append(tr / V); cost.append(V - Vn); W.append(wt)
        E, B = wt * Vn, (1 - wt) * Vn
        Es.append(E); Bs.append(B)
        E *= 1 + spy[j + 1]; B *= 1 + rf[j + 1]
        V = E + B
        Vpre.append(V)
    return dict(js=js, Vpre=np.array(Vpre), Vpost=np.array(Vpost), turn=np.array(turn), cost=np.array(cost),
                W=np.array(W), E=np.array(Es), B=np.array(Bs),
                rf=np.array([rf[j + 1] for j in js]), spy=np.array([spy[j + 1] for j in js]))


def runs(W):
    """W<1 的连续段 [(起 k, 止 k 含)]。"""
    out, s = [], None
    for k, x in enumerate(W):
        if x < 1 and s is None: s = k
        if x >= 1 and s is not None: out.append((s, k - 1)); s = None
    if s is not None: out.append((s, len(W) - 1))
    return out


def mdd(V, dates):
    pk, pki, best = V[0], 0, (0.0, 0, 0)
    for i, v in enumerate(V):
        if v > pk: pk, pki = v, i
        dd = v / pk - 1
        if dd < best[0]: best = (dd, pki, i)
    return best[0], dates[best[1]], dates[best[2]]


def metrics(D, S, timed=True):
    V = S["Vpre"]; n = len(V) - 1
    dts = [D["dates"][D["me"][j]] for j in S["js"]] + [D["dates"][D["me"][S["js"][-1] + 1]]]
    r = V[1:] / V[:-1] - 1; ex = r - S["rf"]
    dd, p, t = mdd(V, dts)
    return dict(CAGR=V[-1] ** (12 / n) - 1, MDD=dd, 峰=p, 谷=t, 波动=r.std(ddof=1) * math.sqrt(12),
                夏普=ex.mean() / ex.std(ddof=1) * math.sqrt(12), 年换手=S["turn"][1:].sum() / (n / 12),
                平均仓位=S["W"].mean(), 减仓月数=int((S["W"] < 1).sum()) if timed else "", 减仓段数=len(runs(S["W"])) if timed else "", 期末净值=V[-1], 月数=n)


def fmt(x):
    if isinstance(x, float): return f"{x:.6f}"
    return x


def write(name, rows):
    with open(os.path.join(HERE, name), "w", newline="") as f:
        w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
        w.writeheader()
        for r in rows: w.writerow({k: fmt(v) for k, v in r.items()})


def main():
    D = load(); R = mret(D)
    W, SIG = weights(D)
    full_main = simulate(D, R, W, *FULL)

    # ---------- 汇总 ----------
    summ = []
    for name, a, b in PERIODS:
        S = simulate(D, R, W, a, b); m = metrics(D, S); wbar = m["平均仓位"]
        for lab, ww in [("主策略", W), ("买入持有", 1.0), (f"同均仓固定{wbar:.4f}", wbar), ("固定80/20", 0.8)]:
            mm = m if lab == "主策略" else metrics(D, simulate(D, R, ww, a, b), False)
            summ.append(dict(区间=name, 起=a, 止=b, 策略=lab, **mm))
    write("summary.csv", summ)

    # ---------- 敏感性 ----------
    sens = []
    def add(var, n, cut, rec, ww, c=COST):
        for name, a, b in PERIODS:
            S = simulate(D, R, ww, a, b, c); m = metrics(D, S)
            f = metrics(D, simulate(D, R, m["平均仓位"], a, b, c), False)
            sens.append(dict(变体=var, 天数=n, 减仓=cut, 恢复=rec, 成本=c, 区间=name,
                             CAGR=m["CAGR"], MDD=m["MDD"], 波动=m["波动"], 夏普=m["夏普"], 年换手=m["年换手"],
                             平均仓位=m["平均仓位"], 减仓月数=m["减仓月数"], 减仓段数=m["减仓段数"],
                             同仓CAGR=f["CAGR"], 同仓MDD=f["MDD"], 同仓夏普=f["夏普"],
                             差CAGR=m["CAGR"] - f["CAGR"], 差MDD=m["MDD"] - f["MDD"], 差夏普=m["夏普"] - f["夏普"]))
    for n in (100, 150, 200, 250):
        for cut in (0.25, 0.5, 0.75, 1.0):
            for rec in ("A", "B", "C"):
                add("网格", n, cut, rec, weights(D, n, cut, rec)[0])
    add("adjclose趋势", 200, 0.5, "A", weights(D, px=D["adj"])[0])
    add("成本0", 200, 0.5, "A", W, 0.0)
    add("成本0.3%", 200, 0.5, "A", W, 0.003)
    write("sensitivity.csv", sens)

    # ---------- 逐月 ----------
    bh = simulate(D, R, 1.0, *FULL); S = full_main
    pk = np.maximum.accumulate(S["Vpre"])
    rows = []
    for k, j in enumerate(S["js"]):
        sd, sp, sm = SIG[j]
        rows.append(dict(收益月=D["months"][j + 1], 成交日=D["dates"][D["me"][j]], 信号日=sd, 信号close=sp, 均线200=sm,
                         低于=int(sp < sm), 股票权重=S["W"][k], 成交额占比=S["turn"][k], 费用=S["cost"][k],
                         SPY含息=S["spy"][k], RF=S["rf"][k], 策略净收益=S["Vpre"][k + 1] / S["Vpre"][k] - 1,
                         月末净值=S["Vpre"][k + 1], 买持净值=bh["Vpre"][k + 1], 回撤=S["Vpre"][k + 1] / pk[k + 1] - 1))
    write("main_monthly.csv", rows)

    # ---------- 减仓事件 ----------
    ev = []; n = len(S["W"])
    for idx, (ka, kz) in enumerate(runs(S["W"]), 1):
        kb = kz + 1; ja = S["js"][ka]; opened = kb >= n
        st = (S["Vpre"][n] if opened else S["Vpost"][kb]) / S["Vpre"][ka]
        ho = (bh["Vpre"][n] if opened else bh["Vpost"][kb]) / bh["Vpre"][ka]
        jb = S["js"][-1] + 1 if opened else S["js"][kb]
        ev.append(dict(段=idx, 减仓信号日=SIG[ja][0], 减仓成交日=D["dates"][D["me"][ja]],
                       恢复信号日="未恢复" if opened else SIG[jb][0], 恢复成交日="期末未恢复" if opened else D["dates"][D["me"][jb]],
                       减仓月数=kz - ka + 1, SPY含息=D["adj"][D["me"][jb]] / D["adj"][D["me"][ja]] - 1,
                       策略含进出费用=st - 1, 买持=ho - 1, 相对贡献=st / ho - 1, 对数贡献=math.log(st / ho),
                       段内费用占入场净值=S["cost"][ka:kb + (0 if opened else 1)].sum() / S["Vpre"][ka]))
    write("main_events.csv", ev)

    # ---------- 危机 ----------
    wbar = S["W"].mean()
    strat = [("主策略", full_main), ("买入持有", bh), (f"同均仓固定{wbar:.4f}", simulate(D, R, wbar, *FULL)),
             ("固定80/20", simulate(D, R, 0.8, *FULL))]
    cr = []
    for name, a, b in CRISES:
        k0 = S["js"].index(D["months"].index(a) - 1); k1 = S["js"].index(D["months"].index(b) - 1) + 1
        dts = [D["dates"][D["me"][j]] for j in S["js"][k0:k1]] + [D["dates"][D["me"][S["js"][k1 - 1] + 1]]]
        for lab, X in strat:
            V = X["Vpre"][k0:k1 + 1]; dd, p, t = mdd(V, dts)
            cr.append(dict(危机=name, 期初净值日=dts[0], 止=dts[-1], 策略=lab, 累计收益=V[-1] / V[0] - 1, 区间MDD=dd, 峰=p, 谷=t))
    write("crises.csv", cr)

    # ---------- 屏幕摘要 ----------
    print("区间       策略              CAGR     MDD     峰→谷                  波动   夏普  年换手  均仓  减仓月/段")
    for r in summ:
        print(f"{r['区间']:<6}{r['策略']:<14}{r['CAGR']*100:7.2f}% {r['MDD']*100:7.2f}% {r['峰']}→{r['谷']} "
              f"{r['波动']*100:5.2f}% {r['夏普']:5.2f} {r['年换手']:5.2f} {r['平均仓位']:.3f} {r['减仓月数']}/{r['减仓段数']}")
    return D, R, W, SIG, full_main, bh, ev


if __name__ == "__main__":
    main()
