"""L-092 第二实现（不 import run.py，纯 Python 标准库）：重新读快照、重新对齐、重新算打分与持仓，
独立重算 C1、C2、H、EW5 的年化 / 回撤 / 夏普、O1–O4、R1、R2、R4、R5、R6 与 R3 的 p 值，并与 results.json 比对。
用法：python3 -I docs/research/etf-rotation-cn-2026-11-30/replicate.py
输出同目录 replication.json；任一项不一致则以非零状态退出。"""
import json, gzip, hashlib, os, math, bisect, datetime as dt, sys

HERE = os.path.dirname(os.path.abspath(__file__))
FEE = [0.005, 0.005, 0.008, 0.006, 0.003]
K = 0.001


def snapshot():
    raw = gzip.open(os.path.join(HERE, "inputs.json.gz")).read()
    man = json.load(open(os.path.join(HERE, "inputs-manifest.json")))
    if hashlib.sha256(raw).hexdigest() != man["_file"]["inputs.json.gz_sha256_uncompressed"]:
        raise SystemExit("snapshot hash mismatch")
    return json.loads(raw)


def as_map(rows):
    m = {}
    for r in rows:
        if r[1] is not None:
            m[r[0]] = float(r[1])
    return m


def ffill_on(cal, m):
    keys = sorted(m)
    out = []
    for d in cal:
        i = bisect.bisect_right(keys, d) - 1
        out.append(m[keys[i]] if i >= 0 else None)
    return out


