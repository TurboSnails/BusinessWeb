"""L-108 第二实现：独立重算关键数字（不 import run.py，也不 import L-093 common_data.py）。

转债部分用 L-093 自己的第二实现 replicate.py 的数据层（模块级加载，main 有保护）；
ETF / 指数部分自己读文件、自己做比例复权、自己写成本模型和引擎。输出 replication.json，并与 results.json 比对。
"""
import bisect
import datetime as dt
import gzip
import importlib.util
import json
import math
import pathlib
import re
import statistics

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
END = "2026-11-27"


def jload(rel):
    p = ROOT / rel
    b = p.read_bytes()
    return json.loads(gzip.decompress(b) if rel.endswith(".gz") else b)


OWN = jload("docs/research/execution-audit-cn-2026-11-30/inputs.json.gz")
FH = jload("docs/research/etf-adjust-audit-2026-11-30/inputs-raw.json.gz")["fhsp"]

# ------------------------------------------------------------------ 成本
def cost(Q, px, sig, adv, ar=None, s2=False):
    c = max(Q * 0.00025, 5.0) / Q + 0.0005 / px
    if s2 and ar is not None and ar == ar:
        c = c - 0.0005 / px + max(0.0005 / px, ar / 2)
    if adv is None or not adv > 0:
        return c + 0.10
    return c + min((sig if sig == sig and sig is not None else 0.0) * math.sqrt(Q / adv), 0.10)


def std_prior(vals, i, n=20):
    w = [v for v in vals[max(0, i - n):i] if v is not None and v == v]
    return statistics.stdev(w) if len(w) >= 5 else float("nan")


def mean_prior(vals, ok, i, n=20):
    w = [v for v, o in zip(vals[max(0, i - n):i], ok[max(0, i - n):i]) if o]
    return sum(w) / len(w) if w else None


def ar_prior(H, L, C, i, n=20):
    # 两日估计 (t−1, t) 记在 t；第 i 日用 t ≤ i−1 的最近 n 个
    est = []
    for t in range(max(1, i - n), i):
        e0 = (math.log(H[t - 1]) + math.log(L[t - 1])) / 2
        e1 = (math.log(H[t]) + math.log(L[t])) / 2
        c0 = math.log(C[t - 1])
        est.append(4 * (c0 - e0) * (c0 - e1))
    if len(est) < 5:
        return float("nan")
    m = sum(est) / len(est)
    return math.sqrt(m) if m > 0 else 0.0


# ------------------------------------------------------------------ ETF 比例复权
class E:
    def __init__(self, code, rows):
        rows = [r for r in rows if r[0] <= END]
        self.d = [r[0] for r in rows]
        self.O = [r[1] for r in rows]
        self.H = [r[2] for r in rows]
        self.L = [r[3] for r in rows]
        self.C = [r[4] for r in rows]
        self.V = [r[5] for r in rows]
        n = len(rows)
        div = [0.0] * n
        mul = [1.0] * n
        for x in FH[code]["dividends"]:
            k = bisect.bisect_left(self.d, x["ex"])
            if 0 < k < n:
                div[k] += x["per10"] / 10
        for s in FH[code]["splits"]:
            m = re.match(r"^([\d.]+):([\d.]+)$", s["ratio"])
            if not m:
                continue
            kk = float(m.group(2)) / float(m.group(1))
            k = bisect.bisect_left(self.d, s["date"])
            if not 0 < k < n:
                continue
            best = min(range(k, min(n, k + 5)), key=lambda x: abs(math.log(self.O[x] * kk / self.C[x - 1])))
            mul[best] *= kk
        # 用逐日总收益重建（锚定最后一天 = 不复权）
        g = [1.0] * n
        for t in range(1, n):
            g[t] = g[t - 1] * (self.C[t] * mul[t] + div[t]) / self.C[t - 1]
        sc = self.C[-1] / g[-1]
        self.Pc = [g[t] * sc for t in range(n)]
        self.Po = [self.Pc[t - 1] * (self.O[t] * mul[t] + div[t]) / self.C[t - 1] if t else self.O[0] / self.C[0] * self.Pc[0] for t in range(n)]
        self.ret = [None] + [self.Pc[t] / self.Pc[t - 1] - 1 for t in range(1, n)]
        self.amt = [v * (h + l + c) / 3 for v, h, l, c in zip(self.V, self.H, self.L, self.C)]
        self.pos = {x: i for i, x in enumerate(self.d)}
        self._c = {}

    def ok(self, i, side):
        if self.V[i] <= 0:
            return False
        if self.H[i] == self.L[i] and self.ret[i] is not None:
            if side == "buy" and self.ret[i] >= 0.095:
                return False
            if side == "sell" and self.ret[i] <= -0.095:
                return False
        return True

    def feat(self, i):
        if i not in self._c:
            self._c[i] = (std_prior(self.ret, i), mean_prior(self.amt, [v > 0 for v in self.V], i), ar_prior(self.H, self.L, self.C, i))
        return self._c[i]

    def cst(self, i, Q, at, s2=False):
        sig, adv, ar = self.feat(i)
        return cost(Q, self.O[i] if at == "open" else self.C[i], sig, adv, ar, s2)


