"""L-093 第二实现：不 import run.py / common_data.py，按 SPEC 从快照独立重算判定数字。

记账方式与主实现不同：主实现先建「单只财富指数」矩阵再按列取比值；这里逐期、逐只、逐日循环，
自己判定最后交易日、资格、票息日与 404 终值。输出 replication.json（与 results.json 逐项比较）。
用法（worktree 根目录）：.../research-py/.venv/bin/python -I docs/research/cbond-double-low-2026-11-30/replicate.py
"""
import bisect
import datetime as dt
import gzip
import json
import math
import pathlib
import random
import re

HERE = pathlib.Path(__file__).resolve().parent
snap = json.load(gzip.open(HERE / "inputs.json.gz", "rt", encoding="utf-8"))
_dates = snap["dates"]


def _undelta(xs, sc):
    res, acc = [], None
    for x in xs:
        if x is None:
            res.append(None)
        else:
            acc = x if acc is None else acc + x
            res.append(acc / sc)
    return res


snap["cb_daily"] = {}
for _c, _v in snap["cb_daily_cols"].items():
    _k, _ds = 0, []
    for q, x in enumerate(_v["d"]):
        _k = x if q == 0 else _k + x
        _ds.append(_dates[_k])
    _cl, _cp, _pr = _undelta(_v["c"], 1000), _undelta(_v["p"], 100), _undelta(_v["r"], 100)
    # 行：[日期, 收盘, 转股价, 转股价值 = 收盘 / (1 + 溢价率), 溢价率 %]
    snap["cb_daily"][_c] = [[_ds[q], _cl[q], _cp[q], (None if _cl[q] is None or _pr[q] is None else _cl[q] / (1 + _pr[q] / 100)), _pr[q]]
                            for q in range(len(_ds))]

# ---------- 日历、指数、现金 ----------
cs = {d: float(c) for d, c in snap["cs_000832"]}
em = {d: float(c) for d, c in snap["em_000832"]}
_bond_days = set(snap["dates"])
days = sorted(d for d in set(cs) | set(em) if "2017-06-01" <= d <= "2026-11-27" and d in _bond_days)
ix = {d: k for k, d in enumerate(days)}
ND = len(days)


def ffill_series(src):
    out, last = [], None
    for d in days:
        if d in src:
            last = src[d]
        out.append(last)
    return out


h832 = ffill_series({**em, **cs})   # 中证官网为主，缺日用东财补
h300 = ffill_series({d: float(c) for d, c in snap["cs_H00300"]})
sh_src = sorted((d, float(v)) for d, v in snap["shibor_3m"])
sh_d = [x[0] for x in sh_src]


def shibor_on(d):
    k = bisect.bisect_right(sh_d, d) - 1
    return sh_src[max(k, 0)][1]


rate = [shibor_on(d) / 100 for d in days]                     # 当日年化
cash_r = [rate[max(k - 1, 0)] / 252 for k in range(ND)]       # 当日现金日收益（用前一交易日利率）

# ---------- 转债 ----------
lst = {r["SECURITY_CODE"]: r for r in snap["cb_list"]}
succ = {"128100": "404002", "123015": "404001", "128085": "404003", "110072": "404004", "123099": "404005"}
first404 = {}
for c, rows in snap["cb_daily"].items():
    if c.startswith("404"):
        ld = (lst[c].get("LISTING_DATE") or "")[:10]
        v = sorted(x for x in rows if x[1] is not None and x[0] >= ld)
        if v:
            first404[c] = float(v[0][1])

bonds = {}
for c, rows in snap["cb_daily"].items():
    r = lst.get(c)
    if c.startswith("404") or not r or not r.get("LISTING_DATE"):
        continue
    ld = r["LISTING_DATE"][:10]
    rr = sorted((x for x in rows if x[0] >= ld and x[1] is not None), key=lambda x: x[0])
    if not rr:
        continue
    lb = rr[0][0]
    for a, b in zip(rr, rr[1:]):
        if b[1] != a[1]:
            lb = b[0]
    px, pm, cvp = {}, {}, {}
    for x in rr:
        if x[0] <= lb:
            px[x[0]] = float(x[1])
            if x[4] is not None:
                pm[x[0]] = float(x[4])
            if x[2] is not None and x[3] is not None:
                cvp[x[0]] = float(x[2]) * float(x[3]) / 100
    # 日历位置
    k_first = bisect.bisect_left(days, ld)
    k_last = bisect.bisect_right(days, lb) - 1
    if k_last < 0:
        continue
    close = [None] * ND
    last_v = None
    for k in range(k_first, k_last + 1):
        d = days[k]
        if d in px:
            last_v = px[d]
        close[k] = last_v
    alive = k_last >= ND - 1 - 5
    # 票息
    cpn = {}
    txt = r.get("INTEREST_RATE_EXPLAIN") or ""
    rates = [float(v) for v in re.findall(r"(\d+(?:\.\d+)?)\s*%", txt)]
    yrs = 0
    if r.get("VALUE_DATE") and r.get("EXPIRE_DATE"):
        yrs = round((dt.date.fromisoformat(r["EXPIRE_DATE"][:10]) - dt.date.fromisoformat(r["VALUE_DATE"][:10])).days / 365.25)
    if r.get("VALUE_DATE") and yrs > 0 and len(rates) >= yrs:
        vd = dt.date.fromisoformat(r["VALUE_DATE"][:10])
        for y in range(1, yrs):
            try:
                pay = vd.replace(year=vd.year + y)
            except ValueError:
                pay = vd.replace(year=vd.year + y, day=28)
            kp = bisect.bisect_left(days, pay.isoformat())
            if k_first < kp <= k_last and kp < ND:
                cpn[kp] = cpn.get(kp, 0.0) + rates[y - 1]
    term = 1.0
    if c in succ and succ[c] in first404 and not alive and close[k_last]:
        term = first404[succ[c]] / close[k_last]
    bonds[c] = {"close": close, "prem": {ix[d]: v for d, v in pm.items() if d in ix}, "stock": {ix[d]: v for d, v in cvp.items() if d in ix},
                "kf": k_first, "kl": k_last, "alive": alive, "cpn": cpn, "term": term,
                "scale": float(r.get("ACTUAL_ISSUE_SCALE") or 0)}
