"""L-099 第二实现：纯 Python 标准库，不 import run.py。重新读快照、对齐、打分、记账，独立重算判定数字，
并与 results.json 比对（相对差 < 1e-9，p 值与分位完全相同）。输出 replication.json。
用法：python3 -I docs/research/rotation-generalize-2026-11-30/replicate.py"""
import json, gzip, hashlib, os, math, bisect, itertools, datetime as dt

HERE = os.path.dirname(os.path.abspath(__file__))
K = 0.001
WS, WE, SPL = "2006-02-01", "2026-11-27", "2011-06-30"
NAN = float("nan")
isnan = math.isnan

blob = gzip.open(os.path.join(HERE, "inputs.json.gz")).read()
man = json.load(open(os.path.join(HERE, "inputs-manifest.json")))
assert hashlib.sha256(blob).hexdigest() == man["_file"]["inputs.json.gz_sha256_uncompressed"]
D = json.loads(blob)


def sr(key, col=1):
    m = {}
    for r in D[key]:
        if r[col] is not None:
            m[r[0]] = float(r[col])
    ks = sorted(m)
    return ks, [m[k] for k in ks]


def at_or_before(ks, vs, dates, strict=False):
    out = []
    for d in dates:
        i = (bisect.bisect_left(ks, d) if strict else bisect.bisect_right(ks, d)) - 1
        out.append(vs[i] if i >= 0 else NAN)
    return out


def rets(p, fee=0.0, per=244.0):
    o = [NAN]
    for i in range(1, len(p)):
        o.append(p[i] / p[i - 1] - 1 - fee / per)
    return o


def cumtr(r):
    v, o = 1.0, []
    for x in r:
        v *= 1 + x
        o.append(v)
    return o


def mul_fx(ks, vs, fks, fvs):
    o_k, o_v = [], []
    f = at_or_before(fks, fvs, ks)
    for k, v, x in zip(ks, vs, f):
        if not isnan(x):
            o_k.append(k); o_v.append(v * x)
    return o_k, o_v


def ndx_cny():
    nk, nv = sr("yahoo_ndx"); qk, qv = sr("yahoo_qqq_close")
    pos = {k: i for i, k in enumerate(nk)}
    div = [0.0] * len(nk)
    for dd, amt in D["yahoo_qqq_div"]:
        if dd in pos:
            j = bisect.bisect_left(qk, dd) - 1
            div[pos[dd]] += amt / qv[j]
    r = [0.0] + [nv[i] / nv[i - 1] + div[i] - 1 for i in range(1, len(nk))]
    fk, fv = sr("fred_dexchus")
    return mul_fx(nk, cumtr(r), fk, fv)


def hk_tr(tag):
    k0, v0 = sr("em_hk_%s_fqt0" % tag); k2, v2 = sr("em_hk_%s_fqt2" % tag)
    m2 = dict(zip(k2, v2))
    ks = [k for k in k0 if k in m2]
    m0 = dict(zip(k0, v0))
    p0 = [m0[k] for k in ks]; p2 = [m2[k] for k in ks]
    r = [0.0]
    for i in range(1, len(ks)):
        dv = (p2[i] - p0[i]) - (p2[i - 1] - p0[i - 1])
        if abs(dv) < 1e-6:
            dv = 0.0
        r.append((p0[i] + dv) / p0[i - 1] - 1)
    return ks, cumtr(r)


def hkd_cny():
    ck, cv = sr("fred_dexchus"); hk_, hv = sr("fred_dexhkus")
    hm = dict(zip(hk_, hv))
    ks = [k for k in ck if k in hm]
    cm = dict(zip(ck, cv))
    return ks, [cm[k] / hm[k] for k in ks]


