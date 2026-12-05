"""L-136 第二实现：纯 Python 标准库，不 import run.py。独立读快照、对齐月末、算信号与记账，
重算 C1 / B / K / H 主窗口、D1–D3、R1–R6（含 R3 p）以及 X7、X8、X9a 的年化与回撤，与 results.json 比对 → replication.json。"""
import gzip, hashlib, json, math, os

HERE = os.path.dirname(os.path.abspath(__file__))
blob = gzip.open(os.path.join(HERE, "inputs.json.gz")).read()
man = json.load(open(os.path.join(HERE, "inputs-manifest.json")))
assert hashlib.sha256(blob).hexdigest() == man["_file"]["inputs.json.gz_sha256_uncompressed"]
D = json.loads(blob)
KAPPA = 0.0015
FEE = {"A": 0.0020, "HK": 0.0060, "US": 0.0100, "AU": 0.0060, "BD": 0.0020}
ASSETS = ["A", "HK", "US", "AU", "BD"]


def ym(s):
    return s[:7]


def madd(m, k):
    y, mo = int(m[:4]), int(m[5:7]) - 1 + k
    y += mo // 12; mo %= 12
    return f"{y:04d}-{mo + 1:02d}"


def months(a, b):
    out = [a]
    while out[-1] != b:
        out.append(madd(out[-1], 1))
    return out


def rows(key, col=1):
    return sorted((r[0], float(r[col])) for r in D[key] if r[col] not in (None, "", "-"))


def month_end(key, col=1):
    out = {}
    for d, v in rows(key, col):
        out[ym(d)] = v  # 排过序，最后一个覆盖
    return out


fxc, fxh, hsi = month_end("dexchus"), month_end("dexhkus"), month_end("hsi")
# 盈富分红
p0 = dict(rows("p2800_fqt0")); p2 = dict(rows("p2800_fqt2"))
dates = sorted(p0)
prev = None; divm = {}
for d in dates:
    adj = round(p2[d] - p0[d], 6)
    if prev is not None:
        x = adj - prev
        if abs(x) > 1e-6:
            assert x > 0
            divm[ym(d)] = divm.get(ym(d), 0.0) + x
    prev = adj
p0m = month_end("p2800_fqt0")
hm = sorted(hsi)
HK_HKD = {hm[0]: 1.0}
for i in range(1, len(hm)):
    m = hm[i]
    div = 0.032 / 12 if m < "2000-01" else divm.get(m, 0.0) / p0m[madd(m, -1)]
    HK_HKD[m] = HK_HKD[hm[i - 1]] * (hsi[m] / hsi[hm[i - 1]] + div)
spx = month_end("sp500tr")
LV = {"A": month_end("h00300"), "HK": {m: HK_HKD[m] * fxc[m] / fxh[m] for m in HK_HKD if m in fxc and m in fxh},
      "US": {m: spx[m] * fxc[m] for m in spx if m in fxc}, "AU": month_end("au9999"), "BD": month_end("bond000012")}
cn = {ym(r[0]): float(r[1]) for r in D["cn3m"]}
cnf, last = {}, None
for m in months("1997-06", "2026-10"):
    if m in cn:
        last = cn[m]
    cnf[m] = last
CASH = {m: cnf[madd(m, -1)] / 1200 for m in months("1997-07", "2026-10")}


def ret(lv, m):
    return lv[m] / lv[madd(m, -1)] - 1


def sma_sig(lv, m, n=10):
    ks = [madd(m, -j) for j in range(n)]
    if not all(k in lv for k in ks):
        return None
    return 1.0 if lv[m] > sum(lv[k] for k in ks) / n else 0.0


