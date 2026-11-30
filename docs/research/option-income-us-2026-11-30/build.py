#!/usr/bin/env python3
"""L-091 输入整理 + 数据审计（不计算任何收益类统计）。

读 inputs/raw/（SHA 按 MANIFEST.json 核对），写：
- inputs/processed/cboe_month_end.csv：各指数月末水平（两种来源分列：master = 旧站月末总表 1986-06 至 2019-06；
  cdn = 现行日线文件的当月最后一个交易日），以及 Yahoo ^SP500TR 月末水平；
- inputs/processed/daily_put_sptr.csv：PUT 日线（1986–2006 旧站日线表 + 2007 起现行文件）与 Yahoo ^SP500TR 日线；
- inputs/audit.json：覆盖范围、缺失、两种来源在重叠月份的水平差（|log 比|，只作口径核对）。

用法：cd research-py && uv run python -I ../docs/research/option-income-us-2026-11-30/build.py
"""
from __future__ import annotations

import csv
import datetime as dt
import hashlib
import json
import math
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
RAW = HERE / "inputs" / "raw"
OUT = HERE / "inputs" / "processed"
MASTER_COLS = {1: "BXM", 2: "SPTR", 4: "PUT", 5: "CLL", 6: "BXY", 9: "BXMD", 12: "CMBO", 13: "CNDR"}
CDN_T = ["PUT", "BXM", "BXMD", "CNDR", "CMBO", "CLL", "BXY"]
CDN_FROM = {"PUT": "2007-01-03"}  # 之前只有 8 个零星点


def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()


def check_manifest():
    man = json.loads((HERE / "inputs" / "MANIFEST.json").read_text())
    for name, rec in man.items():
        if sha(RAW / name) != rec["sha256"]:
            raise SystemExit(f"停止：{name} SHA 不符")
    return man


def xl_date(v):
    return (dt.date(1899, 12, 30) + dt.timedelta(days=int(v))).isoformat()


def read_master_monthly():
    import xlrd
    s = xlrd.open_workbook(RAW / "cboe_monthend_1986_2019.xls").sheet_by_index(0)
    out = {}
    for r in range(s.nrows):
        v = s.cell_value(r, 0)
        if not isinstance(v, float) or v < 30000:
            continue
        d = xl_date(v)
        row = {}
        for c, k in MASTER_COLS.items():
            x = s.cell_value(r, c)
            if isinstance(x, float) and x > 0:
                row[k] = x
        out[d] = row
    return out


def read_cdn(t):
    out = {}
    with open(RAW / f"{t}_History.csv", newline="") as f:
        rd = csv.reader(f)
        next(rd)
        for rec in rd:
            if not rec or "/" not in rec[0]:
                continue
            m, d, y = (int(x) for x in rec[0].split("/"))
            iso = f"{y:04d}-{m:02d}-{d:02d}"
            if iso < CDN_FROM.get(t, "0000"):
                continue
            out[iso] = float(rec[1])
    return out


def read_put_daily_old():
    import xlrd
    s = xlrd.open_workbook(RAW / "cboe_PUT_daily_1986_2006.xls").sheet_by_index(0)
    out = {}
    for r in range(s.nrows):
        v, x = s.cell_value(r, 0), s.cell_value(r, 1)
        if isinstance(v, float) and v > 30000 and isinstance(x, float):
            out[xl_date(v)] = x
    return out


def read_yahoo(name, field="close"):
    r = json.loads((RAW / f"{name}_yahoo_chart.json").read_text())["chart"]["result"][0]
    off = r["meta"].get("gmtoffset", -18000)
    vals = r["indicators"]["adjclose"][0]["adjclose"] if field == "adjclose" else r["indicators"]["quote"][0]["close"]
    out = {}
    for t, v in zip(r["timestamp"], vals):
        if v is None:
            continue
        out[dt.datetime.fromtimestamp(t + off, dt.timezone.utc).strftime("%Y-%m-%d")] = v
    return out


def month_end(daily):
    last = {}
    for d in sorted(daily):
        last[d[:7]] = (d, daily[d])
    return last