ETFS = {c: E(c, r) for c, r in OWN["etf"].items()}


def macd(cl):
    f = s = cl[0]
    dea = 0.0
    out = []
    pd_ = None
    for i, x in enumerate(cl):
        if i:
            f = f + 2 / 13 * (x - f)
            s = s + 2 / 27 * (x - s)
        dif = f - s
        dea = dea + 0.2 * (dif - dea)
        g = pd_ is not None and pd_[0] <= pd_[1] and dif > dea
        dd = pd_ is not None and pd_[0] >= pd_[1] and dif < dea
        out.append((g, dd))
        pd_ = (dif, dea)
    return out


def bullmap(ad, ac, bd, bc):
    am = dict(zip(ad, ac))
    q, out = [], {}
    for d, b in zip(bd, bc):
        if d not in am:
            continue
        q = (q + [am[d] / b])[-20:]
        if len(q) == 20:
            out[d] = q[-1] > sum(q) / 20
    return out


def tg(e, bull, real, feas, size, s2=False):
    sig = macd(e.Pc)
    n = len(e.Pc)
    eq = [1.0] * n
    cash, u, pend, bi, lb = 1.0, 0.0, None, -1, None
    for i in range(n):
        if e.d[i] in bull:
            lb = bull[e.d[i]]
        bullish = lb is not False
        if pend == "B" and (not feas or e.ok(i, "buy")):
            c = e.cst(i, cash * size, "open", s2) if real else 0.001
            u, cash, bi, pend = cash * (1 - c) / e.Po[i], 0.0, i, None
        elif pend == "S" and (not feas or e.ok(i, "sell")):
            c = e.cst(i, u * e.Po[i] * size, "open", s2) if real else 0.001
            cash, u, pend = u * e.Po[i] * (1 - c), 0.0, None
        g, dd = sig[i]
        if i >= 120:
            if pend == "B" and dd:
                pend = None
            if u == 0 and pend is None and g and bullish:
                pend = "B"
            elif u and pend is None and dd:
                if bi == i or (feas and not e.ok(i, "sell")):
                    pend = "S"
                else:
                    c = e.cst(i, u * e.Pc[i] * size, "close", s2) if real else 0.001
                    cash, u = u * e.Pc[i] * (1 - c), 0.0
        eq[i] = u * e.Pc[i] if u else cash
    return eq


