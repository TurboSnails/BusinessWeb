"""L-098 第二实现：纯 Python 标准库，不 import run.py。
重新读两个快照、重新拼月度序列，独立重算 C1、C2、H、H2 的年化、MDD、夏普、O1–O3、R1、R2、R4、R5、R6 与 R3（d̄ 与自助法 p，自己的随机数）。
与 results.json 比对，写 replication.json。用法：python3 -I replicate.py"""
import json, gzip, hashlib, os, math, random

HERE = os.path.dirname(os.path.abspath(__file__))
L083 = os.path.join(HERE, "..", "hk-timing-2026-11-30")


def load(d):
    raw = gzip.open(os.path.join(d, "inputs.json.gz")).read()
    want = json.load(open(os.path.join(d, "inputs-manifest.json")))["_file"]["inputs.json.gz_sha256_uncompressed"]
    assert hashlib.sha256(raw).hexdigest() == want
    return json.loads(raw)


D, O = load(HERE), load(L083)


def clean_rows(rows):
    m = {}
    for d, v in rows:
        m[d] = float(v)
    return sorted(m.items())


def monthly_last(rows):
    out = {}
    for d, v in clean_rows(rows):
        out[d[:7]] = (d, v)
    return out


def mid_last(rows):
    out = {}
    for d, v in clean_rows(rows):
        if int(d[8:10]) <= 15:
            out[d[:7]] = (d, v)
    return out


def dividends(f0, f2):
    a, b = dict(clean_rows(f0)), dict(clean_rows(f2))
    ds = sorted(set(a) & set(b))
    out, prev = [], None
    for d in ds:
        x = b[d] - a[d]
        if prev is not None and abs(x - prev) > 1e-6:
            out.append((d, x - prev))
        prev = x
    return out


def months(a, z):
    y, m = int(a[:4]), int(a[5:])
    out = []
    while "%04d-%02d" % (y, m) <= z:
        out.append("%04d-%02d" % (y, m))
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def prev_month(k):
    y, m = int(k[:4]), int(k[5:])
    return "%04d-%02d" % (y - 1, 12) if m == 1 else "%04d-%02d" % (y, m - 1)


def idx_returns(rows):
    m = monthly_last(rows)
    return {k: m[k][1] / m[prev_month(k)][1] - 1 for k in m if prev_month(k) in m}


def etf_returns(f0, dv):
    m = monthly_last(f0)
    dsum = {}
    for d, x in dv:
        dsum[d[:7]] = dsum.get(d[:7], 0.0) + x
    return {k: (m[k][1] + dsum.get(k, 0.0)) / m[prev_month(k)][1] - 1 for k in m if prev_month(k) in m}


def hsi_tr(hsi_rows, p28_rows, dv):
    m = monthly_last(hsi_rows); p = monthly_last(p28_rows)
    dsum = {}
    for d, x in dv:
        dsum[d[:7]] = dsum.get(d[:7], 0.0) + x
    out = {}
    for k in m:
        pk = prev_month(k)
        if pk in m and pk in p:
            out[k] = m[k][1] / m[pk][1] - 1 + dsum.get(k, 0.0) / p[pk][1]
    return out


d2800o = dividends(O["em_2800_fqt0"], O["em_2800_fqt2"])
d2800n = dividends(D["em_2800_fqt0"], D["em_2800_fqt2"])
d3110 = dividends(D["em_3110_fqt0"], D["em_3110_fqt2"])
H = hsi_tr(O["yahoo_hsi_daily"], O["em_2800_fqt0"], d2800o)
FEE = 0.006
R20914 = idx_returns(D["csi_h20914"])
C1 = {k: v - FEE / 12 for k, v in R20914.items()}
C2 = etf_returns(D["em_3110_fqt0"], d3110)
H2 = etf_returns(D["em_2800_fqt0"], d2800n)
hib = {m: v for m, v, _, _ in O["hkma_hibor_month_end"] if v is not None}
cash = {k: hib[prev_month(k)] / 1200 for k in hib if prev_month(k) in hib}


