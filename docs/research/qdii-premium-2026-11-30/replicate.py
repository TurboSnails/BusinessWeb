"""L-112 第二实现（独立写法，不 import run.py）：逐日事件循环 + 份额批次表；场内份额不折算期末口径，
拆分日直接放大持仓；IRR 用二分法。复算标普组 S1 / S2 / S3 / S3-L / S3-free / S3-1万 与纳指组
S1 / S2 / S3 / S3-L / S3-free 的期末财富与 IRR，与 results.json 比较，写 replication.json。"""
import bisect
import gzip
import json
import re
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = json.loads(gzip.open(HERE / "inputs.json.gz").read())

# SPEC 附录 A，按区间重新抄写：(起, 止(不含), 元/日；-1 = 不限)
LIMIT_SPANS = """
2000-01-01 2016-01-13 -1
2016-01-13 2017-07-28 0
2017-07-28 2018-04-26 100000
2018-04-26 2020-01-20 -1
2020-01-20 2020-01-23 1000000
2020-01-23 2020-02-21 10000
2020-02-21 2020-03-02 1000
2020-03-02 2020-03-23 10000
2020-03-23 2020-07-16 100
2020-07-16 2020-08-06 10000
2020-08-06 2020-09-25 500000
2020-09-25 2022-03-29 -1
2022-03-29 2022-04-01 10000000
2022-04-01 2022-05-27 100000
2022-05-27 2022-06-27 1000000
2022-06-27 2022-10-25 10000000
2022-10-25 2023-01-20 30000000
2023-01-20 2024-01-24 -1
2024-01-24 2024-01-26 1000000
2024-01-26 2024-02-05 100000
2024-02-05 2024-04-01 500000
2024-04-01 2024-04-09 100000
2024-04-09 2024-07-05 30000
2024-07-05 2024-07-12 5000
2024-07-12 2024-07-18 1000
2024-07-18 2024-10-14 100
2024-10-14 2024-11-20 1000
2024-11-20 2024-12-10 100
2024-12-10 2025-04-16 0
2025-04-16 2025-05-09 1000
2025-05-09 2025-05-29 5000
2025-05-29 2025-07-02 10000
2025-07-02 2025-07-10 100000
2025-07-10 2025-07-17 50000
2025-07-17 2025-08-05 10000
2025-08-05 2025-08-21 1000
2025-08-21 2025-10-13 100
2025-10-13 2026-04-10 0
2026-04-10 2026-05-11 100
2026-05-11 2099-01-01 0
"""


def d_(s):
    y, m, dd = s.split("-")
    return date(int(y), int(m), int(dd))


SPANS = [(d_(a), d_(b), float(c)) for a, b, c in (ln.split() for ln in LIMIT_SPANS.strip().splitlines())]


def limit_units(x):
    for a, b, c in SPANS:
        if a <= x < b:
            return float("inf") if c < 0 else c / 10000.0
    raise ValueError(x)


def table(key):
    return {d_(r[0]): r for r in RAW[key]}


def events(rows):
    div, spl = {}, {}
    for d, r in rows.items():
        txt = r[5]
        if not txt:
            continue
        a = re.findall(r"每(\d*)份派现金\s*([0-9.]+)", txt)
        b = re.findall(r"(?:折算|拆分|分拆)\s*([0-9.]+)\s*份", txt)
        if a:
            per = int(a[0][0]) if a[0][0] else 1
            div[d] = float(a[0][1]) / per
        if b:
            spl[d] = float(b[0])
    return div, spl


def bisect_irr(flows):
    t0 = flows[0][0]

    def npv(r):
        return sum(a / (1.0 + r) ** ((d - t0).days / 365.0) for d, a in flows)

    lo, hi = -0.5, 0.8
    for _ in range(300):
        mid = (lo + hi) / 2
        if npv(mid) > 0:
            lo = mid
        else:
            hi = mid
    return (lo + hi) / 2