def slope_score(logp, L):
    n = len(logp)
    out = [NAN] * n
    xm = (L - 1) / 2.0
    xc = [x - xm for x in range(L)]
    sxx = sum(v * v for v in xc)
    for t in range(L - 1, n):
        y = logp[t - L + 1:t + 1]
        if any(isnan(v) for v in y):
            continue
        ym = sum(y) / L
        dev = [v - ym for v in y]
        b = sum(a * c for a, c in zip(dev, xc)) / sxx
        sst = sum(v * v for v in dev)
        r2 = (b * b * sxx) / sst if sst > 0 else 0.0
        out[t] = (math.exp(250 * b) - 1) * r2
    return out


def choose(cols, t):
    best, bj = -math.inf, None
    allnan = True
    for j, s in enumerate(cols):
        v = s[t]
        if isnan(v):
            continue
        allnan = False
        if v > best:
            best, bj = v, j
    if allnan:
        return None
    return bj if best > 0 else -1


class Win:
    def __init__(self, cal, start=WS, end=WE):
        self.s0 = bisect.bisect_left(cal, start)
        self.s1 = cal.index(end)
        n = self.s1 - self.s0 + 1
        yrs = (dt.date.fromisoformat(end) - dt.date.fromisoformat(cal[self.s0 - 1])).days / 365.25
        self.T = n / yrs
        self.cal = cal


def held_cols(scores, k, n, lag=1):
    ch = [choose(scores, t) for t in range(n)]
    H = [None] * n
    for i in range(lag, n):
        c = ch[i - lag]
        H[i] = None if c is None else (k if c == -1 else c)
    for i in range(1, n):
        if H[i] is None and H[i - 1] is not None:
            H[i] = H[i - 1]
    return H


def run_hold(H, R, w, kappa=K):
    s0, s1 = w.s0, w.s1
    h = H[s0 - 1:s1 + 1]
    out = []
    m = s1 - s0 + 1
    for j in range(m):
        g = R[h[j]][s0 + j]
        c = 0.0
        if j < m - 1 and h[j + 1] != h[j]:
            c += 2 * kappa
        if j == 0:
            c += kappa
        out.append(g - c)
    return out, h[:-1]


def run_ew(R, cal, w, wt, kappa=K):
    mf = set(i for i in range(len(cal)) if i == 0 or cal[i][:7] != cal[i - 1][:7])
    cur = list(wt)
    out = []
    for q, s in enumerate(range(w.s0, w.s1 + 1)):
        r = [0.0 if isnan(R[j][s]) else R[j][s] for j in range(len(wt))]
        g = sum(a * b for a, b in zip(cur, r))
        cur = [a * (1 + b) / (1 + g) for a, b in zip(cur, r)]
        c = kappa if q == 0 else 0.0
        if s in mf and s < w.s1:
            c += kappa * sum(abs(a - b) for a, b in zip(wt, cur))
            cur = list(wt)
        out.append((1 + g) * (1 - c) - 1)
    return out


def st(r, T, c=None):
    v, peak, mdd = 1.0, 1.0, 0.0
    for x in r:
        v *= 1 + x
        peak = max(peak, v)
        mdd = min(mdd, v / peak - 1)
    o = {"ann": v ** (T / len(r)) - 1, "mdd": mdd}
    if c is not None:
        ex = [a - (0.0 if isnan(b) else b) for a, b in zip(r, c)]
        mu = sum(ex) / len(ex)
        sd = math.sqrt(sum((e - mu) ** 2 for e in ex) / (len(ex) - 1))
        o["sharpe"] = mu / sd * math.sqrt(T)
    return o


def ann_of(r, T):
    v = 1.0
    for x in r:
        v *= 1 + x
    return v ** (T / len(r)) - 1


