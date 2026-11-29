"""L-082 第二实现：不 import run.py，纯 Python（不用 pandas / numpy）独立重算关键数字，并与 results.json 比较。

覆盖：C1、C2（确认）与 E1、E4（页面会展示的探索）的 C / H / Bavg 年化、最大回撤、夏普，D1–D3 差值，
两半、晚一个月、成本翻倍、去掉最好一段、循环平移安慰剂原始 p。
用法：python3 -I docs/research/money-credit-cn-2026-11-30/replicate.py
"""
import datetime as dt
import hashlib
import json
import math
import pathlib
import statistics

HERE = pathlib.Path(__file__).resolve().parent
raw = (HERE / "inputs.json").read_bytes()
assert hashlib.sha256(raw).hexdigest() == "fe85adf5a53137c461045bcb4f6a9eafeecd4a1d12d4e9df8003ae5c6de946f5"
S = json.loads(raw)["series"]

# 日历与收益
px = [(d, c) for d, c in S["idx_H00300"]["rows"] if d != "2018-06-18"]
dates = [d for d, _ in px]
close = [c for _, c in px]
ret = [None] + [close[i] / close[i - 1] - 1 for i in range(1, len(close))]

# 现金：前一交易日已知的最新 Shibor
shib = sorted((d, r) for d, r in S["shibor_3m"]["rows"] if r is not None)
cash = []
j, last = 0, None
for i, d in enumerate(dates):
    prev = dates[i - 1] if i else None
    while prev is not None and j < len(shib) and shib[j][0] <= prev:
        last = shib[j][1]
        j += 1
    if d < "2006-10-09" or last is None:
        rate = 1.71 if d <= "2006-08-18" else 1.80
    else:
        rate = last
    cash.append(rate / 100 / 252)

# 每月最后一个交易日
month_last = {}
for d in dates:
    month_last[d[:7]] = d
months = sorted(month_last)


def madd(m, k):
    y, mm = int(m[:4]), int(m[5:7])
    t = y * 12 + (mm - 1) + k
    return f"{t // 12:04d}-{t % 12 + 1:02d}"


fix = {"2018-06": 6.6, "2019-02": 2.0, "2022-12": 3.7}
M1, M2 = {}, {}
for m, _, a, _, b in S["money_sina"]["rows"]:
    M1[m] = fix.get(m, a)
    M2[m] = b

gap = {q: c for q, _, _, c in S["bis_gap_cn"]["rows"]}


def c1(m):
    return 0.5 if M2[madd(m, -1)] - M2[madd(m, -7)] < 0 else 1.0


def c2(m):
    # 季末月 + 6 ≤ m 的最新季度
    k = madd(m, -6)
    y, mm = int(k[:4]), int(k[5:7])
    qn = mm // 3  # 季末月已过的季度数
    if qn == 0:
        y, qn = y - 1, 4
    return 0.5 if gap[f"{y}-Q{qn}"] > 10 else 1.0


def e1(m):
    sc = lambda x: M1[x] - M2[x]
    return 0.5 if sc(madd(m, -1)) - sc(madd(m, -7)) < 0 else 1.0


def e4(m):
    return 0.5 if M1[madd(m, -1)] - M1[madd(m, -7)] < 0 else 1.0


def window(s, e):
    first = max(m for m in months if month_last[m] < s)
    decs = [m for m in months if m >= first and month_last[m] < e]
    idx = [i for i, d in enumerate(dates) if s <= d <= e]
    return decs, idx


def simulate(eps, decs, idx, kappa=0.001):
    dec_dates = [month_last[m] for m in decs]
    out, k = [], -1
    for i in idx:
        d = dates[i]
        newk = k
        while newk + 1 < len(dec_dates) and dec_dates[newk + 1] < d:
            newk += 1
        cost = 0.0
        if newk != k:
            prev = eps[newk - 1] if newk > 0 else 1.0
            cost = kappa * abs(eps[newk] - prev)
            k = newk
        e = eps[k]
        out.append(e * ret[i] + (1 - e) * cash[i] - cost)
    return out


def stats(r, idx):
    nav, peak, mdd = 1.0, 1.0, 0.0
    for x in r:
        nav *= 1 + x
        peak = max(peak, nav)
        mdd = min(mdd, nav / peak - 1)
    d0 = dt.date.fromisoformat(dates[idx[0] - 1])
    d1 = dt.date.fromisoformat(dates[idx[-1]])
    cagr = nav ** (365.25 / (d1 - d0).days) - 1
    ex = [x - cash[i] for x, i in zip(r, idx)]
    sh = statistics.mean(ex) / statistics.stdev(ex) * math.sqrt(252)
    return cagr, mdd, sh


def mdd_only(r):
    nav, peak, mdd = 1.0, 1.0, 0.0
    for x in r:
        nav *= 1 + x
        peak = max(peak, nav)
        mdd = min(mdd, nav / peak - 1)
    return mdd