def book(W, R, fees, cash, kappa=KAPPA):
    out, wprev = [], None
    for t in range(len(W)):
        w = W[t]; wc = 1 - sum(w)
        cost = kappa * sum(abs(w[i] - wprev[i]) for i in range(len(w))) if wprev is not None else 0.0
        net = [R[t][i] - fees[i] / 12 for i in range(len(w))]
        rp = sum(w[i] * net[i] for i in range(len(w))) + wc * cash[t] - cost
        out.append(rp)
        wprev = [w[i] * (1 + net[i]) / (1 + rp + cost) for i in range(len(w))]
    return out


def cagr(r):
    v = 1.0
    for x in r:
        v *= 1 + x
    return v ** (12 / len(r)) - 1


def mdd(r):
    v, pk, dd = 1.0, 1.0, 0.0
    for x in r:
        v *= 1 + x; pk = max(pk, v); dd = min(dd, v / pk - 1)
    return dd


def sharpe(r, c):
    x = [a - b for a, b in zip(r, c)]
    mu = sum(r) / len(r)
    sd = math.sqrt(sum((a - mu) ** 2 for a in r) / (len(r) - 1))
    return sum(x) / len(x) / sd * math.sqrt(12)


SIG = {k: {m: sma_sig(LV[k], m) for m in LV[k]} for k in ASSETS}


def gtaa(M, lag=1, kappa=KAPPA):
    W = [[0.2 * SIG[k][madd(m, -lag)] for k in ASSETS] for m in M]
    Wb = [[0.2] * 5 for _ in M]
    R = [[ret(LV[k], m) for k in ASSETS] for m in M]
    c = [CASH[m] for m in M]
    f = [FEE[k] for k in ASSETS]
    return book(W, R, f, c, kappa), book(Wb, R, f, c, kappa), W, R, c, f


M = months("2005-10", "2026-10")
rc, rb, W, R, c, f = gtaa(M)
abar = sum(sum(w) for w in W) / len(W)
rk = book([[0.2 * abar] * 5 for _ in M], R, f, c)
rh = [R[t][0] - FEE["A"] / 12 for t in range(len(M))]
rep = {}
for nm, r in [("C1", rc), ("B", rb), ("K", rk), ("H", rh)]:
    rep[f"main.{nm}.cagr"] = cagr(r); rep[f"main.{nm}.mdd"] = mdd(r); rep[f"main.{nm}.sharpe"] = sharpe(r, c)
rep["D1"] = (mdd(rc) - mdd(rb)) * 100; rep["D2"] = (cagr(rc) - cagr(rb)) * 100
for i, (a, b) in enumerate([("2005-10", "2016-03"), ("2016-04", "2026-10")]):
    i0, i1 = M.index(a), M.index(b) + 1
    rep[f"R1.{i}.mdd"] = (mdd(rc[i0:i1]) - mdd(rb[i0:i1])) * 100
    rep[f"R1.{i}.cagr"] = (cagr(rc[i0:i1]) - cagr(rb[i0:i1])) * 100
M2 = months("2005-11", "2026-10")
r2c, r2b, *_ = gtaa(M2, lag=2)
rep["R2.mdd"] = (mdd(r2c) - mdd(r2b)) * 100; rep["R2.cagr"] = (cagr(r2c) - cagr(r2b)) * 100
N = len(M); cnt, ns = 0, 0
target = mdd(rc)
for k in range(12, N - 11):
    Wk = [W[(t - k) % N] for t in range(N)]
    if mdd(book(Wk, R, f, c)) >= target - 1e-15:
        cnt += 1
    ns += 1
rep["R3.p"] = (1 + cnt) / (1 + ns)
# R4
v = [1.0]
for x in rb:
    v.append(v[-1] * (1 + x))
segs, pk, tr = [], 0, 0
for i in range(1, len(v)):
    if v[i] >= v[pk]:
        if tr > pk and v[tr] / v[pk] - 1 <= -0.10:
            segs.append((pk, tr))
        pk, tr = i, i
    elif v[i] < v[tr]:
        tr = i
if tr > pk and v[tr] / v[pk] - 1 <= -0.10:
    segs.append((pk, tr))
