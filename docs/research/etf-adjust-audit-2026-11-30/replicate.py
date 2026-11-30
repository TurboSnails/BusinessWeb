"""L-095 第二实现（Python，不 import 主实现 audit.mjs）：独立构造比例复权价格 P，独立实现「择时 + 只认金叉」，
重算 T1（L-063 近五年与分时段中位数，前复权快照与 P 两组）、T4（影子运行 2026-11-27 实时读数，Q 与 P）、K1（510300 对 H00300 逐年 β）。
用法：python3 -I replicate.py  → replication.json，并与 results.json 逐项比较（打印最大差）。"""
import gzip
import json
import math
import os
import re
from datetime import date

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
RAW = json.load(gzip.open(os.path.join(HERE, "inputs-raw.json.gz")))
COST = 0.001


def kl(code, fqt):
    return [{"date": r[0], "open": r[1], "close": r[2], "high": r[3], "low": r[4]} for r in RAW["kline"][f"{code}_fqt{fqt}"]]


def build_p(code):
    raw = kl(code, 0)
    dates = [b["date"] for b in raw]
    n = len(raw)
    D, M = [0.0] * n, [1.0] * n

    def first_on_or_after(d):
        for i, x in enumerate(dates):
            if x >= d:
                return i
        return -1

    for x in RAW["fhsp"][code]["dividends"]:
        i = first_on_or_after(x["ex"])
        if i > 0:
            D[i] += x["per10"] / 10.0
    for s in RAW["fhsp"][code]["splits"]:
        m = re.match(r"^([\d.]+):([\d.]+)$", s["ratio"])
        if not m:
            continue
        k = float(m.group(2)) / float(m.group(1))
        i = first_on_or_after(s["date"])
        if i <= 0:
            continue
        cand = range(i, min(n, i + 5))
        j = min(cand, key=lambda x: abs(math.log(raw[x]["open"] * k / raw[x - 1]["close"])))
        M[j] *= k
    # 先算每日总收益，再从最后一天往回除
    rc = [None] * n
    ro = [None] * n
    for t in range(1, n):
        p = raw[t - 1]["close"]
        rc[t] = (raw[t]["close"] * M[t] + D[t]) / p
        ro[t] = (raw[t]["open"] * M[t] + D[t]) / p
    close = [0.0] * n
    close[-1] = raw[-1]["close"]
    for t in range(n - 1, 0, -1):
        close[t - 1] = close[t] / rc[t]
    out = []
    for t in range(n):
        op = raw[0]["open"] / raw[0]["close"] * close[0] if t == 0 else close[t - 1] * ro[t]
        out.append({"date": dates[t], "open": op, "close": close[t]})
    return out


def macd_cross(cl):
    gold, dead = [], []
    f = s = cl[0]
    dea = 0.0
    prev = None
    for i, c in enumerate(cl):
        if i:
            f += 2 / 13 * (c - f)
            s += 2 / 27 * (c - s)
        dif = f - s
        dea += 0.2 * (dif - dea)
        gold.append(prev is not None and prev[0] <= prev[1] and dif > dea)
        dead.append(prev is not None and prev[0] >= prev[1] and dif < dea)
        prev = (dif, dea)
    return gold, dead


def ratio_timing(a, b):
    am = {x["date"]: x["close"] for x in a}
    out, q = {}, []
    for x in b:
        av = am.get(x["date"])
        if not av:
            continue
        q.append(av / x["close"])
        if len(q) > 20:
            q.pop(0)
        if len(q) == 20:
            out[x["date"]] = q[-1] > sum(q) / 20
    return out


def timing_gold(bars, bull, warmup=120):
    gold, dead = macd_cross([b["close"] for b in bars])
    eq, pos = [], []
    cash, units, pend, buy_idx, last_bull, last_sig = 1.0, 0.0, None, -1, None, None
    for i, b in enumerate(bars):
        t = bull.get(b["date"])
        if t is not None:
            last_bull = t
        is_bull = last_bull is not False
        if pend == "buy":
            units = cash * (1 - COST) / b["open"]
            cash = 0.0
            buy_idx = i
        elif pend == "sell":
            cash = units * b["open"] * (1 - COST)
            units = 0.0
        pend = None
        if i >= warmup:
            if not units and gold[i] and is_bull:
                pend = "buy"
                last_sig = (b["date"], "buy")
            elif units and dead[i]:
                last_sig = (b["date"], "sell")
                if buy_idx == i:
                    pend = "sell"
                else:
                    cash = units * b["close"] * (1 - COST)
                    units = 0.0
        eq.append(units * b["close"] if units else cash)
        pos.append(1 if units else 0)
    return eq, pos, pend, last_sig


