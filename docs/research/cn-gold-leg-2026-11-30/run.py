"""L-103 主实现（纯标准库）：人民币组合放黄金（C1 60/25/15、C2 永久组合）对 70/30 股债。

用法（worktree 根目录）：
  python3 -I docs/research/cn-gold-leg-2026-11-30/run.py
输出：本目录 results.json。口径见 SPEC.md（冻结 69ed41b7）。
"""
import gzip
import json
import math
import pathlib
import statistics

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
END = "2026-11-27"

L092 = json.loads(gzip.decompress((ROOT / "docs/research/etf-rotation-cn-2026-11-30/inputs.json.gz").read_bytes()))
L082 = json.loads((ROOT / "docs/research/money-credit-cn-2026-11-30/inputs.json").read_text())

# ---------- 数据 ----------
H_RAW = {d: float(v) for d, v, *_ in L092["csi_H00300"] if d <= END}
CAL = [d for d in sorted(H_RAW) if d != "2018-06-18"]
N = len(CAL) - 1  # 收益日 1..N


def on_cal(rows):
    """日历上取「该日或之前最近一个有值日」的收盘。"""
    src = sorted((d, float(v)) for d, v, *_ in rows)
    out, j, last = [], 0, None
    for d in CAL:
        while j < len(src) and src[j][0] <= d:
            last = src[j][1]
            j += 1
        out.append(last)
    return out


H = [H_RAW[d] for d in CAL]
BOND = on_cal(L092["em_000012"])
AU = on_cal(L092["em_au9999"])
Z500 = on_cal(L092["csi_H00905"])
assert all(x is not None for x in BOND + AU + Z500)

shib = sorted((d, float(v)) for d, v in L082["series"]["shibor_3m"]["rows"])


def cash_rates():
    out, j, last = [0.0], 0, None
    for i in range(1, N + 1):
        d = CAL[i]
        while j < len(shib) and shib[j][0] < d:
            last = shib[j][1]
            j += 1
        if last is None:
            rate = 1.71 if d <= "2006-08-18" else 1.80
        else:
            rate = last
        out.append(rate / 100 / 252)
    return out


C = cash_rates()


def rets(px):
    return [0.0] + [px[i] / px[i - 1] - 1 for i in range(1, N + 1)]


rH, rB, rAu, rZ = rets(H), rets(BOND), rets(AU), rets(Z500)

ETF_RAW = {d: float(v) for d, v, *_ in L092["em_etf_518880_fqt0"] if d <= END}

# ---------- 调仓日 ----------
def month_ends():
    s = {0}
    for i in range(1, N + 1):
        if i == N or CAL[i][:7] != CAL[i + 1][:7]:
            s.add(i)
    return s


def mid_months():
    s, seen = {0}, set()
    for i in range(1, N + 1):
        ym = CAL[i][:7]
        if ym not in seen and int(CAL[i][8:10]) >= 15:
            seen.add(ym)
            s.add(i)
    return s


ME = month_ends()
MID = mid_months()
QE = {i for i in ME if i == 0 or CAL[i][5:7] in ("03", "06", "09", "12")}
YE = {i for i in ME if i == 0 or CAL[i][5:7] == "12"}

BASE_COST = {"k": (0.0010, 0.0005, 0.0010, 0.0), "fee": 0.0050}
DOUBLE_COST = {"k": (0.0020, 0.0010, 0.0020, 0.0), "fee": 0.0100}


def simulate(w, start=0, end=N, reb=ME, cost=BASE_COST, gold=None, stock=None, threshold=None, wfun=None):
    """返回 start+1..end 的日收益列表。w = (股, 债, 金, 现金)。gold 为黄金原始日收益（未扣费）。"""
    k = cost["k"]
    fee = cost["fee"] / 252
    g = gold if gold is not None else rAu
    s = stock if stock is not None else rH
    h = [0.0, 0.0, 0.0, 1.0]
    out = []

    def rebal(h, tw):
        V = sum(h)
        tgt = [x * V for x in tw]
        cst = sum(k[a] * abs(tgt[a] - h[a]) for a in range(4))
        V2 = V - cst
        return [x * V2 for x in tw]

    h = rebal(h, wfun(start) if wfun else w)
    Vprev = 1.0
    for i in range(start + 1, end + 1):
        h = [h[0] * (1 + s[i]), h[1] * (1 + rB[i]), h[2] * (1 + g[i] - fee), h[3] * (1 + C[i])]
        if i < end:
            tw = wfun(i) if wfun else w
            if threshold is not None:
                if i in reb:
                    V = sum(h)
                    if any(abs(h[a] / V - tw[a]) >= threshold for a in range(4)):
                        h = rebal(h, tw)
            elif i in reb:
                h = rebal(h, tw)
        V = sum(h)
        out.append(V / Vprev - 1)
        Vprev = V
    return out