best = max(segs, key=lambda s: sum(math.log1p(x) for x in rc[s[0]:s[1]]) - sum(math.log1p(x) for x in rb[s[0]:s[1]]))
keep = [i for i in range(N) if not (best[0] <= i < best[1])]
rep["R4.mdd"] = (mdd([rc[i] for i in keep]) - mdd([rb[i] for i in keep])) * 100
r5c, r5b, *_ = gtaa(M, kappa=2 * KAPPA)
rep["R5.mdd"] = (mdd(r5c) - mdd(r5b)) * 100; rep["R5.cagr"] = (cagr(r5c) - cagr(r5b)) * 100
i0 = M.index("2015-01")
rep["R6.mdd"] = (mdd(rc[i0:]) - mdd(rb[i0:])) * 100; rep["R6.cagr"] = (cagr(rc[i0:]) - cagr(rb[i0:])) * 100

# X7 美股领先港股（港元）
def hk_cash(m):
    hib = {r[0]: r[1] for r in D["hibor_me"]}
    tb = {ym(r[0]): r[1] for r in D["tb3ms"]}
    p = madd(m, -1)
    return (hib[p] if p >= "1996-07" else tb[p]) / 1200


M7 = months("1988-11", "2026-10")
s7 = [sma_sig(spx, madd(m, -1)) for m in M7]
R7 = [[HK_HKD[m] / HK_HKD[madd(m, -1)] - 1] for m in M7]
c7 = [hk_cash(m) for m in M7]
x7 = book([[s] for s in s7], R7, [0.0], c7)
rep["X7.cagr"], rep["X7.mdd"] = cagr(x7), mdd(x7)
rep["X7.H.cagr"], rep["X7.H.mdd"] = cagr([r[0] for r in R7]), mdd([r[0] for r in R7])
# X8
W8 = [[0.5 * SIG["A"][madd(m, -1)], 0.5 * SIG["US"][madd(m, -1)]] for m in M]
R8 = [[ret(LV["A"], m), ret(LV["US"], m)] for m in M]
x8 = book(W8, R8, [FEE["A"], FEE["US"]], c)
b50 = book([[0.5, 0.5] for _ in M], R8, [FEE["A"], FEE["US"]], c)
rep["X8.cagr"], rep["X8.mdd"], rep["X8.B50.cagr"], rep["X8.B50.mdd"] = cagr(x8), mdd(x8), cagr(b50), mdd(b50)


# X9a 朋友规则（独立移植，收盘成交）
def friend():
    h = rows("h00300"); a = dict(rows("i000300")); b = rows("i000922")
    bull, q = {}, []
    for d, bv in b:
        if d not in a:
            continue
        q.append(a[d] / bv)
        if len(q) > 20:
            q.pop(0)
        if len(q) == 20:
            bull[d] = q[-1] > sum(q) / 20
    closes = [v for _, v in h]
    gold, dead = [], []
    fe = se = closes[0]; dea = 0.0; pv = None
    for i, x in enumerate(closes):
        if i:
            fe += 2 / 13 * (x - fe); se += 2 / 27 * (x - se)
        dif = fe - se; dea += 0.2 * (dif - dea)
        gold.append(pv is not None and pv[0] <= pv[1] and dif > dea)
        dead.append(pv is not None and pv[0] >= pv[1] and dif < dea)
        pv = (dif, dea)
    cash, units, pend, bi, lb = 1.0, 0.0, None, -1, None
    eq, pos = {}, {}
    for i, (d, px) in enumerate(h):
        if d in bull:
            lb = bull[d]
        isb = lb is not False
        if pend == "buy":
            units = cash * 0.999 / px; cash = 0.0; bi = i
        elif pend == "sell":
            cash = units * px * 0.999; units = 0.0
        pend = None
        if i >= 120:
            if units == 0 and gold[i] and isb:
                pend = "buy"
            elif units and dead[i]:
                if bi == i:
                    pend = "sell"
                else:
                    cash = units * px * 0.999; units = 0.0
        eq[d] = units * px if units else cash
        pos[d] = 1 if units else 0
    return h, eq, pos