def ann_dd(dates, eq, frm):
    i0 = bisect.bisect_left(dates, frm)
    i1 = len(dates) - 1
    y = (dt.date.fromisoformat(dates[i1]) - dt.date.fromisoformat(dates[i0])).days / 365.25
    pk, dd = -1e18, 0.0
    for v in eq[i0:i1 + 1]:
        pk = max(pk, v)
        dd = min(dd, v / pk - 1)
    return ((eq[i1] / eq[i0]) ** (1 / y) - 1) * 100, dd * 100, i0, i1, y


def rep_a1():
    uni = [x["code"] for x in jload("scripts/research/etf-strategy-oos/universe.json")["items"] if x["code"] != "511880"]
    a, b = ETFS["510300"], ETFS["510880"]
    bull = bullmap(a.d, a.Pc, b.d, b.Pc)
    out = {}
    eqs = {}
    for c in uni:
        if c in ETFS and len(ETFS[c].d) >= 300:
            eqs[c] = (tg(ETFS[c], bull, False, False, 1e5), tg(ETFS[c], bull, True, True, 1e5))
    for wk, frm in (("y2015", "2015-01-05"), ("y2020", "2020-01-02"), ("y2023", "2023-01-03")):
        r0, r1 = [], []
        for c, (e0, e1) in eqs.items():
            e = ETFS[c]
            if not e.d[120] < frm:
                continue
            ha, hd, i0, i1, y = ann_dd(e.d, e.Pc, frm)
            s0 = ann_dd(e.d, e0, frm)
            s1 = ann_dd(e.d, e1, frm)
            ch = e.cst(i0, 1e5, "close")
            ha1 = ((e.Pc[i1] / e.Pc[i0] * (1 - ch)) ** (1 / y) - 1) * 100
            r0.append((s0[0], ha))
            r1.append((s1[0], ha1))
        out[wk] = {"n": len(r1), "S0annMed": statistics.median(x[0] for x in r0), "S0excessMed": statistics.median(x[0] - x[1] for x in r0),
                   "S1annMed": statistics.median(x[0] for x in r1), "S1excessMed": statistics.median(x[0] - x[1] for x in r1)}
    return out


# ------------------------------------------------------------------ 指数与 510300
def splice(code):
    clean = jload("docs/research/etf-timing-confirm-2005-2026-11-28/inputs-clean.json")["series"][code]
    l018 = jload("docs/research/etf-volume-2026-11-25/inputs.json")
    src = (l018["targets"].get(code) or l018["timing"][code])["rows"]
    extra = jload("docs/research/etf-timing-lowvol-2026-11-29/inputs-extra.json")["tail"]["series"][code]
    m = {}
    for d, c in clean:
        m[d] = c
    for row in src:
        d, c = row[0], row[1]
        if "2010-12-31" < d <= "2026-11-25" and d not in ("2012-01-01", "2016-01-01", "2020-01-01", "2024-01-01"):
            m[d] = c
    for d, c in extra:
        if "2026-11-25" < d <= END:
            m[d] = c
    return dict(sorted(m.items()))


HS = splice("H00300")
HS.pop("2018-06-18", None)
DAYS = list(HS)
K = {d: i for i, d in enumerate(DAYS)}
HR = [0.0] + [HS[DAYS[i]] / HS[DAYS[i - 1]] - 1 for i in range(1, len(DAYS))]
E3 = ETFS["510300"]


def cash_shibor():
    rows = sorted((d, r) for d, r in jload("docs/research/money-credit-cn-2026-11-30/inputs.json")["series"]["shibor_3m"]["rows"] if r is not None)
    ds = [x[0] for x in rows]
    out = [0.0]
    for d in DAYS[1:]:
        k = bisect.bisect_left(ds, d) - 1
        if d < "2006-10-09" or k < 0:
            rt = 1.71 if d <= "2006-08-18" else 1.80
        else:
            rt = rows[k][1]
        out.append(rt / 100 / 252)
    return out


