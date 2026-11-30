"""L-117 第二实现：纯标准库，不 import run.py，按 SPEC.md 独立重算判定数字，与 results.json 比对。
用法：/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I replicate.py
输出同目录 replication.json。"""
import gzip, json, math, os

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.dirname(HERE)


def snap(d):
    return json.loads(gzip.open(os.path.join(R, d, "inputs.json.gz")).read())


A_ = snap("cn-us-allocation-2026-11-30")
O_ = snap("hk-timing-2026-11-30")
N_ = snap("cross-market-combo-2026-11-30")
S_ = snap("three-market-sizing-2026-12-01")
TIER = {r["d"]: r["pageFinal"] for r in json.load(open(os.path.join(R, "robustness-2026-11-25/inputs.json")))["realtime"]}


def ym_add(m, k):
    y, mo = int(m[:4]), int(m[5:7]) - 1 + k
    return f"{y + mo // 12:04d}-{mo % 12 + 1:02d}"


def months(a, b):
    out = [a]
    while out[-1] != b:
        out.append(ym_add(out[-1], 1))
    return out


def month_end(rows, col=1):
    """日期升序；同月取最后一个非空值。"""
    d = {}
    for r in sorted((r for r in rows if r[col] is not None), key=lambda r: r[0]):
        d[r[0][:7]] = float(r[col])
    return d


def ffill(d, a, b):
    out, last = {}, None
    for m in months(a, b):
        if m in d:
            last = d[m]
        out[m] = last
    return out


X = month_end(A_["fred_dexchus"])
HK = month_end(N_["fred_dexhkus"])
SPX = month_end(A_["yh_sp500tr"])
H300 = month_end(A_["csi_h00300"])
P300 = month_end(A_["csi_000300"])
HSI = month_end(O_["yahoo_hsi_daily"])
PE_CN = {r[0][:7]: float(r[1]) for r in A_["lg_pe_csi300"]}
PE_HK = month_end(S_["eniu_hsi_pe"])
IR = ffill({r[0][:7]: r[1] for r in A_["fred_ir3tib01cnm156n"] if r[1] is not None}, "1997-06", "2026-11")
HIB = ffill({r[0]: r[1] for r in O_["hkma_hibor_month_end"] if r[1] is not None}, "1996-07", "2026-11")

# 盈富分红：后复权 − 不复权 的跳变
f0 = {r[0]: r[1] for r in O_["em_2800_fqt0"] if r[1] is not None}
f2 = {r[0]: r[1] for r in O_["em_2800_fqt2"] if r[1] is not None}
days = sorted(set(f0) & set(f2))
div = {}
prev = None
for dd in days:
    g = f2[dd] - f0[dd]
    if prev is not None and abs(g - prev) > 1e-6:
        div[dd[:7]] = div.get(dd[:7], 0.0) + (g - prev)
    prev = g
P2800 = month_end([[d, f0[d]] for d in sorted(f0)])


def ret(t):
    p = ym_add(t, -1)
    u = SPX[t] * X[t] / (SPX[p] * X[p]) - 1 - 0.010 / 12
    a = H300[t] / H300[p] - 1 - 0.002 / 12
    z1, z0 = X[t] / HK[t], X[p] / HK[p]
    k = (1 + HSI[t] / HSI[p] - 1 + div.get(t, 0.0) / P2800[p]) * (z1 / z0) - 1 - 0.006 / 12
    c = IR[p] / 1200
    return {"US": u, "A": a, "H": k, "CASH": c}


def pct_unf(pe, m, thr=0.8):
    if m not in pe:
        return None
    lo = ym_add(m, -120)
    w = [v for k, v in pe.items() if lo < k <= m]
    if len(w) < 24:
        return None
    x = pe[m]
    q = (sum(1 for v in w if v < x) + 0.5 * sum(1 for v in w if v == x)) / len(w)
    return q >= thr


def trend_unf(px, m):
    ks = [ym_add(m, -i) for i in range(10)]
    if any(k not in px for k in ks):
        return None
    return px[m] < sum(px[k] for k in ks) / 10


def liq_unf(rate, m):
    a, b = rate.get(m), rate.get(ym_add(m, -3))
    if a is None or b is None:
        return None
    return a - b >= 1.0


def g_unf(m):
    return TIER[m] in ("defense", "lean-defense") if m in TIER else None


