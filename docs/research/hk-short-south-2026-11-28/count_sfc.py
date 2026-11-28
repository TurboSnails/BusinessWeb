"""SFC 每周淡仓汇总（Aggregated Reportable Short Positions of Specified Shares）：覆盖核对 + 数事件（不算收益）。
用法：python3 -I count_sfc.py <raw 目录>
只读 SFC CSV；不读任何价格、收益（「价格」只用 SFC 自己给的 HK$ ÷ 股数，用来识别拆合股）。"""
import csv, glob, json, math, os, sys, collections, statistics, hashlib
raw = sys.argv[1]
files = sorted(glob.glob(os.path.join(raw, "sfc-spr", "Short_Position_Reporting_Aggregated_Data_*.csv")))
weeks = []
problems = []
for f in files:
    tag = os.path.basename(f)[-12:-4]
    with open(f, newline="", encoding="utf-8-sig", errors="replace") as fh:
        rows = list(csv.reader(fh))
    head, body = rows[0], [r for r in rows[1:] if r and any(c.strip() for c in r)]
    recs = {}
    dates = set()
    for r in body:
        if len(r) < 5: problems.append((tag, "short row", r)); continue
        try:
            code = r[1].strip().zfill(5); sh = float(r[3].replace(",", "")); hk = float(r[4].replace(",", ""))
        except ValueError:
            problems.append((tag, "parse", r)); continue
        dates.add(r[0].strip())
        if code in recs: problems.append((tag, "dup", code))
        recs[code] = (sh, hk)
    d = sorted(dates)
    iso = None
    if len(d) == 1:
        dd, mm, yy = d[0].split("/"); iso = f"{yy}-{mm}-{dd}"
    else:
        problems.append((tag, "dates", d))
    weeks.append({"file": os.path.basename(f), "date": iso, "tag": tag, "n": len(recs), "header": head, "recs": recs,
                  "sha256": hashlib.sha256(open(f, "rb").read()).hexdigest(), "rows": len(body)})
weeks.sort(key=lambda w: w["date"] or w["tag"])
out = {"n_files": len(weeks), "first": weeks[0]["date"], "last": weeks[-1]["date"], "problems": problems[:50], "n_problems": len(problems)}
out["headers"] = sorted(set(" | ".join(w["header"]) for w in weeks))
# 日期与文件名一致性、间隔
mism = [w["file"] for w in weeks if w["date"] and w["date"].replace("-", "") != w["tag"]]
out["filename_date_mismatch"] = mism
import datetime as dt
gaps = []
for a, b in zip(weeks, weeks[1:]):
    g = (dt.date.fromisoformat(b["date"]) - dt.date.fromisoformat(a["date"])).days
    if not 5 <= g <= 9: gaps.append((a["date"], b["date"], g))
out["non_7day_gaps"] = gaps
# 按年覆盖
by = collections.defaultdict(list)
for w in weeks: by[w["date"][:4]].append(w["n"])
out["coverage_by_year"] = {y: {"weeks": len(v), "stocks_min": min(v), "stocks_median": statistics.median(v), "stocks_max": max(v)} for y, v in sorted(by.items())}
# 覆盖跳变（周间股票数变化 > 50）
out["coverage_jumps"] = [(a["date"], b["date"], a["n"], b["n"]) for a, b in zip(weeks, weeks[1:]) if abs(b["n"] - a["n"]) > 50]
# 合计做空市值（十亿港元）每年末
out["total_short_hkd_bn_year_end"] = {}
for w in weeks:
    out["total_short_hkd_bn_year_end"][w["date"][:4]] = round(sum(v[1] for v in w["recs"].values()) / 1e9, 1)
# ---- 信号侧量：D4 = 匹配股票 4 周做空股数对数变化的截面中位数（拆合股识别后剔除）
def ratio_ok(a, b):
    """返回 log(b_sh/a_sh)；疑似拆合股（价格比偏离 1 超过 1.8 倍且股数比 × 价格比 ≈ 1）或任一为 0 → None"""
    (sa, ha), (sb, hb) = a, b
    if sa <= 0 or sb <= 0 or ha <= 0 or hb <= 0: return None
    pa, pb = ha / sa, hb / sb
    pr, qr = pb / pa, sb / sa
    if (pr > 1.8 or pr < 1 / 1.8) and 0.8 < pr * qr < 1.25: return None
    return math.log(qr)