CSH = cash_shibor()
C15 = [0.015 / 252] * len(DAYS)
ldm = {r[0]: r[1] for r in jload("docs/research/divergent-cn-timing-2026-11-30/ld-series.json")["rows"]}
EA3 = [1.0] * len(DAYS)
for t, d in enumerate(DAYS):
    if ldm.get(d) is not None and ldm[d] >= 0.05:
        for s in range(t + 2, min(len(DAYS), t + 22)):
            EA3[s] = 0.5
EA4 = [0.5 if 5 <= int(d[5:7]) <= 10 else 1.0 for d in DAYS]


def ea1b():
    p3 = splice("000300")
    p9 = splice("000922")
    a_d = [d for d in DAYS if d in p3]
    b_d = [d for d in DAYS if d in p9]
    bull = bullmap(a_d, [p3[d] for d in a_d], b_d, [p9[d] for d in b_d])
    px = [HS[d] for d in DAYS]
    sig = macd(px)
    pos, u, pend, bi, lb = [], False, None, -1, None
    for i, d in enumerate(DAYS):
        if d in bull:
            lb = bull[d]
        if pend == "B":
            u, bi = True, i
        elif pend == "S":
            u = False
        pend = None
        g, dd = sig[i]
        if i >= 120:
            if not u and g and lb is not False:
                pend = "B"
            elif u and dd:
                if bi == i:
                    pend = "S"
                else:
                    u = False
        pos.append(1.0 if u else 0.0)
    return [pos[0]] + pos[:-1]


EA1B = ea1b()
W0 = "2012-07-02"


def run_pos(e, cash, end_d, real, size):
    lo, hi = K[W0], K[end_d]
    nav = 1.0
    cur = e[lo - 1]
    navs = [(DAYS[lo - 1], 1.0)]   # 基期 = 建仓前，起点建仓成本计入全期收益
    if real and cur > 0:
        i = E3.pos[DAYS[lo - 1]]
        nav *= 1 - cur * E3.cst(i, cur * size, "close")
    for s in range(lo, hi + 1):
        i = E3.pos[DAYS[s - 1]]
        R = (E3.Pc[i + 1] / E3.Pc[i] - 1) if real is not None else HR[s]
        c = 0.0
        if e[s] != cur:
            side = "buy" if e[s] > cur else "sell"
            if real and not E3.ok(i, side):
                pass
            else:
                dl = abs(e[s] - cur)
                c = dl * (E3.cst(i, dl * size * nav, "close") if real else 0.001)
                cur = e[s]
        nav *= 1 + cur * R + (1 - cur) * cash[s] - c
        navs.append((DAYS[s], nav))
    return navs


def wstats(navs, frm):
    k = next(q for q, (d, _) in enumerate(navs) if d >= frm)
    base = navs[k - 1] if k > 0 else navs[0]
    seg = [base] + navs[k:]
    y = (dt.date.fromisoformat(seg[-1][0]) - dt.date.fromisoformat(seg[0][0])).days / 365.25
    pk, dd = -1e18, 0.0
    for _, v in seg:
        pk = max(pk, v)
        dd = min(dd, v / pk - 1)
    return ((seg[-1][1] / seg[0][1]) ** (1 / y) - 1) * 100, dd * 100


def rep_pos():
    out = {}
    for name, e, cash, end_d in (("A1b", EA1B, [0.0] * len(DAYS), END), ("A3", EA3, C15, "2023-10-31"), ("A4", EA4, CSH, END)):
        out[name] = {}
        # S0：指数、固定成本（real=None 表示指数收益）
        n0 = run_pos(e, cash, end_d, None, 1e6)
        n1 = run_pos(e, cash, end_d, True, 1e6)
        for w, frm in (("full", W0), ("y2015", "2015-01-05"), ("y2020", "2020-01-02"), ("y2023", "2023-01-03")):
            a0, d0 = wstats(n0 if w != "full" else n0, frm if w != "full" else DAYS[K[W0]])
            a1, d1 = wstats(n1, frm if w != "full" else DAYS[K[W0]])
            out[name][w] = {"S0ann": a0, "S0mdd": d0, "S1ann": a1, "S1mdd": d1}
    return out