def candidate(scores, R, k, w, c, rH, ew_wt, sub15):
    T = w.T
    n = len(w.cal)
    H = held_cols(scores, k, n)
    r, h = run_hold(H, R, w)
    cw = c[w.s0:w.s1 + 1]
    S, SH = st(r, T, cw), st(rH, T, cw)
    SE = st(run_ew(R, w.cal, w, ew_wt), T, cw)
    g = {"O1": S["ann"] - SH["ann"], "O2": S["mdd"] - SH["mdd"], "O3": S["sharpe"] - SH["sharpe"], "O4": S["ann"] - SE["ann"]}
    half = len(r) // 2
    g["R1"] = {}
    for nm, sl in (("half1", slice(0, half)), ("half2", slice(half, len(r)))):
        a, b = st(r[sl], T), st(rH[sl], T)
        g["R1"][nm] = {"dAnn": a["ann"] - b["ann"], "dMdd": a["mdd"] - b["mdd"]}
    r2, _ = run_hold(held_cols(scores, k, n, 2), R, w)
    s2 = st(r2, T)
    g["R2"] = {"dAnn": s2["ann"] - SH["ann"], "dMdd": s2["mdd"] - SH["mdd"]}
    dates = w.cal[w.s0:w.s1 + 1]
    yrs = sorted(set(x[:4] for x in dates))
    def yr(rr, y):
        v = 1.0
        for x, d in zip(rr, dates):
            if d[:4] == y:
                v *= 1 + x
        return v - 1
    best = max(yrs, key=lambda y: math.log(1 + yr(r, y)) - math.log(1 + yr(rH, y)))
    keep = [i for i, d in enumerate(dates) if d[:4] != best]
    g["R4"] = {"year": best, "dAnn": ann_of([r[i] for i in keep], T) * 0 + (lambda a, b: a - b)(
        (math.prod(1 + r[i] for i in keep)) ** (T / len(keep)) - 1, (math.prod(1 + rH[i] for i in keep)) ** (T / len(keep)) - 1)}
    r5, _ = run_hold(H, R, w, 2 * K)
    s5 = st(r5, T)
    g["R5"] = {"dAnn": s5["ann"] - SH["ann"], "dMdd": s5["mdd"] - SH["mdd"]}
    i15 = bisect.bisect_left(dates, sub15)
    a, b = st(r[i15:], T), st(rH[i15:], T)
    g["R6"] = {"dAnn": a["ann"] - b["ann"], "dMdd": a["mdd"] - b["mdd"]}
    # R3
    m = len(r)
    Rw = [[R[j][w.s0 + q] for q in range(m)] for j in range(k + 1)]
    cnt, K_ = 0, 0
    for sh in range(63, m - 62):
        hk = h[sh:] + h[:sh]
        v = 1.0
        for q in range(m):
            x = Rw[hk[q]][q]
            if q < m - 1 and hk[q + 1] != hk[q]:
                x -= 2 * K
            if q == 0:
                x -= K
            v *= 1 + x
        if v ** (T / m) - 1 >= S["ann"] - 1e-15:
            cnt += 1
        K_ += 1
    g["R3"] = {"p": (1 + cnt) / (K_ + 1)}
    return {"stats": S, "H": SH, "EW": SE, "gates": g}


# ---------------- A 股日历 ----------------
ck, cv = sr("csi_H00300")
cal = [d for d in ck if d >= "2004-12-31"]
n = len(cal)


def oncal(key, col=1):
    ks, vs = sr(key, col)
    return at_or_before(ks, vs, cal)


U = {}
for i, code in enumerate(["H00016", "H00300", "H00905", "H00852", "H00922"]):
    U[i] = oncal("csi_" + code)
U[5] = oncal("csi_H00905")
a2b = oncal("em_399606")
for j, code in enumerate(range(986, 996)):
    U[6 + j] = oncal("csi_H%05d" % code)