h, eq, pos = friend()
Em, Hm = {}, {}
for d, v in h:
    Em[ym(d)] = eq[d]; Hm[ym(d)] = v
Mx = months("2006-01", "2026-10")
rr = [Em[m] / Em[madd(m, -1)] - 1 for m in Mx]
ap = [pos[d] for d, _ in h if "2006-01-01" <= d <= "2026-10-31"]
abx = sum(ap) / len(ap)
hr = [Hm[m] / Hm[madd(m, -1)] - 1 for m in Mx]
rep["X9a.rule.cagr"], rep["X9a.rule.mdd"] = cagr(rr), mdd(rr)
rep["X9a.K.cagr"] = cagr([abx * x for x in hr])
rep["X9a.avg_position"] = abx

# 比对
res = json.load(open(os.path.join(HERE, "results.json")))
g, ex = res["gates"], res["exploration"]
ref = {}
for nm in ["C1", "B", "K", "H"]:
    for s in ["cagr", "mdd", "sharpe"]:
        ref[f"main.{nm}.{s}"] = res["main"][nm][s]
ref.update({"D1": g["D1"]["diff_pp"], "D2": g["D2"]["diff_pp"], "R2.mdd": g["R2"]["mdd_diff_pp"], "R2.cagr": g["R2"]["cagr_diff_pp"],
            "R3.p": g["R3"]["p"], "R4.mdd": g["R4"]["mdd_diff_pp"], "R5.mdd": g["R5"]["mdd_diff_pp"], "R5.cagr": g["R5"]["cagr_diff_pp"],
            "R6.mdd": g["R6"]["mdd_diff_pp"], "R6.cagr": g["R6"]["cagr_diff_pp"]})
for i in range(2):
    ref[f"R1.{i}.mdd"] = g["R1"]["halves"][i]["mdd_diff_pp"]; ref[f"R1.{i}.cagr"] = g["R1"]["halves"][i]["cagr_diff_pp"]
s7r = ex["X7"]["stats"]
ref.update({"X7.cagr": s7r["X7"]["cagr"], "X7.mdd": s7r["X7"]["mdd"], "X7.H.cagr": s7r["H"]["cagr"], "X7.H.mdd": s7r["H"]["mdd"]})
s8 = ex["X8"]["stats"]
ref.update({"X8.cagr": s8["X8"]["cagr"], "X8.mdd": s8["X8"]["mdd"], "X8.B50.cagr": s8["B50"]["cagr"], "X8.B50.mdd": s8["B50"]["mdd"]})
s9 = ex["X9a"]["stats"]
ref.update({"X9a.rule.cagr": s9["rule"]["cagr"], "X9a.rule.mdd": s9["rule"]["mdd"], "X9a.K.cagr": s9["K"]["cagr"], "X9a.avg_position": ex["X9a"]["avg_position"]})
diffs = {k: abs(rep[k] - ref[k]) for k in ref}
rel = {k: diffs[k] / max(1e-12, abs(ref[k])) for k in ref}
ok = all(rel[k] < 1e-9 or diffs[k] < 1e-12 for k in ref) and rep["R3.p"] == ref["R3.p"]
out = {"n": len(ref), "max_abs_diff": max(diffs.values()), "max_rel_diff": max(rel.values()), "all_match": ok, "values": rep}
json.dump(out, open(os.path.join(HERE, "replication.json"), "w"), ensure_ascii=False, indent=1)
print(json.dumps({k: out[k] for k in ["n", "max_abs_diff", "max_rel_diff", "all_match"]}))
if not ok:
    for k in sorted(rel, key=lambda k: -rel[k])[:8]:
        print(k, rep[k], ref[k])