def stats(r, win, withcash=True):
    xs = [r[k] for k in win]
    n = len(xs); nav = [1.0]
    for x in xs:
        nav.append(nav[-1] * (1 + x))
    ann = nav[-1] ** (12 / n) - 1
    pk, mdd = 1.0, 0.0
    for v in nav:
        pk = max(pk, v); mdd = min(mdd, v / pk - 1)
    mu = sum(xs) / n
    sd = math.sqrt(sum((x - mu) ** 2 for x in xs) / (n - 1))
    out = {"ann": ann, "mdd": mdd}
    if withcash:
        ex = [r[k] - cash[k] for k in win]
        out["sharpe"] = sum(ex) / n / sd * math.sqrt(12)
    return out


def cmp(c, b, win, withcash=True):
    a, bb = stats(c, win, withcash), stats(b, win, withcash)
    o = {"d_ann": a["ann"] - bb["ann"], "d_mdd": a["mdd"] - bb["mdd"], "C_ann": a["ann"], "B_ann": bb["ann"],
         "C_mdd": a["mdd"], "B_mdd": bb["mdd"]}
    if withcash:
        o["C_sharpe"] = a["sharpe"]; o["B_sharpe"] = bb["sharpe"]; o["d_sharpe"] = a["sharpe"] - bb["sharpe"]
    return o


# 月中取样
def mid_index_returns(rows, fee):
    m = mid_last(rows)
    return {k: m[k][1] / m[prev_month(k)][1] - 1 - fee for k in m if prev_month(k) in m}


def mid_hsi_tr():
    m = mid_last(O["yahoo_hsi_daily"]); p = dict(clean_rows(O["em_2800_fqt0"]))
    pdates = sorted(p)
    out = {}
    for k in m:
        pk = prev_month(k)
        if pk not in m or m[pk][0] < pdates[0]:
            continue
        lo, hi = m[pk][0], m[k][0]
        ds = sum(x for d, x in d2800o if lo < d <= hi)
        base = [d for d in pdates if d <= lo][-1]
        out[k] = m[k][1] / m[pk][1] - 1 + ds / p[base]
    return out


def mid_etf(f0, dv):
    m = mid_last(f0); out = {}
    for k in m:
        pk = prev_month(k)
        if pk not in m:
            continue
        lo, hi = m[pk][0], m[k][0]
        ds = sum(x for d, x in dv if lo < d <= hi)
        out[k] = (m[k][1] + ds) / m[pk][1] - 1
    return out


def boot_p(d, B=10000, L=12, seed=98):
    rnd = random.Random(seed); n = len(d); dbar = sum(d) / n; cnt = 0
    for _ in range(B):
        i = rnd.randrange(n); s = d[i]
        for _t in range(1, n):
            i = rnd.randrange(n) if rnd.random() < 1 / L else (i + 1) % n
            s += d[i]
        if s / n - dbar >= dbar:
            cnt += 1
    return (1 + cnt) / (B + 1), dbar


CANDS = {
    "C1": (C1, H, months("2014-12", "2026-10"), (months("2014-12", "2020-10"), months("2020-11", "2026-10")),
           (mid_index_returns(D["csi_h20914"], FEE / 12), mid_hsi_tr(), months("2014-12", "2026-11")),
           {k: v - 2 * FEE / 12 for k, v in R20914.items()}),
    "C2": (C2, H2, months("2014-05", "2026-10"), (months("2014-05", "2020-07"), months("2020-08", "2026-10")),
           (mid_etf(D["em_3110_fqt0"], d3110), mid_etf(D["em_2800_fqt0"], d2800n), months("2014-05", "2026-11")),
           {k: v - 0.0068 / 12 for k, v in C2.items()}),
}
out = {}
ps = {}
for k, (c, b, win, halves, (mc, mb, mw), c5) in CANDS.items():
    main = cmp(c, b, win)
    hs = [cmp(c, b, h) for h in halves]
    r2 = cmp(mc, mb, mw, withcash=False)
    d = [math.log1p(c[m]) - math.log1p(b[m]) for m in win]
    p, dbar = boot_p(d)
    ps[k] = p
    yrs = {}
    for m, x in zip(win, d):
        yrs[m[:4]] = yrs.get(m[:4], 0.0) + x
    best = max(yrs, key=yrs.get)
    r4 = cmp(c, b, [m for m in win if m[:4] != best])
    r5 = cmp(c5, b, win)
    r6 = cmp(c, b, months("2015-01", "2026-10"))
    out[k] = {"main": main, "halves": hs, "R2": r2, "R3_dbar": dbar, "R3_p": p, "R4_best_year": int(best), "R4": r4, "R5": r5, "R6": r6,
              "since2020": cmp(c, b, months("2020-01", "2026-10")), "since2023": cmp(c, b, months("2023-01", "2026-10"))}