# ------------------------------------------------------------------ 转债（L-093 第二实现的数据层）
spec = importlib.util.spec_from_file_location("l093rep", ROOT / "docs/research/cbond-double-low-2026-11-30/replicate.py")
R93 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(R93)


def rep_a2():
    sels = [R93.top(R93.eligible(t), t) for t, _ in R93.PTS]
    s0 = R93.run(sels)
    # 新浪
    sina = {}
    for c, rows in OWN["bond"].items():
        m = {}
        for d, o, h, l, cl, v in rows:
            if d in R93.ix:
                m[R93.ix[d]] = (h, l, cl, v)
        sina[c] = m
    feat_cache = {}

    def feats(c, k):
        if (c, k) in feat_cache:
            return feat_cache[(c, k)]
        b = R93.bonds[c]
        rets = []
        for q in range(max(1, k - 20), k):
            if b["close"][q] is not None and b["close"][q - 1] is not None and q <= b["kl"]:
                rets.append(b["close"][q] / b["close"][q - 1] - 1)
            else:
                rets.append(None)
        sig = std_prior(rets, len(rets))
        sm = sina.get(c, {})
        amts = [sm[q][3] * (sm[q][0] + sm[q][1] + sm[q][2]) / 3 for q in range(max(0, k - 20), k) if q in sm and sm[q][3] > 0]
        adv = sum(amts) / len(amts) if amts else None
        feat_cache[(c, k)] = (sig, adv)
        return sig, adv

    def can(c, k, side):
        if c not in sina:
            return True
        x = sina[c].get(k)
        if not x or not x[3] > 0:
            return False
        if R93.days[k] >= "2022-08-01" and x[0] == x[1]:
            p = sina[c].get(k - 1)
            if p:
                r = x[2] / p[2] - 1
                if (side == "buy" and r >= 0.195) or (side == "sell" and r <= -0.195):
                    return False
        return True

    def cc(c, k, amt):
        sig, adv = feats(c, k)
        return cost(amt * 1e6, R93.bonds[c]["close"][k], sig, adv)

    nav = {}
    cash, hold, done = 1.0, {}, set()
    pb, ps = {}, set()
    for p, (t, e) in enumerate(R93.PTS):
        nxt = R93.PTS[p + 1][1] if p + 1 < len(R93.PTS) else R93.KEND
        cash += sum(pb.values())
        pb, ps = {}, set()
        for c in list(done):
            cash += hold.pop(c)
        done = set()
        tot = cash + sum(hold.values())
        sel = sels[p]
        tgt = tot / len(sel)
        keep, bbuy, trd = {}, [], []
        for c in sorted(set(hold) | set(sel)):
            cur = hold.get(c, 0.0)
            dl = (tgt if c in sel else 0.0) - cur
            if dl == 0:
                continue
            if not can(c, e, "buy" if dl > 0 else "sell"):
                if c not in sel:
                    keep[c] = cur
                    ps.add(c)
                elif cur == 0:
                    bbuy.append(c)
                else:
                    keep[c] = cur
                continue
            trd.append((c, dl))
        tot2 = tot - sum(abs(dl) * cc(c, e, abs(dl)) for c, dl in trd)
        res = tot2 / len(sel)
        free = tot2 - sum(keep.values()) - res * len(bbuy)
        ex = [c for c in sel if c not in keep and c not in bbuy]
        hold = dict(keep)
        for c in ex:
            hold[c] = free / len(ex)
        cash = 0.0 if ex else free
        pb = {c: res for c in bbuy}
        nav[e] = cash + sum(hold.values()) + sum(pb.values())
        for k in range(e + 1, nxt + 1):
            cr = R93.cash_r[k]
            cash *= 1 + cr
            pb = {c: v * (1 + cr) for c, v in pb.items()}
            for c in list(hold):
                hold[c] *= R93.daily_growth(c, k)
            for c in list(hold):
                b = R93.bonds[c]
                if c not in done and b["kl"] == k and not b["alive"]:
                    hold[c] *= 1 - cc(c, k, hold[c])
                    done.add(c)
                    ps.discard(c)
            if k < nxt:
                for c in sorted(ps):
                    if c in done:
                        ps.discard(c)
                    elif can(c, k, "sell"):
                        v = hold.pop(c)
                        cash += v * (1 - cc(c, k, v))
                        ps.discard(c)
                for c in sorted(pb):
                    b = R93.bonds[c]
                    if b["kl"] <= k and not b["alive"]:
                        cash += pb.pop(c)
                    elif can(c, k, "buy"):
                        v = pb.pop(c)
                        hold[c] = v * (1 - cc(c, k, v))
            nav[k] = cash + sum(hold.values()) + sum(pb.values())
    k0 = R93.PTS[0][1]
    s1 = [(R93.days[k], nav[k] / nav[k0]) for k in range(k0, R93.KEND + 1)]
    out = {}
    for w, frm in (("full", "2018-01-02"), ("y2020", "2020-01-02"), ("y2023", "2023-01-03")):
        def st(series):
            seg = [x for x in series if x[0] >= frm]
            y = (dt.date.fromisoformat(seg[-1][0]) - dt.date.fromisoformat(seg[0][0])).days / 365.25
            pk, dd = -1e18, 0.0
            for _, v in seg:
                pk = max(pk, v)
                dd = min(dd, v / pk - 1)
            return ((seg[-1][1] / seg[0][1]) ** (1 / y) - 1) * 100, dd * 100
        a0, d0 = st(s0)
        a1, d1 = st(s1)
        out[w] = {"S0ann": a0, "S0mdd": d0, "S1ann": a1, "S1mdd": d1}
    return out


