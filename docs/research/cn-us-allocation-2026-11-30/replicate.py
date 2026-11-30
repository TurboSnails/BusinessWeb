"""L-102 第二实现：不 import run.py，纯 Python 标准库重读快照、重拼月度序列，独立重算判定用的全部确定性数字，
并与 results.json 逐项比较（绝对差 < 1e-9）。用法：python3 -I replicate.py → replication.json"""
import gzip
import json
import math
import statistics
from pathlib import Path

D = Path(__file__).resolve().parent
raw = json.loads(gzip.open(D / "inputs.json.gz").read())


def ym(s):
    return int(s[:4]) * 12 + int(s[5:7]) - 1


def lab(m):
    return "%04d-%02d" % (m // 12, m % 12 + 1)


def mlast(key, col=1):
    out = {}
    for r in sorted(raw[key], key=lambda r: r[0]):
        v = r[col]
        if v in (None, "", "-"):
            continue
        out[ym(r[0])] = float(v)  # 按日期升序覆盖 → 月内最后一个
    return out


A, S, FX, G = mlast("csi_h00300"), mlast("yh_sp500tr"), mlast("fred_dexchus"), mlast("yh_gspc")
PE = {ym(r[0]): float(r[1]) for r in raw["lg_pe_csi300"]}
E = {ym(r[0]): float(r[3]) for r in raw["shiller"] if r[3] is not None}
IR = {ym(r[0]): float(r[1]) for r in raw["fred_ir3tib01cnm156n"]}
M0, M1 = ym("2007-04"), ym("2026-10")
MAIN = list(range(M0, M1 + 1))
last = None
IRF = {}
for m in range(min(IR), M1 + 1):
    last = IR.get(m, last)
    IRF[m] = last
cash = {m: IRF[m - 1] / 1200 for m in MAIN}


def legs(fa, fu):
    a = {m: A[m] / A[m - 1] - 1 - fa / 12 for m in MAIN}
    u = {m: S[m] * FX[m] / (S[m - 1] * FX[m - 1]) - 1 - fu / 12 for m in MAIN}
    return a, u


def port(w, a, u, months, kappa):
    out, dp = [], None
    for m in months:
        g = w[m] * a[m] + (1 - w[m]) * u[m]
        out.append(g - (0.0 if dp is None else kappa * 2 * abs(w[m] - dp)))
        dp = w[m] * (1 + a[m]) / (1 + g)
    return out


def st(r, months):
    nav, peak, mdd = 1.0, 1.0, 0.0
    for x in r:
        nav *= 1 + x
        peak = max(peak, nav)
        mdd = min(mdd, nav / peak - 1)
    n = len(r)
    ex = [x - cash[m] for x, m in zip(r, months)]
    return {"ann": (nav ** (12 / n) - 1) * 100, "mdd": mdd * 100, "sharpe": statistics.mean(ex) / statistics.stdev(r) * math.sqrt(12)}


def sl(r, months, sub):
    idx = {m: i for i, m in enumerate(months)}
    return [r[idx[m]] for m in sub]


# 信号
v = {}
for m in range(ym("2005-04"), M1 + 1):
    v[m] = math.log(G[m] / E[m - 4]) - math.log(PE[m])
keys = sorted(v)
c1 = {}
for i, m in enumerate(keys):
    n = i + 1
    if n >= 24:
        c1[m] = 0.7 if v[m] > statistics.median([v[k] for k in keys[max(0, n - 60):n]]) else 0.3
c2 = {}
for m in range(ym("2005-12"), M1 + 1):
    c2[m] = 0.7 if (A[m] / A[m - 12] - 1) - (S[m] * FX[m] / (S[m - 12] * FX[m - 12]) - 1) > 0 else 0.3


def wmap(sig, lag, fill=None):
    return {m: sig.get(m - lag, fill) for m in MAIN}


a, u = legs(0.002, 0.010)
K1 = 0.0015
w1, w2 = wmap(c1, 1), wmap(c2, 1)
half = {m: 0.5 for m in MAIN}
R = {"A": [a[m] for m in MAIN], "U": [u[m] for m in MAIN], "B": port(half, a, u, MAIN, K1),
     "C1": port(w1, a, u, MAIN, K1), "C2": port(w2, a, u, MAIN, K1)}
wbar = sum(w1.values()) / len(MAIN)
R["K"] = port({m: wbar for m in MAIN}, a, u, MAIN, K1)
ST = {k: st(r, MAIN) for k, r in R.items()}


def dif(rc, rb, months):
    sc, sb = st(rc, months), st(rb, months)
    return sc["ann"] - sb["ann"], sc["mdd"] - sb["mdd"]


out = {"stats": ST, "wbar_C1": wbar}
out["main"] = {c: dif(R[c], R["B"], MAIN) for c in ("C1", "C2")}
H1, H2 = list(range(M0, ym("2017-01") + 1)), list(range(ym("2017-02"), M1 + 1))
out["halves"] = {c: [dif(sl(R[c], MAIN, h), sl(R["B"], MAIN, h), h) for h in (H1, H2)] for c in ("C1", "C2")}
out["late"] = {"C1": dif(port(wmap(c1, 2, 0.5), a, u, MAIN, K1), R["B"], MAIN),
               "C2": dif(port(wmap(c2, 2), a, u, MAIN, K1), R["B"], MAIN)}


def shift_p(w, key):
    base = st(port(w, a, u, MAIN, K1), MAIN)[key]
    wl = [w[m] for m in MAIN]
    N = len(wl)
    cnt = K = 0
    for k in range(12, N - 11):
        ws = wl[-k:] + wl[:-k]
        val = st(port(dict(zip(MAIN, ws)), a, u, MAIN, K1), MAIN)[key]
        K += 1
        cnt += val >= base - 1e-12
    return (1 + cnt) / (K + 1)


p1, p2 = shift_p(w1, "mdd"), shift_p(w2, "ann")
lo, hi = sorted([p1, p2])
hl = min(1, 2 * lo)
out["placebo"] = {"C1": p1, "C2": p2, "holm": {"C1": hl if p1 <= p2 else min(1, max(hl, p1)), "C2": hl if p2 < p1 else min(1, max(hl, p2))}}

# R4 C1：B 回撤段（深度 ≤ −15%）
navb, eps, pk, pki, i = [], [], 1.0, -1, 0
x = 1.0
for r in R["B"]:
    x *= 1 + r
    navb.append(x)
while i < len(navb):
    if navb[i] >= pk:
        pk, pki = navb[i], i
        i += 1
        continue
    j, ti, tv = i, i, navb[i]
    while j < len(navb) and navb[j] < pk:
        if navb[j] < tv:
            tv, ti = navb[j], j
        j += 1
    if tv / pk - 1 <= -0.15:
        eps.append((pki + 1, ti, sum(math.log1p(R["C1"][k]) - math.log1p(R["B"][k]) for k in range(pki + 1, ti + 1))))
    i = j
bst = max(eps, key=lambda e: e[2])
keep = [k for k in range(len(MAIN)) if not (bst[0] <= k <= bst[1])] if bst[2] > 0 else list(range(len(MAIN)))
km = [MAIN[k] for k in keep]
out["r4_C1"] = dif([R["C1"][k] for k in keep], [R["B"][k] for k in keep], km)
dy = {}
for k, m in enumerate(MAIN):
    dy[m // 12] = dy.get(m // 12, 0) + math.log1p(R["C2"][k]) - math.log1p(R["B"][k])
by = max(dy, key=dy.get)
keep2 = [k for k, m in enumerate(MAIN) if m // 12 != by]
out["r4_C2"] = dif([R["C2"][k] for k in keep2], [R["B"][k] for k in keep2], [MAIN[k] for k in keep2])
out["r4_C2_year"] = by
a5, u5 = legs(0.004, 0.020)
B5 = port(half, a5, u5, MAIN, 0.003)
out["cost_double"] = {c: dif(port(w, a5, u5, MAIN, 0.003), B5, MAIN) for c, w in (("C1", w1), ("C2", w2))}
out["recent"] = {}
for labl, s0 in (("2015", "2015-01"), ("2020", "2020-01"), ("2023", "2023-01"), ("post_pub_2013_07", "2013-07")):
    sub = list(range(ym(s0), M1 + 1))
    out["recent"][labl] = {c: dif(sl(R[c], MAIN, sub), sl(R["B"], MAIN, sub), sub) for c in ("C1", "C2")}

# 与主实现比较
res = json.load(open(D / "results.json"))
pairs = []
for k in ("A", "U", "B", "C1", "C2", "K"):
    for f in ("ann", "mdd", "sharpe"):
        pairs.append((f"stats.{k}.{f}", ST[k][f], res["stats"][k][f]))
pairs.append(("wbar_C1", wbar, res["wbar_C1"]))
dd = res["detail"]
for c in ("C1", "C2"):
    pairs += [(f"main.{c}.dann", out["main"][c][0], res["main"][c]["dann"]), (f"main.{c}.dmdd", out["main"][c][1], res["main"][c]["dmdd"])]
    for h in (0, 1):
        pairs += [(f"half{h}.{c}.dann", out["halves"][c][h][0], dd["halves"][c][h]["dann"]),
                  (f"half{h}.{c}.dmdd", out["halves"][c][h][1], dd["halves"][c][h]["dmdd"])]
    pairs += [(f"late.{c}.dann", out["late"][c][0], dd["late"][c]["dann"]), (f"late.{c}.dmdd", out["late"][c][1], dd["late"][c]["dmdd"]),
              (f"dbl.{c}.dann", out["cost_double"][c][0], dd["cost_double"][c]["dann"]),
              (f"dbl.{c}.dmdd", out["cost_double"][c][1], dd["cost_double"][c]["dmdd"]),
              (f"placebo.{c}.p", out["placebo"][c], dd["placebo"][c]["p"]),
              (f"placebo.{c}.p_holm", out["placebo"]["holm"][c], dd["placebo"][c]["p_holm"])]
    for labl in out["recent"]:
        pairs += [(f"recent{labl}.{c}.dann", out["recent"][labl][c][0], dd["recent"][labl][c]["dann"]),
                  (f"recent{labl}.{c}.dmdd", out["recent"][labl][c][1], dd["recent"][labl][c]["dmdd"])]
pairs += [("r4.C1.dmdd", out["r4_C1"][1], dd["r4"]["C1"]["after"]["dmdd"]), ("r4.C2.dann", out["r4_C2"][0], dd["r4"]["C2"]["after"]["dann"]),
          ("r4.C2.year", float(out["r4_C2_year"]), float(dd["r4"]["C2"]["removed_year"]))]
maxdiff = max(abs(x - y) for _, x, y in pairs)
bad = [(n, x, y) for n, x, y in pairs if abs(x - y) >= 1e-9]
rep = {"n_compared": len(pairs), "max_abs_diff": maxdiff, "mismatches": bad, "ok": not bad,
       "values": {n: x for n, x, _ in pairs}}
json.dump(rep, open(D / "replication.json", "w"), ensure_ascii=False, indent=1)
print("compared", len(pairs), "max diff", maxdiff, "mismatches", len(bad))
for b in bad:
    print(b)