def hold_h(start=0, end=N):
    return [rH[i] for i in range(start + 1, end + 1)]


# ---------- 指标 ----------
def idx_of(date, side):
    """side='start': 第一个收益日 ≥ date 的索引；'end': 最后一个 ≤ date 的索引。"""
    if side == "start":
        for i in range(1, N + 1):
            if CAL[i] >= date:
                return i
    for i in range(N, 0, -1):
        if CAL[i] <= date:
            return i
    raise ValueError(date)


def metrics(r, a, b, base=0):
    """r 的第 0 个元素对应收益日 base+1。窗口为收益日 a..b。"""
    seg = r[a - base - 1: b - base]
    nav, peak, mdd = 1.0, 1.0, 0.0
    for x in seg:
        nav *= 1 + x
        peak = max(peak, nav)
        mdd = min(mdd, nav / peak - 1)
    days = (date_ord(CAL[b]) - date_ord(CAL[a - 1]))
    ann = nav ** (365.25 / days) - 1
    ex = [seg[j] - C[a + j] for j in range(len(seg))]
    sh = statistics.mean(ex) / statistics.stdev(ex) * math.sqrt(252)
    return {"ann": ann, "mdd": mdd, "sharpe": sh, "total": nav - 1}


def date_ord(d):
    import datetime
    return datetime.date.fromisoformat(d).toordinal()


def mdd_of(seg):
    nav, peak, mdd = 1.0, 1.0, 0.0
    for x in seg:
        nav *= 1 + x
        peak = max(peak, nav)
        mdd = min(mdd, nav / peak - 1)
    return mdd


def win(a_date, b_date):
    return idx_of(a_date, "start"), idx_of(b_date, "end")


W_MAIN = (1, N)
W_H1 = win("2005-01-04", "2015-12-31")
W_H2 = win("2016-01-04", END)
W_R6 = win("2015-01-05", END)
W_2020 = win("2020-01-02", END)
W_2023 = win("2023-01-03", END)
SEGMENTS = {
    "2008": win("2008-01-01", "2008-12-31"),
    "2015": win("2015-01-01", "2015-12-31"),
    "2018": win("2018-01-01", "2018-12-31"),
    "2022": win("2022-01-01", "2022-12-31"),
    "2024起": win("2024-01-02", END),
    "2015起": W_R6,
    "2020起": W_2020,
    "2023起": W_2023,
}
W_EX24 = win("2005-01-04", "2023-12-29")
W_EX24_H2 = win("2016-01-04", "2023-12-29")
W_TO2018 = win("2005-01-04", "2018-12-28")
POST = {"2010起": win("2010-01-04", END), "2013-07起": win("2013-07-01", END), "2020起": W_2020}

WEIGHTS = {
    "B": (0.70, 0.30, 0.0, 0.0),
    "C1": (0.60, 0.25, 0.15, 0.0),
    "K1": (0.60, 0.40, 0.0, 0.0),
    "C2": (0.25, 0.25, 0.25, 0.25),
    "K2": (0.25, 0.50, 0.0, 0.25),
}
PAIRS = {"C1": "K1", "C2": "K2"}

R = {name: simulate(w) for name, w in WEIGHTS.items()}
R["H"] = hold_h()
R["GOLD"] = [rAu[i] - BASE_COST["fee"] / 252 for i in range(1, N + 1)]  # 黄金单独（扣持有费，不计买卖）
R["BOND"] = [rB[i] for i in range(1, N + 1)]

NAMES = ["H", "B", "K1", "C1", "K2", "C2"]


def m(name, w, r=None):
    return metrics(r if r is not None else R[name], w[0], w[1])


res = {"meta": {"spec_commit": "69ed41b7", "calendar_days": N + 1, "first_return_day": CAL[1], "last_day": CAL[N]}}

res["main"] = {n: m(n, W_MAIN) for n in NAMES + ["GOLD", "BOND"]}