def full(sig, s="2005-02-01", e="2023-10-31"):
    decs, idx = window(s, e)
    eps = [sig(m) for m in decs]
    rc = simulate(eps, decs, idx)
    rh = [ret[i] for i in idx]
    # 日平均仓位
    dec_dates = [month_last[m] for m in decs]
    epd, k = [], -1
    for i in idx:
        while k + 1 < len(dec_dates) and dec_dates[k + 1] < dates[i]:
            k += 1
        epd.append(eps[k])
    w = sum(epd) / len(epd)
    rb = [w * ret[i] + (1 - w) * cash[i] for i in idx]
    C, H, B = stats(rc, idx), stats(rh, idx), stats(rb, idx)
    out = {"C": C, "H": H, "Bavg": B, "D1": (C[1] - H[1]) * 100, "D2": (C[0] - H[0]) * 100, "D3": (C[0] - B[0]) * 100}
    halves = []
    for hs, he in (("2005-02-01", "2014-06-30"), ("2014-07-01", "2023-10-31")):
        sub = [n for n, i in enumerate(idx) if hs <= dates[i] <= he]
        ii = [idx[n] for n in sub]
        a, b = stats([rc[n] for n in sub], ii), stats([rh[n] for n in sub], ii)
        halves.append(((a[1] - b[1]) * 100, (a[0] - b[0]) * 100))
    out["halves"] = halves
    lag = [1.0] + eps[:-1]
    c2_ = stats(simulate(lag, decs, idx), idx)
    out["R2"] = ((c2_[1] - H[1]) * 100, (c2_[0] - H[0]) * 100)
    c5 = stats(simulate(eps, decs, idx, 0.002), idx)
    out["R5"] = ((c5[1] - H[1]) * 100, (c5[0] - H[0]) * 100)
    # 危机段（H 自前高到再创新高前最低点，跌幅 ≥ 20%）
    navh = [1.0]
    for x in rh:
        navh.append(navh[-1] * (1 + x))
    navc = [1.0]
    for x in rc:
        navc.append(navc[-1] * (1 + x))
    eps_list, p, t = [], 0, 0
    for i in range(1, len(navh)):
        if navh[i] >= navh[p]:
            if navh[t] / navh[p] - 1 <= -0.2:
                eps_list.append((p, t))
            p = t = i
        elif navh[i] < navh[t]:
            t = i
    if t != p and navh[t] / navh[p] - 1 <= -0.2:
        eps_list.append((p, t))
    best = max(eps_list, key=lambda z: math.log(navc[z[1]] / navc[z[0]]) - math.log(navh[z[1]] / navh[z[0]]))
    keep = [n for n in range(len(rc)) if not (best[0] <= n < best[1])]
    out["R4"] = (mdd_only([rc[n] for n in keep]) - mdd_only([rh[n] for n in keep])) * 100
    # 安慰剂
    N = len(eps)
    s0 = out["D1"]
    cnt, K = 0, 0
    for k in range(12, N - 12 + 1):
        sh = eps[-k:] + eps[:-k]
        sk = (mdd_only(simulate(sh, decs, idx)) - H[1]) * 100
        K += 1
        cnt += sk >= s0 - 1e-12
    out["p"] = (1 + cnt) / (K + 1)
    return out


res = json.loads((HERE / "results.json").read_text())
pairs = {"C1": (c1, res["confirm"]["C1"]), "C2": (c2, res["confirm"]["C2"]), "E1": (e1, res["explore"]["E1_sc_d6"]), "E4": (e4, res["explore"]["E4_m1_d6"])}
report, worst = {}, 0.0
for name, (f, ref) in pairs.items():
    o = full(f)
    comp = {
        "C.cagr": (o["C"][0], ref["C"]["cagr"]), "C.mdd": (o["C"][1], ref["C"]["mdd"]), "C.sharpe": (o["C"][2], ref["C"]["sharpe"]),
        "H.cagr": (o["H"][0], ref["H"]["cagr"]), "H.mdd": (o["H"][1], ref["H"]["mdd"]), "H.sharpe": (o["H"][2], ref["H"]["sharpe"]),
        "Bavg.cagr": (o["Bavg"][0], ref["Bavg"]["cagr"]), "Bavg.mdd": (o["Bavg"][1], ref["Bavg"]["mdd"]),
        "D1": (o["D1"], ref["D1_diff_pp"]), "D2": (o["D2"], ref["D2_diff_pp"]), "D3": (o["D3"], ref["D3_diff_pp"]),
        "R1.h1.mdd": (o["halves"][0][0], ref["R1_halves"][0]["mdd_diff_pp"]), "R1.h1.cagr": (o["halves"][0][1], ref["R1_halves"][0]["cagr_diff_pp"]),
        "R1.h2.mdd": (o["halves"][1][0], ref["R1_halves"][1]["mdd_diff_pp"]), "R1.h2.cagr": (o["halves"][1][1], ref["R1_halves"][1]["cagr_diff_pp"]),
        "R2.D1": (o["R2"][0], ref["R2_lag"]["D1_diff_pp"]), "R2.D2": (o["R2"][1], ref["R2_lag"]["D2_diff_pp"]),
        "R5.D1": (o["R5"][0], ref["R5_cost"]["D1_diff_pp"]), "R5.D2": (o["R5"][1], ref["R5_cost"]["D2_diff_pp"]),
        "R4": (o["R4"], ref["R4_drop_best"]["mdd_diff_pp"]), "R3.p": (o["p"], ref["R3_placebo"]["p_raw"]),
    }
    diffs = {k: abs(a - b) for k, (a, b) in comp.items()}
    worst = max(worst, max(diffs.values()))
    report[name] = {k: [a, b, abs(a - b)] for k, (a, b) in comp.items()}
    print(name, "max abs diff", max(diffs.values()), "C", [round(x, 6) for x in o["C"]], "p", round(o["p"], 4))
ok = worst <= 1e-9
(HERE / "replicate-results.json").write_text(json.dumps({"ok": ok, "max_abs_diff": worst, "fields": sum(len(v) for v in report.values()), "detail": report}, ensure_ascii=False, indent=1) + "\n")
print("OK" if ok else "MISMATCH", worst)
