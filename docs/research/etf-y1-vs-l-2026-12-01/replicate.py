# L-122 第二实现（独立 Python，只用标准库）：自己构造比例复权、指标、两条规则、统计、组合与 Q2 选法，
# 不读 run.mjs 的中间结果；算完后才读 results.json 逐字段比对，写 replication.json。
# 用法：python3 -I docs/research/etf-y1-vs-l-2026-12-01/replicate.py
import gzip, json, math, hashlib, re, datetime as dt
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
END = "2026-11-27"
FILES = {
    "raw": (ROOT / "docs/research/etf-adjust-audit-2026-11-30/inputs-raw.json.gz", "4861241a8798840efdd5914c4ad7a3e2cf07c6ed1428e1dd550b056c3e8fa3da"),
    "train": (ROOT / "docs/research/train-long-backtests/inputs.json.gz", "e5262a575f7886345545bd841af47e5eccc4e252efeac684ca6e956c32da9fbb"),
    "l108": (ROOT / "docs/research/execution-audit-cn-2026-11-30/inputs.json.gz", "5c552982f05df7bd0619bdb135d2dc562c316c4948c59b0665d66595921d2114"),
}
for k, (p, h) in FILES.items():
    assert hashlib.sha256(p.read_bytes()).hexdigest() == h, k
RAW = json.loads(gzip.decompress(FILES["raw"][0].read_bytes()))
TRAIN = json.loads(gzip.decompress(FILES["train"][0].read_bytes()))
L108 = json.loads(gzip.decompress(FILES["l108"][0].read_bytes()))
UNI = [x["code"] for x in json.loads((ROOT / "scripts/research/etf-strategy-oos/universe.json").read_text())["items"]]
LISTS = {k: json.loads((ROOT / f"train/src/data/{f}").read_text())["items"] for k, f in [("cyb", "etfMacdGood.json"), ("hs", "etfHs300Timing.json"), ("watch", "etfWatchPool.json")]}
BENCH = {"510300", "510880", "159915"}
US = {"159509", "159518", "159529", "159655", "159941", "513290"}
WARM = 120


# ---------------------------------------------------------------- 比例复权
class Bars:
    def __init__(self, rows):
        self.d = [r[0] for r in rows]
        self.o = [r[1] for r in rows]
        self.c = [r[2] for r in rows]
        self.h = [r[3] for r in rows]
        self.l = [r[4] for r in rows]
        self.n = len(rows)
        self.at = {d: i for i, d in enumerate(self.d)}

    def cut(self, k):
        return Bars([(self.d[i], self.o[i], self.c[i], self.h[i], self.l[i]) for i in range(k)])


def make_p(code):
    rows = [r for r in RAW["kline"][f"{code}_fqt0"] if r[0] <= END]  # date, open, close, high, low
    d = [r[0] for r in rows]
    o, c, h, l = ([float(r[k]) for r in rows] for k in (1, 2, 3, 4))
    n = len(rows)
    first_on_after = lambda x: next((i for i, y in enumerate(d) if y >= x), -1)
    Dv, Mk = [0.0] * n, [1.0] * n
    f = RAW["fhsp"][code]
    for x in f["dividends"]:
        i = first_on_after(x["ex"])
        if i > 0:
            Dv[i] += x["per10"] / 10
    for s in f["splits"]:
        m = re.match(r"^([\d.]+):([\d.]+)$", s["ratio"])
        if not m:
            continue
        k = float(m.group(2)) / float(m.group(1))
        i = first_on_after(s["date"])
        if i <= 0:
            continue
        j, best = i, math.inf
        for x in range(i, min(n, i + 5)):
            e = abs(math.log(o[x] * k / c[x - 1]))
            if e < best:
                best, j = e, x
        Mk[j] *= k
    g, go, gh, gl = [1.0] * n, [0.0] * n, [0.0] * n, [0.0] * n
    go[0], gh[0], gl[0] = o[0] / c[0], h[0] / c[0], l[0] / c[0]
    for t in range(1, n):
        base = g[t - 1] / c[t - 1]
        g[t] = base * (c[t] * Mk[t] + Dv[t])
        go[t] = base * (o[t] * Mk[t] + Dv[t])
        gh[t] = base * (h[t] * Mk[t] + Dv[t])
        gl[t] = base * (l[t] * Mk[t] + Dv[t])
    s = c[-1] / g[-1]
    return Bars([(d[t], go[t] * s, g[t] * s, gh[t] * s, gl[t] * s) for t in range(n)])


