"""L-134 第二实现：不 import run.py，独立读文件、独立写选股与引擎，重算关键数字并与 results.json 比对。

用法：.../research-py/.venv/bin/python -I replicate.py
"""

from __future__ import annotations

import csv
import gzip
import io
import json
import math
import zipfile
from datetime import datetime, timezone
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
SECT = ["BusEq", "Chems", "Durbl", "Enrgy", "Hlth", "Manuf", "Money", "NoDur", "Shops", "Telcm", "Utils"]
ETFS = ["XLB", "XLE", "XLF", "XLI", "XLK", "XLP", "XLU", "XLV", "XLY"]


def mlist(a, b):
    y, m = int(a[:4]), int(a[5:])
    out = []
    while f"{y:04d}-{m:02d}" <= b:
        out.append(f"{y:04d}-{m:02d}")
        m += 1
        if m == 13:
            y, m = y + 1, 1
    return out


def read_inputs():
    with open(REPO / "docs/research/sector-rotation-2026-11-26/inputs/processed/kf12_vw.csv") as f:
        rows = list(csv.DictReader(f))
    kf = {r["month"]: [float(r[s]) / 100 for s in SECT] for r in rows if r["month"] <= "2023-10"}
    ff = json.loads((REPO / "docs/research/trend-1871-2026-11-26/inputs/ff-factors.json").read_text())["rows"]
    mkt = {m: (a + b) / 100 for m, a, b in ff if m <= "2023-10"}
    rf = {m: b / 100 for m, a, b in ff if m <= "2023-10"}
    z = zipfile.ZipFile(REPO / "docs/research/daily-recheck-2026-11-28/inputs/raw/12_Industry_Portfolios_daily_CSV.zip")
    txt = z.read(z.namelist()[0]).decode("latin-1").splitlines()
    k0 = next(i for i, l in enumerate(txt) if l.strip().startswith(","))
    hdr = [c.strip() for c in txt[k0].split(",")]
    idx = [hdr.index(s) for s in SECT]
    daily = []
    for l in txt[k0 + 1:]:
        p = [x.strip() for x in l.split(",")]
        if len(p) < 2 or not (p[0].isdigit() and len(p[0]) == 8):
            break
        mon = p[0][:4] + "-" + p[0][4:6]
        if mon > "2023-10":
            continue
        daily.append((mon, [float(p[i]) / 100 for i in idx]))
    with open(REPO / "docs/research/sector-rotation-2026-11-26/inputs/processed/etf_month_end_adjclose.csv") as f:
        prow = list(csv.DictReader(f))
    etf, spy = {}, {}
    for a, b in zip(prow, prow[1:]):
        if b["month"] < "1999-01" or b["month"] > "2026-10":
            continue
        etf[b["month"]] = [float(b[t]) / float(a[t]) - 1 for t in ETFS]
        spy[b["month"]] = float(b["SPY"]) / float(a["SPY"]) - 1
    # ETF 日线：按日期对齐 9 只（只保留 9 只都有价的日期）
    ser = {}
    for t in ETFS:
        d = json.loads((REPO / f"docs/research/sector-rotation-2026-11-26/inputs/raw/{t}_yahoo_chart.json").read_text())["chart"]["result"][0]
        m = {}
        for ts, v in zip(d["timestamp"], d["indicators"]["adjclose"][0]["adjclose"]):
            if v is not None:
                m[datetime.fromtimestamp(ts, timezone.utc).strftime("%Y-%m-%d")] = v
        ser[t] = m
    dates = sorted(set.union(*[set(v) for v in ser.values()]))
    edaily, prev = [], None
    for dt in dates:
        if dt > "2026-10-31":
            break
        cur = [ser[t].get(dt) for t in ETFS]
        if prev is not None:
            rr = [(c / p - 1) if (c is not None and p is not None) else float("nan") for c, p in zip(cur, prev)]
            edaily.append((dt[:7], rr))
        prev = [c if c is not None else (prev[i] if prev else None) for i, c in enumerate(cur)]
    g = json.load(gzip.open(REPO / "docs/research/rotation-generalize-2026-11-30/inputs.json.gz"))
    lastv = {}
    for dt, v in g["fred_dtb3"]:
        if v is not None:
            lastv[dt[:7]] = v
    ks = sorted(lastv)
    cash_e = {ks[i]: lastv[ks[i - 1]] / 1200 for i in range(1, len(ks))}
    return kf, mkt, rf, daily, etf, spy, edaily, cash_e


