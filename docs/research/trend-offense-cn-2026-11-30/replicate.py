"""L-088 第二实现：不 import run.py，纯 Python 逐日循环独立重写规则、净值与门槛，与 results.json 逐项比较；
并与 replicate_node.mjs（影子运行同一份 strategies.mjs 的 timingGold）输出的逐日净值比较。
用法：先 node docs/research/trend-offense-cn-2026-11-30/replicate_node.mjs，再 python3 -I replicate.py <本目录>  → replication.json"""
import json, gzip, os, sys, math, datetime

D = sys.argv[1]
inp = json.load(gzip.open(os.path.join(D, "inputs.json.gz")))
res = json.load(open(os.path.join(D, "results.json")))
node = json.load(open(os.path.join(D, "replicate-node.json")))
COST = 0.001

days = sorted(r[0] for r in inp["csi_000300"] if r[0] >= "2004-12-31")
pos_of = {d: i for i, d in enumerate(days)}


def aligned(key):
    m = dict((r[0], r[1]) for r in inp[key])
    out, last = [], None
    for d in days:
        if d in m:
            last = m[d]
        out.append(last)
    return out


hs, div, h300, cyb = aligned("csi_000300"), aligned("csi_000922"), aligned("csi_H00300"), aligned("cni_399606")

# 牛熊（lastBull 语义）
bull, window, state = [], [], None
for a, b in zip(hs, div):
    window.append(a / b)
    window = window[-20:]
    if len(window) == 20:
        state = (window[-1] > sum(window) / 20) is True
    bull.append(state is not False)


def rule_state(px):
    start = next(i for i, v in enumerate(px) if v is not None)
    out = [0] * len(px)
    fast = slow = px[start]
    dea, pdif, pdea = 0.0, None, None
    holding, pending, bought = False, None, -1
    for j, i in enumerate(range(start, len(px))):
        c = px[i]
        if j:
            fast = fast + 2 / 13 * (c - fast)
            slow = slow + 2 / 27 * (c - slow)
        dif = fast - slow
        dea = dea + 0.2 * (dif - dea)
        g = pdif is not None and pdif <= pdea and dif > dea
        dd = pdif is not None and pdif >= pdea and dif < dea
        pdif, pdea = dif, dea
        if pending == "buy":
            holding, bought = True, j
        elif pending == "sell":
            holding = False
        pending = None
        if j >= 120:
            if (not holding) and g and bull[i]:
                pending = "buy"
            elif holding and dd:
                if bought == j:
                    pending = "sell"
                else:
                    holding = False
        out[i] = 1 if holding else 0
    return out


s300, scyb = rule_state(h300), rule_state(cyb)
# 10 个月均线确认（月末算，次日起生效）
conf, closes, cur = [], [], 0
for i, d in enumerate(days):
    conf.append(cur)
    last_of_month = i == len(days) - 1 or days[i + 1][:7] != d[:7]
    if last_of_month:
        closes.append(h300[i])
        if len(closes) >= 10:
            cur = 1 if h300[i] > sum(closes[-10:]) / 10 else 0


def ret(px, i):
    if i == 0 or px[i] is None or px[i - 1] is None:
        return 0.0
    return px[i] / px[i - 1] - 1


assets = {1: h300, 2: cyb}


def daily_net(states, amap, cost=COST):
    out = [0.0] * len(days)
    for i in range(1, len(days)):
        p, q = states[i - 1], states[i]
        g = 1 + (ret(amap[p], i) if p else 0.0)
        if q != p:
            g *= (1 - cost) ** ((p != 0) + (q != 0))
        out[i] = g - 1
    return out


S = {
    "C1": ([2 if x else 0 for x in scyb], assets),
    "C2": ([0 if not a else (2 if b else 1) for a, b in zip(s300, conf)], assets),
    "H": ([1] * len(days), assets),
    "rule300": ([1 if x else 0 for x in s300], assets),
}


def dcount(a, b):
    return (datetime.date.fromisoformat(b) - datetime.date.fromisoformat(a)).days


def summary(r, base, end):
    i0, i1 = pos_of[base], pos_of[end]
    seq = r[i0 + 1:i1 + 1]
    e, peak, mdd = 1.0, 1.0, 0.0
    for x in seq:
        e *= 1 + x
        peak = max(peak, e)
        mdd = min(mdd, e / peak - 1)
    m = sum(seq) / len(seq)
    sd = math.sqrt(sum((x - m) ** 2 for x in seq) / (len(seq) - 1))
    return {"cagr": e ** (365.25 / dcount(base, end)) - 1, "mdd": mdd, "sharpe": m / sd * math.sqrt(252)}


B, E = "2010-12-31", "2026-11-27"
NET = {k: daily_net(*v) for k, v in S.items()}
mine = {k: summary(NET[k], B, E) for k in NET}


def shifted(states):
    return [0] + states[:-1]


def year_ret(r):
    out = {}
    for y in range(2011, 2027):
        e = 1.0
        for i, d in enumerate(days):
            if d[:4] == str(y):
                e *= 1 + r[i]
        out[str(y)] = e - 1
    return out