nk, nv = ndx_cny(); U[16] = at_or_before(nk, nv, cal, strict=True)
sk, sv = sr("yahoo_idx_SP500TR", 2); fk, fv = sr("fred_dexchus"); sk2, sv2 = mul_fx(sk, sv, fk, fv)
U[17] = at_or_before(sk2, sv2, cal, strict=True)
hfk, hfv = hkd_cny()
tk, tv = hk_tr("2800"); tk2, tv2 = mul_fx(tk, tv, hfk, hfv); U[18] = at_or_before(tk2, tv2, cal, strict=True)
pk, pv = sr("yahoo_idx_HSCE")
hr = [0.0] + [pv[i] / pv[i - 1] - 1 + 0.03 / 250 for i in range(1, len(pv))]
qk2, qv2 = mul_fx(pk, cumtr(hr), hfk, hfv); U[19] = at_or_before(qk2, qv2, cal, strict=True)
U[20] = oncal("em_au9999")
bond = oncal("em_000012"); cash = oncal("csi_H11025")
FEES = [0.005] * 16 + [0.008] * 4 + [0.006]
RU = [rets(U[i], FEES[i]) for i in range(21)]
r_a2a, r_a2b = rets(U[5], 0.005), rets(a2b, 0.005)
RU[5] = [r_a2a[t] if cal[t] <= SPL else r_a2b[t] for t in range(n)]
RB = rets(bond, 0.003); C = rets(cash); RH = rets(U[1])


def scores_cn(L):
    S = [slope_score([math.log(x) if not isnan(x) else NAN for x in U[i]], L) for i in range(21)]
    alt = slope_score([math.log(x) if not isnan(x) else NAN for x in a2b], L)
    S[5] = [alt[t] if cal[t] > SPL else S[5][t] for t in range(n)]
    return S


S25 = scores_cn(25)
wcn = Win(cal)
rH_cn = RH[wcn.s0:wcn.s1 + 1]

# L-092 复现
idx092 = [1, 5, 16, 20]
H092 = held_cols([S25[i] for i in idx092], 4, n)
r092, _ = run_hold(H092, [RU[i] for i in idx092] + [RB], wcn)
a092 = ann_of(r092, wcn.T)

# C2
idx2 = [0, 18, 20]
C2 = candidate([S25[i] for i in idx2], [RU[i] for i in idx2] + [RB], 3, wcn, C, rH_cn, [0.25] * 4, "2015-01-05")

# C1（美国）
uk, uv = sr("yahoo_SPY", 2)
ucal = [d for d in uk if d >= "2004-11-18"]
un = len(ucal)
syms = ["SPY", "QQQ", "EFA", "GLD", "IEF"]
UP = []
for s in syms:
    ks, vs = sr("yahoo_" + s, 2)
    UP.append(at_or_before(ks, vs, ucal))
UR = [rets(p) for p in UP]
wus = Win(ucal)
yk, yv = sr("fred_dtb3")
yy = at_or_before(yk, yv, ucal, strict=True)
UC = [(1 + y / 100.0) ** (1.0 / wus.T) - 1 for y in yy]
US = [slope_score([math.log(x) if not isnan(x) else NAN for x in UP[i]], 25) for i in range(4)]
C1 = candidate(US, UR, 4, wus, UC, UR[0][wus.s0:wus.s1 + 1], [0.2] * 5, "2015-01-02")

# Holm
ps = sorted([("C1", C1["gates"]["R3"]["p"]), ("C2", C2["gates"]["R3"]["p"])], key=lambda kv: kv[1])
run_, adj = 0.0, {}
for i, (k_, p) in enumerate(ps):
    run_ = max(run_, min(1.0, (2 - i) * p)); adj[k_] = run_

# X4 全部组合（L = 25）
combos = list(itertools.combinations(range(21), 4))
s0, s1, T = wcn.s0, wcn.s1, wcn.T
m = s1 - s0 + 1
Sneg = [[(-math.inf if isnan(S25[i][t]) else S25[i][t]) for i in range(21)] for t in range(n)]
anns = []
for cb in combos:
    prev = None
    v = 1.0
    hs = []
    for t in range(s0 - 2, s1):
        row = Sneg[t]
        bj, bv = cb[0], row[cb[0]]
        for a in cb[1:]:
            if row[a] > bv:
                bj, bv = a, row[a]
        hs.append(bj if bv > 0 else -1)
    for q in range(m):
        hp, hc = hs[q], hs[q + 1]
        x = (RU[hp][s0 + q] if hp >= 0 else RB[s0 + q])
        if q < m - 1 and hc != hp:
            x -= 2 * K
        if q == 0:
            x -= K
        v *= 1 + x
    anns.append(v ** (T / m) - 1)
