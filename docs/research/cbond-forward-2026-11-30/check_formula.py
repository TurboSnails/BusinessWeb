"""L-093 前推口径核对第 1 步：用 L-093 的主实现（run.py / common_data.py，只读 import）导出 2018-01-02 至 2026-11-27 的
月末候选、C1 名单、逐日收盘、票息、最后交易日与终值、现金、中证转债与 C1 日净值，交给 check-formula.mjs 用前推脚本同一份
JS 公式（scripts/lib/cbond-forward.mjs）重排名单、重算净值，逐月逐日对照。

    research-py/.venv/bin/python -I docs/research/cbond-forward-2026-11-30/check_formula.py <输出 fixture.json> <东财转债清单 JSON>

第二个参数是东财 RPT_BOND_CB_LIST 全部列的当前快照（record 脚本 --dump-list 可导出），只用来给「前推资格口径」的
历史近似提供公告日字段（强赎登记日、公告日、摘牌日）。只用 L-093 已用过的数据（2026-11-27 及以前）。
"""
from __future__ import annotations

import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
L093 = HERE.parent / "cbond-double-low-2026-11-30"
sys.path.insert(0, str(L093))
import run as R  # noqa: E402  只读复用 L-093 主实现

D = R.D
CAL = D.cal
TOP = 80  # 每个月按双低值取前 80 只（不看资格）导出逐日收盘，够前推资格口径重排使用


def f(x):
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else float(x)


def main():
    out_path, list_path = Path(sys.argv[1]), Path(sys.argv[2])
    live = {r["SECURITY_CODE"]: r for r in json.loads(list_path.read_text())}
    assert CAL[-1] <= pd.Timestamp("2026-11-27")
    i0, i1 = D.pos[R.START], D.pos[R.END]
    days = [str(d.date()) for d in CAL[i0:i1 + 1]]
    sels = R.selections_for(R.rule_c1)
    nav, _ = R.backtest(sels)
    st_c, st_h = R.stats(nav), R.stats(R.H_NAV)
    # 月现金（夏普用）：上月末 3 个月 Shibor / 12，与 run.stats 相同
    cr = D.cash_rate.resample("ME").last().shift(1) / 12
    rf = {str(k.date())[:7]: f(v) for k, v in cr.items()}

    months, need = [], set()
    for (t, e), sel in zip(R.PTS_M, sels):
        ok = set(D.eligible(t).tolist())
        rows = []
        for j, c in enumerate(D.codes):
            if math.isnan(D.close[t, j]):
                continue
            rows.append([c, f(D.close[t, j]), f(D.prem[t, j]), int(j in ok), [f(x) for x in D.close[t - 5:t + 1, j]]])
        scored = sorted((r for r in rows if r[2] is not None), key=lambda r: (r[1] + r[2], r[0]))
        need.update(r[0] for r in scored[:TOP])
        need.update(D.codes[k] for k in sel)
        months.append({"T": str(CAL[t].date()), "e": str(CAL[e].date()), "rows": rows, "c1": [D.codes[k] for k in sel]})

    snap_list = D.lst
    bonds = {}
    for c in sorted(need):
        j = D.codes.index(c)
        lr = snap_list[c]
        lv = live.get(c, {})
        cp = {days[i - i0]: float(D.cpn[i, j]) for i in range(i0, i1 + 1) if D.cpn[i, j] != 0}
        bonds[c] = {
            "closes": [f(x) for x in D.close[i0:i1 + 1, j]],
            "lb": str(CAL[D.last[j]].date()) if D.last[j] >= 0 else None,
            "aliveEnd": bool(D.alive_end[j]),
            "termAdj": float(D.term_adj[j]),
            "coupons": cp,
            "list": {k: lr.get(k) for k in ("SECURITY_CODE", "LISTING_DATE", "VALUE_DATE", "EXPIRE_DATE", "INTEREST_RATE_EXPLAIN")},
            # 前推资格口径的历史近似：公告类字段取当前清单；简称是当前简称（含事后的「退」），历史上不可用，置空
            "live": {"SECURITY_CODE": c, "SECURITY_NAME_ABBR": "", "LISTING_DATE": lr.get("LISTING_DATE"),
                     "DELIST_DATE": lv.get("DELIST_DATE"), "EXPIRE_DATE": lv.get("EXPIRE_DATE", lr.get("EXPIRE_DATE")),
                     "RECORD_DATE_SH": lv.get("RECORD_DATE_SH"), "NOTICE_DATE_SH": lv.get("NOTICE_DATE_SH"),
                     "EXECUTE_REASON_SH": lv.get("EXECUTE_REASON_SH")},
        }
    fx = {
        "days": days,
        "cash": [f(x) for x in D.cash_daily.values[i0:i1 + 1]],
        "rf": rf,
        "index": [f(x) for x in D.h832.values[i0:i1 + 1]],
        "months": months,
        "bonds": bonds,
        "c1Nav": [f(x) for x in nav.values],
        "c1Stats": {k: st_c[k] for k in ("cagr", "mdd", "sharpe")},
        "hStats": {k: st_h[k] for k in ("cagr", "mdd", "sharpe")},
    }
    assert len(fx["c1Nav"]) == len(days)
    out_path.write_text(json.dumps(fx, ensure_ascii=False, separators=(",", ":")))
    print("months", len(months), "bonds", len(bonds), "C1", {k: round(v, 4) for k, v in fx["c1Stats"].items()}, "H", {k: round(v, 4) for k, v in fx["hStats"].items()})


if __name__ == "__main__":
    main()
