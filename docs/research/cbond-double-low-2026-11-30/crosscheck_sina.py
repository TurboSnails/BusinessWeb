"""L-093 数据核对：东方财富逐日收盘 vs 新浪财经转债日线（独立来源），抽样 60 只（含全部信用事件转债）。

只比较价格本身（同日收盘的相对差），不计算任何组合收益。预注册冻结前运行。
用法（worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I \
      docs/research/cbond-double-low-2026-11-30/crosscheck_sina.py
输出 docs/research/cbond-double-low-2026-11-30/crosscheck-sina.json
"""
import gzip
import json
import pathlib
import random
import time

import akshare as ak

HERE = pathlib.Path(__file__).resolve().parent
import sys  # noqa: E402

sys.path.insert(0, str(HERE))
from common_data import load_snapshot  # noqa: E402

snap = load_snapshot()
lst = {r["SECURITY_CODE"]: r for r in snap["cb_list"]}
daily = snap["cb_daily"]
must = ["128100", "123015", "128085", "110072", "123099", "128114", "128044", "128062"]
pool = sorted(c for c, r in lst.items() if c in daily and r["LISTING_DATE"] and r["LISTING_DATE"][:4] >= "2017"
              and not c.startswith("404") and c not in must)
random.seed(20261130)
sample = [c for c in must if c in daily] + random.sample(pool, 60 - len([c for c in must if c in daily]))
out = []
for c in sample:
    r = lst[c]
    sym = ("sh" if r["SECUCODE"].endswith(".SH") else "sz") + c
    try:
        d = ak.bond_cb_daily_sina(symbol=sym)
    except Exception as e:  # noqa: BLE001
        out.append({"code": c, "error": str(e)[:80]})
        time.sleep(3)
        continue
    sina = {str(x): float(y) for x, y in zip(d["date"], d["close"])}
    em = {row[0]: row[1] for row in daily[c] if row[1] is not None and row[0] >= r["LISTING_DATE"][:10]}
    common = sorted(set(sina) & set(em))
    diffs = [abs(em[k] / sina[k] - 1) for k in common if sina[k] > 0]
    big = [k for k in common if sina[k] > 0 and abs(em[k] / sina[k] - 1) > 0.005]
    out.append({"code": c, "name": r["SECURITY_NAME_ABBR"], "em_days": len(em), "sina_days": len(sina), "common": len(common),
                "sina_last": max(sina) if sina else None, "em_last": max(em) if em else None,
                "max_rel_diff": max(diffs) if diffs else None, "days_diff_gt_0p5pct": len(big), "examples": big[:5]})
    print(out[-1], flush=True)
    time.sleep(3)
ok = [o for o in out if "error" not in o]
summary = {"sampled": len(sample), "fetched": len(ok),
           "share_days_diff_gt_0p5pct": sum(o["days_diff_gt_0p5pct"] for o in ok) / max(1, sum(o["common"] for o in ok)),
           "bonds_with_any_gt_0p5pct": sum(1 for o in ok if o["days_diff_gt_0p5pct"] > 0)}
(HERE / "crosscheck-sina.json").write_text(json.dumps({"summary": summary, "bonds": out}, ensure_ascii=False, indent=1) + "\n")
print(summary)
