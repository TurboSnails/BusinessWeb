"""自测：无前视、成本、上轮对齐、仓位边界。用法: python3 -I ma/selftest.py [父目录 prices.csv 路径，可省]"""
import csv, math, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import backtest as bt

D = bt.load(); R = bt.mret(D); W, SIG = bt.weights(D)
ok = []
def check(name, cond, info=""):
    ok.append(bool(cond)); print(("通过 " if cond else "失败 ") + name + (f"  [{info}]" if info else ""))

# ---------- 1 无前视 ----------
rng = np.random.default_rng(0)
js = sorted(W)
viol = 0
for var in [(200, .5, "A"), (100, 1.0, "B"), (250, .25, "C")]:
    base, _ = bt.weights(D, *var)
    for j in js[::7]:
        px = D["close"].copy(); i = D["me"][j]          # 月末当日起全部篡改
        px[i:] *= rng.uniform(0.3, 3.0, len(px) - i)
        w2, _ = bt.weights(D, *var, px=px)
        viol += sum(w2[x] != base[x] for x in js if x <= j)
check("篡改成交日当天及以后 close 不改变该日及之前任何权重（3 种规则抽样）", viol == 0, f"违例 {viol}")
j = js[100]; i = D["me"][j] - 1
check("信号=前一交易日 close vs 含当日 200 日均线（逐点复算）",
      SIG[j][0] == D["dates"][i] and abs(SIG[j][2] - D["close"][i - 199:i + 1].mean()) < 1e-9)
S = bt.simulate(D, R, W, *bt.FULL)
k = 50; jj = S["js"][k]
check("成交日 t 的权重只作用于 t→下一月末的收益（adj 比值）",
      abs(S["spy"][k] - (D["adj"][D["me"][jj + 1]] / D["adj"][D["me"][jj]] - 1)) < 1e-15)
check("首个成交日为 1994-02 月末、末个收益月 2026-11、共 393 月",
      D["months"][S["js"][0]] == "1994-02" and D["months"][S["js"][-1] + 1] == "2026-11" and len(S["js"]) == 393)

# ---------- 2 成本 ----------
c = bt.COST
bh = bt.simulate(D, R, 1.0, *bt.FULL)
spyx = D["adj"][D["me"][S["js"][-1] + 1]] / D["adj"][D["me"][S["js"][0]]]
check("买持: 只扣初始买入 1/(1+c)，此后无交易", abs(bh["Vpre"][-1] - spyx / (1 + c)) < 1e-10 and bh["turn"][1:].sum() == 0)
bh0 = bt.simulate(D, R, 1.0, *bt.FULL, c=0.0)
check("成本 0 时买持 = adj 首尾比", abs(bh0["Vpre"][-1] - spyx) < 1e-10)
f0 = bt.simulate(D, R, 0.8, *bt.FULL, c=0.0)
check("成本 0 时固定 80/20 = 逐月 0.8·SPY+0.2·RF 连乘", abs(f0["Vpre"][-1] - np.prod(1 + 0.8 * f0["spy"] + 0.2 * f0["rf"])) < 1e-10)
Vn, tr = bt.rebalance(1.0, 0.0, 1.0, 0.5, c)
# 卖 SPY (1-V'/2) + 买债 V'/2 = 买卖合计 1 美元 -> V' = 1-c
check("100%→50% 单次切换解析解 V'=1-c, 买卖额=1", abs(Vn - (1 - c)) < 1e-15 and abs(tr - 1.0) < 1e-15)
Vn0, tr0 = bt.rebalance(0.0, 0.0, 1.0, 0.5, c)
check("初始建仓(含短债腿)买入额=V', V'=1/(1+c)", abs(Vn0 - 1 / (1 + c)) < 1e-15 and abs(tr0 - Vn0) < 1e-15)
check("每步费用 = c × 买卖额（全路径）", np.allclose(S["cost"], c * S["turn"] * np.r_[1.0, S["Vpre"][1:-1]], atol=1e-15))
cg = [bt.simulate(D, R, W, *bt.FULL, c=x)["Vpre"][-1] for x in (0, .001, .003)]
check("期末净值随成本单调下降", cg[0] > cg[1] > cg[2], " / ".join(f"{x:.3f}" for x in cg))
check("末月不清仓（无期末交易）", len(S["cost"]) == len(S["Vpre"]) - 1)

