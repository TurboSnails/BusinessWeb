"""L-100 第二实现：纯 Python 标准库，不 import run.py。重新读快照、重拼月度序列、重新补缺口，独立重算关键数字，
与 results.json 比对，写 replication.json。用法：python3 -I replicate.py"""
import gzip, hashlib, json, math, os, random

HERE = os.path.dirname(os.path.abspath(__file__))
raw = gzip.open(os.path.join(HERE, "inputs.json.gz")).read()
man = json.load(open(os.path.join(HERE, "inputs-manifest.json")))
assert hashlib.sha256(raw).hexdigest() == man["_file"]["inputs.json.gz_sha256_uncompressed"]
X = json.loads(raw)
K, KAP, DRAG = 1.19, 0.003, 0.003


def months(a, b):
    y, m = int(a[:4]), int(a[5:7]); out = []
    while (y, m) <= (int(b[:4]), int(b[5:7])):
        out.append("%04d-%02d" % (y, m)); m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def prev(mk):
    y, m = int(mk[:4]), int(mk[5:7]); m -= 1
    if m == 0:
        y, m = y - 1, 12
    return "%04d-%02d" % (y, m)


def sampled(key, mid=False):
    """月末（或 15 日前）最后一个值：{YYYY-MM: v}"""
    d = {}
    for dt, v in sorted(X[key]):
        if mid and int(dt[8:10]) > 15:
            continue
        d[dt[:7]] = float(v)
    return d


def daily(key):
    return {dt: float(v) for dt, v in X[key]}


def build(mid=False):
    A, H, S_, AP = (sampled(k, mid) for k in ("em_ahxa", "em_ahxh", "em_hscahsi", "em_hsahp"))
    TR, PR, CN, HK = (sampled(k, mid) for k in ("csi_h00016", "csi_000016", "fred_dexchus", "fred_dexhkus"))
    if not mid:
        a, h, s, p50, ce, hk = (daily(k) for k in ("em_ahxa", "em_ahxh", "em_hscahsi", "csi_000016", "em_hscei", "fred_dexhkus"))
        d0, d1 = "2014-12-18", "2014-12-31"
        A["2014-12"] = a[d0] * p50[d1] / p50[d0]
        H["2014-12"] = h[d0] * ce[d1] / ce[d0]
        S_["2014-12"] = s[d0] * ce[d1] / ce[d0] * hk[d0] / hk[d1]
    out = {}
    for mk in months("2006-02", "2026-11"):
        pm = prev(mk)
        try:
            dA = (TR[mk] / TR[pm]) / (PR[mk] / PR[pm]) - 1
            dH = dA * AP[pm] / 100
            fxh = (CN[mk] / HK[mk]) / (CN[pm] / HK[pm])
            fxs = CN[mk] / CN[pm]
            rA = A[mk] / A[pm] - 1 + K * dA
            rH = (H[mk] / H[pm] + K * dH) * fxh - 1
            rS = (S_[mk] / S_[pm] + K * max(dA, dH)) * fxs - 1 - DRAG / 12
        except KeyError:
            continue
        out[mk] = {"rA": rA, "rH": rH, "rS": rS, "rS2": rS - DRAG / 12, "ap": AP[mk]}
    return out, AP


BM, AP = build()
BMID, _ = build(mid=True)
# 现金：FRED 月度（月初日期），缺月沿用；期 t 用 t−1 月
ir = {dt[:7]: float(v) for dt, v in X["fred_ir3tib01cnm156n"]}
last = None; IRF = {}
for mk in months("1997-06", "2026-12"):
    if mk in ir:
        last = ir[mk]
    IRF[mk] = last
CASH = {mk: IRF[prev(mk)] / 1200 for mk in months("2006-02", "2026-12")}


def cagr(r):
    p = 1.0
    for x in r:
        p *= 1 + x
    return p ** (12 / len(r)) - 1


def mdd(r):
    nav, pk, m = 1.0, 1.0, 0.0
    for x in r:
        nav *= 1 + x; pk = max(pk, nav); m = min(m, nav / pk - 1)
    return m


def sharpe(r, c):
    ex = [a - b for a, b in zip(r, c)]
    mu = sum(ex) / len(ex); mr = sum(r) / len(r)
    sd = math.sqrt(sum((x - mr) ** 2 for x in r) / (len(r) - 1))
    return mu / sd * math.sqrt(12)


def st(r, w):
    return {"cagr": cagr(r), "mdd": mdd(r), "sharpe": sharpe(r, [CASH[m] for m in w])}


def col(D, key, w):
    return [D[m][key] for m in w]


# 扩展窗口分位与 C1 权重
apm = [(mk, AP[mk]) for mk in months("2006-01", "2026-10")]
Q = {}
for i, (mk, v) in enumerate(apm):
    if i + 1 >= 24:
        Q[mk] = sum(1 for _, u in apm[: i + 1] if u <= v) / (i + 1)


