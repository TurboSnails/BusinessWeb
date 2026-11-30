"""L-107 第 6 节检验力粗估：只用已看过的历史（KF 1927–2026-09、v2.2 实时档位、L-042 除美国发达腿到 2023-10），
不读任何前推记录。输出 power.json。"""
import json, math, sys, csv
from pathlib import Path
import numpy as np
ROOT = Path(__file__).resolve().parents[3]
R = ROOT / "docs/research"
sys.path.insert(0, str(R / "strategy-optimize-2026-11-30"))
import modules as M

ff = json.loads(M.P["ff"].read_text())
MKT = {m: (x + rf) / 100 for m, x, rf in ff["rows"]}
RF = {m: rf / 100 for m, x, rf in ff["rows"]}
TIER = {r["d"]: r["pageFinal"] for r in json.loads(M.P["tiers"].read_text())["realtime"]}
SHARE = M.SHARE
def w_of(t): return SHARE[TIER[M.add_month(t, -1)]]
def make(t):
    e = w_of(t); return {"MKT": e, "CASH": 1 - e}
ALL = M.months("1973-02", M.END)
B = M.run_portfolio(ALL, make, {"MKT": MKT, "CASH": RF}, 0.0005)
W = {t: w_of(t) for t in ALL}

def sharpe(rs, rf):
    ex = np.array(rs) - np.array(rf); return float(ex.mean() / ex.std(ddof=1) * math.sqrt(12))
def st(s, ms, rf=RF):
    rs = [s[t] for t in ms]
    return M.cagr(rs), M.mdd(rs), sharpe(rs, [rf[t] for t in ms])

out = {}
# ---------- v2.2: rolling windows
def roll(ms, k):
    return [ms[i:i + k] for i in range(0, len(ms) - k + 1)]
res = {}
for k in (36, 60):
    n = d1 = cost = timingless = both = 0
    for win in roll(ALL, k):
        cb, mb, sb = st(B, win); ch, mh, sh = st(MKT, win)
        avg = np.mean([W[t] for t in win])
        K = {t: avg * MKT[t] + (1 - avg) * RF[t] for t in win}
        ck, mk, sk = st(K, win)
        n += 1
        a = (mb - mh) * 100 >= 10   # D1 single market
        c = (cb - ch) * 100 <= -2.0
        if a: d1 += 1
        if c and not a: cost += 1
        if cb < ck and mb <= mk: timingless += 1
        if a and (cb - ch) * 100 >= -1.0 and (cb > ck or mb > mk): both += 1
    res[k] = dict(n=n, D1=d1 / n, cost_no_D1=cost / n, worse_than_K=timingless / n, D1D2D3=both / n)
out["v22_roll"] = res
# recent 2010+ only windows
for k in (60,):
    wins = [w for w in roll(ALL, k) if w[0] >= "2010-01"]
    c = sum(1 for w in wins if (st(B, w)[0] - st(MKT, w)[0]) * 100 <= -2.0 and (st(B, w)[1] - st(MKT, w)[1]) * 100 < 10)
    out["v22_roll60_since2010_cost"] = (c, len(wins))

# ---------- v2.2: bear events (MKT monthly NAV dd >= 20%)
nav, pk, pkm = 1.0, 1.0, ALL[0]
navs = {}
for t in ALL:
    nav *= 1 + MKT[t]; navs[t] = nav
events = []
cur = None
pkv, pkm = 1.0, "1973-01"
for t in ALL:
    v = navs[t]
    if v >= pkv:
        if cur and cur["dd"] <= -0.20: events.append(cur)
        cur = None; pkv, pkm = v, t
    else:
        dd = v / pkv - 1
        if cur is None: cur = {"peak": pkm, "trough": t, "dd": dd}
        elif dd < cur["dd"]: cur.update(trough=t, dd=dd)
if cur and cur["dd"] <= -0.20: events.append(cur)
ev = []
for e in events:
    ms = [t for t in ALL if e["peak"] < t <= e["trough"]]
    lb = np.prod([1 + B[t] for t in ms]) - 1
    lm = np.prod([1 + MKT[t] for t in ms]) - 1
    # min official share at month-ends before trough month (signal months peak..trough-1)
    sig = [t for t in ALL if e["peak"] <= t < e["trough"]]
    mins = min(SHARE[TIER[t]] for t in sig) if sig else None
    ev.append(dict(peak=e["peak"], trough=e["trough"], mkt=round(lm * 100, 1), v22=round(lb * 100, 1), diff=round((lb - lm) * 100, 1), minShareBeforeTrough=mins))