D4, D4VW = [], []
for i in range(4, len(weeks)):
    a, b = weeks[i - 4]["recs"], weeks[i]["recs"]
    pairs = [(r, a[c][1]) for c in set(a) & set(b) if (r := ratio_ok(a[c], b[c])) is not None]
    xs = [r for r, _ in pairs]
    D4.append((weeks[i]["date"], statistics.median(xs) if len(xs) >= 30 else None, len(xs)))
    wsum = sum(w for _, w in pairs)
    # 主口径：按 t-4 周做空市值加权的平均对数变化（大盘股主导，2017-03 扩容前后口径更接近）
    D4VW.append((weeks[i]["date"], sum(r * w for r, w in pairs) / wsum if len(xs) >= 30 and wsum > 0 else None, len(xs)))
def signal(series, name, definition):
    flags = []
    for i, (d, v, n) in enumerate(series):
        hist = [x[1] for x in series[max(0, i - 156):i] if x[1] is not None]
        if v is None or len(hist) < 104: flags.append((d, None)); continue
        q = sorted(hist)[int(0.9 * len(hist))]
        flags.append((d, v > q))
    e = episodes(flags)
    first_eval = next((d for d, f in flags if f is not None), None)
    ev = [(d, f) for d, f in flags if f is not None]
    out[name] = {"definition": definition, "first_evaluable_week": first_eval, "weeks_evaluable": len(ev),
                 "weeks_flagged": sum(1 for _, f in ev if f), "episodes_gap8": len(e),
                 "by_year_start": dict(sorted(collections.Counter(x[0][:4] for x in e).items())),
                 "episodes_before_2023_11": sum(1 for x in e if x[0] < "2023-11-01"),
                 "episodes_from_2023_11": sum(1 for x in e if x[0] >= "2023-11-01"),
                 "flag_weeks_by_year": dict(sorted(collections.Counter(d[:4] for d, f in ev if f).items())),
                 "list": e}
    # 8 周持续（再次触发重新计时）时处于 50% 仓位的周数占比（周度网格、未计公布滞后；只是仓位计数，不涉及收益）
    hold = 0; red = []
    for d, f in ev:
        hold = 8 if f else max(hold - 1, 0)
        red.append((d, hold > 0))
    for lab, cond in (("main_2014_10_to_2023_10", lambda d: d < "2023-11-01"), ("holdout_2023_11_on", lambda d: d >= "2023-11-01")):
        xs = [r for d, r in red if cond(d)]
        out[name]["reduced_share_" + lab] = round(sum(xs) / len(xs), 3) if xs else None
        out[name]["weeks_" + lab] = len(xs)
def episodes(fl, gap=8):
    eps = []; cur = None; last_i = None
    for i, (d, f) in enumerate(fl):
        if f:
            if cur and i - last_i < gap: cur[1] = d; cur[2] += 1
            else:
                if cur: eps.append(cur)
                cur = [d, d, 1]
            last_i = i
    if cur: eps.append(cur)
    return eps
signal(D4VW, "D4VW_signal", "主口径：匹配股票 4 周做空股数对数变化、按 t-4 周做空市值加权平均；高于自身过去 156 周 90% 分位（至少 104 周历史）；间隔 < 8 周合并为一段")
signal(D4, "D4MED_signal", "对照：同上但取截面中位数")
out["matched_n_by_year_median"] = {y: statistics.median([n for d, v, n in D4 if d[:4] == y]) for y in sorted({d[:4] for d, _, _ in D4})}
# 个股：每周做空市值 / 做空股数 > 0 的股票数（无已发行股数，不算 SI 比率）
json.dump(out, open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "count-sfc.json"), "w"), ensure_ascii=False, indent=1)
# manifest：文件名、日期、行数、sha256
with open(os.path.join(os.path.dirname(os.path.abspath(raw)), "sfc-manifest.csv"), "w") as fh:
    fh.write("file,date,rows,stocks,sha256\n")
    for w in weeks: fh.write(f"{w['file']},{w['date']},{w['rows']},{w['n']},{w['sha256']}\n")
print(json.dumps({k: ({kk: vv for kk, vv in v.items() if kk != "list"} if k.endswith("_signal") else v) for k, v in out.items() if k not in ("problems", "non_7day_gaps")}, ensure_ascii=False, indent=1))