def wstate(q):
    return 1.0 if q >= 0.70 else (0.0 if q <= 0.30 else 0.5)


def rot(w, D, lag=1, kap=KAP):
    ws = []
    for mk in w:
        s = mk
        for _ in range(lag):
            s = prev(s)
        ws.append(wstate(Q[s]))
    r = []
    for i, mk in enumerate(w):
        t = abs(ws[i] - ws[i - 1]) if i > 0 else 0.0
        r.append(ws[i] * D[mk]["rH"] + (1 - ws[i]) * D[mk]["rA"] - kap * t)
    return r, ws


def rot_arr(ws, rA, rH, kap=KAP):
    return [ws[i] * rH[i] + (1 - ws[i]) * rA[i] - kap * (abs(ws[i] - ws[i - 1]) if i else 0.0) for i in range(len(ws))]


def pickB(D, w):
    a, h = col(D, "rA", w), col(D, "rH", w)
    return ("A", a) if cagr(a) >= cagr(h) else ("H", h)


W1 = months("2008-01", "2026-10"); W2 = months("2013-08", "2026-10")
halves1 = (months("2008-01", "2017-05"), months("2017-06", "2026-10"))
halves2 = (months("2013-08", "2020-02"), months("2020-03", "2026-10"))
W6 = months("2015-01", "2026-10")


def gate(rC_of, w, halves, late, cost2):
    """rC_of(w) → 候选在窗口 w 的收益列表"""
    out = {}
    bn, rB = pickB(BM, w); rC = rC_of(w)
    sC, sB = st(rC, w), st(rB, w)
    sA, sH = st(col(BM, "rA", w), w), st(col(BM, "rH", w), w)
    rM = [0.5 * a + 0.5 * h for a, h in zip(col(BM, "rA", w), col(BM, "rH", w))]
    out["B"] = bn
    out["C_cagr"], out["C_mdd"], out["C_sharpe"] = sC["cagr"], sC["mdd"], sC["sharpe"]
    out["A_cagr"], out["H_cagr"], out["M_cagr"] = sA["cagr"], sH["cagr"], cagr(rM)
    out["A_sharpe"], out["H_sharpe"] = sA["sharpe"], sH["sharpe"]
    out["O1"] = sC["cagr"] - sB["cagr"]; out["O2"] = sC["mdd"] - sB["mdd"]
    out["O3"] = sC["sharpe"] >= max(sA["sharpe"], sH["sharpe"]); out["O4"] = sC["cagr"] - cagr(rM)
    out["R1"] = []
    for hw in halves:
        bh, rBh = pickB(BM, hw); rc = rC_of(hw)
        out["R1"].append([bh, cagr(rc) - cagr(rBh), mdd(rc) - mdd(rBh)])
    lw, lr, LD = late
    bl, rBl = pickB(LD, lw)
    out["R2"] = [bl, cagr(lr) - cagr(rBl), mdd(lr) - mdd(rBl)]
    d = [math.log1p(c) - math.log1p(b) for c, b in zip(rC, rB)]
    by = {}
    for mk, x in zip(w, d):
        by[mk[:4]] = by.get(mk[:4], 0.0) + x
    best = max(by, key=by.get)
    keep = [i for i, mk in enumerate(w) if mk[:4] != best]
    out["R4"] = [int(best), cagr([rC[i] for i in keep]) - cagr([rB[i] for i in keep])]
    rc5 = cost2(w)
    out["R5"] = [cagr(rc5) - sB["cagr"], mdd(rc5) - sB["mdd"]]
    b6, rB6 = pickB(BM, W6); rc6 = rC_of(W6)
    out["R6"] = [b6, cagr(rc6) - cagr(rB6), mdd(rc6) - mdd(rB6)]
    return out, d


_C1FULL = dict(zip(W1, rot(W1, BM)[0]))
_C1FULL2 = dict(zip(W1, rot(W1, BM, kap=2 * KAP)[0]))
c1_of = lambda w: [_C1FULL[m] for m in w]  # 子窗口取连续运行策略的切片（换仓成本按前一月权重）
c1_late = rot(months("2008-02", "2026-10"), BM, lag=2)[0]
G1, _ = gate(c1_of, W1, halves1, (months("2008-02", "2026-10"), c1_late, BM), lambda w: [_C1FULL2[m] for m in w])
c2_of = lambda w: col(BM, "rS", w)
WMID = months("2013-09", "2026-10")
# R2 C2 的现金用同一 CASH 表（期 t 用 t−1 月利率），月中口径
G2, d2 = gate(c2_of, W2, halves2, (WMID, col(BMID, "rS", WMID), BMID), lambda w: col(BM, "rS2", w))