out["v22_bears"] = ev

# ---------- sector S1 vs MKT / EW
sec = json.loads(M.P["sec"].read_text())["series"]
SEC = dict(zip(sec["months"], sec["S1"])); EW = dict(zip(sec["months"], sec["EW"]))
SMS = [t for t in sec["months"] if t in MKT]
def sec_roll(ms):
    r = {"n": 0, "both_pos": 0, "both_neg": 0, "mixed": 0}
    for win in roll(ms, 36):
        rf = [RF[t] for t in win]
        s = sharpe([SEC[t] for t in win], rf); e = sharpe([EW[t] for t in win], rf); m = sharpe([MKT[t] for t in win], rf)
        r["n"] += 1
        if s > e and s > m: r["both_pos"] += 1
        elif s <= e and s <= m: r["both_neg"] += 1
        else: r["mixed"] += 1
    return {k: (v / r["n"] if k != "n" else v) for k, v in r.items()}
out["sector_roll36_all"] = sec_roll(SMS)
out["sector_roll36_2000"] = sec_roll([t for t in SMS if t >= "2000-01"])
out["sector_roll36_2011"] = sec_roll([t for t in SMS if t >= "2011-01"])

# ---------- L-026 tilt P2 vs market
TILT, TILT_M = M._tilt(M.P["industry"])
TMS = [t for t in TILT if t in TILT_M and t in RF]
def tilt_roll(ms):
    r = {"n": 0, "confirm": 0, "fail": 0}
    for win in roll(ms, 36):
        rf = [RF[t] for t in win]
        s = [TILT[t] for t in win]; m = [TILT_M[t] for t in win]
        ds = sharpe(s, rf) - sharpe(m, rf)
        kk = np.std(s, ddof=1) / np.std(m, ddof=1)
        mstar = [kk * a + (1 - kk) * b for a, b in zip(m, rf)]
        ok_tail = (M.mdd(s) - M.mdd(mstar)) * 100 >= -1
        r["n"] += 1
        if ds >= 0.03 and ok_tail: r["confirm"] += 1
        elif ds < -0.05: r["fail"] += 1
    return {k: (v / r["n"] if k != "n" else v) for k, v in r.items()}
out["tilt_roll36_all"] = tilt_roll(TMS)
out["tilt_roll36_1973"] = tilt_roll([t for t in TMS if t >= "1973-01"])
out["tilt_roll36_2010"] = tilt_roll([t for t in TMS if t >= "2010-01"])
out["tilt_range"] = (TMS[0], TMS[-1])

# ---------- L-042 style R2 vs EW (dxus legs 1991-2023)
LEG = {}
with open(R / "style-rotation-2026-11-28/inputs/legs_dxus.csv", newline="") as f:
    for rec in csv.DictReader(f):
        LEG[rec["month"]] = {k: (float(v) if v != "" else None) for k, v in rec.items() if k != "month"}
LEGS, PAIRS = M.LEGS, M.PAIRS
LMS = list(LEG)
def sty(kind, hold):
    o, prev = {}, None
    for h in hold:
        j = LMS.index(h); win = [LEG[m] for m in LMS[j - 12:j]]
        w = np.zeros(10)
        if kind == "B0": w[:] = 0.1
        elif kind == "POS":
            for a, b in PAIRS: w[LEGS.index(a)] += 0.2
        else:
            for a, b in PAIRS:
                d = round(float(np.sum(np.array([x[a] for x in win]) - np.array([x[b] for x in win]))), 10)
                ia, ib = LEGS.index(a), LEGS.index(b)
                if d > 0: w[ia] += 0.2
                elif d < 0: w[ib] += 0.2
                else: w[ia] += 0.1; w[ib] += 0.1
        Rv = np.array([LEG[h][c] for c in LEGS])
        t = 1.0 if prev is None else float(np.abs(w - prev).sum())
        g = float(w @ Rv); o[h] = (1 + g) * (1 - 0.001 * t) - 1
        grown = w * (1 + Rv); prev = grown / grown.sum()
    return o