def main():
    man = check_manifest()
    OUT.mkdir(parents=True, exist_ok=True)
    master = read_master_monthly()
    m_months = {}
    for d, row in master.items():
        if d[:7] in m_months:
            raise SystemExit(f"停止：总表同月两行 {d}")
        m_months[d[:7]] = (d, row)
    cdn = {t: read_cdn(t) for t in CDN_T}
    cdn_me = {t: month_end(v) for t, v in cdn.items()}
    sptr = read_yahoo("SP500TR")
    sptr_me = month_end(sptr)
    audit = {"manifest": {k: v["sha256"] for k, v in man.items()}}

    # 月末日期是否为当月最后一个交易日（以 Yahoo ^SP500TR 1988 起与 cdn BXMD 日历为准）
    cal = sorted(set(cdn["BXMD"]))
    cal_me = month_end({d: 1 for d in cal})
    bad = [(m, d, cal_me[m][0]) for m, (d, _) in m_months.items() if m in cal_me and cal_me[m][0] != d]
    audit["master_monthend_not_last_trading_day"] = bad
    audit["master_range"] = [min(m_months), max(m_months), len(m_months)]

    # 重叠月份两种来源的水平差
    diffs = {}
    for k in ["PUT", "BXM", "BXMD", "CNDR", "CMBO", "CLL", "BXY", "SPTR"]:
        src = sptr_me if k == "SPTR" else cdn_me[k]
        both = [m for m in sorted(m_months) if k in m_months[m][1] and m in src]
        if not both:
            diffs[k] = None
            continue
        ld = [abs(math.log(m_months[m][1][k] / src[m][1])) for m in both]
        # 月度变动的差（水平差是否稳定）
        rd = [abs(math.log(m_months[b][1][k] / m_months[a][1][k]) - math.log(src[b][1] / src[a][1])) for a, b in zip(both, both[1:])]
        diffs[k] = {"overlap": [both[0], both[-1], len(both)], "max_abs_log_level_diff": max(ld),
                    "months_level_diff_gt_1bp": sum(x > 1e-4 for x in ld),
                    "max_abs_monthly_change_diff": max(rd) if rd else None,
                    "months_change_diff_gt_1bp": sum(x > 1e-4 for x in rd),
                    "worst_change_months": sorted(((round(x, 6), b) for x, b in zip(rd, both[1:])), reverse=True)[:5]}
    audit["overlap_master_vs_current"] = diffs
    audit["cdn_range"] = {t: [min(v), max(v), len(v)] for t, v in cdn.items()}
    audit["sptr_yahoo_range"] = [min(sptr), max(sptr), len(sptr)]

    # 写月末水平
    allm = sorted(set(m_months) | {m for t in CDN_T for m in cdn_me[t]} | set(sptr_me))
    with (OUT / "cboe_month_end.csv").open("w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        cols = [f"{k}_master" for k in ["PUT", "BXM", "BXMD", "CNDR", "CMBO", "CLL", "BXY", "SPTR"]] + [f"{t}_cdn" for t in CDN_T] + ["SPTR_yahoo"]
        w.writerow(["month"] + cols)
        for m in allm:
            row = [m]
            for k in ["PUT", "BXM", "BXMD", "CNDR", "CMBO", "CLL", "BXY", "SPTR"]:
                row.append(m_months.get(m, (None, {}))[1].get(k, ""))
            for t in CDN_T:
                row.append(cdn_me[t][m][1] if m in cdn_me[t] else "")
            row.append(sptr_me[m][1] if m in sptr_me else "")
            w.writerow(row)

    # 日线：PUT（旧表 + 现行）与 ^SP500TR
    old = read_put_daily_old()
    put_d = dict(old)
    put_d.update(cdn["PUT"])
    jump = min(cdn["PUT"])
    audit["put_daily"] = {"old_range": [min(old), max(old), len(old)], "cdn_first": jump,
                          "old_last_vs_cdn_first": [old[max(old)], cdn["PUT"][jump]]}
    days = sorted(set(put_d) & set(sptr))
    miss_put = [d for d in sptr if d >= "1988-01-04" and d not in put_d]
    audit["put_daily"]["sptr_days_missing_in_put"] = [len(miss_put), miss_put[:20]]
    with (OUT / "daily_put_sptr.csv").open("w", newline="") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["date", "PUT", "SPTR"])
        for d in days:
            w.writerow([d, put_d[d], sptr[d]])
    # 总表日线与旧 PUT 日线 / 现行文件的 PUT 一致性
    import xlrd
    s = xlrd.open_workbook(RAW / "cboe_daily_1986_2019.xls").sheet_by_index(0)
    mism = 0
    n = 0
    for r in range(s.nrows):
        v, x = s.cell_value(r, 0), s.cell_value(r, 4)
        if isinstance(v, float) and v > 30000 and isinstance(x, float):
            d = xl_date(v)
            if d in put_d:
                n += 1
                if abs(math.log(x / put_d[d])) > 1e-4:
                    mism += 1
    audit["master_daily_vs_put_daily"] = {"compared": n, "diff_gt_1bp": mism}
    (HERE / "inputs" / "audit.json").write_text(json.dumps(audit, indent=2, ensure_ascii=False) + "\n")
    print(json.dumps({k: audit[k] for k in audit if k != "manifest"}, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main()