srt = sorted(ps, key=ps.get); holm = {}; prev = 0
for i, k in enumerate(srt):
    holm[k] = min(1.0, max(prev, (len(srt) - i) * ps[k])); prev = holm[k]
for k in out:
    o = out[k]; m = o["main"]
    o["R3_p_holm"] = holm[k]
    o["gates"] = {"O1": m["d_ann"] >= 0.02, "O2": m["d_mdd"] >= -0.03, "O3": m["d_sharpe"] >= 0,
                  "R1": all(h["d_ann"] > 0 and h["d_mdd"] >= -0.06 for h in o["halves"]),
                  "R2": o["R2"]["d_ann"] >= 0.02 and o["R2"]["d_mdd"] >= -0.03, "R3": holm[k] <= 0.10,
                  "R4": o["R4"]["d_ann"] > 0, "R5": o["R5"]["d_ann"] >= 0.02 and o["R5"]["d_mdd"] >= -0.03,
                  "R6": o["R6"]["d_ann"] > 0 and o["R6"]["d_mdd"] >= -0.06}

# ---------- 对照主实现 ----------
R = json.load(open(os.path.join(HERE, "results.json")))
checks, maxdiff, bad = [], 0.0, []


def chk(name, a, b, tol=1e-9):
    global maxdiff
    diff = abs(a - b); maxdiff = max(maxdiff, diff) if tol == 1e-9 else maxdiff
    ok = diff <= tol
    checks.append({"name": name, "replicate": a, "main": b, "diff": diff, "ok": ok})
    if not ok:
        bad.append(name)


for k in out:
    o, r = out[k], R["candidates"][k]
    for nm, a, b in [("main", o["main"], r["main"]), ("R4", o["R4"], r["R4"]["res"]), ("R5", o["R5"], r["R5"]),
                     ("R6", o["R6"], r["R6"]), ("since2020", o["since2020"], r["since2020"]), ("since2023", o["since2023"], r["since2023"])]:
        chk(f"{k}.{nm}.C_ann", a["C_ann"], b["C"]["ann"]); chk(f"{k}.{nm}.B_ann", a["B_ann"], b["B"]["ann"])
        chk(f"{k}.{nm}.C_mdd", a["C_mdd"], b["C"]["mdd"]); chk(f"{k}.{nm}.B_mdd", a["B_mdd"], b["B"]["mdd"])
        chk(f"{k}.{nm}.C_sharpe", a["C_sharpe"], b["C"]["sharpe"]); chk(f"{k}.{nm}.B_sharpe", a["B_sharpe"], b["B"]["sharpe"])
    for i in range(2):
        chk(f"{k}.half{i+1}.d_ann", o["halves"][i]["d_ann"], r["halves"][i]["d_ann"])
        chk(f"{k}.half{i+1}.d_mdd", o["halves"][i]["d_mdd"], r["halves"][i]["d_mdd"])
    chk(f"{k}.R2.d_ann", o["R2"]["d_ann"], r["R2"]["d_ann"]); chk(f"{k}.R2.d_mdd", o["R2"]["d_mdd"], r["R2"]["d_mdd"])
    chk(f"{k}.R3.dbar", o["R3_dbar"], r["R3"]["dbar"])
    chk(f"{k}.R3.p", o["R3_p"], r["R3"]["p"], tol=0.02)
    chk(f"{k}.R4.best_year", o["R4_best_year"], r["R4"]["best_year"])
    for g, v in o["gates"].items():
        chk(f"{k}.gate.{g}", float(v), float(r["gates"][g]))

rep = {"n_checks": len(checks), "n_fail": len(bad), "failed": bad, "max_abs_diff_deterministic": maxdiff,
       "gates": {k: out[k]["gates"] for k in out}, "checks": checks}
json.dump(rep, open(os.path.join(HERE, "replication.json"), "w"), ensure_ascii=False, indent=1)
print("checks", len(checks), "fail", len(bad), bad[:10], "maxdiff", maxdiff)
for k in out:
    print(k, "p", round(out[k]["R3_p"], 4), "main", round(R["candidates"][k]["R3"]["p"], 4))