P = {c: make_p(c) for c in sorted(RAW["fhsp"])}
I300 = Bars([(r[0], r[1], r[4], r[2], r[3]) for r in next(e for e in TRAIN["entries"] if e["code"] == "000300")["bars"] if r[0] <= END])


# ---------------------------------------------------------------- 择时与指标
def ratio_bull(a, b):
    am = dict(zip(a.d, a.c))
    out, q = {}, []
    for d, bc in zip(b.d, b.c):
        av = am.get(d)
        if not av:
            continue
        q.append(av / bc)
        if len(q) > 20:
            q.pop(0)
        if len(q) == 20:
            out[d] = q[-1] > sum(q) / 20
    return out


TM = {"hs": ratio_bull(P["510300"], P["510880"]), "cyb": ratio_bull(P["159915"], P["510880"]), "h1": ratio_bull(I300, P["510880"])}
TSORT = {k: sorted(v) for k, v in TM.items()}


def lookup(key):
    import bisect
    ds, m = TSORT[key], TM[key]

    def f(date):
        k = bisect.bisect_right(ds, date) - 1
        return None if k < 0 else m[ds[k]]
    return f


LK = {k: lookup(k) for k in TM}


def indicators(b):
    n = b.n
    gold, dead = [False] * n, [False] * n
    ef = es = b.c[0]
    dea = 0.0
    prev = None
    for i in range(n):
        if i:
            ef += 2 / 13 * (b.c[i] - ef)
            es += 2 / 27 * (b.c[i] - es)
        dif = ef - es
        dea += 0.2 * (dif - dea)
        if prev is not None:
            gold[i] = prev[0] <= prev[1] and dif > dea
            dead[i] = prev[0] >= prev[1] and dif < dea
        prev = (dif, dea)
    above, below, kd = [False] * n, [False] * n, [0.0] * n
    sm, k, d = 0.0, 50.0, 50.0
    for i in range(n):
        sm += b.c[i]
        if i >= 10:
            sm -= b.c[i - 10]
        if i >= 9:
            ma = sm / 10
            eps = abs(b.c[i]) * 1e-9
            above[i] = b.c[i] > ma + eps
            below[i] = b.c[i] < ma - eps
        lo0 = max(0, i - 8)
        hi_, lo_ = max(b.h[lo0:i + 1]), min(b.l[lo0:i + 1])
        rsv = 100 * (b.c[i] - lo_) / (hi_ - lo_) if hi_ > lo_ else 50.0
        k = (2 * k + rsv) / 3
        d = (2 * d + k) / 3
        kd[i] = k - d
    return {"gold": gold, "dead": dead, "above": above, "below": below, "kd": kd}


IND = {c: indicators(b) for c, b in P.items()}


# ---------------------------------------------------------------- 规则（信号：(i, side, at, sameDayClose)）
def sig_gold_tg(code, key):
    """L / La：timingGold 语义（择时按 ETF 自己的交易日沿用最近读数）"""
    b, ind, m = P[code], IND[code], TM[key]
    out, units, pend, buy_i, last = [], False, None, -1, None
    for i in range(b.n):
        t = m.get(b.d[i])
        if t is not None:
            last = t
        bull = last is not False
        if pend == "buy":
            units, buy_i = True, i
            out.append((i, "buy", "open", False))
        elif pend == "sell":
            units = False
            out.append((i, "sell", "open", False))
        pend = None
        if i >= WARM:
            if not units and ind["gold"][i] and bull:
                pend = "buy"
            elif units and ind["dead"][i]:
                if buy_i == i:
                    pend = "sell"
                else:
                    units = False
                    out.append((i, "sell", "close", True))
    return out