def drop_best(rc, rh):
    yc, yh = year_ret(rc), year_ret(rh)
    best = max(yc, key=lambda y: yc[y] - yh[y])
    ec = eh = 1.0
    n = 0
    for i in range(pos_of[B] + 1, pos_of[E] + 1):
        if days[i][:4] != best:
            ec *= 1 + rc[i]
            eh *= 1 + rh[i]
            n += 1
    return best, ec ** (252 / n) - eh ** (252 / n)


def placebo_p(states, amap):
    i0, i1 = pos_of[B], pos_of[E]
    N = i1 - i0
    expo = [states[i - 1] for i in range(i0 + 1, i1 + 1)]
    rets = {k: [ret(amap[k], i) for i in range(i0 + 1, i1 + 1)] for k in amap}
    years = dcount(B, E) / 365.25

    def cagr(h):
        lg, prev = 0.0, 0
        for i, x in enumerate(h):
            if x != prev:
                lg += ((prev != 0) + (x != 0)) * math.log(1 - COST)
            if x:
                lg += math.log1p(rets[x][i])
            prev = x
        return math.exp(lg / years) - 1

    c0 = cagr(expo)
    cnt = tot = 0
    for k in range(250, N - 250 + 1):
        tot += 1
        if cagr(expo[k:] + expo[:k]) >= c0 - 1e-15:
            cnt += 1
    return (1 + cnt) / (1 + tot)


checks = {}


def put(name, mine_v, theirs):
    checks[name] = {"replicate": mine_v, "results": theirs, "absdiff": abs(mine_v - theirs)}


for k in ("C1", "C2", "H", "rule300"):
    for f in ("cagr", "mdd", "sharpe"):
        put(f"main.{k}.{f}", mine[k][f], res["main"][k][f])
for n in ("C1", "C2"):
    g = res["gates"][n]
    put(f"{n}.O1", mine[n]["cagr"] - mine["H"]["cagr"], g["O1_diff"])
    put(f"{n}.O2", mine[n]["mdd"] - mine["H"]["mdd"], g["O2_diff"])
    put(f"{n}.O3", mine[n]["sharpe"] - mine["H"]["sharpe"], g["O3_diff"])
    for j, (b, e) in enumerate(((B, "2018-12-28"), ("2018-12-28", E))):
        put(f"{n}.R1.half{j + 1}.cagrDiff", summary(NET[n], b, e)["cagr"] - summary(NET["H"], b, e)["cagr"], g["R1"]["halves"][j]["cagrDiff"])
        put(f"{n}.R1.half{j + 1}.mddDiff", summary(NET[n], b, e)["mdd"] - summary(NET["H"], b, e)["mdd"], g["R1"]["halves"][j]["mddDiff"])
    late = summary(daily_net(shifted(S[n][0]), assets), B, E)
    put(f"{n}.R2.O1", late["cagr"] - mine["H"]["cagr"], g["R2"]["O1_diff"])
    put(f"{n}.R2.O2", late["mdd"] - mine["H"]["mdd"], g["R2"]["O2_diff"])
    best, diff = drop_best(NET[n], NET["H"])
    assert best == g["R4"]["year"], (best, g["R4"]["year"])
    put(f"{n}.R4.diff", diff, g["R4"]["diff"])
    dbl = summary(daily_net(S[n][0], assets, 2 * COST), B, E)
    put(f"{n}.R5.O1", dbl["cagr"] - mine["H"]["cagr"], g["R5"]["O1_diff"])
    put(f"{n}.R5.O2", dbl["mdd"] - mine["H"]["mdd"], g["R5"]["O2_diff"])
    put(f"{n}.R3.p", placebo_p(S[n][0], assets), g["R3"]["p"])

# 近期分段（CLARIFY-2，报告项）
for j, base in enumerate(("2013-12-31", "2014-12-31", "2019-12-31", "2022-12-30")):
    hh = summary(NET["H"], base, E)
    for n in ("C1", "C2"):
        cc = summary(NET[n], base, E)
        put(f"recent.{base}.{n}.cagrDiff", cc["cagr"] - hh["cagr"], res["recent"][j]["R6"][n]["cagrDiff"])
        put(f"recent.{base}.{n}.mddDiff", cc["mdd"] - hh["mdd"], res["recent"][j]["R6"][n]["mddDiff"])

# 与 strategies.mjs（影子运行代码）逐日净值核对
node_cmp = {}
for key, net in (("cni_399606", NET["C1"]), ("csi_H00300", NET["rule300"])):
    nd = node[key]
    i_first = pos_of[nd["dates"][0]]
    e, worst = 1.0, 0.0
    for j, d in enumerate(nd["dates"]):
        i = pos_of[d]
        if i > i_first:
            e *= 1 + net[i]
        worst = max(worst, abs(e / nd["eq"][j] - 1))
    node_cmp[key] = {"days": len(nd["dates"]), "maxRelDiffEquity": worst}

maxdiff = max(v["absdiff"] for v in checks.values())
ok = maxdiff <= 1e-9 and all(v["maxRelDiffEquity"] <= 1e-9 for v in node_cmp.values())
json.dump({"ok": ok, "maxAbsDiff": maxdiff, "n": len(checks), "nodeEquity": node_cmp, "checks": checks},
          open(os.path.join(D, "replication.json"), "w"), ensure_ascii=False, indent=1)
print("ok" if ok else "MISMATCH", len(checks), "checks, max abs diff", maxdiff, node_cmp)