def topn(score, n=3):
    order = sorted(range(len(score)), key=lambda i: (-score[i], i))  # 列按名称字母序，下标序即名称序
    return set(order[:n])


def signals(R, months_all, mkt, rf, kind):
    """返回 {信号月: 入选下标集合}。"""
    out = {}
    pos = {m: i for i, m in enumerate(months_all)}
    for m in months_all:
        i = pos[m]
        if kind == "S1":
            if i < 11:
                continue
            sc = [math.prod(1 + R[months_all[j]][k] for j in range(i - 11, i)) - 1 for k in range(len(R[m]))]
        else:
            if i < 35:
                continue
            win = months_all[i - 35:i + 1]
            x = np.array([mkt[w] - rf[w] for w in win])
            sc = []
            for k in range(len(R[m])):
                y = np.array([R[w][k] - rf[w] for w in win])
                b = ((x - x.mean()) * (y - y.mean())).sum() / ((x - x.mean()) ** 2).sum()
                a = y.mean() - b * x.mean()
                e = (y - a - b * x)[24:35]
                sc.append(e.sum() / e.std(ddof=1))
        out[m] = topn(sc)
    return out


def sigma(sig1, daily, n=126):
    """月末 σ̂：最近 n 个交易日 S1 当月持仓的日等权收益。"""
    rets, res = [], {}
    months_sorted = sorted(sig1)
    prevm = {months_sorted[i]: months_sorted[i - 1] for i in range(1, len(months_sorted))}
    cur = None
    for mon, r in daily:
        if mon != cur:
            if cur is not None and len(rets) >= n:
                res[cur] = float(np.std(rets[-n:], ddof=1) * math.sqrt(252))
            cur = mon
        pm = prevm.get(mon)
        if pm is None or pm not in sig1:
            continue
        rets.append(sum(r[k] for k in sig1[pm]) / 3)
    if cur is not None and len(rets) >= n:
        res[cur] = float(np.std(rets[-n:], ddof=1) * math.sqrt(252))
    return res


def run(hm, R, cash, sel, w, c, fee):
    """hm 持有月；sel(m) → 入选集合；w(m) → 风险部分比例。"""
    out, drift, first = [], None, True
    nA = len(R[hm[0]])
    for m in hm:
        s = sel(m)
        ww = w(m)
        tgt = [ww / len(s) if k in s else 0.0 for k in range(nA)]
        r = R[m]
        g = sum(tgt[k] * r[k] for k in range(nA)) + (1 - sum(tgt)) * cash[m]
        tc = 0.0 if first else c * sum(abs(tgt[k] - drift[k]) for k in range(nA))
        out.append(g - tc - fee / 12 * sum(tgt))
        drift = [tgt[k] * (1 + r[k]) / (1 + g) for k in range(nA)]
        first = False
    return out


def st(r, hm, cash):
    nav, peak, dd = 1.0, 1.0, 0.0
    for x in r:
        nav *= 1 + x
        peak = max(peak, nav)
        dd = min(dd, nav / peak - 1)
    ex = [x - cash[m] for x, m in zip(r, hm)]
    sd = float(np.std(r, ddof=1))
    return {"cagr": nav ** (12 / len(r)) - 1, "maxDd": dd, "sharpe": float(np.mean(ex)) / sd * math.sqrt(12)}