def sig_machine(code, rule, bullf, n_end=None, lo=None, window=False):
    """Rh1（只认金叉，Train macdCloseSignals 语义）与 KD10（kd10Signals 语义）。返回信号与末尾是否持有。"""
    b, ind = P[code], IND[code]
    hi = (n_end if n_end is not None else b.n) - 1
    lo = WARM if lo is None else lo
    out, holding, pend, entry_i = [], False, None, -1
    for i in range(hi + 1):
        if pend:
            if pend == "buy":
                holding, entry_i = True, i
            else:
                holding = False
            out.append((i, pend, "open", False))
            pend = None
        if i < lo:
            continue
        if window and i == hi:
            if holding:
                holding = False
                out.append((i, "sell", "close", "forced"))
            break
        bull = bullf(b.d[i])
        if holding:
            if rule == "kd":
                why = ind["dead"][i] or (bull is False and ind["below"][i])
            else:
                why = ind["dead"][i]
            if not why:
                continue
            if entry_i == i:
                pend = "sell"
            else:
                holding = False
                out.append((i, "sell", "close", True))
            continue
        if bull is False:
            continue
        if ind["gold"][i]:
            pend = "buy"
        elif rule == "kd" and i > 0 and ind["above"][i] and not ind["above"][i - 1] and ind["kd"][i] >= 5.3:
            pend = "buy"
    return out, holding


# ---------------------------------------------------------------- 现实成本（L-108 S1）
SINA = {c: {r[0]: r[1:] for r in rows if r[0] <= END} for c, rows in L108["etf"].items()}  # o h l c v


def real_cost(code):
    b, s = P[code], SINA.get(code, {})
    ret = [math.nan] + [b.c[i] / b.c[i - 1] - 1 for i in range(1, b.n)]

    def f(i, Q, at):
        r = s.get(b.d[i])
        if r is None or not Q > 0:
            return 0.001
        px = r[0] if at == "open" else r[3]
        prior, amt = [], []
        for j in range(max(1, i - 20), i):
            if not math.isnan(ret[j]):
                prior.append(ret[j])
            q = s.get(b.d[j])
            if q and q[4] > 0:
                amt.append(q[4] * (q[1] + q[2] + q[3]) / 3)
        if len(prior) >= 2:
            m = sum(prior) / len(prior)
            sig = math.sqrt(sum((x - m) ** 2 for x in prior) / (len(prior) - 1))
        else:
            sig = 0.0
        adv = sum(amt) / len(amt) if amt else 0.0
        imp = min(sig * math.sqrt(Q / adv), 0.1) if adv > 0 else 0.1
        return max(0.00025 * Q, 5) / Q + 0.5 * 0.001 / px + imp
    return f


def equity(code, sigs, cost=None, size=1e5):
    b = P[code]
    cost = cost or (lambda i, Q, at: 0.001)
    by = {}
    for s in sigs:
        by.setdefault(s[0], []).append(s)
    cash, units = 1.0, 0.0
    eq, pos, buys = [0.0] * b.n, [0] * b.n, []
    for i in range(b.n):
        for (_, side, at, _x) in by.get(i, []):
            px = b.o[i] if at == "open" else b.c[i]
            if side == "buy" and not units:
                c = cost(i, cash * size, at)
                units, cash = cash * (1 - c) / px, 0.0
                buys.append(i)
            elif side == "sell" and units:
                c = cost(i, units * px * size, at)
                cash, units = units * px * (1 - c), 0.0
        eq[i] = units * b.c[i] if units else cash
        pos[i] = 1 if units else 0
    return {"eq": eq, "pos": pos, "buys": buys}


def next_open(code, sigs):
    n = P[code].n
    return [(s[0] + 1, "sell", "open", False) if (s[1] == "sell" and s[3] is True and s[0] + 1 < n) else s for s in sigs]


RUNS = {}


