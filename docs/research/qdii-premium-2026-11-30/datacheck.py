"""L-112 数据核对（SPEC 冻结前运行；只看单序列质量与溢价 / 申购状态的描述，不算任何做法的收益）。
用法：<venv python> datacheck.py  → 写 DATA-CHECK.json"""
import gzip
import json
import re
from collections import Counter
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
D = json.loads(gzip.open(HERE / "inputs.json.gz").read())
out = {}


def ser(key, col=1):
    return pd.Series({pd.Timestamp(r[0]): r[col] for r in D[key]}).sort_index()


# 1) 东财 vs 腾讯 513500 收盘逐日核对
em, qq = ser("px_513500_em"), ser("px_513500_qq")
c = em.index.intersection(qq.index)
diff = (em[c] - qq[c]).abs()
out["px513500_em_vs_qq"] = {"common_days": len(c), "em_only": len(em.index.difference(qq.index)),
                            "qq_only": len(qq.index.difference(em.index)), "max_abs_diff": float(diff.max()),
                            "days_diff_gt_0.0005": int((diff > 0.0005).sum()),
                            "examples": [[str(d.date()), float(em[d]), float(qq[d])] for d in diff[diff > 0.0005].index[:10]]}

# 2) 分红送配 / 拆分事件
ev = {}
for code in ("513500", "050025", "513100", "160213"):
    ev[code] = [[r[0], r[1], r[2], r[5]] for r in D["nav_" + code] if r[5]]
out["fhsp_events"] = ev


# 3) 申购状态分布与区间
def spans(code):
    rows = D["nav_" + code]
    cnt = Counter(r[3] for r in rows)
    sp, cur = [], None
    for r in rows:
        s = r[3]
        if cur is None or s != cur[0]:
            if cur:
                sp.append(cur)
            cur = [s, r[0], r[0], 1]
        else:
            cur[2] = r[0]
            cur[3] += 1
    sp.append(cur)
    by_year = {}
    for r in rows:
        y = r[0][:4]
        by_year.setdefault(y, Counter())[r[3]] += 1
    return {"counts": dict(cnt), "by_year": {y: dict(v) for y, v in sorted(by_year.items())},
            "spans_non_open": [s for s in sp if s[0] not in ("开放申购",)]}


out["sgzt"] = {code: spans(code) for code in ("050025", "513500", "160213", "513100")}

# 4) 公告标题里的申购限制 / 恢复
pat = re.compile(r"暂停|限制|恢复|大额|限额|调整.*申购")
out["notices"] = {code: [r[:2] for r in D["notice_" + code] if pat.search(r[1]) and "申购" in r[1]]
                  for code in ("050025", "513500", "160213")}


# 5) 溢价描述（场内收盘 ÷ 同估值日单位净值 − 1；月末 = 当月最后一个同时有收盘与同日净值的交易日）
def premium(pxkey, navcode):
    px, nv = ser(pxkey), ser("nav_" + navcode)
    px = px[px.index <= pd.Timestamp("2026-11-27")]
    cm = px.index.intersection(nv.index)
    p = px[cm] / nv[cm] - 1
    pm = p.groupby(p.index.to_period("M")).last()
    # 交易日没有同日净值的天数
    miss = px.index.difference(nv.index)
    res = {"days": len(p), "px_days_without_same_day_nav": len(miss), "first": str(p.index[0].date()),
           "last": str(p.index[-1].date()), "last_value": float(p.iloc[-1]),
           "daily_mean": float(p.mean()), "daily_max": float(p.max()), "daily_max_date": str(p.idxmax().date()),
           "daily_min": float(p.min()), "daily_min_date": str(p.idxmin().date()),
           "monthly_by_year_mean": {str(y): float(v) for y, v in pm.groupby(pm.index.year).mean().items()},
           "monthly_by_year_max": {str(y): float(v) for y, v in pm.groupby(pm.index.year).max().items()},
           "month_end_share_gt": {str(k): float((pm > k / 100).mean()) for k in (2, 3, 5, 8)},
           "last_12_month_ends": {str(k): float(v) for k, v in pm.iloc[-12:].items()}}
    # 拆分检查：相邻日价格比与净值比
    r_px = px / px.shift(1)
    r_nv = nv / nv.shift(1)
    res["px_jumps"] = [[str(d.date()), float(v)] for d, v in r_px[(r_px < 0.7) | (r_px > 1.4)].items()]
    res["nav_jumps"] = [[str(d.date()), float(v)] for d, v in r_nv[(r_nv < 0.7) | (r_nv > 1.4)].items()]
    return res


out["premium_513500"] = premium("px_513500_em", "513500")
out["premium_513100"] = premium("px_513100_qq", "513100")
out["fee_text"] = D["fee_text"]
json.dump(out, open(HERE / "DATA-CHECK.json", "w"), ensure_ascii=False, indent=1)
print(json.dumps({k: v for k, v in out.items() if k not in ("fee_text",)}, ensure_ascii=False, indent=1)[:12000])
