"""L-106 第二实现：纯 Python 标准库，不 import run.py，重新读快照、拼月度序列、重写组合引擎与统计。
与 results.json 逐项比对（确定性数字绝对差 < 1e-9；R3 p 值差 ≤ 0.02）。输出 replication.json。"""
import gzip, hashlib, json, math, os, random, statistics

HERE = os.path.dirname(os.path.abspath(__file__))
R = os.path.dirname(HERE)


def snap(d):
    raw = gzip.open(os.path.join(R, d, "inputs.json.gz")).read()
    want = json.load(open(os.path.join(R, d, "inputs-manifest.json")))["_file"]["inputs.json.gz_sha256_uncompressed"]
    if hashlib.sha256(raw).hexdigest() != want:
        raise SystemExit("SHA " + d)
    return json.loads(raw)


A = snap("cn-us-allocation-2026-11-30")
H = snap("hk-dividend-2026-11-30")
O = snap("hk-timing-2026-11-30")
N = snap("cross-market-combo-2026-11-30")
TIER = {r["d"]: r["pageFinal"] for r in json.load(open(os.path.join(R, "robustness-2026-11-25/inputs.json")))["realtime"]}
SH = {"offense": 1.0, "lean-offense": 0.85, "neutral": 0.70, "lean-defense": 0.50, "defense": 0.30}


def mon(y, m):
    return f"{y:04d}-{m:02d}"