CODES = sorted(bonds)


def eligible(k):
    out = []
    for c in CODES:
        b = bonds[c]
        if b["kf"] > k or b["close"][k] is None or k not in b["prem"]:
            continue
        if not b["alive"] and b["kl"] - k < 10:
            continue
        if k >= 5:
            w = b["close"][k - 5:k + 1]
            if all(v is not None for v in w) and len(set(w)) == 1:
                continue
        out.append(c)
    return out


def dl(c, k, a=1.0):
    return bonds[c]["close"][k] + a * bonds[c]["prem"][k]


def top(cands, k, n=20):
    return [c for _, c in sorted((dl(c, k), c) for c in cands)[:n]]


def c2_pool(k, cands):
    out = []
    for c in cands:
        b = bonds[c]
        sp = b["stock"].get(k)
        if b["close"][k] < 90 or (sp is not None and sp < 2):
            continue
        out.append(c)
    return out


# ---------- 调仓点 ----------
START, END, HALF = "2018-01-02", "2026-11-27", "2022-06-30"
month_last = {}
for k, d in enumerate(days):
    month_last[d[:7]] = k
PTS = []
for m in sorted(month_last):
    t = month_last[m]
    if t + 1 < ND and START <= days[t + 1] <= END:
        PTS.append((t, t + 1))
KEND = ix[END]


def daily_growth(c, k):
    """转债 c 在第 k 日（相对 k−1）的增长倍数，含票息、终值与退市后现金。"""
    b = bonds[c]
    if k <= b["kl"]:
        return (b["close"][k] + b["cpn"].get(k, 0.0)) / b["close"][k - 1]
    if k == b["kl"] + 1:
        return b["term"] * (1 + cash_r[k])
    return 1 + cash_r[k]


def run(sels, kappa=0.0015):
    nav = [None] * ND
    v = 1.0
    prev = None
    for p, (t, e) in enumerate(PTS):
        nxt = PTS[p + 1][1] if p + 1 < len(PTS) else KEND
        sel = sels[p]
        n = len(sel)
        neww = {c: 1.0 / n for c in sel}
        if prev is None:
            tr = 1.0
        else:
            tr = sum(abs(neww.get(c, 0) - prev.get(c, 0)) for c in set(neww) | set(prev))
        v *= 1 - kappa * tr
        hold = {c: v / n for c in sel}
        nav[e] = v
        for k in range(e + 1, nxt + 1):
            for c in hold:
                hold[c] *= daily_growth(c, k)
            nav[k] = sum(hold.values())
        v = nav[nxt]
        tot = sum(hold.values())
        prev = {c: x / tot for c, x in hold.items() if bonds[c]["alive"] or bonds[c]["kl"] >= nxt}
    k0 = PTS[0][1]
    return [(days[k], nav[k] / nav[k0]) for k in range(k0, KEND + 1)]


def bench(series):
    k0 = ix[START]
    return [(days[k], series[k] / series[k0]) for k in range(k0, KEND + 1)]