def main():
    rep = {"A2": rep_a2(), **rep_pos(), "A1": rep_a1()}
    res = json.loads((HERE / "results.json").read_text())
    cmp, worst = [], 0.0
    for name in ("A1b", "A3", "A4", "A2"):
        for w, v in rep[name].items():
            r = res["rules"][name]["windows"][w]
            for k, rk, fld in (("S0ann", "S0", "ann"), ("S0mdd", "S0", "mdd"), ("S1ann", "S1", "ann"), ("S1mdd", "S1", "mdd")):
                d = abs(v[k] - r[rk][fld])
                worst = max(worst, d)
                cmp.append({"rule": name, "window": w, "field": k, "main": r[rk][fld], "rep": v[k], "diff": d, "ok": d <= 0.01})
    for w, v in rep["A1"].items():
        r = res["rules"]["A1"]["windows"][w]
        for k, rk, fld in (("S0annMed", "S0", "annMed"), ("S0excessMed", "S0", "excessMed"), ("S1annMed", "S1", "annMed"), ("S1excessMed", "S1", "excessMed")):
            d = abs(v[k] - r[rk][fld])
            worst = max(worst, d)
            cmp.append({"rule": "A1", "window": w, "field": k, "main": r[rk][fld], "rep": v[k], "diff": d, "ok": d <= 0.01})
        cmp.append({"rule": "A1", "window": w, "field": "n", "main": r["S1"]["n"], "rep": v["n"], "diff": abs(v["n"] - r["S1"]["n"]), "ok": v["n"] == r["S1"]["n"]})
    bad = [x for x in cmp if not x["ok"]]
    out = {"checked": len(cmp), "mismatches": len(bad), "maxDiff": worst, "rows": cmp}
    (HERE / "replication.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))
    print("核对", len(cmp), "项；不一致", len(bad), "；最大差", worst)
    for x in bad:
        print(x)


if __name__ == "__main__":
    main()