def add(t, k):
    y, m = int(t[:4]), int(t[5:7])
    i = y * 12 + m - 1 + k
    return mon(i // 12, i % 12 + 1)


def rng_m(a, b):
    out, t = [], a
    while t <= b:
        out.append(t)
        t = add(t, 1)
    return out


def dmap(rows):
    d = {}
    for r in rows:
        if r[1] is not None:
            d[r[0]] = float(r[1])
    return d


def mend(rows):
    d = dmap(rows)
    out = {}
    for k in sorted(d):
        out[k[:7]] = d[k]
    return out


def divs(f0, f2):
    a, b = dmap(f0), dmap(f2)
    ks = sorted(set(a) & set(b))
    out, prev = {}, None
    for k in ks:
        v = b[k] - a[k]
        if prev is not None and abs(v - prev) > 1e-6:
            out[k[:7]] = out.get(k[:7], 0.0) + (v - prev)
        prev = v
    return out


X = mend(A["fred_dexchus"]); Y = mend(N["fred_dexhkus"]); Z = {k: X[k] / Y[k] for k in X if k in Y}
S = mend(A["yh_sp500tr"]); A3 = mend(A["csi_h00300"]); G = mend(H["csi_h20915"]); HD = mend(H["em_hshdyi_daily"])
HS = mend(O["yahoo_hsi_daily"]); P28 = mend(O["em_2800_fqt0"]); D28 = divs(O["em_2800_fqt0"], O["em_2800_fqt2"])
ir = {r[0][:7]: r[1] for r in A["fred_ir3tib01cnm156n"] if r[1] is not None}
IRF, last = {}, None
for t in rng_m("1990-01", "2026-11"):
    if t in ir:
        last = ir[t]
    IRF[t] = last
CASH = {t: IRF[add(t, -1)] / 1200 for t in rng_m("1997-07", "2026-11")}


def dyH(t):
    return D28.get(t, 0.0) / P28[add(t, -1)]


def assets(fU, fA, fH, proxy=False):
    def u(t): return S[t] * X[t] / (S[add(t, -1)] * X[add(t, -1)]) - 1 - fU / 12
    def a(t): return A3[t] / A3[add(t, -1)] - 1 - fA / 12
    def hk(t):
        if t in G and add(t, -1) in G:
            return G[t] / G[add(t, -1)] - 1 - fH / 12
        if not proxy:
            raise KeyError(t)
        return hp(t)
    def hp(t): return HD[t] / HD[add(t, -1)] * Z[t] / Z[add(t, -1)] - 1 + dyH(t) - fH / 12
    def k(t): return (1 + HS[t] / HS[add(t, -1)] - 1 + dyH(t)) * Z[t] / Z[add(t, -1)] - 1 - fH / 12
    return {"SPX": u, "A": a, "HKHD": hk, "HSI": k, "CASH": lambda t: CASH[t], "HP": hp}


def run(ms, tgt, rt, kap):
    out, dr = [], None
    for t in ms:
        w = {k: v for k, v in tgt(t).items() if v != 0}
        r = {k: rt[k](t) for k in w}
        g = sum(w[k] * r[k] for k in w)
        c = 0.0
        if dr is not None:
            c = kap * sum(abs(w.get(k, 0) - dr.get(k, 0)) for k in (set(w) | set(dr)) if k != "CASH")
        out.append(g - c)
        dr = {k: w[k] * (1 + r[k]) / (1 + g) for k in w}
    return out


def ann(rs):
    v = 1.0
    for r in rs:
        v *= 1 + r
    return v ** (12 / len(rs)) - 1


def mdd(rs):
    v, pk, dd = 1.0, 1.0, 0.0
    for r in rs:
        v *= 1 + r
        pk = max(pk, v)
        dd = min(dd, v / pk - 1)
    return dd


def sharpe(rs, ms):
    ex = [r - CASH[t] for r, t in zip(rs, ms)]
    return statistics.mean(ex) / statistics.stdev(rs) * math.sqrt(12)


def vol(rs):
    return statistics.stdev(rs) * math.sqrt(12)


MAIN = rng_m("2014-12", "2026-10")


def model(fU=0.01, fA=0.002, fH=0.006, kap=0.0015, lag=1, sim=(5, 6, 7, 8, 9, 10), slag=1, ms=MAIN, proxy=False, n=36):
    rt = assets(fU, fA, fH, proxy)
    eU = lambda t: SH[TIER[add(t, -lag)]]
    eA = lambda t: 0.5 if int(t[5:7]) in sim else 1.0
    o = {}
    o["US"] = run(ms, lambda t: {"SPX": eU(t), "CASH": 1 - eU(t)}, rt, kap)
    o["Acomp"] = run(ms, lambda t: {"A": eA(t), "CASH": 1 - eA(t)}, rt, kap)
    o["HK"] = [rt["HKHD"](t) for t in ms]
    o["SPXi"] = [rt["SPX"](t) for t in ms]
    o["H300"] = [rt["A"](t) for t in ms]
    o["HSIi"] = [rt["HSI"](t) for t in ms]
    o["B"] = run(ms, lambda t: {"SPX": 1 / 3, "A": 1 / 3, "HSI": 1 / 3}, rt, kap)

    def combo(W):
        def f(t):
            w = W(t)
            d = {"SPX": w["US"] * eU(t), "A": w["A"] * eA(t), "HKHD": w["HK"]}
            d["CASH"] = 1 - sum(d.values())
            return d
        return f
    eqw = lambda t: {"US": 1 / 3, "A": 1 / 3, "HK": 1 / 3}
    o["C1"] = run(ms, combo(eqw), rt, kap)
    long = rng_m("2005-01", "2026-10")
    us = dict(zip(long, run(long, lambda t: {"SPX": eU(t), "CASH": 1 - eU(t)}, rt, kap)))
    aa = dict(zip(long, run(long, lambda t: {"A": eA(t), "CASH": 1 - eA(t)}, rt, kap)))
    def hkl(t):
        try:
            return rt["HKHD"](t)
        except KeyError:
            return rt["HP"](t)
    def W2(t):
        win = rng_m(add(t, -n - slag + 1), add(t, -slag))
        sd = {"US": statistics.stdev([us[m] for m in win]), "A": statistics.stdev([aa[m] for m in win]),
              "HK": statistics.stdev([hkl(m) for m in win])}
        tot = sum(1 / v for v in sd.values())
        return {k: (1 / v) / tot for k, v in sd.items()}
    ms2 = [t for t in ms if t >= "2010-07"]
    o["W2"] = {t: W2(t) for t in ms2}
    o["C2"] = run(ms2, combo(lambda t: o["W2"][t]), rt, kap)
    for c, W, mm in (("C1", eqw, ms), ("C2", lambda t: o["W2"][t], ms2)):
        f = combo(W)
        e = statistics.mean([sum(v for k, v in f(t).items() if k != "CASH") for t in mm])
        o["ebar_" + c] = e
        o["K_" + c] = run(mm, lambda t, e=e: {"SPX": e / 3, "A": e / 3, "HSI": e / 3, "CASH": 1 - e}, rt, kap)
    return o


def episodes(rb):
    nav = [1.0]
    for r in rb:
        nav.append(nav[-1] * (1 + r))
    eps, i = [], 0
    while i < len(nav):
        j, low, tr = i + 1, nav[i], None
        while j < len(nav) and nav[j] < nav[i]:
            if nav[j] < low:
                low, tr = nav[j], j
            j += 1
        if tr is not None:
            eps.append((i, tr, low / nav[i] - 1))
        i = j if j > i + 1 else i + 1
    return eps


def r4(rc, rb):
    eps = episodes(rb)
    deep = [e for e in eps if e[2] <= -0.15] or sorted(eps, key=lambda e: e[2])[:1]
    best, bc = None, 0.0
    for p, t, _ in deep:
        c = sum(math.log1p(rc[q - 1]) - math.log1p(rb[q - 1]) for q in range(p + 1, t + 1))
        if c > bc:
            best, bc = (p, t), c
    if best is None:
        return mdd(rc) - mdd(rb)
    drop = set(range(best[0], best[1]))  # 0 基月份下标 p..t−1
    keep = [i for i in range(len(rc)) if i not in drop]
    return mdd([rc[i] for i in keep]) - mdd([rb[i] for i in keep])


def boot_p(rcs, rb, B=10000, L=12, seed=7):
    rnd = random.Random(seed)
    n = len(rb)
    cnt = {k: 0 for k in rcs}
    for _ in range(B):
        ix, j = [], rnd.randrange(n)
        for s in range(n):
            if s > 0:
                j = rnd.randrange(n) if rnd.random() < 1 / L else (j + 1) % n
            ix.append(j)
        mb = mdd([rb[i] for i in ix])
        for k, rc in rcs.items():
            if mdd([rc[i] for i in ix]) - mb <= 0:
                cnt[k] += 1
    ps = {k: (1 + v) / (B + 1) for k, v in cnt.items()}
    a, b = sorted(ps, key=ps.get)
    return ps, {a: min(1, ps[a] * 2), b: min(1, max(ps[a] * 2, ps[b]))}


def sl(rs, ms, a, b):
    return [r for r, t in zip(rs, ms) if a <= t <= b]


def main():
    M = model()
    M2 = model(lag=2, sim=(6, 7, 8, 9, 10, 11), slag=2)
    M5 = model(fU=0.02, fA=0.004, fH=0.012, kap=0.003)
    ref = json.load(open(os.path.join(HERE, "results.json")))
    mine, diffs = {}, []
    def chk(key, v, r):
        mine[key] = v
        diffs.append((abs(v - r), key))
    for n in ["C1", "C2", "B", "H300", "SPXi", "K_C1", "K_C2", "US", "Acomp", "HK", "HSIi"]:
        rs = M[n]
        chk(f"main.{n}.ann", ann(rs), ref["main"][n]["ann"])
        chk(f"main.{n}.mdd", mdd(rs), ref["main"][n]["mdd"])
        chk(f"main.{n}.sharpe", sharpe(rs, MAIN), ref["main"][n]["sharpe"])
        chk(f"main.{n}.vol", vol(rs), ref["main"][n]["vol"])
    for c in ("C1", "C2"):
        g = ref["gates"][c]
        chk(f"{c}.D1", mdd(M[c]) - mdd(M["B"]), g["D1"]["val"])
        chk(f"{c}.D2", ann(M[c]) - ann(M["B"]), g["D2"]["val"])
        chk(f"{c}.D3", ann(M[c]) - ann(M["K_" + c]), g["D3"]["val"])
        for i, (a, b) in enumerate((("2014-12", "2020-10"), ("2020-11", "2026-10"))):
            rc, rb = sl(M[c], MAIN, a, b), sl(M["B"], MAIN, a, b)
            chk(f"{c}.R1.{i}.d_ann", ann(rc) - ann(rb), g["R1"]["halves"][i]["d_ann"])
            chk(f"{c}.R1.{i}.d_mdd", mdd(rc) - mdd(rb), g["R1"]["halves"][i]["d_mdd"])
        for lab, MM in (("R2", M2), ("R5", M5)):
            chk(f"{c}.{lab}.d_ann", ann(MM[c]) - ann(MM["B"]), g[lab]["d_ann"])
            chk(f"{c}.{lab}.d_mdd", mdd(MM[c]) - mdd(MM["B"]), g[lab]["d_mdd"])
        chk(f"{c}.R4.d_mdd", r4(M[c], M["B"]), g["R4"]["d_mdd"])
        rc, rb = sl(M[c], MAIN, "2015-01", "2026-10"), sl(M["B"], MAIN, "2015-01", "2026-10")
        chk(f"{c}.R6.d_ann", ann(rc) - ann(rb), g["R6"]["d_ann"])
        chk(f"{c}.R6.d_mdd", mdd(rc) - mdd(rb), g["R6"]["d_mdd"])
    w2 = {k: statistics.mean(M["W2"][t][k] for t in MAIN) for k in ("US", "A", "HK")}
    for X_, f in (("ann", ann), ("mdd", mdd), ("vol", vol)):
        v = {n: f(M[n]) for n in ["C1", "C2", "B", "US", "Acomp", "HK", "SPXi", "H300", "HSIi"]}
        WA_B = (v["SPXi"] + v["H300"] + v["HSIi"]) / 3
        WA_C1 = (v["US"] + v["Acomp"] + v["HK"]) / 3
        WA_C2 = w2["US"] * v["US"] + w2["A"] * v["Acomp"] + w2["HK"] * v["HK"]
        d = ref["decomp"][X_]
        chk(f"decomp.{X_}.COMP", WA_C1 - WA_B, d["COMP"])
        chk(f"decomp.{X_}.DIV_B", v["B"] - WA_B, d["DIV_B"])
        chk(f"decomp.{X_}.DIV_C1", v["C1"] - WA_C1, d["DIV_C1"])
        chk(f"decomp.{X_}.DIV_C2", v["C2"] - WA_C2, d["DIV_C2"])
        chk(f"decomp.{X_}.RW_C2", WA_C2 - WA_C1, d["RW_C2"])
    E = model(ms=rng_m("2007-07", "2026-10"), proxy=True)
    for n in ["C1", "B", "HK"]:
        chk(f"ext.{n}.ann", ann(E[n]), ref["ext"][n]["ann"])
        chk(f"ext.{n}.mdd", mdd(E[n]), ref["ext"][n]["mdd"])
    ps, ph = boot_p({"C1": M["C1"], "C2": M["C2"]}, M["B"])
    pdiff = max(abs(ps[c] - ref["gates"][c]["R3"]["p"]) for c in ps)
    worst = max(diffs)
    out = {"n_checked": len(diffs), "max_abs_diff": worst[0], "worst_key": worst[1], "tolerance": 1e-9,
           "R3": {"p_mine": ps, "holm_mine": ph, "p_main": {c: ref["gates"][c]["R3"]["p"] for c in ps}, "max_p_diff": pdiff, "tolerance": 0.02},
           "ok": worst[0] < 1e-9 and pdiff <= 0.02}
    json.dump(out, open(os.path.join(HERE, "replication.json"), "w"), ensure_ascii=False, indent=1)
    print(json.dumps(out, ensure_ascii=False, indent=1))
    if not out["ok"]:
        raise SystemExit("第二实现不一致")


if __name__ == "__main__":
    main()