# R3 C1 循环平移
_, ws = rot(W1, BM)
rA1, rH1 = col(BM, "rA", W1), col(BM, "rH", W1)
c0 = cagr(rot_arr(ws, rA1, rH1)); n = len(ws)
cnt = 0; K_ = 0
for k in range(12, n - 12 + 1):
    wk = ws[-k:] + ws[:-k]
    K_ += 1
    if cagr(rot_arr(wk, rA1, rH1)) >= c0:
        cnt += 1
p1 = (1 + cnt) / (K_ + 1)
# R3 C2 平稳自助法（自己的随机数）
rng = random.Random(7)
dbar = sum(d2) / len(d2); N = len(d2); B = 10000; hit = 0
for _ in range(B):
    i = rng.randrange(N); s = 0.0
    for t in range(N):
        if t > 0:
            i = rng.randrange(N) if rng.random() < 1 / 12 else (i + 1) % N
        s += d2[i]
    if s / N - dbar >= dbar:
        hit += 1
p2 = (1 + hit) / (B + 1)

# ---------- 比对 ----------
R = json.load(open(os.path.join(HERE, "results.json")))
checks = []


def chk(name, mine, theirs, tol=1e-9):
    ok = abs(mine - theirs) <= tol if isinstance(mine, float) else mine == theirs
    checks.append({"name": name, "replicate": mine, "run": theirs, "ok": bool(ok)})


for nm, G in (("C1", G1), ("C2", G2)):
    M = R[nm]
    chk(nm + " B", G["B"], M["B"])
    chk(nm + " C cagr", G["C_cagr"], M["main"]["C"]["cagr"]); chk(nm + " C mdd", G["C_mdd"], M["main"]["C"]["mdd"])
    chk(nm + " C sharpe", G["C_sharpe"], M["main"]["C"]["sharpe"])
    chk(nm + " A cagr", G["A_cagr"], M["main"]["A"]["cagr"]); chk(nm + " H cagr", G["H_cagr"], M["main"]["H"]["cagr"])
    chk(nm + " M cagr", G["M_cagr"], M["main"]["M"]["cagr"])
    chk(nm + " A sharpe", G["A_sharpe"], M["main"]["A"]["sharpe"]); chk(nm + " H sharpe", G["H_sharpe"], M["main"]["H"]["sharpe"])
    chk(nm + " O1", G["O1"], M["O1"]["diff"]); chk(nm + " O2", G["O2"], M["O2"]["diff"])
    chk(nm + " O3", G["O3"], M["O3"]["pass"]); chk(nm + " O4", G["O4"], M["O4"]["diff"])
    for i, h in enumerate(G["R1"]):
        chk(nm + " R1 half%d B" % i, h[0], M["R1"]["halves"][i]["B"])
        chk(nm + " R1 half%d dcagr" % i, h[1], M["R1"]["halves"][i]["d_cagr"])
        chk(nm + " R1 half%d dmdd" % i, h[2], M["R1"]["halves"][i]["d_mdd"])
    chk(nm + " R2 B", G["R2"][0], M["R2"]["B"]); chk(nm + " R2 dcagr", G["R2"][1], M["R2"]["d_cagr"])
    chk(nm + " R2 dmdd", G["R2"][2], M["R2"]["d_mdd"])
    chk(nm + " R4 year", G["R4"][0], M["R4"]["best_year"]); chk(nm + " R4 dcagr", G["R4"][1], M["R4"]["d_cagr"])
    chk(nm + " R5 dcagr", G["R5"][0], M["R5"]["d_cagr"]); chk(nm + " R5 dmdd", G["R5"][1], M["R5"]["d_mdd"])
    chk(nm + " R6 B", G["R6"][0], M["R6"]["B"]); chk(nm + " R6 dcagr", G["R6"][1], M["R6"]["d_cagr"])
    chk(nm + " R6 dmdd", G["R6"][2], M["R6"]["d_mdd"])
chk("C1 R3 p", p1, R["C1"]["R3"]["p"])
chk("C2 R3 dbar", dbar, R["C2"]["R3"]["dbar"])
chk("C2 R3 p (随机，容差 0.02)", p2, R["C2"]["R3"]["p"], tol=0.02)
ok = all(c["ok"] for c in checks)
maxdiff = max((abs(c["replicate"] - c["run"]) for c in checks if isinstance(c["replicate"], float) and "随机" not in c["name"]), default=0)
json.dump({"all_ok": ok, "n_checks": len(checks), "max_abs_diff_deterministic": maxdiff, "checks": checks},
          open(os.path.join(HERE, "replication.json"), "w"), ensure_ascii=False, indent=1)
print("all_ok", ok, "checks", len(checks), "max diff", maxdiff, "C2 boot p", p2, "vs", R["C2"]["R3"]["p"])
for c in checks:
    if not c["ok"]:
        print("MISMATCH", c)
