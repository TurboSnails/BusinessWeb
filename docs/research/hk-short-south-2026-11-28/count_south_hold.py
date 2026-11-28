"""南向个股持股（东财 RPT_MUTUAL_STOCK_HOLDRANKS，MUTUAL_TYPE=002，即沪+深港股通合计）：覆盖核对 + 数事件（不算收益）。
用法：python3 -I count_south_hold.py <raw 目录>
只读持股数据（持股数、占已发行股份比例）；不读价格、收益。CLOSE_PRICE / CHANGE_RATE 字段存在于原始文件中，本脚本不读取。
另读 SFC CSV，只用来数「南向持股上升 且 SFC 淡仓下降」两条件同时成立的股票数。"""
import json, os, sys, collections, statistics, glob, csv, math
raw = sys.argv[1]
files = sorted(glob.glob(os.path.join(raw, "em-hold", "20*.json")))
expected = json.load(open(os.path.join(raw, "em-hold", "_dates.json")))
data = [x for f in files for x in json.load(open(f))["data"]]
d = {"data": data}
recs = {}
dups = 0
for x in d["data"]:
    if x.get("MUTUAL_TYPE") != "002": continue
    k = (x["TRADE_DATE"][:10], x["SECURITY_CODE"])
    if k in recs: dups += 1
    recs[k] = (x.get("HOLD_SHARES"), x.get("HOLD_SHARES_RATIO"))
dates = sorted({k[0] for k in recs})
by_date = collections.defaultdict(dict)
for (dt, c), v in recs.items(): by_date[dt][c] = v
n_per_day = [len(by_date[t]) for t in dates]
out = {"files": len(files), "expected_dates": len(expected), "missing_dates": sorted(set(expected) - {os.path.basename(f)[:10] for f in files}), "rows_raw": len(d["data"]), "rows_002": len(recs), "dup_keys": dups, "dates": len(dates), "first": dates[0], "last": dates[-1],
       "stocks_per_day": {"min": min(n_per_day), "median": statistics.median(n_per_day), "max": max(n_per_day)},
       "null_ratio_rows": sum(1 for v in recs.values() if v[1] is None),
       "zero_shares_rows": sum(1 for v in recs.values() if not v[0])}
# 日期间隔（自然日）> 5 的缺口
import datetime as dtm
gaps = []
for a, b in zip(dates, dates[1:]):
    g = (dtm.date.fromisoformat(b) - dtm.date.fromisoformat(a)).days
    if g > 5: gaps.append((a, b, g))
out["gaps_gt5_calendar_days"] = gaps
out["days_by_year"] = dict(sorted(collections.Counter(t[:4] for t in dates).items()))
# 每个月末（最后一个有数据的日子）的 20 个交易日持股比例变化 Δ（百分点）
month_end = {}
for t in dates: month_end[t[:7]] = t
idx = {t: i for i, t in enumerate(dates)}
dist = {}
for m, t in sorted(month_end.items()):
    i = idx[t]
    if i < 20: continue
    t0 = dates[i - 20]
    a, b = by_date[t0], by_date[t]
    xs = [b[c][1] - a[c][1] for c in set(a) & set(b) if a[c][1] is not None and b[c][1] is not None]
    if not xs: continue
    xs.sort()
    dist[m] = {"date": t, "base": t0, "n_matched": len(xs), "n_new": len(set(b) - set(a)), "n_dropped": len(set(a) - set(b)),
               "p20": round(xs[int(0.2 * len(xs))], 3), "median": round(statistics.median(xs), 3), "p80": round(xs[int(0.8 * len(xs))], 3),
               "n_up_ge_1pp": sum(1 for x in xs if x >= 1), "n_down_le_-1pp": sum(1 for x in xs if x <= -1)}
out["monthly_delta20"] = dist
# ---- 与 SFC 淡仓同时看：月末南向 Δ20 > 0 且 SFC 4 周淡仓股数下降（同月最近一个 SFC 周五，且只用已公布——这里只数个数，不涉及执行）
sfc = {}
for f in sorted(glob.glob(os.path.join(raw, "sfc-spr", "*.csv"))):
    with open(f, newline="", encoding="utf-8-sig", errors="replace") as fh:
        rows = list(csv.reader(fh))[1:]
    day = None; m = {}
    for r in rows:
        if len(r) < 5: continue
        try: m[r[1].strip().zfill(5)] = float(r[3].replace(",", ""))
        except ValueError: continue
        dd, mm, yy = r[0].strip().split("/"); day = f"{yy}-{mm}-{dd}"
    if day: sfc[day] = m
sdays = sorted(sfc)
both = {}
for mth, v in dist.items():
    t = v["date"]
    prior = [s for s in sdays if s <= t]
    if len(prior) < 5: continue
    s1, s0 = prior[-1], prior[-5]
    a, b = by_date[v["base"]], by_date[t]
    up = {c for c in set(a) & set(b) if a[c][1] is not None and b[c][1] is not None and b[c][1] - a[c][1] > 0}
    covered = {c for c in up if c in sfc[s1] and c in sfc[s0]}
    down = {c for c in covered if sfc[s1][c] < sfc[s0][c]}
    both[mth] = {"south_up": len(up), "south_up_and_sfc_covered": len(covered), "south_up_and_sfc_short_down": len(down), "sfc_weeks": [s0, s1]}
out["monthly_south_up_sfc_down"] = both
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "count-south-hold.json"), "w"), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in out.items() if k not in ("monthly_delta20", "monthly_south_up_sfc_down")}, ensure_ascii=False, indent=1))
for m in list(dist)[:3] + list(dist)[-3:]: print(m, dist[m], both.get(m))