# ---------- 3 上轮对齐 ----------
pp = sys.argv[1] if len(sys.argv) > 1 else os.path.join(bt.HERE, "..", "prices.csv")
if os.path.exists(pp):
    pr = list(csv.DictReader(open(pp)))
    pm = {r["date"][:7]: r for r in pr}
    dspy, drf = [], []
    for a, b in zip(pr, pr[1:]):
        jm = D["months"].index(b["date"][:7])
        assert D["dates"][D["me"][jm]] == b["date"]
        dspy.append(abs(float(b["spy_adj"]) / float(a["spy_adj"]) - 1 - R[0][jm]))
        if b["ff_rf"]: drf.append(abs(float(b["ff_rf"]) - R[1][jm]))
    check("prices.csv 月末日期一致且 SPY 月收益一致 (2006-12..2026-11)", max(dspy) < 5e-6, f"float32 级噪声, 最大差 {max(dspy):.2e}")
    check("prices.csv ff_rf 与 rf.csv 一致", max(drf) < 1e-9, f"最大差 {max(drf):.2e}, {len(drf)} 月")
else:
    print("跳过 prices.csv 对齐（文件不存在）")
m = bt.metrics(D, bt.simulate(D, R, W, "2006-12", "2026-11"))
check("复核前轮 2006-12..2026-11 主策略 ≈10.55% / -29.94%",
      round(m["CAGR"] * 100, 2) == 10.55 and round(m["MDD"] * 100, 2) == -29.94, f"{m['CAGR']*100:.4f}% / {m['MDD']*100:.4f}%")
s1 = bt.simulate(D, R, W, "2006-12", "2016-12")
check("分段首月按全期状态建仓", s1["W"][0] == W[s1["js"][0]])

# ---------- 4 仓位边界 ----------
check("主策略权重仅 {0.5, 1}", set(W.values()) <= {0.5, 1.0})
check("SPY/短债头寸非负且合计=成交后净值", (S["E"] >= 0).all() and (S["B"] >= -1e-15).all() and np.allclose(S["E"] + S["B"], S["Vpost"]))
bad = 0
for n in (100, 150, 200, 250):
    for cut in (.25, .5, .75, 1.0):
        for rec in "ABC":
            w, _ = bt.weights(D, n, cut, rec)
            bad += not set(w.values()) <= {1.0 - cut, 1.0}
check("48 组敏感性权重均在 {1-减仓, 1}", bad == 0)
w0, _ = bt.weights(D, 200, 1.0, "A"); z = bt.simulate(D, R, w0, *bt.FULL)
kk = [k for k in range(1, len(z["W"])) if z["W"][k] == 0 and z["W"][k - 1] == 0]
check("减 100% 且未换仓的月份收益 = RF", all(abs(z["Vpre"][k + 1] / z["Vpre"][k] - 1 - z["rf"][k]) < 1e-12 for k in kk), f"{len(kk)} 月")
kk = [k for k in range(1, len(S["W"])) if S["W"][k] == 1 and S["W"][k - 1] == 1]
check("满仓且未换仓的月份收益 = SPY 含息", all(abs(S["Vpre"][k + 1] / S["Vpre"][k] - 1 - S["spy"][k]) < 1e-12 for k in kk), f"{len(kk)} 月")
wA, _ = bt.weights(D, 200, .5, "A"); wB, _ = bt.weights(D, 200, .5, "B"); wC, _ = bt.weights(D, 200, .5, "C")
check("B/C 恢复更慢：减仓月份是 A 的超集", all(wB[j] <= wA[j] and wC[j] <= wA[j] for j in wA))
ev = list(csv.DictReader(open(os.path.join(bt.HERE, "main_events.csv"))))
check("各减仓段对数贡献之和 = ln(主策略/买持 期末净值)",
      abs(sum(float(e["对数贡献"]) for e in ev) - math.log(S["Vpre"][-1] / bh["Vpre"][-1])) < 1e-5)

print(f"\n{sum(ok)}/{len(ok)} 项通过")
sys.exit(0 if all(ok) else 1)