def run(code, cell, variant="base"):
    key = (code, cell, variant)
    if key in RUNS:
        return RUNS[key]
    if cell == "H":
        r = {"eq": list(P[code].c), "pos": [1] * P[code].n, "buys": []}
    else:
        if cell in ("L", "La"):
            sg = sig_gold_tg(code, "hs" if cell == "L" else "cyb")
        elif cell == "Rh1":
            sg = sig_machine(code, "gold", LK["h1"])[0]
        else:
            sg = sig_machine(code, "kd", LK["cyb" if cell == "Y1" else "hs"])[0]
        if variant == "next":
            sg = next_open(code, sg)
        cost = (lambda i, Q, at: 0.002) if variant == "cost2" else real_cost(code) if variant == "real" else None
        r = equity(code, sg, cost)
    RUNS[key] = r
    return r


# ---------------------------------------------------------------- 统计
def yrs(a, b):
    return (dt.date.fromisoformat(b) - dt.date.fromisoformat(a)).days / 365.25


def stats(code, r, i0, i1):
    b = P[code]
    y = yrs(b.d[i0], b.d[i1])
    ann = ((r["eq"][i1] / r["eq"][i0]) ** (1 / y) - 1) * 100
    peak, dd, inm = -math.inf, 0.0, 0
    for i in range(i0, i1 + 1):
        peak = max(peak, r["eq"][i])
        dd = min(dd, r["eq"][i] / peak - 1)
        if i > i0:
            inm += r["pos"][i]
    nb = sum(1 for i in r["buys"] if i0 < i <= i1)
    return {"annual": ann, "dd": dd * 100, "calmar": ann / (-dd * 100) if dd < 0 else None, "inMarket": inm / (i1 - i0), "buysPerYear": nb / y}


def bounds(code, start, mode):
    b = P[code]
    if b.n <= WARM:
        return None
    if mode == "full":
        i0 = WARM
    else:
        k = next((i for i, d in enumerate(b.d) if d >= start), -1)
        if k < 0:
            return None
        if mode == "complete" and b.d[WARM] > start:
            return None
        i0 = max(k, WARM)
    return (i0, b.n - 1) if b.n - i0 >= 244 else None