def metrics(navl, a=None, b=None):
    s = [(d, x) for d, x in navl if (a is None or d >= a) and (b is None or d <= b)]
    base = s[0][1]
    s = [(d, x / base) for d, x in s]
    d0, d1 = dt.date.fromisoformat(s[0][0]), dt.date.fromisoformat(s[-1][0])
    cagr = s[-1][1] ** (365.25 / (d1 - d0).days) - 1
    peak, mdd = 0, 0
    for _, x in s:
        peak = max(peak, x)
        mdd = min(mdd, x / peak - 1)
    # 月末
    me = {}
    for d, x in s:
        me[d[:7]] = (d, x)
    pts = [s[0]] + [me[m] for m in sorted(me)]
    out = []
    for (da, xa), (db, xb) in zip(pts, pts[1:]):
        if db == da:
            continue
        rm = xb / xa - 1
        # 收益月 db 的上月末 Shibor / 12
        yy, mm = int(db[:4]), int(db[5:7])
        prev_m = f"{yy - 1}-12" if mm == 1 else f"{yy}-{mm - 1:02d}"
        rf = shibor_on(month_last_day(prev_m)) / 100 / 12
        out.append((rm, rf))
    mean_ex = sum(r - f for r, f in out) / len(out)
    mu = sum(r for r, _ in out) / len(out)
    sd = math.sqrt(sum((r - mu) ** 2 for r, _ in out) / (len(out) - 1))
    return {"cagr": 100 * cagr, "mdd": 100 * mdd, "sharpe": mean_ex / sd * math.sqrt(12)}


def month_last_day(m):
    return days[month_last[m]] if m in month_last else m + "-28"


def year_ret(navl, y):
    prev = [x for d, x in navl if d <= f"{y - 1}-12-31"]
    base = prev[-1] if prev else navl[0][1]
    cur = [x for d, x in navl if d <= f"{y}-12-31"]
    return cur[-1] / base - 1


def drop_year(navl, y):
    g, n0 = 1.0, 0
    for (da, xa), (db, xb) in zip(navl, navl[1:]):
        if db[:4] != str(y):
            g *= xb / xa
    d0, d1 = dt.date.fromisoformat(navl[0][0]), dt.date.fromisoformat(navl[-1][0])
    ys = [d for d, _ in navl if d[:4] == str(y)]
    lo = max(dt.date(y - 1, 12, 31), d0)
    hi = min(dt.date.fromisoformat(ys[-1]), d1)
    span = ((d1 - d0).days - (hi - lo).days) / 365.25
    return 100 * (g ** (1 / span) - 1)


def main():
    elig = {t: eligible(t) for t, _ in PTS}
    sels = {"C1": [top(elig[t], t) for t, _ in PTS], "C2": [top(c2_pool(t, elig[t]), t) for t, _ in PTS]}
    navs = {k: run(v) for k, v in sels.items()}
    H = bench(h832)
    out = {"H": metrics(H), "H300": metrics(bench(h300))}
    for k in ("C1", "C2"):
        m = metrics(navs[k])
        g = {"O1": m["cagr"] - out["H"]["cagr"], "O2": m["mdd"] - out["H"]["mdd"], "O3": m["sharpe"] - out["H"]["sharpe"]}
        a1, b1 = metrics(navs[k], START, HALF), metrics(H, START, HALF)
        a2, b2 = metrics(navs[k], HALF, END), metrics(H, HALF, END)
        g["R1_half1"] = [a1["cagr"] - b1["cagr"], a1["mdd"] - b1["mdd"]]
        g["R1_half2"] = [a2["cagr"] - b2["cagr"], a2["mdd"] - b2["mdd"]]
        lag = [sels[k][0]]
        for p in range(1, len(PTS)):
            e = PTS[p][1]
            lag.append([c for c in sels[k][p - 1] if bonds[c]["alive"] or bonds[c]["kl"] - e >= 10])
        L = metrics(run(lag))
        g["R2"] = [L["cagr"] - out["H"]["cagr"], L["mdd"] - out["H"]["mdd"]]
        yrs = {y: year_ret(navs[k], y) - year_ret(H, y) for y in range(2018, 2027)}
        best = max(yrs, key=yrs.get)
        g["R4"] = [best, drop_year(navs[k], best) - drop_year(H, best)]
        C = metrics(run(sels[k], kappa=0.003))
        g["R5"] = [C["cagr"] - out["H"]["cagr"], C["mdd"] - out["H"]["mdd"]]
        for lab, a in (("from2020", "2020-01-02"), ("from2023", "2023-01-03")):
            x, y = metrics(navs[k], a, END), metrics(H, a, END)
            g[lab] = [x["cagr"] - y["cagr"], x["mdd"] - y["mdd"]]
        # 安慰剂（独立随机序列，200 次，只核对同侧判定）
        rnd = random.Random(20261130)
        pools = {t: (elig[t] if k == "C1" else c2_pool(t, elig[t])) for t, _ in PTS}
        hits = 0
        for _ in range(200):
            sl = [rnd.sample(pools[t], min(20, len(pools[t]))) for t, _ in PTS]
            hits += metrics(run(sl))["cagr"] >= m["cagr"]
        g["R3_p200"] = (1 + hits) / 201
        out[k] = {**m, "gates": g}
        print(k, {kk: (round(v, 3) if isinstance(v, float) else v) for kk, v in m.items()}, flush=True)
    (HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(json.dumps(out, ensure_ascii=False)[:3000])


if __name__ == "__main__":
    main()