def fav_count(mkt, m):
    if mkt == "A":
        v = [pct_unf(PE_CN, m), trend_unf(P300, m), liq_unf(IR, m), g_unf(m)]
    else:
        v = [pct_unf(PE_HK, m), trend_unf(HSI, m), liq_unf(HIB, m), g_unf(m)]
    if any(x is None for x in v):
        return None
    return 4 - sum(1 for x in v if x)


def frac(rule, mkt, m):
    n = fav_count(mkt, m)
    if rule == "B":
        return 1.0
    return n / 4 if rule == "C1" else (1.0 if n >= 2 else 0.0)


def simulate(ms, fa, fh, kappa=0.0015):
    """fa / fh：收益月 t → 该月目标比例。"""
    out, drift = [], None
    for t in ms:
        r = ret(t)
        w = {"US": 0.43, "A": 0.36 * fa(t), "H": 0.21 * fh(t)}
        w["CASH"] = 1 - w["US"] - w["A"] - w["H"]
        g = sum(w[k] * r[k] for k in w)
        cost = 0.0 if drift is None else kappa * sum(abs(w[k] - drift[k]) for k in ("US", "A", "H"))
        out.append(g - cost)
        drift = {k: w[k] * (1 + r[k]) / (1 + g) for k in w}
    return out


def mdd(rs):
    v, pk, m = 1.0, 1.0, 0.0
    for r in rs:
        v *= 1 + r
        pk = max(pk, v)
        m = min(m, v / pk - 1)
    return m


def cagr(rs):
    v = 1.0
    for r in rs:
        v *= 1 + r
    return v ** (12 / len(rs)) - 1


def sharpe(rs, ms):
    ex = [r - ret(t)["CASH"] for r, t in zip(rs, ms)]
    mu = sum(ex) / len(ex)
    sd = math.sqrt(sum((e - mu) ** 2 for e in ex) / (len(ex) - 1))
    return mu / sd * math.sqrt(12)


MAIN = months("2007-04", "2026-10")
H1, H2 = MAIN[:118], MAIN[118:]
idx = {t: i for i, t in enumerate(MAIN)}


def sub(rs, ws):
    return [rs[idx[t]] for t in ws]


out = {}
b = simulate(MAIN, lambda t: 1.0, lambda t: 1.0)
out["B"] = {"cagr": cagr(b), "mdd": mdd(b), "sharpe": sharpe(b, MAIN)}
for c in ("C1", "C2"):
    fa = lambda t, c=c: frac(c, "A", ym_add(t, -1))
    fh = lambda t, c=c: frac(c, "H", ym_add(t, -1))
    rc = simulate(MAIN, fa, fh)
    d = {"cagr": cagr(rc), "mdd": mdd(rc), "sharpe": sharpe(rc, MAIN)}
    aa = sum(fa(t) for t in MAIN) / len(MAIN)
    ah = sum(fh(t) for t in MAIN) / len(MAIN)
    k = simulate(MAIN, lambda t: aa, lambda t: ah)
    d["K_cagr"], d["K_mdd"], d["avg_fA"], d["avg_fH"] = cagr(k), mdd(k), aa, ah
    d["halves"] = [[mdd(sub(rc, w)) - mdd(sub(b, w)), cagr(sub(rc, w)) - cagr(sub(b, w))] for w in (H1, H2)]
    w2 = MAIN[1:]
    r2 = simulate(w2, lambda t: frac(c, "A", ym_add(t, -2)), lambda t: frac(c, "H", ym_add(t, -2)))
    b2 = simulate(w2, lambda t: 1.0, lambda t: 1.0)
    d["R2"] = [mdd(r2) - mdd(b2), cagr(r2) - cagr(b2)]
    r5 = simulate(MAIN, fa, fh, kappa=0.003)
    b5 = simulate(MAIN, lambda t: 1.0, lambda t: 1.0, kappa=0.003)
    d["R5"] = [mdd(r5) - mdd(b5), cagr(r5) - cagr(b5)]
    for lab, a0 in (("2015", "2015-01"), ("2020", "2020-01"), ("2023", "2023-01")):
        ws = months(a0, "2026-10")
        d["R6_" + lab] = [mdd(sub(rc, ws)) - mdd(sub(b, ws)), cagr(sub(rc, ws)) - cagr(sub(b, ws))]
    # R4：B 回撤 ≥ 20% 的段，去掉防守贡献最大的一段
    v, eps = [1.0], []
    for r in b:
        v.append(v[-1] * (1 + r))
    p, tr = 0, 0
    for i in range(1, len(v)):
        if v[i] >= v[p]:
            if tr > p and v[tr] / v[p] - 1 <= -0.20:
                eps.append((p, tr))
            p, tr = i, i
        elif tr <= p or v[i] < v[tr]:
            tr = i
    if tr > p and v[tr] / v[p] - 1 <= -0.20:
        eps.append((p, tr))
    best = max(eps, key=lambda e: sum(math.log1p(rc[j]) - math.log1p(b[j]) for j in range(e[0], e[1])))
    keep = [j for j in range(len(MAIN)) if not (best[0] <= j < best[1])]
    d["R4"] = mdd([rc[j] for j in keep]) - mdd([b[j] for j in keep])
    d["R4_removed"] = [MAIN[best[0]], MAIN[best[1] - 1]]
    # R3：同一 k 循环平移两个市场的比例序列
    sa = [fa(t) for t in MAIN]
    sh = [fh(t) for t in MAIN]
    n = len(MAIN)
    base = d["mdd"]
    cnt, K = 0, 0
    for kk in range(12, n - 12 + 1):
        ra = sa[kk:] + sa[:kk]
        rh = sh[kk:] + sh[:kk]
        m = mdd(simulate(MAIN, lambda t: ra[idx[t]], lambda t: rh[idx[t]]))
        K += 1
        cnt += m >= base - 1e-12
    d["R3_p"] = (1 + cnt) / (1 + K)
    out[c] = d