def med(a):
    s = sorted(x for x in a if x is not None and math.isfinite(x))
    if not s:
        return None
    n = len(s)
    return s[(n - 1) // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def mean(a):
    s = [x for x in a if x is not None and math.isfinite(x)]
    return sum(s) / len(s) if s else None


WINDOWS = {"W_full": (None, "full"), "W2020": ("2020-01-02", "complete"), "W2023": ("2023-01-03", "complete"), "W2020_late": ("2020-01-02", "late"), "W2023_late": ("2023-01-03", "late")}
CELLS = ["H", "L", "Y1", "La", "Kb"]


def per_etf(codes, cells, start, mode, variant="base"):
    out = {}
    for c in codes:
        bd = bounds(c, start, mode)
        if bd:
            out[c] = {k: stats(c, run(c, k, "base" if k == "H" else variant), *bd) for k in cells}
    return out


def portfolio(codes, cellof, start, mode, kind, variant="base", min_mem=1):
    mem = []
    for c in codes:
        bd = bounds(c, start, mode)
        if bd:
            cell = cellof(c)
            mem.append((c, bd, run(c, cell, "base" if cell == "H" else variant)))
    if not mem:
        return None
    dates = sorted({P[c].d[i] for c, bd, _ in mem for i in range(bd[0], bd[1] + 1)})
    pts = []
    if kind == "fixed":
        last = [1.0] * len(mem)
        for d in dates:
            for k, (c, bd, r) in enumerate(mem):
                i = P[c].at.get(d)
                if i is not None and i >= bd[0]:
                    last[k] = r["eq"][i] / r["eq"][bd[0]]
            pts.append((d, sum(last) / len(last)))
    else:
        v, started = 1.0, False
        for d in dates:
            rs, act = [], 0
            for c, bd, r in mem:
                i = P[c].at.get(d)
                if i is not None and i >= bd[0]:
                    act += 1
                    if bd[0] < i <= bd[1]:
                        rs.append(r["eq"][i] / r["eq"][i - 1] - 1)
            if not started:
                if act >= min_mem:
                    started = True
                    pts.append((d, v))
                continue
            v *= 1 + (sum(rs) / len(rs) if rs else 0)
            pts.append((d, v))
    peak, dd = -math.inf, 0.0
    for _, x in pts:
        peak = max(peak, x)
        dd = min(dd, x / peak - 1)
    ann = ((pts[-1][1] / pts[0][1]) ** (1 / yrs(pts[0][0], pts[-1][0])) - 1) * 100
    yearly, base = {}, pts[0][1]
    for k, (d, x) in enumerate(pts):
        if k == len(pts) - 1 or pts[k + 1][0][:4] != d[:4]:
            yearly[d[:4]] = (x / base - 1) * 100
            base = x
    return {"members": len(mem), "annual": ann, "dd": dd * 100, "yearly": yearly}


def pair(rows, a, b):
    xs = list(rows.values())
    dA = [r[a]["annual"] - r[b]["annual"] for r in xs]
    dD = [r[a]["dd"] - r[b]["dd"] for r in xs]
    return {"n": len(xs), "annualMed": med(dA), "annualMean": mean(dA), "ddMed": med(dD), "annualHigher": sum(x > 0 for x in dA), "ddShallower": sum(x > 0 for x in dD)}


def summ(rows, cells):
    out = {}
    for c in cells:
        xs = [r[c] for r in rows.values()]
        hs = [r["H"] for r in rows.values()]
        out[c] = {"annualMed": med([x["annual"] for x in xs]), "annualMean": mean([x["annual"] for x in xs]), "ddMed": med([x["dd"] for x in xs]), "calmarMed": med([x["calmar"] for x in xs]),
                  "inMarketMed": med([x["inMarket"] for x in xs]), "buysPerYearMed": med([x["buysPerYear"] for x in xs]), "beatHold": sum(x["annual"] > h["annual"] for x, h in zip(xs, hs))}
    return out


PAIRS = [("Y1", "L"), ("La", "L"), ("Kb", "L"), ("Y1", "La"), ("Y1", "Kb"), ("L", "H"), ("Y1", "H")]
Q1 = {}
for w, (start, mode) in WINDOWS.items():
    rows = per_etf(UNI, CELLS, start, mode)
    kind = "dynamic" if (w == "W_full" or w.endswith("_late")) else "fixed"
    Q1[w] = {"n": len(rows), "summary": summ(rows, CELLS), "diffs": {f"{a}-{b}": pair(rows, a, b) for a, b in PAIRS},
             "portfolio": {c: portfolio(UNI, lambda _c, c=c: c, start, mode, kind, min_mem=10 if w == "W_full" else 1) for c in CELLS}, "perEtf": rows}
SENS = {}
for v in ["next", "cost2", "real"]:
    SENS[v] = {}
    for w in ["W_full", "W2020", "W2023"]:
        start, mode = WINDOWS[w]
        rows = per_etf(UNI, ["H", "L", "Y1"], start, mode, v)
        kind = "dynamic" if w == "W_full" else "fixed"
        SENS[v][w] = {"diffs": {"Y1-L": pair(rows, "Y1", "L")}, "summary": summ(rows, ["L", "Y1"]),
                      "portfolio": {c: portfolio(UNI, lambda _c, c=c: c, start, mode, kind, v, min_mem=10 if w == "W_full" else 1) for c in ["L", "Y1"]},
                      "perEtf": {c: {k: {"annual": r[k]["annual"], "dd": r[k]["dd"]} for k in ["L", "Y1"]} for c, r in rows.items()}}


# ---------------------------------------------------------------- Q2：Train backtestPlan 语义的独立实现
def bt_plan(code, n_end, key, frm="1900-01-01", to="9999-12-31", closed_only=False):
    b = P[code]
    ds = b.d[:n_end]
    start = next((i for i in range(n_end) if i >= WARM and ds[i] >= frm), n_end)
    end = next((i for i in range(n_end - 1, -1, -1) if ds[i] <= to), -1)
    if end - start + 1 < 120:
        return None
    rule, bullf = ("kd", LK["cyb"]) if key == "cyb" else ("gold", LK["h1"])
    sigs, _ = sig_machine(code, rule, bullf, n_end=end + 1, lo=start, window=True)
    if closed_only and sigs and sigs[-1][3] == "forced":
        _, holding = sig_machine(code, rule, bullf, n_end=end + 1, lo=WARM, window=False)
        if holding and len(sigs) >= 2 and sigs[-2][1] == "buy":
            sigs = sigs[:-2]
    f = 0.001
    cash, q, entry, peak, mdd, rets = 1.0, 0.0, 0.0, 1.0, 0.0, []
    by = {}
    for s in sigs:
        by.setdefault(s[0], []).append(s)
    for i in range(start, end + 1):
        for (_, side, at, kind) in by.get(i, []):
            px = b.o[i] if at == "open" else b.c[i]
            if side == "buy" and not q:
                q, entry, cash = cash / (px * (1 + f)), cash, 0.0
            elif side == "sell" and q:
                cash, q = q * px * (1 - f), 0.0
                if kind != "forced":
                    rets.append(cash / entry - 1)
        val = cash + q * b.c[i]
        peak = max(peak, val)
        mdd = min(mdd, val / peak - 1)
    days = (dt.date.fromisoformat(ds[end]) - dt.date.fromisoformat(ds[start])).days
    y = days / 365.25
    cagr = math.expm1(math.log(cash) / y) if (end - start + 1 >= 244 and days >= 365 and cash > 0) else None
    return {"total": cash - 1, "cagr": cagr, "mdd": mdd, "calmar": cagr / -mdd if cagr is not None and mdd < 0 else None}


POOL = sorted(c for c in RAW["fhsp"] if c not in BENCH and c not in US)


def select(cut, inclusive=False):
    rows = []
    for code in POOL:
        n_end = sum(1 for d in P[code].d if (d <= cut if inclusive else d < cut))
        if n_end < 121:
            continue
        ev = {}
        for key in ("cyb", "hs"):
            y0, y1 = int(P[code].d[0][:4]), int(P[code].d[n_end - 1][:4])
            ys = []
            for yr in range(y0, y1 + 1):
                r = bt_plan(code, n_end, key, f"{yr}-01-01", f"{yr}-12-31", closed_only=(yr == y1))
                if r:
                    ys.append(r["total"] * 100)
            full = bt_plan(code, n_end, key, closed_only=True)
            n = len(ys)
            a = sum(ys) / n if n else None
            pos = sum(x > 0 for x in ys) / n if n else None
            worst = min(ys) if n else None
            sd = math.sqrt(sum((x - a) ** 2 for x in ys) / n) if n else None
            cal = full["calmar"] if full else None
            cagr = full["cagr"] * 100 if full and full["cagr"] is not None else None
            mdd = full["mdd"] * 100 if full else None
            c = [n >= 3, a is not None and a >= 10, pos is not None and pos >= 0.75, worst is not None and worst >= -10, cal is not None and cal >= 0.5]
            main = all(c)
            supp = (not main) and sum(c) == 4 and c[1] and cal is not None and cal >= 0.7
            ev[key] = dict(n=n, avg=a, pos=pos, sd=sd, cagr=cagr, mdd=mdd, main=main, selected=n > 0 and (main or supp), triple=c[1] and c[3] and c[4])
        cy, hs = ev["cyb"], ev["hs"]

        def cmp():
            if abs(cy["avg"] - hs["avg"]) >= 1:
                return "cyb" if cy["avg"] > hs["avg"] else "hs"
            if cy["cagr"] is not None and hs["cagr"] is not None and abs(cy["cagr"] - hs["cagr"]) >= 1:
                return "cyb" if cy["cagr"] > hs["cagr"] else "hs"
            if cy["pos"] != hs["pos"]:
                return "cyb" if cy["pos"] > hs["pos"] else "hs"
            if abs(cy["sd"] - hs["sd"]) >= 1:
                return "cyb" if cy["sd"] < hs["sd"] else "hs"
            return "cyb" if cy["mdd"] >= hs["mdd"] else "hs"
        plan = None
        if cy["selected"] and not hs["selected"]:
            plan = "cyb"
        elif hs["selected"] and not cy["selected"]:
            plan = "hs"
        elif cy["selected"] and hs["selected"]:
            if cy["triple"] and hs["triple"]:
                plan = cmp()
            elif cy["main"] != hs["main"]:
                plan = "cyb" if cy["main"] else "hs"
            else:
                plan = cmp()
        if plan:
            rows.append((code, plan))
    return rows


RULE = {"cyb": "Y1", "hs": "Rh1"}


def system(lst, start, cellof):
    per = {}
    for c, _ in lst:
        bd = bounds(c, start, "late" if start else "full")
        if bd:
            per[c] = (stats(c, run(c, cellof(c)), *bd), stats(c, run(c, "H"), *bd))
    xs = list(per.values())
    p = portfolio([c for c, _ in lst], cellof, start, "late" if start else "full", "dynamic")
    return {"n": len(xs), "annualMean": mean([x["annual"] for x, _ in xs]), "annualMed": med([x["annual"] for x, _ in xs]), "excessMean": mean([x["annual"] - h["annual"] for x, h in xs]),
            "ddMean": mean([x["dd"] for x, _ in xs]), "beatHold": sum(x["annual"] > h["annual"] for x, h in xs), "portfolio": {"annual": p["annual"], "dd": p["dd"]} if p else None}


Q2W = {"W2023": "2023-01-03", "W2024": "2024-01-02", "W2024H2": "2024-07-01", "W2020": "2020-01-02", "W_full": None}
dep = [(x["code"], "cyb") for x in LISTS["cyb"]] + [(x["code"], "hs") for x in LISTS["hs"]] + [(x["code"], x["plan"]) for x in LISTS["watch"]]
dep24 = dep[:24]
left = [(c, None) for c in UNI]
planof = lambda lst: (lambda c, m=dict(lst): RULE[m[c]])
Q2A = {}
for w, s in Q2W.items():
    Q2A[w] = {"left_L": system(left, s, lambda c: "L"), "left_H": system(left, s, lambda c: "H"), "right36": system(dep, s, planof(dep)), "right24": system(dep24, s, planof(dep24)),
              "cur36_L": system(dep, s, lambda c: "L"), "cur36_Y1": system(dep, s, lambda c: "Y1"), "cur36_H": system(dep, s, lambda c: "H"),
              "cur24_L": system(dep24, s, lambda c: "L"), "cur24_Y1": system(dep24, s, lambda c: "Y1"), "cur24_H": system(dep24, s, lambda c: "H")}
RESEL = select("2026-11-18", True)
Q2B = {}
for S, w in [("2023-01-01", "W2023"), ("2024-01-01", "W2024"), ("2024-07-01", "W2024H2")]:
    sel = select(S)
    s = Q2W[w]
    Q2B[S] = {"list": sel, "right": system(sel, s, planof(sel)), "sel_L": system(sel, s, lambda c: "L"), "sel_Y1": system(sel, s, lambda c: "Y1"), "sel_H": system(sel, s, lambda c: "H"),
              "left_L": system(left, s, lambda c: "L")}


# ---------------------------------------------------------------- 比对
JS = json.loads((HERE / "results.json").read_text())
cmp = {"fields": 0, "maxAbs": 0.0, "worst": None, "mismatch": [], "listMismatch": []}


def chk(path, a, b, tol=1e-6):
    if a is None and b is None:
        return
    cmp["fields"] += 1
    if a is None or b is None:
        cmp["mismatch"].append([path, a, b])
        return
    d = abs(a - b)
    if d > cmp["maxAbs"]:
        cmp["maxAbs"], cmp["worst"] = d, path
    if d > tol:
        cmp["mismatch"].append([path, a, b])


for w, v in Q1.items():
    j = JS["q1"][w]
    chk(f"q1.{w}.n", v["n"], j["n"])
    for code, r in v["perEtf"].items():
        for c in CELLS:
            for k in ("annual", "dd", "inMarket", "buysPerYear"):
                chk(f"q1.{w}.{code}.{c}.{k}", r[c][k], j["perEtf"][code][c][k])
    for c, s in v["summary"].items():
        for k, x in s.items():
            chk(f"q1.{w}.summary.{c}.{k}", x, j["summary"][c][k])
    for p, s in v["diffs"].items():
        for k, x in s.items():
            chk(f"q1.{w}.diffs.{p}.{k}", x, j["diffs"][p][k])
    for c, p in v["portfolio"].items():
        for k in ("members", "annual", "dd"):
            chk(f"q1.{w}.ptf.{c}.{k}", p[k], j["portfolio"][c][k])
        for yr, x in p["yearly"].items():
            chk(f"q1.{w}.ptf.{c}.yearly.{yr}", x, j["portfolio"][c]["yearly"][yr])
for vname, v in SENS.items():
    for w, x in v.items():
        j = JS["sens"][vname][w]
        for k, y in x["diffs"]["Y1-L"].items():
            chk(f"sens.{vname}.{w}.Y1-L.{k}", y, j["diffs"]["Y1-L"][k])
        for c in ("L", "Y1"):
            for k in ("annual", "dd"):
                chk(f"sens.{vname}.{w}.ptf.{c}.{k}", x["portfolio"][c][k], j["portfolio"][c][k])
            for k in ("annualMed", "ddMed"):
                chk(f"sens.{vname}.{w}.summary.{c}.{k}", x["summary"][c][k], j["summary"][c][k])
        for code, r in x["perEtf"].items():
            for c in ("L", "Y1"):
                for k in ("annual", "dd"):
                    chk(f"sens.{vname}.{w}.{code}.{c}.{k}", r[c][k], j["perEtf"][code][c][k])


def chk_sys(path, a, b):
    if a is None or b is None:
        if (a is None) != (b is None):
            cmp["mismatch"].append([path, a is None, b is None])
        return
    for k in ("n", "annualMean", "annualMed", "excessMean", "ddMean", "beatHold"):
        chk(f"{path}.{k}", a[k], b[k])
    if a["portfolio"] and b["portfolio"]:
        for k in ("annual", "dd"):
            chk(f"{path}.ptf.{k}", a["portfolio"][k], b["portfolio"][k])


for w, v in Q2A.items():
    for k, s in v.items():
        chk_sys(f"q2a.{w}.{k}", s, JS["q2"]["deployed"][w][k])
js_re = sorted((x, "cyb") for x in JS["q2"]["reproCheck"]["cyb"]) + sorted((x, "hs") for x in JS["q2"]["reproCheck"]["hs"])
if sorted(RESEL) != sorted(js_re):
    cmp["listMismatch"].append(["reSel", sorted(set(RESEL) ^ set(js_re))])
for S, v in Q2B.items():
    j = JS["q2"]["oos"][S]
    jl = sorted((x["code"], x["plan"]) for x in j["list"])
    if sorted(v["list"]) != jl:
        cmp["listMismatch"].append([S, sorted(set(v["list"]) ^ set(jl))])
    for k in ("right", "sel_L", "sel_Y1", "sel_H", "left_L"):
        chk_sys(f"q2b.{S}.{k}", v[k], j[k])

out = {"study": "L-122 第二实现", "fields": cmp["fields"], "maxAbs": cmp["maxAbs"], "worst": cmp["worst"], "mismatches": len(cmp["mismatch"]), "mismatchSample": cmp["mismatch"][:20],
       "listMismatch": cmp["listMismatch"], "lists": {"reSel": len(RESEL), **{S: len(v["list"]) for S, v in Q2B.items()}}}
(HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(json.dumps(out, ensure_ascii=False, indent=1))