def main():
    D = snapshot()
    h300 = as_map(D["csi_H00300"])
    cal = [d for d in sorted(h300) if d >= "2004-12-31"]
    n = len(cal)
    A1 = [h300[d] for d in cal]
    A2a = ffill_on(cal, as_map(D["csi_H00905"]))
    A2b = ffill_on(cal, as_map(D["em_399606"]))
    A4 = ffill_on(cal, as_map(D["em_au9999"]))
    A5 = ffill_on(cal, as_map(D["em_000012"]))
    CASH = ffill_on(cal, as_map(D["csi_H11025"]))
    # 纳指：价格 + QQQ 分红率，美国日期；乘汇率；取严格早于北京日期的最后一个美国交易日
    ndx = sorted(as_map(D["yahoo_ndx"]).items())
    qqq = sorted(as_map(D["yahoo_qqq_close"]).items())
    qd = [q[0] for q in qqq]
    divrate = {}
    for day, amt in D["yahoo_qqq_div"]:
        j = bisect.bisect_left(qd, day) - 1
        divrate[day] = divrate.get(day, 0.0) + amt / qqq[j][1]
    fxm = as_map(D["fred_dexchus"]); fxk = sorted(fxm)
    us_d, us_v = [], []
    tr = 1.0
    for i, (day, v) in enumerate(ndx):
        if i > 0:
            tr *= v / ndx[i - 1][1] + divrate.get(day, 0.0)
        j = bisect.bisect_right(fxk, day) - 1
        if j < 0:
            continue
        us_d.append(day); us_v.append(tr * fxm[fxk[j]])
    A3 = []
    for d in cal:
        j = bisect.bisect_left(us_d, d) - 1
        A3.append(us_v[j])

    splice = "2011-06-30"
    # 日收益（扣费）
    def rets(arr):
        return [None] + [(arr[i] / arr[i - 1] - 1) if arr[i] is not None and arr[i - 1] is not None else None for i in range(1, n)]
    r1, r2a, r2b, r3, r4, r5, rc = map(rets, (A1, A2a, A2b, A3, A4, A5, CASH))
    R = [None] * n
    for i in range(1, n):
        a2 = r2a[i] if cal[i] <= splice else r2b[i]
        R[i] = [r1[i] - FEE[0] / 244, a2 - FEE[1] / 244, r3[i] - FEE[2] / 244, r4[i] - FEE[3] / 244, r5[i] - FEE[4] / 244]

    def price(i, j):
        if j == 0: return A1[i]
        if j == 1: return A2a[i] if cal[i] <= splice else A2b[i]
        if j == 2: return A3[i]
        if j == 3: return A4[i]
        return A5[i]

    def price_hist(t, j, i):
        """信号日 t 视角下资产 j 在第 i 日的价格（A2 按信号日选指数）。"""
        if j == 1:
            return A2a[i] if cal[t] <= splice else A2b[i]
        return price(i, j)

    # C1 打分
    L = 25
    xs = list(range(L)); xbar = sum(xs) / L; Sxx = sum((x - xbar) ** 2 for x in xs)
    sig1 = [None] * n
    for t in range(L - 1, n):
        best_j, best_s = None, None
        for j in range(4):
            ys = [math.log(price_hist(t, j, i)) for i in range(t - L + 1, t + 1)]
            ybar = sum(ys) / L
            sxy = sum((xs[k] - xbar) * (ys[k] - ybar) for k in range(L))
            b = sxy / Sxx
            sst = sum((y - ybar) ** 2 for y in ys)
            r2 = (b * b * Sxx) / sst if sst > 0 else 0.0
            sc = (math.exp(250 * b) - 1) * r2
            if best_s is None or sc > best_s:
                best_j, best_s = j, sc
        sig1[t] = best_j if best_s > 0 else 4
    # C2 月末
    mend = [i for i in range(n) if i == n - 1 or cal[i + 1][:7] != cal[i][:7]]
    sig2 = [None] * n
    for q, t in enumerate(mend):
        if q < 12:
            continue
        a, b = mend[q - 12], mend[q - 1]
        mom = [price_hist(t, j, b) / price_hist(t, j, a) - 1 for j in range(5)]
        best_j = max(range(4), key=lambda j: (mom[j], -j))
        sig2[t] = best_j if mom[best_j] > mom[4] else 4

    s0 = cal.index("2006-02-06") if "2006-02-06" in cal else None
    s0 = next(i for i in range(n) if cal[i] >= "2006-02-01")
    s1 = cal.index("2026-11-27")
    N = s1 - s0 + 1
    d0 = dt.date.fromisoformat(cal[s0 - 1]); d1 = dt.date.fromisoformat(cal[s1])
    T = N / ((d1 - d0).days / 365.25)

    def holdings(sig, lag):
        hold = [None] * n
        cur = None
        pend = {}
        for t in range(n):
            if sig[t] is not None and t + lag < n:
                pend[t + lag] = sig[t]
            if t in pend:
                cur = pend[t]
            hold[t] = cur
        return hold

    def run_single(hold, kappa=K, lo=None, hi=None, Rm=None):
        lo = s0 if lo is None else lo; hi = s1 if hi is None else hi
        Rm = R if Rm is None else Rm
        out = []
        for s in range(lo, hi + 1):
            g = Rm[s][hold[s - 1]]
            c = kappa if s == lo else 0.0
            if s < hi and hold[s] != hold[s - 1]:
                c += 2 * kappa
            out.append(g - c)
        return out

    def ann(r):
        p = 1.0
        for x in r: p *= 1 + x
        return p ** (T / len(r)) - 1

    def mdd(r):
        v, pk, m = 1.0, 1.0, 0.0
        for x in r:
            v *= 1 + x; pk = max(pk, v); m = min(m, v / pk - 1)
        return m

    def sharpe(r, lo):
        ex = [r[k] - rc[lo + k] for k in range(len(r))]
        mu = sum(ex) / len(ex)
        sd = math.sqrt(sum((e - mu) ** 2 for e in ex) / (len(ex) - 1))
        return mu / sd * math.sqrt(T)

    rH = [r1[s] for s in range(s0, s1 + 1)]
    # EW5：每月第一个交易日收盘调回等权，权重漂移
    mfirst = set(i for i in range(n) if i == 0 or cal[i - 1][:7] != cal[i][:7])
    last_reb = max(i for i in mfirst if i <= s0 - 1)
    w = [0.2] * 5
    rEW = []
    for s in range(s0, s1 + 1):
        g = sum(w[j] * R[s][j] for j in range(5))
        w = [w[j] * (1 + R[s][j]) / (1 + g) for j in range(5)]
        c = K if s == s0 else 0.0
        if s in mfirst and s < s1:
            c += K * sum(abs(0.2 - x) for x in w)
            w = [0.2] * 5
        rEW.append((1 + g) * (1 - c) - 1)

    out = {"H": {"ann": ann(rH), "mdd": mdd(rH), "sharpe": sharpe(rH, s0)},
           "EW5": {"ann": ann(rEW), "mdd": mdd(rEW), "sharpe": sharpe(rEW, s0)}}
    half = N // 2
    i15 = cal.index("2015-01-05") - s0
    p_raw = {}
    for name, sig in (("C1", sig1), ("C2", sig2)):
        hold = holdings(sig, 1)
        r = run_single(hold)
        o = {"ann": ann(r), "mdd": mdd(r), "sharpe": sharpe(r, s0)}
        o["O1"] = o["ann"] - out["H"]["ann"]; o["O2"] = o["mdd"] - out["H"]["mdd"]
        o["O3"] = o["sharpe"] - out["H"]["sharpe"]; o["O4"] = o["ann"] - out["EW5"]["ann"]
        o["R1"] = [[ann(r[:half]) - ann(rH[:half]), mdd(r[:half]) - mdd(rH[:half])],
                   [ann(r[half:]) - ann(rH[half:]), mdd(r[half:]) - mdd(rH[half:])]]
        r_l2 = run_single(holdings(sig, 2))
        o["R2"] = [ann(r_l2) - out["H"]["ann"], mdd(r_l2) - out["H"]["mdd"]]
        r_k2 = run_single(hold, kappa=2 * K)
        o["R5"] = [ann(r_k2) - out["H"]["ann"], mdd(r_k2) - out["H"]["mdd"]]
        o["R6"] = [ann(r[i15:]) - ann(rH[i15:]), mdd(r[i15:]) - mdd(rH[i15:])]
        # R4
        yrs = {}
        for k in range(N):
            y = cal[s0 + k][:4]
            yrs.setdefault(y, [1.0, 1.0])
            yrs[y][0] *= 1 + r[k]; yrs[y][1] *= 1 + rH[k]
        by = max(yrs, key=lambda y: math.log(yrs[y][0]) - math.log(yrs[y][1]))
        kc = [r[k] for k in range(N) if cal[s0 + k][:4] != by]
        kh = [rH[k] for k in range(N) if cal[s0 + k][:4] != by]
        o["R4"] = [by, ann(kc) - ann(kh)]
        # R3 循环平移：持仓序列 h[j] = hold[s0+j−1]
        h = [hold[s0 + j - 1] for j in range(N)]
        base = ann(r)
        cnt, Kn = 0, 0
        for k in range(63, N - 62):
            if True:  # 逐日净收益取对数求和
                v = 0.0
                for j in range(N):
                    a = h[(j + k) % N]
                    g = R[s0 + j][a]
                    c = K if j == 0 else 0.0
                    if j < N - 1 and h[(j + 1 + k) % N] != a:
                        c += 2 * K
                    v += math.log(1 + g - c)
                a_k = math.exp(v * T / N) - 1
            Kn += 1
            if a_k >= base - 1e-15:
                cnt += 1
        o["R3_p"] = (1 + cnt) / (Kn + 1)
        p_raw[name] = o["R3_p"]
        out[name] = o
    # Holm
    order = sorted(p_raw, key=lambda k: p_raw[k])
    run = 0.0
    for i, k in enumerate(order):
        run = max(run, min(1.0, (len(order) - i) * p_raw[k]))
        out[k]["R3_holm"] = run

    # 与主实现比对
    res = json.load(open(os.path.join(HERE, "results.json")))
    pairs = [("H.ann", out["H"]["ann"], res["controls"]["H"]["ann"]), ("H.mdd", out["H"]["mdd"], res["controls"]["H"]["mdd"]),
             ("H.sharpe", out["H"]["sharpe"], res["controls"]["H"]["sharpe"]),
             ("EW5.ann", out["EW5"]["ann"], res["controls"]["EW5"]["ann"]), ("EW5.mdd", out["EW5"]["mdd"], res["controls"]["EW5"]["mdd"]),
             ("EW5.sharpe", out["EW5"]["sharpe"], res["controls"]["EW5"]["sharpe"])]
    for c in ("C1", "C2"):
        o, g, st = out[c], res[c]["gates"], res[c]["stats"]
        pairs += [(c + ".ann", o["ann"], st["ann"]), (c + ".mdd", o["mdd"], st["mdd"]), (c + ".sharpe", o["sharpe"], st["sharpe"]),
                  (c + ".O1", o["O1"], g["O1"]), (c + ".O2", o["O2"], g["O2"]), (c + ".O3", o["O3"], g["O3"]), (c + ".O4", o["O4"], g["O4"]),
                  (c + ".R1.h1.dAnn", o["R1"][0][0], g["R1"]["half1"]["dAnn"]), (c + ".R1.h1.dMdd", o["R1"][0][1], g["R1"]["half1"]["dMdd"]),
                  (c + ".R1.h2.dAnn", o["R1"][1][0], g["R1"]["half2"]["dAnn"]), (c + ".R1.h2.dMdd", o["R1"][1][1], g["R1"]["half2"]["dMdd"]),
                  (c + ".R2.dAnn", o["R2"][0], g["R2"]["dAnn"]), (c + ".R2.dMdd", o["R2"][1], g["R2"]["dMdd"]),
                  (c + ".R4.dAnn", o["R4"][1], g["R4"]["dAnn"]),
                  (c + ".R5.dAnn", o["R5"][0], g["R5"]["dAnn"]), (c + ".R5.dMdd", o["R5"][1], g["R5"]["dMdd"]),
                  (c + ".R6.dAnn", o["R6"][0], g["R6"]["dAnn"]), (c + ".R6.dMdd", o["R6"][1], g["R6"]["dMdd"])]
    rows, bad = [], 0
    for k, a, b in pairs:
        diff = abs(a - b); ok = diff <= 1e-9 * max(1.0, abs(b))
        bad += not ok
        rows.append({"item": k, "replicate": a, "main": b, "abs_diff": diff, "ok": ok})
    for c in ("C1", "C2"):
        for k, a, b in ((c + ".R3.p", out[c]["R3_p"], res[c]["gates"]["R3"]["p"]), (c + ".R3.holm", out[c]["R3_holm"], res[c]["gates"]["R3"]["p_holm"])):
            ok = a == b; bad += not ok
            rows.append({"item": k, "replicate": a, "main": b, "abs_diff": abs(a - b), "ok": ok})
        ok = out[c]["R4"][0] == res[c]["gates"]["R4"]["year"]; bad += not ok
        rows.append({"item": c + ".R4.year", "replicate": out[c]["R4"][0], "main": res[c]["gates"]["R4"]["year"], "abs_diff": 0, "ok": ok})
    rep = {"n_items": len(rows), "n_bad": bad, "max_abs_diff": max(r["abs_diff"] for r in rows), "rows": rows}
    json.dump(rep, open(os.path.join(HERE, "replication.json"), "w"), ensure_ascii=False, indent=1)
    print("items", len(rows), "bad", bad, "max_abs_diff", rep["max_abs_diff"])
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