# ---------- 门槛 ----------
def gate(ci, rr=None, wmain=W_MAIN, h1=W_H1, h2=W_H2):
    rr = rr or R
    ki = PAIRS[ci]
    mc, mb, mk = metrics(rr[ci], *wmain), metrics(rr["B"], *wmain), metrics(rr[ki], *wmain)
    g = {
        "D1_mdd_diff": mc["mdd"] - mb["mdd"],
        "D2_ann_diff": mc["ann"] - mb["ann"],
        "D3_ann_vs_K": mc["ann"] - mk["ann"],
        "mdd_vs_K": mc["mdd"] - mk["mdd"],
    }
    g["D1"] = g["D1_mdd_diff"] >= 0.03
    g["D2"] = g["D2_ann_diff"] >= -0.005
    g["D3"] = g["D3_ann_vs_K"] > 0
    halves = []
    for w in (h1, h2):
        a, b = metrics(rr[ci], *w), metrics(rr["B"], *w)
        halves.append({"mdd_diff": a["mdd"] - b["mdd"], "ann_diff": a["ann"] - b["ann"], "ok": (a["mdd"] - b["mdd"] > 0) and (a["ann"] - b["ann"] >= -0.01)})
    g["R1_halves"] = halves
    g["R1"] = all(x["ok"] for x in halves)
    return g


G = {ci: gate(ci) for ci in PAIRS}

# R2 月中调仓
R_MID = {n: simulate(WEIGHTS[n], reb=MID) for n in ("B", "C1", "C2")}
# R5 成本翻倍
R_2X = {n: simulate(WEIGHTS[n], cost=DOUBLE_COST) for n in ("B", "C1", "C2", "K1", "K2")}
for ci in PAIRS:
    for tag, rr in (("R2", R_MID), ("R5", R_2X)):
        a, b = metrics(rr[ci], *W_MAIN), metrics(rr["B"], *W_MAIN)
        md, ad = a["mdd"] - b["mdd"], a["ann"] - b["ann"]
        G[ci][tag + "_mdd_diff"], G[ci][tag + "_ann_diff"] = md, ad
        G[ci][tag] = md >= 0.03 and ad >= -0.005
    a, b = metrics(R[ci], *W_R6), metrics(R["B"], *W_R6)
    G[ci]["R6_mdd_diff"], G[ci]["R6_ann_diff"] = a["mdd"] - b["mdd"], a["ann"] - b["ann"]
    G[ci]["R6"] = (a["mdd"] - b["mdd"] > 0) and (a["ann"] - b["ann"] >= -0.01)