# 与主实现比对
res = json.load(open(os.path.join(HERE, "results.json")))
pairs = [("B.cagr", out["B"]["cagr"], res["B"]["cagr"]), ("B.mdd", out["B"]["mdd"], res["B"]["mdd"]), ("B.sharpe", out["B"]["sharpe"], res["B"]["sharpe"])]
for c in ("C1", "C2"):
    m, o = res["candidates"][c], out[c]
    pairs += [(f"{c}.cagr", o["cagr"], m["main"]["cagr"]), (f"{c}.mdd", o["mdd"], m["main"]["mdd"]), (f"{c}.sharpe", o["sharpe"], m["main"]["sharpe"]),
              (f"{c}.K_cagr", o["K_cagr"], m["K"]["cagr"]), (f"{c}.K_mdd", o["K_mdd"], m["K"]["mdd"]),
              (f"{c}.avg_fA", o["avg_fA"], m["avg_fA"]), (f"{c}.avg_fH", o["avg_fH"], m["avg_fH"])]
    for i in range(2):
        pairs += [(f"{c}.R1.h{i + 1}.mdd_diff", o["halves"][i][0], m["R1"]["halves"][i]["mdd_diff"]),
                  (f"{c}.R1.h{i + 1}.cagr_diff", o["halves"][i][1], m["R1"]["halves"][i]["cagr_diff"])]
    pairs += [(f"{c}.R2.mdd_diff", o["R2"][0], m["R2"]["mdd_diff"]), (f"{c}.R2.cagr_diff", o["R2"][1], m["R2"]["cagr_diff"]),
              (f"{c}.R5.mdd_diff", o["R5"][0], m["R5"]["mdd_diff"]), (f"{c}.R5.cagr_diff", o["R5"][1], m["R5"]["cagr_diff"]),
              (f"{c}.R4.diff", o["R4"], m["R4"]["diff"]), (f"{c}.R3.p", o["R3_p"], m["R3"]["p"])]
    for lab in ("2015", "2020", "2023"):
        pairs += [(f"{c}.R6.{lab}.mdd_diff", o["R6_" + lab][0], m["R6"][lab]["mdd_diff"]),
                  (f"{c}.R6.{lab}.cagr_diff", o["R6_" + lab][1], m["R6"][lab]["cagr_diff"])]
    assert o["R4_removed"] == m["R4"]["removed"]["months"], (o["R4_removed"], m["R4"]["removed"]["months"])
diffs = [{"key": k, "replicate": a, "main": b_, "absdiff": abs(a - b_)} for k, a, b_ in pairs]
mx = max(d["absdiff"] for d in diffs)
rep = {"n": len(diffs), "max_absdiff": mx, "ok": mx < 1e-9, "items": diffs}
json.dump(rep, open(os.path.join(HERE, "replication.json"), "w"), ensure_ascii=False, indent=1)
print("items", len(diffs), "max diff", mx, "OK" if mx < 1e-9 else "MISMATCH")
for d in diffs:
    if d["absdiff"] >= 1e-9:
        print(d)