def yrs(d0, d1):
    return (date.fromisoformat(d1) - date.fromisoformat(d0)).days / 365.25


def wstats(bars, eq, frm, to):
    i0 = next((i for i, b in enumerate(bars) if b["date"] >= frm), None)
    if i0 is None:
        return None
    i1 = len(bars) - 1
    k = next((i for i, b in enumerate(bars) if b["date"] > to), None)
    if k is not None and k > 0:
        i1 = k - 1
    if i1 <= i0:
        return None
    y = yrs(bars[i0]["date"], bars[i1]["date"])
    ret = eq[i1] / eq[i0]
    peak, dd = float("-inf"), 0.0
    for i in range(i0, i1 + 1):
        peak = max(peak, eq[i])
        dd = min(dd, eq[i] / peak - 1)
    return {"years": y, "total": (ret - 1) * 100, "annual": (ret ** (1 / y) - 1) * 100 if y >= 1 else None, "dd": dd * 100}


def med(a):
    s = sorted(x for x in a if x is not None)
    if not s:
        return None
    n = len(s)
    return s[n // 2] if n % 2 else (s[n // 2 - 1] + s[n // 2]) / 2


def load_json(p):
    return json.load(open(os.path.join(ROOT, p), encoding="utf-8"))


NON_A = re.compile(r"纳指|标普|亚太|日经|德国|法国|黄金|中概|恒生|港股|香港|豆粕|原油|油气")


def l063(bars):
    hs = {x["code"]: x for x in load_json("train/src/data/etfHs300Timing.json")["items"]}
    cy = {x["code"]: x for x in load_json("train/src/data/etfMacdGood.json")["items"]}
    wa = {x["code"]: x for x in load_json("train/src/data/etfWatchPool.json")["items"]}
    names = {x["code"]: x["name"] for x in load_json("scripts/research/etf-strategy-oos/universe.json")["items"]}
    for m in (hs, cy, wa):
        for c, x in m.items():
            names[c] = x["name"]
    bull = ratio_timing(bars["510300"], bars["510880"])
    run = {}
    for code in sorted(names):
        if code in ("510300", "510880", "159915") or code not in bars or len(bars[code]) <= 120:
            continue
        b = bars[code]
        eq, pos, _, _ = timing_gold(b, bull)
        run[code] = (b, eq, pos, [x["close"] / b[0]["close"] for x in b], b[120]["date"])

    def summ(rows):
        return {"n": len(rows), "ruleAnnMed": med([r["rule"] for r in rows]), "holdAnnMed": med([r["hold"] for r in rows]),
                "higher": sum(r["rule"] > r["hold"] for r in rows), "ruleDdMed": med([r["ruleDd"] for r in rows]),
                "holdDdMed": med([r["holdDd"] for r in rows]), "shallower": sum(r["ruleDd"] > r["holdDd"] for r in rows)}

    F0, F1 = "2021-11-29", "2026-11-27"
    five = []
    for code, (b, eq, pos, hold, ready) in run.items():
        frm = ready if ready > F0 else F0
        r, h = wstats(b, eq, frm, F1), wstats(b, hold, frm, F1)
        if not r or r["annual"] is None:
            continue
        grp = "hs" if code in hs else "cyb" if code in cy else "watch" if code in wa else "none"
        five.append({"code": code, "nonA": bool(NON_A.search(names[code])), "group": grp, "full": frm == F0,
                     "rule": r["annual"], "hold": h["annual"], "ruleDd": r["dd"], "holdDd": h["dd"]})
    fy = {"all": summ(five), "aShare": summ([r for r in five if not r["nonA"]]), "nonA": summ([r for r in five if r["nonA"]]),
          "fullFiveYears": summ([r for r in five if r["full"]])}
    segs = [("2019-01-01", "2021-11-29"), ("2021-11-29", "2024-09-23"), ("2024-09-24", "2026-06-30"), ("2026-07-01", "2026-11-27"),
            ("2019-01-01", "2026-11-27"), ("2021-11-29", "2026-11-27")]
    periods = []
    for frm, to in segs:
        rows = []
        for code, (b, eq, pos, hold, ready) in run.items():
            if NON_A.search(names[code]) or ready > frm:
                continue
            r, h = wstats(b, eq, frm, to), wstats(b, hold, frm, to)
            if not r or not h:
                continue
            tot = r["years"] < 1
            rows.append({"rule": r["total"] if tot else r["annual"], "hold": h["total"] if tot else h["annual"], "ruleDd": r["dd"], "holdDd": h["dd"]})
        periods.append(summ(rows))
    return {"fiveYear": fy, "periods": periods}


def main():
    codes = sorted(RAW["fhsp"])
    P = {c: build_p(c) for c in codes}
    snap = json.load(gzip.open(os.path.join(ROOT, "docs/research/etf-timing-periods-2026-11-29/inputs-bars.json.gz")))
    snap = {c: [{"date": d, "open": o, "close": cl} for d, o, cl in rows] for c, rows in snap.items()}
    rep = {"t1": {"qfq": l063(snap), "P": l063({c: P[c] for c in snap})}}
    # T4：2026-11-27 实时读数
    Q = {c: [{"date": b["date"], "open": b["open"], "close": b["close"]} for b in kl(c, 1)] for c in codes}
    uni = [x["code"] for x in load_json("scripts/research/etf-strategy-oos/universe.json")["items"]]
    t4 = {}
    for name, src in (("Q", Q), ("P", P)):
        cut = {c: [b for b in src[c] if "2010-01-01" <= b["date"] <= "2026-11-27"] for c in codes}
        th = ratio_timing(cut["510300"], cut["510880"])
        tc = ratio_timing(cut["159915"], cut["510880"])
        items = {}
        for c in uni:
            b = cut.get(c)
            if not b or len(b) < 150 or b[-1]["date"] != "2026-11-27":
                continue
            items[c] = {}
            for k, t in (("hs", th), ("cyb", tc)):
                _, pos, pend, sig = timing_gold(b, t)
                items[c][k] = [pos[-1] == 1, pend, list(sig) if sig else None]
        t4[name] = {"hs300Bull": th[max(th)], "cybBull": tc[max(tc)], "items": items}
    rep["t4"] = t4
    # K1：510300 对 H00300 逐年 β（P 与 Q）
    l088 = json.load(gzip.open(os.path.join(ROOT, "docs/research/trend-offense-cn-2026-11-30/inputs.json.gz")))
    idx = {r[0]: r[-1] for r in l088["csi_H00300"]}
    k1 = {}
    for name, b in (("P", P["510300"]), ("Q", Q["510300"])):
        by = {}
        for t in range(1, len(b)):
            d, d0 = b[t]["date"], b[t - 1]["date"]
            if d in idx and d0 in idx:
                by.setdefault(d[:4], ([], []))
                by[d[:4]][0].append(idx[d] / idx[d0] - 1)
                by[d[:4]][1].append(b[t]["close"] / b[t - 1]["close"] - 1)
        out = {}
        for y, (x, v) in by.items():
            if len(x) < 60:
                continue
            mx, my = sum(x) / len(x), sum(v) / len(v)
            out[y] = sum((a - mx) * (c - my) for a, c in zip(x, v)) / sum((a - mx) ** 2 for a in x)
        k1[name] = out
    rep["k1"] = k1
    json.dump(rep, open(os.path.join(HERE, "replication.json"), "w"), ensure_ascii=False, indent=1)

    # 与主实现比较
    res = json.load(open(os.path.join(HERE, "results.json"), encoding="utf-8"))
    diffs = []

    def cmp(a, b, path):
        if isinstance(a, bool) or isinstance(b, bool) or a is None or b is None:
            if a != b:
                diffs.append((path, a, b, float("inf")))
            return
        if isinstance(a, (int, float)) and isinstance(b, (int, float)):
            diffs.append((path, a, b, abs(a - b)))

    for v in ("qfq", "P"):
        for g in ("all", "aShare", "nonA", "fullFiveYears"):
            for k, val in rep["t1"][v]["fiveYear"][g].items():
                cmp(val, res["t1"][v]["fiveYear"][g][k], f"t1.{v}.fiveYear.{g}.{k}")
        for i, p in enumerate(rep["t1"][v]["periods"]):
            for k, val in p.items():
                cmp(val, res["t1"][v]["periods"][i][k], f"t1.{v}.periods[{i}].{k}")
    for code, b in rep["k1"]["P"].items():
        cmp(b, res["K1"]["510300"]["P"][code]["beta"], f"k1.P.{code}")
    for code, b in rep["k1"]["Q"].items():
        cmp(b, res["K1"]["510300"]["Q"][code]["beta"], f"k1.Q.{code}")
    # T4：Python 的 Q / P 读数与主实现的 11-27 比较（用主实现记录的「Q≠P」差异清单 + 择时状态）
    s27 = next(s for s in res["t4"]["snapshots"] if s["asOf"] == "2026-11-27")
    cmp(rep["t4"]["Q"]["hs300Bull"], s27["Qtiming"]["hs300Bull"], "t4.Q.hs300Bull")
    cmp(rep["t4"]["P"]["hs300Bull"], s27["Ptiming"]["hs300Bull"], "t4.P.hs300Bull")
    cmp(rep["t4"]["Q"]["cybBull"], s27["Qtiming"]["cybBull"], "t4.Q.cybBull")
    cmp(rep["t4"]["P"]["cybBull"], s27["Ptiming"]["cybBull"], "t4.P.cybBull")
    n_qp = sum(1 for c in rep["t4"]["Q"]["items"] for k in ("hs", "cyb")
               if c in rep["t4"]["P"]["items"] and rep["t4"]["Q"]["items"][c][k] != rep["t4"]["P"]["items"][c][k])
    cmp(n_qp, s27["qVsP"], "t4.qVsP")
    snapfile = json.load(open(os.path.join(ROOT, "data-raw/etf-timing-shadow/2026-11-27.json"), encoding="utf-8"))
    n_ps = 0
    for it in snapfile["items"]:
        p = rep["t4"]["P"]["items"].get(it["code"])
        if not p:
            continue
        for k in ("hs", "cyb"):
            ls = it[k]["lastSignal"]
            if p[k] != [it[k]["holding"], it[k]["pending"], [ls["date"], ls["side"]] if ls else None]:
                n_ps += 1
    cmp(n_ps, s27["pVsSnap"], "t4.pVsSnap")
    worst = max(diffs, key=lambda x: x[3])
    print(f"比较 {len(diffs)} 项，最大差 {worst[3]:.3g}（{worst[0]}）")
    # 主实现的 β 等保留 6 位小数，容差 1e-6；计数字段只允许已解释的并列（588800 在「大涨」段规则与持有回撤完全相同，浮点 1e-15 级差别决定 > 是否成立）
    KNOWN_TIES = {"t1.P.periods[2].shallower": "588800 2024-09-24 至 2026-06-30 规则与持有最大回撤相同（−23.2108%），两实现浮点末位不同"}
    bad = [d for d in diffs if d[3] > 1e-6 and d[0] not in KNOWN_TIES]
    for d in bad[:20]:  # 未解释的不一致
        print("不一致", d)
    fl = [d for d in diffs if d[0] not in KNOWN_TIES]
    print(f"除已解释并列外最大差 {max(d[3] for d in fl):.3g}；未解释不一致 {len(bad)} 项")
    json.dump({"compared": len(diffs), "maxAbsDiffExcludingTies": max(d[3] for d in fl), "knownTies": KNOWN_TIES, "mismatches": [list(d[:3]) for d in bad]},
              open(os.path.join(HERE, "replication-compare.json"), "w"), ensure_ascii=False, indent=1)


if __name__ == "__main__":
    main()