# R3 黄金时间错位
SHIFTS = list(range(252, N - 252 + 1, 21))
gnet_unused = None
for ci in PAIRS:
    base = mdd_of(R[ci])
    dist = []
    for kk in SHIFTS:
        gs = [0.0] + [rAu[((i - 1 + kk) % N) + 1] for i in range(1, N + 1)]
        dist.append(mdd_of(simulate(WEIGHTS[ci], gold=gs)))
    cnt = sum(1 for x in dist if x >= base)
    p = (1 + cnt) / (len(dist) + 1)
    sd = sorted(dist)
    G[ci]["R3_p"] = p
    G[ci]["R3_K"] = len(dist)
    G[ci]["R3_dist"] = {"p05": sd[int(0.05 * len(sd))], "p50": sd[len(sd) // 2], "p95": sd[int(0.95 * len(sd)) - 1], "min": sd[0], "max": sd[-1], "actual": base}
ps = sorted(PAIRS, key=lambda c: G[c]["R3_p"])
adj1 = min(1.0, 2 * G[ps[0]]["R3_p"])
adj2 = max(adj1, min(1.0, G[ps[1]]["R3_p"]))
G[ps[0]]["R3_holm"], G[ps[1]]["R3_holm"] = adj1, adj2
for ci in PAIRS:
    G[ci]["R3"] = G[ci]["R3_holm"] <= 0.10

# R4 危机段（H 主窗口）
def crises():
    nav = [1.0]
    for i in range(1, N + 1):
        nav.append(nav[-1] * (1 + rH[i]))
    segs, peak_i, trough_i = [], 0, 0
    for i in range(1, N + 1):
        if nav[i] >= nav[peak_i]:
            if nav[trough_i] / nav[peak_i] - 1 <= -0.20:
                segs.append((peak_i, trough_i))
            peak_i, trough_i = i, i
        elif nav[i] < nav[trough_i]:
            trough_i = i
    if trough_i != peak_i and nav[trough_i] / nav[peak_i] - 1 <= -0.20:
        segs.append((peak_i, trough_i))
    return segs, nav


SEGS, HNAV = crises()


def seg_ratio(r, p, t):
    x = 1.0
    for i in range(p + 1, t + 1):
        x *= 1 + r[i - 1]
    return x


CRISIS = []
for p, t in SEGS:
    row = {"peak": CAL[p], "trough": CAL[t], "H": HNAV[t] / HNAV[p] - 1}
    for n in ("B", "K1", "C1", "K2", "C2"):
        row[n] = seg_ratio(R[n], p, t) - 1
    row["GOLD_raw"] = AU[t] / AU[p] - 1
    CRISIS.append(row)
res["crisis"] = CRISIS
for ci in PAIRS:
    contrib = [math.log(seg_ratio(R[ci], p, t)) - math.log(seg_ratio(R["B"], p, t)) for p, t in SEGS]
    j = max(range(len(SEGS)), key=lambda x: contrib[x])
    p, t = SEGS[j]
    keep = [i for i in range(1, N + 1) if not (p < i <= t)]
    rc = [R[ci][i - 1] for i in keep]
    rb = [R["B"][i - 1] for i in keep]
    G[ci]["R4_removed"] = {"peak": CAL[p], "trough": CAL[t], "contrib": contrib[j]}
    G[ci]["R4_mdd_diff"] = mdd_of(rc) - mdd_of(rb)
    G[ci]["R4"] = G[ci]["R4_mdd_diff"] > 0

for ci in PAIRS:
    main_ok = G[ci]["D1"] and G[ci]["D2"] and G[ci]["D3"]
    rob_ok = all(G[ci][x] for x in ("R1", "R2", "R3", "R4", "R5", "R6"))
    G[ci]["verdict"] = "历史未证伪" if main_ok and rob_ok else ("部分成立（历史）" if main_ok else "不通过")
res["gates"] = G

# ---------- 报告项 ----------
res["windows"] = {}
for label, w in [("前半", W_H1), ("后半", W_H2)] + list(SEGMENTS.items()):
    res["windows"][label] = {"from": CAL[w[0]], "to": CAL[w[1]], **{n: m(n, w) for n in NAMES + ["GOLD", "BOND"]}}

# 去掉 2024–2026、2005–2018
res["ex2024"] = {"window": [CAL[W_EX24[0]], CAL[W_EX24[1]]], "metrics": {n: m(n, W_EX24) for n in NAMES + ["GOLD", "BOND"]},
                 "gates": {ci: gate(ci, wmain=W_EX24, h1=W_H1, h2=W_EX24_H2) for ci in PAIRS}}
for ci in PAIRS:
    g = res["ex2024"]["gates"][ci]
    g["main_pass"] = g["D1"] and g["D2"] and g["D3"]
res["to2018"] = {"window": [CAL[W_TO2018[0]], CAL[W_TO2018[1]]], "metrics": {n: m(n, W_TO2018) for n in NAMES + ["GOLD", "BOND"]},
                 "gates": {ci: gate(ci, wmain=W_TO2018, h1=W_H1, h2=win("2016-01-04", "2018-12-28")) for ci in PAIRS}}
for ci in PAIRS:
    g = res["to2018"]["gates"][ci]
    g["main_pass"] = g["D1"] and g["D2"] and g["D3"]

# 大跌月份
me_list = sorted(i for i in ME)
months = []
for a, b in zip(me_list[:-1], me_list[1:]):
    months.append({"month": CAL[b][:7], "H": H[b] / H[a] - 1, "GOLD": AU[b] / AU[a] - 1, "BOND": BOND[b] / BOND[a] - 1})


def month_stats(sel):
    if not sel:
        return {"n": 0}
    return {"n": len(sel), "H": statistics.mean(x["H"] for x in sel), "GOLD": statistics.mean(x["GOLD"] for x in sel),
            "BOND": statistics.mean(x["BOND"] for x in sel), "gold_pos": sum(1 for x in sel if x["GOLD"] > 0) / len(sel),
            "bond_pos": sum(1 for x in sel if x["BOND"] > 0) / len(sel)}


hs = sorted(x["H"] for x in months)
dec_cut = hs[int(math.ceil(0.10 * len(hs))) - 1]
res["down_months"] = {
    "all": month_stats(months),
    "up": month_stats([x for x in months if x["H"] > 0]),
    "le_-5": month_stats([x for x in months if x["H"] <= -0.05]),
    "le_-10": month_stats([x for x in months if x["H"] <= -0.10]),
    "worst_decile": month_stats([x for x in months if x["H"] <= dec_cut]),
    "worst_decile_cut": dec_cut,
    "worst10": sorted(months, key=lambda x: x["H"])[:10],
}
# 最差 1% 交易日
order = sorted(range(1, N + 1), key=lambda i: rH[i])
worst = order[: int(math.ceil(0.01 * N))]
same = [rAu[i] for i in worst]
nxt = [AU[min(i + 15, N)] / AU[i] - 1 for i in worst if i + 15 <= N]
res["worst_days"] = {"n": len(worst), "H_avg": statistics.mean(rH[i] for i in worst), "gold_same_day": statistics.mean(same),
                     "gold_same_day_pos": sum(1 for x in same if x > 0) / len(same), "gold_next15": statistics.mean(nxt),
                     "bond_same_day": statistics.mean(rB[i] for i in worst)}


def corr(x, y):
    mx, my = statistics.mean(x), statistics.mean(y)
    sx = math.sqrt(sum((a - mx) ** 2 for a in x))
    sy = math.sqrt(sum((b - my) ** 2 for b in y))
    return sum((a - mx) * (b - my) for a, b in zip(x, y)) / (sx * sy)


res["corr"] = {}
for label, lo, hi in [("全期", "0000", "9999"), ("2005–2012", "2005-01", "2012-12"), ("2013–2018", "2013-01", "2018-12"), ("2019–2026", "2019-01", "2026-12")]:
    sel = [x for x in months if lo <= x["month"] <= hi]
    res["corr"][label] = {"gold_H": corr([x["GOLD"] for x in sel], [x["H"] for x in sel]),
                          "bond_H": corr([x["BOND"] for x in sel], [x["H"] for x in sel]), "n": len(sel)}

# 单一市场一栏对 H
res["vs_H"] = {}
for n in ("B", "C1", "C2"):
    a, h = res["main"][n], res["main"]["H"]
    res["vs_H"][n] = {"mdd_diff": a["mdd"] - h["mdd"], "ann_diff": a["ann"] - h["ann"],
                      "D1": a["mdd"] - h["mdd"] >= 0.10, "D2": a["ann"] - h["ann"] >= -0.01}

# 同年化股债组合
grid = []
for j in range(101):
    w = j / 100
    mm = metrics(simulate((w, 1 - w, 0.0, 0.0)), *W_MAIN)
    grid.append((w, mm["ann"], mm["mdd"]))
res["frontier"] = {}
for ci in PAIRS:
    target = res["main"][ci]["ann"]
    wstar = None
    for (w0, a0, _), (w1, a1, _) in zip(grid[:-1], grid[1:]):
        if (a0 - target) * (a1 - target) <= 0 and a0 != a1:
            wstar = w0 + (target - a0) / (a1 - a0) * (w1 - w0)
            break
    if wstar is None:
        res["frontier"][ci] = {"w_star": None, "note": "候选年化高于所有股债组合" if target > max(g[1] for g in grid) else "候选年化低于所有股债组合"}
    else:
        mm = metrics(simulate((wstar, 1 - wstar, 0.0, 0.0)), *W_MAIN)
        res["frontier"][ci] = {"w_star": wstar, "ann": mm["ann"], "mdd": mm["mdd"], "mdd_diff": res["main"][ci]["mdd"] - mm["mdd"]}
res["frontier_grid_max_ann"] = max(g[1] for g in grid)

# 逐年
years = sorted({d[:4] for d in CAL[1:]})
res["annual"] = []
for y in years:
    a, b = win(f"{y}-01-01", f"{y}-12-31")
    row = {"year": y}
    for n in ("H", "B", "C1", "C2"):
        row[n] = metrics(R[n], a, b)["total"]
    row["GOLD_raw"] = AU[b] / AU[a - 1] - 1
    res["annual"].append(row)

# 实盘黄金 ETF（2013-07-30 起）
i0 = CAL.index("2013-07-29")
etf_px = [ETF_RAW.get(CAL[i]) for i in range(N + 1)]
r_etf = [0.0] * (N + 1)
for i in range(i0 + 1, N + 1):
    r_etf[i] = etf_px[i] / etf_px[i - 1] - 1
nofee = {"k": BASE_COST["k"], "fee": 0.0}
res["etf"] = {"from": CAL[i0 + 1]}
for n in ("B", "C1", "C2"):
    ra = simulate(WEIGHTS[n], start=i0)
    re = simulate(WEIGHTS[n], start=i0, gold=r_etf, cost=nofee)
    res["etf"][n] = {"au9999": metrics(ra, i0 + 1, N, base=i0), "etf": metrics(re, i0 + 1, N, base=i0)}

# 发表后段
res["post"] = {}
for label, w in POST.items():
    res["post"][label] = {ci: {"ann_diff": m(ci, w)["ann"] - m("B", w)["ann"], "mdd_diff": m(ci, w)["mdd"] - m("B", w)["mdd"]} for ci in PAIRS}

# ---------- 探索 ----------
EXP = {}


def exp_row(r, start=0, wb=None):
    mm = metrics(r, start + 1, N, base=start)
    rb = wb if wb is not None else R["B"][start:]
    mb = metrics(rb, start + 1, N, base=start)
    r6 = (max(start + 1, W_R6[0]), N)
    m6 = metrics(r, *r6, base=start)
    b6 = metrics(rb, *r6, base=start)
    return {"ann": mm["ann"], "mdd": mm["mdd"], "sharpe": mm["sharpe"], "ann_diff": mm["ann"] - mb["ann"], "mdd_diff": mm["mdd"] - mb["mdd"],
            "r6_ann": m6["ann"], "r6_mdd": m6["mdd"], "r6_ann_diff": m6["ann"] - b6["ann"], "r6_mdd_diff": m6["mdd"] - b6["mdd"]}


for g in (5, 10, 15, 20, 30):
    EXP[f"E1 70/{30 - g}/{g}"] = exp_row(simulate((0.70, (30 - g) / 100, g / 100, 0.0)))
for g in (5, 10, 20, 25):
    EXP[f"E2 60/{40 - g}/{g}"] = exp_row(simulate((0.60, (40 - g) / 100, g / 100, 0.0)))
for ci in PAIRS:
    EXP[f"E3a {ci} 季度"] = exp_row(simulate(WEIGHTS[ci], reb=QE))
    EXP[f"E3b {ci} 年度"] = exp_row(simulate(WEIGHTS[ci], reb=YE))
    EXP[f"E3c {ci} 偏离5点"] = exp_row(simulate(WEIGHTS[ci], threshold=0.05))
# E4 风险平价（2007-12-31 起建仓）
me_sorted = sorted(ME)
mret = {}
for a, b in zip(me_sorted[:-1], me_sorted[1:]):
    mret[b] = (H[b] / H[a] - 1, BOND[b] / BOND[a] - 1, AU[b] / AU[a] - 1)
s4 = idx_of("2007-12-31", "end")  # 2007 年最后一个交易日


def rp_weights(i):
    # 最近一个 ≤ i 的月末
    j = max(x for x in me_sorted if x <= i)
    hist = [mret[x] for x in me_sorted if 0 < x <= j][-36:]
    inv = [1 / statistics.stdev([h[a] for h in hist]) for a in range(3)]
    tot = sum(inv)
    return (inv[0] / tot, inv[1] / tot, inv[2] / tot, 0.0)


EXP["E4 风险平价（2008 起）"] = exp_row(simulate(None, start=s4, wfun=rp_weights), start=s4, wb=simulate(WEIGHTS["B"], start=s4))
EXP["E5 永久组合·中证500"] = exp_row(simulate(WEIGHTS["C2"], stock=rZ))
EXP["E6a 70/0/30 股金"] = exp_row(simulate((0.70, 0.0, 0.30, 0.0)))
EXP["E6b 50/0/50 股金"] = exp_row(simulate((0.50, 0.0, 0.50, 0.0)))
EXP["E7 股债金各1/3"] = exp_row(simulate((1 / 3, 1 / 3, 1 / 3, 0.0)))
res["explore"] = EXP

(HERE / "results.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))

# ---------- 简报 ----------
def pct(x):
    return f"{x * 100:.2f}%"


for n in NAMES + ["GOLD", "BOND"]:
    x = res["main"][n]
    print(f"{n:5s} 年化 {pct(x['ann'])}  回撤 {pct(x['mdd'])}  夏普 {x['sharpe']:.3f}")
for ci in PAIRS:
    g = G[ci]
    print(ci, g["verdict"], {k: (round(v, 4) if isinstance(v, float) else v) for k, v in g.items() if not isinstance(v, (list, dict))})
