#!/usr/bin/env python3
"""把 inputs/ 下六个 Yahoo Finance 日线 JSON 转成 cross/daily.csv，并做数据检查。
仅用标准库。用法: python3 -I cross/build_daily.py  (在项目根目录运行)
"""
import csv, json, math, os, sys
from datetime import datetime, date
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INP = os.path.join(ROOT, "cross", "inputs")
OUT = os.path.join(ROOT, "cross")
SYMBOLS = ["SPY", "QQQ", "IWM", "2800.HK", "510300.SS", "1346.T"]
CUTOFF = date(2026, 11, 30)
ABN = 0.10  # 异常日收益阈值 |r|>10%（只报告，不修改数据）


def load(sym):
    r = json.load(open(os.path.join(INP, sym + ".json")))["chart"]["result"][0]
    tz = ZoneInfo(r["meta"]["exchangeTimezoneName"])
    ts = r["timestamp"]
    cl = r["indicators"]["quote"][0]["close"]
    ac = r["indicators"]["adjclose"][0]["adjclose"]
    assert len(ts) == len(cl) == len(ac)
    raw = [(datetime.fromtimestamp(t, tz).date(), c, a) for t, c, a in zip(ts, cl, ac)]
    return r["meta"], raw


def bad(x):
    return x is None or (isinstance(x, float) and math.isnan(x))


def main():
    rows, report = [], ["# 数据检查（build_daily.py 生成）", ""]
    report.append(f"规则: 交易所本地日期(meta.exchangeTimezoneName); 删除 close 或 adjclose 缺失行; 剔除 >{CUTOFF}; "
                  f"异常日收益阈值 |r|>{ABN:.0%}（仅报告）。")
    report.append("")
    for sym in SYMBOLS:
        meta, raw = load(sym)
        dropped_missing = [d for d, c, a in raw if bad(c) or bad(a)]
        kept = [(d, c, a) for d, c, a in raw if not (bad(c) or bad(a))]
        after_cut = [d for d, _, _ in kept if d > CUTOFF]
        kept = [x for x in kept if x[0] <= CUTOFF]
        dates = [d for d, _, _ in kept]
        dup = len(dates) - len(set(dates))
        unsorted = any(dates[i] >= dates[i + 1] for i in range(len(dates) - 1))
        nonpos = [(d, c, a) for d, c, a in kept if c <= 0 or a <= 0]
        abn = []
        maxgap = (0, None)
        for i in range(1, len(kept)):
            d0, c0, a0 = kept[i - 1]
            d1, c1, a1 = kept[i]
            rc, ra = c1 / c0 - 1, a1 / a0 - 1
            if abs(rc) > ABN or abs(ra) > ABN:
                abn.append(f"{d1} close {rc:+.2%} adj {ra:+.2%}")
            g = (d1 - d0).days
            if g > maxgap[0]:
                maxgap = (g, f"{d0}->{d1}")
        # 原始数据（截断前）最后日期，用于判断 2026-11 是否完整
        raw_last = max(d for d, c, a in raw if not (bad(c) or bad(a)))
        report += [
            f"## {sym} ({meta.get('currency')}, {meta.get('exchangeTimezoneName')})",
            f"- 原始行 {len(raw)}；删缺价 {len(dropped_missing)}：{', '.join(map(str, dropped_missing)) or '无'}",
            f"- 剔除 >{CUTOFF} 行 {len(after_cut)}：{', '.join(map(str, after_cut)) or '无'}；原始最后有效日 {raw_last}",
            f"- 保留 {len(kept)} 行，{dates[0]} 至 {dates[-1]}；重复日期 {dup}；乱序 {unsorted}；非正价 {len(nonpos)}",
            f"- 最大日历间隔 {maxgap[0]} 天 ({maxgap[1]})",
            f"- 异常日收益 {len(abn)} 个：" + ("; ".join(abn) if abn else "无"),
            "",
        ]
        assert dup == 0 and not unsorted and not nonpos, sym
        rows += [(sym, d.isoformat(), repr(float(c)), repr(float(a))) for d, c, a in kept]
    with open(os.path.join(OUT, "daily.csv"), "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["symbol", "date", "close", "adjclose"])
        w.writerows(rows)
    open(os.path.join(OUT, "data_check.md"), "w").write("\n".join(report))
    print("\n".join(report))


if __name__ == "__main__":
    main()
