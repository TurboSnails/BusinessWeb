"""L-093 可行性核对（预注册冻结前运行；只计数与核对价格，不计算任何组合 / 指数收益）。

输出 feasibility.json：
- 每年上市 / 摘牌只数；每个月末可入选只数（第 2.2 节资格）；
- 与站内同花顺转债快照（主仓库 data-raw/ths-tab-cbond/history.json，2025-11 起，只读）逐日比较只数、均价、中位溢价率；
- 信用事件转债的最后交易日、L_b 收盘与终值；
- 中证官网与东财 000832 收盘逐日相对差。
用法（worktree 根目录）：.../research-py/.venv/bin/python -I docs/research/cbond-double-low-2026-11-30/feasibility.py
"""
import json
import pathlib
import sys

import numpy as np
import pandas as pd

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from common_data import Data, SUCCESSOR, coupon_schedule  # noqa: E402

D = Data()
out = {}
lst = pd.DataFrame(D.snap["cb_list"])
lst = lst[~lst.SECURITY_CODE.str.startswith("404")]
out["listed_by_year"] = lst.groupby(lst.LISTING_DATE.str[:4]).size().to_dict()
out["delisted_by_year"] = lst.groupby(lst.DELIST_DATE.str[:4]).size().to_dict()
out["bonds_with_daily"] = len(D.codes)
out["daily_missing"] = [c for c in lst.SECURITY_CODE if lst.set_index("SECURITY_CODE").loc[c, "LISTING_DATE"] and c not in D.snap["cb_daily"]]

me = D.month_ends("2017-01", "2026-11")
elig = {}
for i in me:
    e = D.eligible(i)
    px = D.close[i, e]
    pr = D.prem[i, e]
    elig[str(D.cal[i].date())] = {"n": int(len(e)), "median_price": round(float(np.median(px)), 2) if len(e) else None,
                                  "median_premium": round(float(np.median(pr)), 2) if len(e) else None,
                                  "median_double_low": round(float(np.median(px + pr)), 2) if len(e) else None}
out["eligible_month_end"] = elig

# 与同花顺快照核对
ths_path = pathlib.Path("/Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/data-raw/ths-tab-cbond/history.json")
cmp_rows = []
if ths_path.exists():
    ths = json.loads(ths_path.read_text())["days"]
    for r in ths:
        d = pd.Timestamp(r["date"])
        if d not in D.pos:
            continue
        i = D.pos[d]
        alive = np.where((D.first <= i) & ~np.isnan(D.close[i]) & ((D.last >= i) | D.alive_end))[0]
        e = D.eligible(i)
        cmp_rows.append({"date": r["date"], "ths_count": r["count"], "em_listed": int(len(alive)), "em_eligible": int(len(e)),
                         "ths_avg_price": r["avgPrice"], "em_avg_price": round(float(np.nanmean(D.close[i, alive])), 2),
                         "ths_median_premium": r["medianPremium"], "em_median_premium": round(float(np.nanmedian(D.prem[i, alive])), 2)})
out["ths_compare"] = {"days": len(cmp_rows), "rows": cmp_rows[::10] + cmp_rows[-1:],
                      "mean_abs_count_gap": float(np.mean([abs(r["ths_count"] - r["em_listed"]) for r in cmp_rows])) if cmp_rows else None}

# 信用事件转债
ev = []
for c in list(SUCCESSOR) + ["128114", "128044", "128062", "113596"]:
    if c not in D.codes:
        continue
    j = D.codes.index(c)
    lb = D.last[j]
    ev.append({"code": c, "name": D.lst[c]["SECURITY_NAME_ABBR"], "last_trade": str(D.cal[lb].date()) if lb >= 0 else None,
               "close_at_last": float(D.close[lb, j]) if lb >= 0 else None, "terminal_adj": round(float(D.term_adj[j]), 4),
               "successor": SUCCESSOR.get(c), "successor_first": D.first404.get(SUCCESSOR.get(c, ""), None)})
out["credit_events"] = ev

# 000832 两个来源
a = D.h832
b = D.h832_em
rel = (a / b - 1).abs().dropna()
out["idx_000832_cs_vs_em"] = {"days": int(len(rel)), "max_rel_diff": float(rel.max()), "days_gt_1bp": int((rel > 1e-4).sum())}
# 票息解析覆盖率
bad = [c for c in D.codes if not coupon_schedule(D.lst[c])]
out["coupon_parse_failed"] = {"n": len(bad), "of": len(D.codes), "codes": bad[:50]}

(HERE / "feasibility.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(json.dumps({k: v for k, v in out.items() if k not in ("eligible_month_end", "ths_compare")}, ensure_ascii=False, indent=1)[:4000])
print("eligible n by year-end:", {k: v["n"] for k, v in elig.items() if k[5:7] == "12"})
print("ths:", out["ths_compare"]["mean_abs_count_gap"], out["ths_compare"]["rows"][:3])