i092 = combos.index((1, 5, 16, 20))
pct092 = sum(1 for a in anns if a < anns[i092]) / len(anns) * 100
srt = sorted(anns)
median = srt[len(srt) // 2]

rep = {"l092_repro_ann": a092, "C1": C1, "C2": C2, "holm": adj, "x4_l092_pct": pct092, "x4_median": median, "x4_l092_ann": anns[i092]}

# 比对
res = json.load(open(os.path.join(HERE, "results.json")))
checks = []


def cmp(name, a, b, exact=False):
    ok = (a == b) if exact else (abs(a - b) <= 1e-9 * max(1.0, abs(b)))
    checks.append({"item": name, "replicate": a, "main": b, "ok": bool(ok)})


cmp("L-092 复现年化", a092, res["l092_repro"]["ann"])
for cn in ("C1", "C2"):
    A, B = rep[cn], res[cn]
    for kk in ("ann", "mdd", "sharpe"):
        cmp(cn + " " + kk, A["stats"][kk], B["stats"][kk])
        cmp(cn + " H " + kk, A["H"][kk], B["H"][kk])
    cmp(cn + " EW ann", A["EW"]["ann"], B["EW"]["ann"])
    cmp(cn + " EW mdd", A["EW"]["mdd"], B["EW"]["mdd"])
    g, G = A["gates"], B["gates"]
    for kk in ("O1", "O2", "O3", "O4"):
        cmp(cn + " " + kk, g[kk], G[kk])
    for hh in ("half1", "half2"):
        cmp(cn + " R1 " + hh + " dAnn", g["R1"][hh]["dAnn"], G["R1"][hh]["dAnn"])
        cmp(cn + " R1 " + hh + " dMdd", g["R1"][hh]["dMdd"], G["R1"][hh]["dMdd"])
    for kk in ("R2", "R5", "R6"):
        cmp(cn + " " + kk + " dAnn", g[kk]["dAnn"], G[kk]["dAnn"])
        cmp(cn + " " + kk + " dMdd", g[kk]["dMdd"], G[kk]["dMdd"])
    cmp(cn + " R4 dAnn", g["R4"]["dAnn"], G["R4"]["dAnn"])
    cmp(cn + " R4 year", g["R4"]["year"], G["R4"]["year"], exact=True)
    cmp(cn + " R3 p", g["R3"]["p"], G["R3"]["p"], exact=True)
    cmp(cn + " R3 p_holm", adj[cn], G["R3"]["p_holm"], exact=True)
x4 = res["explore"]["X4_random"]["by_L"]["25"]
cmp("X4 L-092 原池年化", anns[i092], x4["l092_pool"]["ann"])
cmp("X4 L-092 原池分位", pct092, x4["l092_pool"]["pct_rank"], exact=True)
cmp("X4 组合年化中位数", median, x4["all"]["ann"]["50"])
main_anns = res["x4_ann25"]
cmp("X4 全部组合年化最大偏差", max(abs(a - b) for a, b in zip(anns, main_anns)), 0.0)
allok = all(c["ok"] for c in checks)
maxdiff = max((abs(c["replicate"] - c["main"]) for c in checks if isinstance(c["main"], float)), default=0.0)
json.dump({"all_ok": allok, "n_checks": len(checks), "max_abs_diff": maxdiff, "checks": checks}, open(os.path.join(HERE, "replication.json"), "w"), ensure_ascii=False, indent=1)
print("all_ok", allok, "n", len(checks), "maxdiff", maxdiff)
for c in checks:
    if not c["ok"]:
        print("MISMATCH", c)
