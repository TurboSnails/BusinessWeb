"""L-083 第二实现：不 import run.py、不用 pandas / numpy，纯标准库从快照重新拼月度序列，
独立重算 C1、C2、H、Bavg 的年化、最大回撤、D1–D3、R1、R2、R3（L0 与 p 值）、R4、R5，并与 results.json 逐项比较。
用法：python3 -I replicate.py  → replication.json"""
import json, gzip, os, math

HERE = os.path.dirname(os.path.abspath(__file__))
K = 0.0015


def ym(s):
    return int(s[:4]) * 12 + int(s[5:7]) - 1


def lab(m):
    return "%04d-%02d" % (m // 12, m % 12 + 1)


d = json.loads(gzip.open(os.path.join(HERE, "inputs.json.gz")).read())

# 月末价
P = {}
for date, c in d["yahoo_hsi_daily"]:
    if c is not None:
        P[ym(date)] = c  # 按日期升序覆盖，留下当月最后一个
# 盈富分红：后复权 − 不复权 的差在相邻交易日的变化
f0 = {r[0]: r[1] for r in d["em_2800_fqt0"]}
f2 = {r[0]: r[1] for r in d["em_2800_fqt2"]}
dates = sorted(f0)
divm, p0m = {}, {}
prev = None
for t in dates:
    a = round(f2[t] - f0[t], 6)
    if prev is not None and abs(a - prev) > 1e-6:
        divm[ym(t)] = divm.get(ym(t), 0.0) + (a - prev)
    prev = a
    p0m[ym(t)] = f0[t]
hib = {ym(r[0] + "-01"): r[1] for r in d["hkma_hibor_month_end"]}
tb = {ym(r[0]): r[1] for r in d["fred_tb3ms"]}

months = sorted(P)
R, C = {}, {}
for m in months[1:]:
    dv = 0.032 / 12 if m < ym("2000-01") else divm.get(m, 0.0) / p0m[m - 1]
    R[m] = P[m] / P[m - 1] - 1 + dv
for m in months:
    C[m] = (hib[m - 1] if m - 1 >= ym("1996-07") else tb[m - 1]) / 1200

# 信号
s1, s2 = {}, {}
for i, m in enumerate(months):
    if i >= 9:
        s1[m] = 1 if P[m] > sum(P[months[j]] for j in range(i - 9, i + 1)) / 10 else 0
    if i >= 12:
        tr = 1.0; cc = 1.0
        for j in range(m - 11, m + 1):
            tr *= 1 + R[j]; cc *= 1 + C[j]
        s2[m] = 1 if tr - 1 > cc - 1 else 0

A, B = ym("1988-01"), ym("2026-10")
W = list(range(A, B + 1))


def expo(sig, ws, lag=1, head=None):
    out = []
    for m in ws:
        if (m - lag) in sig:
            out.append(float(sig[m - lag]))
        else:
            assert head is not None
            out.append(head)
    return out


def sim(e, ws, k=K, e0=1.0):
    r, pv = [], e0
    for x, m in zip(e, ws):
        r.append(x * R[m] + (1 - x) * C[m] - k * abs(x - pv)); pv = x
    return r


def cagr(r):
    v = 1.0
    for x in r:
        v *= 1 + x
    return v ** (12 / len(r)) - 1


def mdd(r):
    v, pk, worst = 1.0, 1.0, 0.0
    for x in r:
        v *= 1 + x; pk = max(pk, v); worst = min(worst, v / pk - 1)
    return worst


rH = [R[m] for m in W]
# 危机段
v = [1.0]
for x in rH:
    v.append(v[-1] * (1 + x))
segs, pk, tr_ = [], 0, 0
for i in range(1, len(v)):
    if v[i] >= v[pk]:
        if tr_ > pk and v[tr_] / v[pk] - 1 <= -0.2:
            segs.append((pk, tr_))
        pk, tr_ = i, i
    elif v[i] < v[tr_]:
        tr_ = i
if tr_ > pk and v[tr_] / v[pk] - 1 <= -0.2:
    segs.append((pk, tr_))


def seglog(r):
    return [sum(math.log1p(x) for x in r[p:q]) for p, q in segs]


def L(r):
    return sum(seglog(r)) / sum(seglog(rH))


out = {"H": {"cagr": cagr(rH), "mdd": mdd(rH)}, "n_segments": len(segs)}
pr = {}
for name, sig in (("C1", s1), ("C2", s2)):
    e = expo(sig, W)
    r = sim(e, W)
    w = sum(e) / len(e)
    rB = sim([w] * len(W), W, 0.0)
    o = {"cagr": cagr(r), "mdd": mdd(r), "avg_exposure": w, "Bavg_cagr": cagr(rB)}
    o["D1"] = o["mdd"] - out["H"]["mdd"]; o["D2"] = o["cagr"] - out["H"]["cagr"]; o["D3"] = o["cagr"] - o["Bavg_cagr"]
    halves = []
    for a, b in (("1988-01", "2007-05"), ("2007-06", "2026-10")):
        ws = list(range(ym(a), ym(b) + 1))
        eh = expo(sig, ws)
        e0 = 1.0 if ws[0] == A else float(sig[ws[0] - 2])  # 主窗口第一个月按 e_0 = 1（SPEC 第 2 节）
        rh = sim(eh, ws, K, e0); Hh = [R[m] for m in ws]
        halves.append({"mdd_diff": mdd(rh) - mdd(Hh), "cagr_diff": cagr(rh) - cagr(Hh)})
    o["halves"] = halves
    e2 = expo(sig, W, 2, 1.0); r2 = sim(e2, W)
    o["R2_D1"] = mdd(r2) - out["H"]["mdd"]; o["R2_D2"] = cagr(r2) - out["H"]["cagr"]
    o["L0"] = L(r)
    N = len(W); cnt = 0; ks = range(12, N - 12 + 1)
    for kk in ks:
        es = e[N - kk:] + e[:N - kk]  # 循环右移 kk
        if L(sim(es, W)) <= o["L0"]:
            cnt += 1
    o["p_raw"] = (1 + cnt) / (len(ks) + 1); pr[name] = o["p_raw"]
    diffs = [a_ - b_ for a_, b_ in zip(seglog(r), seglog(rH))]
    j = max(range(len(diffs)), key=lambda i: diffs[i]); p_, q_ = segs[j]
    keepC = [x for i, x in enumerate(r) if not (p_ <= i < q_)]
    keepH = [x for i, x in enumerate(rH) if not (p_ <= i < q_)]
    o["R4_D1"] = mdd(keepC) - mdd(keepH)
    r5 = sim(e, W, 2 * K)
    o["R5_D1"] = mdd(r5) - out["H"]["mdd"]; o["R5_D2"] = cagr(r5) - out["H"]["cagr"]
    out[name] = o
ps = sorted(pr.items(), key=lambda kv: kv[1])
h1 = min(1.0, 2 * ps[0][1]); h2 = max(h1, min(1.0, ps[1][1]))
out[ps[0][0]]["p_holm"] = h1; out[ps[1][0]]["p_holm"] = h2

# 与主实现比较
res = json.load(open(os.path.join(HERE, "results.json")))
pairs = [("H.cagr", out["H"]["cagr"], res["H"]["cagr"]), ("H.mdd", out["H"]["mdd"], res["H"]["mdd"]),
         ("n_segments", out["n_segments"], len(res["segments"]))]
for k in ("C1", "C2"):
    a, b = out[k], res["candidates"][k]
    pairs += [(k + ".cagr", a["cagr"], b["stats"]["cagr"]), (k + ".mdd", a["mdd"], b["stats"]["mdd"]),
              (k + ".avg_exposure", a["avg_exposure"], b["stats"]["avg_exposure"]), (k + ".Bavg_cagr", a["Bavg_cagr"], b["Bavg"]["cagr"]),
              (k + ".D1", a["D1"], b["D1"]), (k + ".D2", a["D2"], b["D2"]), (k + ".D3", a["D3"], b["D3"]),
              (k + ".R2_D1", a["R2_D1"], b["R2"]["D1"]), (k + ".R2_D2", a["R2_D2"], b["R2"]["D2"]),
              (k + ".L0", a["L0"], b["R3"]["L0"]), (k + ".p_raw", a["p_raw"], b["R3"]["p_raw"]), (k + ".p_holm", a["p_holm"], b["R3"]["p_holm"]),
              (k + ".R4_D1", a["R4_D1"], b["R4"]["D1"]), (k + ".R5_D1", a["R5_D1"], b["R5"]["D1"]), (k + ".R5_D2", a["R5_D2"], b["R5"]["D2"])]
    for i in range(2):
        pairs += [(k + ".half%d.mdd_diff" % i, a["halves"][i]["mdd_diff"], b["R1"]["halves"][i]["mdd_diff"]),
                  (k + ".half%d.cagr_diff" % i, a["halves"][i]["cagr_diff"], b["R1"]["halves"][i]["cagr_diff"])]
rows, worst = [], 0.0
for name, x, y in pairs:
    diff = abs(x - y); worst = max(worst, diff)
    rows.append({"item": name, "replicate": x, "main": y, "abs_diff": diff})
ok = worst < 1e-9
json.dump({"ok": ok, "max_abs_diff": worst, "n_items": len(rows), "rows": rows}, open(os.path.join(HERE, "replication.json"), "w"), ensure_ascii=False, indent=1)
print("items", len(rows), "max abs diff", worst, "OK" if ok else "MISMATCH")
for r_ in rows:
    if r_["abs_diff"] >= 1e-9:
        print("  mismatch", r_)