def simulate(px_key, nav_key, otc_key, sub_fee, red_steps, rule, thr=0.03):
    px = {d_(r[0]): r[1] for r in RAW[px_key]}
    nav = table(nav_key)
    otc = table(otc_key)
    _, etf_spl = events(nav)
    odiv, ospl = events(otc)
    end = max(d for d in px if d in nav and d in otc)
    days = sorted(d for d in px if d <= end)
    last_in_month = {}
    for d in days:
        last_in_month[(d.year, d.month)] = d
    inv = {last_in_month[k] for k in last_in_month if (2014, 1) <= k <= (2026, 10)}
    nav_days = sorted(nav)
    otc_days = sorted(otc)
    cal = sorted(set(days) | {d for d in otc_days if d <= end} | set(etf_spl))
    done_spl = set()

    sh = 0.0                 # 场内份额（当期口径）
    lots = []                # 场外批次 [起始日, 份额]
    cash, cash_day = 0.0, None
    flows = []
    order = None             # (成交日, 金额)
    for d in cal:
        if d > end:
            break
        for s_d, k in etf_spl.items():   # 拆分：任何已到期、尚未执行的拆分
            if s_d <= d and s_d not in done_spl:
                sh *= k
                done_spl.add(s_d)
        if d in ospl:
            for l in lots:
                l[1] *= ospl[d]
        if d in odiv and lots:
            tot = sum(l[1] for l in lots)
            lots.append([d, tot * odiv[d] / otc[d][1]])
        if order is not None and order[0] == d:
            lots.append([d, order[1] / (1 + sub_fee) / otc[d][1]])
            order = None
        if d not in inv:
            continue
        flows.append((d, -1.0))
        if cash_day is not None:
            cash *= 1.015 ** ((d - cash_day).days / 365.0)
        cash += 1.0
        cash_day = d
        nv_d = nav_days[bisect.bisect_right(nav_days, d) - 1]
        prem = px[d] / nav[nv_d][1] - 1
        if rule in ("S1", "S2"):
            if rule == "S1" or prem <= thr:
                sh += cash * (1 - 0.00025) / px[d]
                cash = 0.0
            continue
        i0 = bisect.bisect_left(otc_days, d)
        for x in otc_days[i0:i0 + 5]:
            st = otc[x][3]
            if rule in ("S3", "S3-1w"):
                ok = "暂停" not in st
            elif rule == "S3-L":
                ok = "暂停" not in st and "限" not in st
            else:
                ok = True
            if ok:
                amt = cash if rule != "S3-1w" else min(cash, limit_units(x))
                if amt > 0:
                    if x == d:
                        # 当日成交：除息 / 折算已在上面处理
                        lots.append([d, amt / (1 + sub_fee) / otc[d][1]])
                    else:
                        order = (x, amt)
                    cash -= amt
                break
    if cash_day is not None:
        cash *= 1.015 ** ((end - cash_day).days / 365.0)
    val = sh * px[end] * (1 - 0.00025)
    for s, u in lots:
        held = (end - s).days
        fee = next(f for lim, f in red_steps if held < lim)
        val += u * otc[end][1] * (1 - fee)
    val += cash
    flows.append((end, val))
    return val, bisect_irr(flows)


R1 = [(7, 0.015), (730, 0.005), (1095, 0.0025), (10 ** 9, 0.0)]
R2 = [(7, 0.015), (365, 0.005), (730, 0.0025), (10 ** 9, 0.0)]
out, worst = {}, (0.0, 0.0)
main = json.load(open(HERE / "results.json"))
for grp, args, ref, rules in (
        ("sp500", ("px_513500_em", "nav_513500", "nav_050025", 0.0012, R1), main["main"],
         ("S1", "S2", "S3", "S3-L", "S3-free", "S3-1w")),
        ("nasdaq", ("px_513100_qq", "nav_513100", "nav_160213", 0.0015, R2), main["nasdaq"]["results"],
         ("S1", "S2", "S3", "S3-L", "S3-free"))):
    out[grp] = {}
    for rule in rules:
        w, irr = simulate(*args, rule)
        dw = abs(w - ref[rule]["W"])
        di = abs(irr - ref[rule]["IRR"])
        out[grp][rule] = {"W": w, "IRR": irr, "W_main": ref[rule]["W"], "IRR_main": ref[rule]["IRR"],
                          "abs_diff_W": dw, "rel_diff_W": dw / ref[rule]["W"], "abs_diff_IRR": di}
        worst = (max(worst[0], dw / ref[rule]["W"]), max(worst[1], di))
        print(grp, rule, round(w, 6), round(irr * 100, 4), "relW %.2e dIRR %.2e" % (dw / ref[rule]["W"], di))
out["max_rel_diff_W"], out["max_abs_diff_IRR"] = worst
json.dump(out, open(HERE / "replication.json", "w"), ensure_ascii=False, indent=1)
print("max rel W diff %.3e, max IRR diff %.3e" % worst)