SMS2 = M.months("1991-11", "2023-10")
STY = {k: sty(k, SMS2) for k in ("B0", "R2", "POS")}
SRF = {m: LEG[m]["RF"] for m in SMS2}
r = {"n": 0, "beatEW": 0, "beatEW_and_POS": 0, "loseEW": 0}
for win in roll(SMS2, 36):
    rf = [SRF[t] for t in win]
    s = sharpe([STY["R2"][t] for t in win], rf); e = sharpe([STY["B0"][t] for t in win], rf); p = sharpe([STY["POS"][t] for t in win], rf)
    r["n"] += 1
    if s > e: r["beatEW"] += 1
    if s > e and s > p: r["beatEW_and_POS"] += 1
    if s <= e: r["loseEW"] += 1
out["style_roll36_dxus"] = {k: (v / r["n"] if k != "n" else v) for k, v in r.items()}
out["style_pairs"] = PAIRS

from statistics import NormalDist
N = NormalDist()
def dist(f, ms, K):
    xs = [f(w) for w in roll(ms, K)]
    return float(np.mean(xs)), float(np.std(xs, ddof=1))
extra = {}
# sector: dS vs MKT
fs = lambda w: sharpe([SEC[t] for t in w], [RF[t] for t in w]) - sharpe([MKT[t] for t in w], [RF[t] for t in w])
fe = lambda w: sharpe([SEC[t] for t in w], [RF[t] for t in w]) - sharpe([EW[t] for t in w], [RF[t] for t in w])
ft = lambda w: sharpe([TILT[t] for t in w], [RF[t] for t in w]) - sharpe([TILT_M[t] for t in w], [RF[t] for t in w])
fy = lambda w: sharpe([STY["R2"][t] for t in w], [SRF[t] for t in w]) - sharpe([STY["B0"][t] for t in w], [SRF[t] for t in w])
fp = lambda w: sharpe([STY["R2"][t] for t in w], [SRF[t] for t in w]) - sharpe([STY["POS"][t] for t in w], [SRF[t] for t in w])
full = lambda f, ms: f(ms)
for name, f, ms in (("sector_vsMKT", fs, SMS), ("sector_vsEW", fe, SMS), ("tilt", ft, TMS), ("style_vsEW", fy, SMS2), ("style_vsPOS", fp, SMS2)):
    e = {"full": full(f, ms)}
    for K in (36, 60, 120):
        m, s = dist(f, ms, K); e[K] = {"mean": round(m, 3), "sd": round(s, 3),
            "P(>0|true=full)": round(1 - N.cdf((0 - e["full"]) / s), 2), "P(>0|true=0)": 0.5,
            "P(>0.03|true=full)": round(1 - N.cdf((0.03 - e["full"]) / s), 2), "P(>0.03|true=0)": round(1 - N.cdf(0.03 / s), 2)}
    e["full"] = round(e["full"], 3)
    extra[name] = e
# v2.2 120-month D3 failure frequency
c = n = 0
for w in roll(ALL, 120):
    cb, mb, _ = st(B, w); avg = np.mean([W[t] for t in w]); K = {t: avg * MKT[t] + (1 - avg) * RF[t] for t in w}; ck, mk, _ = st(K, w)
    n += 1
    if cb < ck and (mb - mk) * 100 < 3: c += 1
extra["v22_120_D3fail"] = (c, n, round(c / n, 3))
c = n = 0
for w in roll(ALL, 120):
    if w[0] < "2005-01": continue
    cb, mb, _ = st(B, w); avg = np.mean([W[t] for t in w]); K = {t: avg * MKT[t] + (1 - avg) * RF[t] for t in w}; ck, mk, _ = st(K, w)
    n += 1
    if cb < ck and (mb - mk) * 100 < 3: c += 1
extra["v22_120_D3fail_since2005"] = (c, n)

t3 = {}
for K in (60, 120):
    for since in ("1973-01", "2005-01"):
        c = n = 0
        for w in roll(ALL, K):
            if w[0] < since: continue
            cb, mb, _ = st(B, w); avg = np.mean([W[t] for t in w]); KK = {t: avg * MKT[t] + (1 - avg) * RF[t] for t in w}; ck, mk, _ = st(KK, w)
            n += 1
            if (cb - ck) * 100 < -1.0 and (mb - mk) * 100 < 3: c += 1
        t3[f"{K}_{since}"] = (c, n, round(c / n, 2))