def prevmon(m, k=1):
    y, mm = int(m[:4]), int(m[5:]) - k
    while mm <= 0:
        y, mm = y - 1, mm + 12
    return f"{y:04d}-{mm:02d}"


def main():
    kf, mkt, rf, daily, etf, spy, edaily, cash_e = read_inputs()
    res = json.loads((HERE / "results.json").read_text())
    got, ref = {}, {}

    def chk(name, val, r):
        got[name], ref[name] = val, r

    # ---- 主窗口
    allm = sorted(kf)
    s1 = signals(kf, allm, mkt, rf, "S1")
    c1 = signals(kf, allm, mkt, rf, "C1")
    sg = sigma(s1, daily)
    hm = mlist("1929-07", "2023-10")
    wf = lambda m, lag=1: min(1.0, 0.15 / sg[prevmon(m, lag)]) if prevmon(m, lag) in sg else 1.0
    S = {
        "S1": run(hm, kf, rf, lambda m: s1[prevmon(m)], lambda m: 1.0, 0.001, 0.001),
        "C1": run(hm, kf, rf, lambda m: c1[prevmon(m)], lambda m: 1.0, 0.001, 0.001),
        "C2": run(hm, kf, rf, lambda m: s1[prevmon(m)], wf, 0.001, 0.001),
        "EW": run(hm, kf, rf, lambda m: set(range(11)), lambda m: 1.0, 0.001, 0.001),
        "H": [mkt[m] - 0.0003 / 12 for m in hm],
    }
    for k in S:
        s = st(S[k], hm, rf)
        for q in s:
            chk(f"main.{k}.{q}", s[q], res["main"][k][q])
    wbar = float(np.mean([wf(m) for m in hm]))
    chk("wbar.main", wbar, res["wbar"]["main"])
    S["K2"] = run(hm, kf, rf, lambda m: s1[prevmon(m)], lambda m: wbar, 0.001, 0.001)
    chk("main.K2.cagr", st(S["K2"], hm, rf)["cagr"], res["main"]["K2"]["cagr"])
    for h, (a, b) in {"h1": ("1929-07", "1976-08"), "h2": ("1976-09", "2023-10")}.items():
        i0, i1 = hm.index(a), hm.index(b) + 1
        for k in ("C1", "C2", "H"):
            s = st(S[k][i0:i1], hm[i0:i1], rf)
            chk(f"{h}.{k}.cagr", s["cagr"], res["halves"][h][k]["cagr"])
            chk(f"{h}.{k}.maxDd", s["maxDd"], res["halves"][h][k]["maxDd"])
    hl = hm[1:]
    lagC1 = run(hl, kf, rf, lambda m: c1[prevmon(m, 2)], lambda m: 1.0, 0.001, 0.001)
    lagC2 = run(hl, kf, rf, lambda m: s1[prevmon(m, 2)], lambda m: wf(m, 2), 0.001, 0.001)
    for k, v in (("C1", lagC1), ("C2", lagC2)):
        s = st(v, hl, rf)
        chk(f"lag.{k}.cagr", s["cagr"], res["lag"][k]["cagr"])
        chk(f"lag.{k}.maxDd", s["maxDd"], res["lag"][k]["maxDd"])
    x2C1 = run(hm, kf, rf, lambda m: c1[prevmon(m)], lambda m: 1.0, 0.002, 0.001)
    x2C2 = run(hm, kf, rf, lambda m: s1[prevmon(m)], wf, 0.002, 0.001)
    chk("x2.C1.cagr", st(x2C1, hm, rf)["cagr"], res["cost2x"]["C1"]["cagr"])
    chk("x2.C2.cagr", st(x2C2, hm, rf)["cagr"], res["cost2x"]["C2"]["cagr"])

    # ---- 安慰剂（全部 k）
    N = len(hm)
    selC1 = [c1[prevmon(m)] for m in hm]
    selS1 = [s1[prevmon(m)] for m in hm]
    wv = [wf(m) for m in hm]
    obs1 = st(S["C1"], hm, rf)["cagr"]
    obs2 = st(S["C2"], hm, rf)["maxDd"]
    cnt1 = cnt2 = 0
    ks = range(24, N - 24 + 1)
    for k in ks:
        rs = [selC1[(i - k) % N] for i in range(N)]
        cnt1 += st(run_idx(hm, kf, rf, rs, [1.0] * N, 0.001, 0.001), hm, rf)["cagr"] >= obs1 - 1e-12
        wk = [wv[(i - k) % N] for i in range(N)]
        cnt2 += st(run_idx(hm, kf, rf, selS1, wk, 0.001, 0.001), hm, rf)["maxDd"] >= obs2 - 1e-12
    K = len(ks)
    chk("placebo.C1.p", (cnt1 + 1) / (K + 1), res["placebo"]["C1"]["p"])
    chk("placebo.C2.p", (cnt2 + 1) / (K + 1), res["placebo"]["C2"]["p"])

    # ---- ETF
    em = sorted(etf)
    e1 = signals(etf, em, spy, cash_e, "S1")
    ec1 = signals(etf, em, spy, cash_e, "C1")
    esg = sigma(e1, edaily)
    he = mlist("2002-01", "2026-10")
    ewf = lambda m: min(1.0, 0.15 / esg[prevmon(m)]) if prevmon(m) in esg else 1.0
    E = {
        "C1": run(he, etf, cash_e, lambda m: ec1[prevmon(m)], lambda m: 1.0, 0.0005, 0.0),
        "C2": run(he, etf, cash_e, lambda m: e1[prevmon(m)], ewf, 0.0005, 0.0),
        "S1": run(he, etf, cash_e, lambda m: e1[prevmon(m)], lambda m: 1.0, 0.0005, 0.0),
        "H": [spy[m] for m in he],
    }
    for k in E:
        s = st(E[k], he, cash_e)
        chk(f"etf.full.{k}.cagr", s["cagr"], res["etf"]["full"][k]["cagr"])
        chk(f"etf.full.{k}.maxDd", s["maxDd"], res["etf"]["full"][k]["maxDd"])
        i0 = he.index("2015-01")
        s = st(E[k][i0:], he[i0:], cash_e)
        chk(f"etf.2015.{k}.cagr", s["cagr"], res["etf"]["2015"][k]["cagr"])
        chk(f"etf.2015.{k}.maxDd", s["maxDd"], res["etf"]["2015"][k]["maxDd"])
        chk(f"etf.2015.{k}.sharpe", s["sharpe"], res["etf"]["2015"][k]["sharpe"])

    diffs = {k: abs(got[k] - ref[k]) for k in got}
    worst = max(diffs.values())
    ok = all(d <= 1e-9 for d in diffs.values())
    out = {"n": len(got), "maxAbsDiff": worst, "allWithin1e-9": ok,
           "mismatches": {k: [got[k], ref[k]] for k, d in diffs.items() if d > 1e-9}}
    (HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(json.dumps(out, ensure_ascii=False, indent=1))


def run_idx(hm, R, cash, sels, ws, c, fee):
    out, drift = [], None
    nA = len(R[hm[0]])
    for i, m in enumerate(hm):
        s, ww = sels[i], ws[i]
        tgt = [ww / len(s) if k in s else 0.0 for k in range(nA)]
        r = R[m]
        g = sum(tgt[k] * r[k] for k in range(nA)) + (1 - sum(tgt)) * cash[m]
        tc = 0.0 if drift is None else c * sum(abs(tgt[k] - drift[k]) for k in range(nA))
        out.append(g - tc - fee / 12 * sum(tgt))
        drift = [tgt[k] * (1 + r[k]) / (1 + g) for k in range(nA)]
    return out


if __name__ == "__main__":
    main()