out["extra"] = extra
out["v22_T3"] = t3


# ================= VT3 近似回放（日度，价格收益、现金 0、月初生效、不计成本）
# 近似回放：VT3 叠加 v2.2 对「同平均仓位不缩放」在滚动 36 / 60 个月窗口的 L-020 三条（价格收益、现金 0、月初生效、不计成本；只作检验力粗估）
import bisect

d = json.load(open(ROOT / "data-raw/macro-posture-daily/spx-daily.json"))
rows = d["rows"]; print(rows[0], rows[-1]) if False else None
dates = [r[0] if isinstance(r, list) else r["d"] for r in rows]
closes = [r[1] if isinstance(r, list) else r["c"] for r in rows]
TIER = {r["d"]: r["pageFinal"] for r in json.loads(M.P["tiers"].read_text())["realtime"]}
lr = np.diff(np.log(closes)); sig = [None] * len(closes); sstar = [None] * len(closes); srt = []
for t in range(20, len(closes)):
    w = lr[t - 20:t]; s = float(np.std(w, ddof=1) * math.sqrt(252)); sig[t] = s
    bisect.insort(srt, s); n = len(srt); sstar[t] = srt[(n - 1) // 2] if n % 2 else (srt[n // 2 - 1] + srt[n // 2]) / 2
# month-end index
me = {}
for i, dt in enumerate(dates): me[dt[:7]] = i
months = sorted(m for m in me if "1973-01" <= m <= "2026-08" and m in TIER)
# daily exposure: month m holding uses signal month m-1
KM = {}
expo_v, expo_b, ret = [], [], []
mon_of_day = []
for m in months[1:]:
    p = M.add_month(m, -1); i0 = me[p]; i1 = me[m]
    base = M.SHARE[TIER[p]]; k = min(1, sstar[i0] / sig[i0]) if sig[i0] else 1
    KM[m] = k
    for i in range(i0 + 1, i1 + 1):
        r = closes[i] / closes[i - 1] - 1
        ret.append(r); expo_v.append(base * k); expo_b.append(base); mon_of_day.append(m)
ret = np.array(ret); ev = np.array(expo_v); eb = np.array(expo_b); mod = np.array(mon_of_day)
ms = months[1:]
def stats(x):
    nav = np.cumprod(1 + x); dd = (nav / np.maximum.accumulate(nav) - 1).min()
    vol = x.std(ddof=1) * math.sqrt(252); sh = x.mean() / x.std(ddof=1) * math.sqrt(252)
    return vol, dd, sh
res = {}
for K in (36, 60):
    n = ok = fail = calm = 0
    for j in range(0, len(ms) - K + 1):
        if sum(1 for m in ms[j:j + K] if KM[m] < 0.9) < 6:
            calm += 1; n += 1; continue
        sel = (mod >= ms[j]) & (mod <= ms[j + K - 1])
        r = ret[sel]; a = ev[sel]; b = eb[sel]
        c = a.mean() / b.mean()
        xv = a * r; xb = c * b * r
        vv, dv, sv = stats(xv); vb, db, sb = stats(xb)
        n += 1
        c1 = vv <= 0.9 * vb; c2 = (dv - db) * 100 >= 3; c3 = sv >= sb - 0.05
        if c1 and c2 and c3: ok += 1
        elif vv > 0.95 * vb and (dv - db) * 100 < 1: fail += 1
    res[K] = dict(n=n, calm=calm / n, confirm=ok / n, fail=fail / n, mid=1 - (ok + fail + calm) / n, confirm_given_active=ok / (n - calm), fail_given_active=fail / (n - calm))
# full sample check
c = ev.mean() / eb.mean()
out["vt3_full_approx"] = {"vt3": stats(ev * ret), "scaled_base": stats(c * eb * ret), "vol_ratio": stats(ev * ret)[0] / stats(c * eb * ret)[0]}
out["vt3_roll"] = res

(Path(__file__).resolve().parent / "power.json").write_text(json.dumps(out, ensure_ascii=False, indent=1, default=float) + "\n")
print("ok")
