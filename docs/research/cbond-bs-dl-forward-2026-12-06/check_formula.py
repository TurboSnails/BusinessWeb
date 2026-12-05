"""L-139 前推口径核对第 1 步：只读 import L-137 主实现（cn-select-frontier-2026-12-06/run.py，它又 import L-093 的数据层与回测引擎），
复现探索格 X4「BS 偏离排名与双低排名取平均、最低 20 只」，导出 2017-06-01 至 2026-11-27 的逐日数据与月末名单，交给
check-formula.mjs 用前推脚本同一份 JS 公式（scripts/lib/cbond-bsdl-forward.mjs）重算条款、波动率、理论价、名单与日净值，逐月逐日对照。

    research-py/.venv/bin/python -I docs/research/cbond-bs-dl-forward-2026-12-06/check_formula.py <输出 fixture.json> <东财转债清单 JSON>

第二个参数是东财 RPT_BOND_CB_LIST 全部列的当前快照（`node scripts/cbond-forward-record.mjs --dump-list <file>` 导出），只给「前推资格口径」
的历史近似提供公告日字段与正股代码。只用 L-093 / L-137 已用过的数据（2026-11-27 及以前）。
"""
from __future__ import annotations

import importlib.util
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
L137 = HERE.parent / "cn-select-frontier-2026-12-06"
sys.path.insert(0, str(L137))
_spec = importlib.util.spec_from_file_location("l137run", L137 / "run.py")
R = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(R)  # 只读复用 L-137 主实现
L, D = R.L, R.D
CAL = D.cal


def f(x, nd=None):
    if x is None or (isinstance(x, float) and (math.isnan(x) or math.isinf(x))):
        return None
    x = float(x)
    if isinstance(x, float) and math.isnan(x):
        return None
    return x if nd is None else round(x, nd)


def col(a):
    return [None if not np.isfinite(v) else float(v) for v in a]


def main():
    out_path, list_path = Path(sys.argv[1]), Path(sys.argv[2])
    live = {r["SECURITY_CODE"]: r for r in json.loads(list_path.read_text())}
    assert CAL[-1] <= pd.Timestamp("2026-11-27")
    days = [str(d.date()) for d in CAL]
    i0, i1 = D.pos[L.START], D.pos[L.END]
    pts = L.PTS_M
    x4 = [R.rule_mix(t) for t, _ in pts]
    dl = [L.rule_c1(t) for t, _ in pts]
    nav_x4, _ = L.backtest(x4)
    nav_dl, _ = L.backtest(dl)
    st = {k: L.stats(v) for k, v in (("X4", nav_x4), ("DL", nav_dl), ("H", L.H_NAV))}
    cr = D.cash_rate.resample("ME").last().shift(1) / 12
    rf = {str(k.date())[:7]: f(v) for k, v in cr.items()}
    cpf = pd.DataFrame(L.CONVP).ffill().values

    months = []
    for (t, e), s, sd in zip(pts, x4, dl):
        el = D.eligible(t)
        pool, dev = R.pool_cached(t, True)
        months.append({
            "T": days[t], "e": days[e], "ti": int(t),
            "eligible": [D.codes[k] for k in el],
            "pool": [D.codes[k] for k in pool],
            "dev": [float(x) for x in dev],
            "sigma": {D.codes[k]: f(R.SIGMA[t, k]) for k in el},
            "x4": [D.codes[k] for k in s],
            "dl": [D.codes[k] for k in sd],
        })

    bonds = {}
    for j, c in enumerate(D.codes):
        lr = D.lst[c]
        lv = live.get(c, {})
        cp = {days[i]: float(D.cpn[i, j]) for i in range(len(days)) if D.cpn[i, j] != 0}
        bonds[c] = {
            "close": col(D.close[:, j]), "prem": col(D.prem[:, j]), "cval": col(D.cval[:, j]), "cp": col(cpf[:, j]),
            "lb": days[D.last[j]] if D.last[j] >= 0 else None, "termAdj": float(D.term_adj[j]), "coupons": cp,
            "list": {k: lr.get(k) for k in ("SECURITY_CODE", "LISTING_DATE", "VALUE_DATE", "EXPIRE_DATE", "INTEREST_RATE_EXPLAIN")},
            "stock": str(lr.get("CONVERT_STOCK_CODE") or lv.get("CONVERT_STOCK_CODE") or ""),
            "pyTerms": {"maturity": None if pd.isna(R.MATURITY[j]) else str(pd.Timestamp(R.MATURITY[j]).date()),
                        "redeem": f(R.RED[j]), "trigger": f(R.TRIG[j]), "years": int(R.YRS[j])},
            # 前推资格口径的历史近似：公告类字段取当前清单；简称是当前简称（含事后的「退」），历史上不可用，置空
            "live": {"SECURITY_CODE": c, "SECURITY_NAME_ABBR": "", "LISTING_DATE": lr.get("LISTING_DATE"),
                     "DELIST_DATE": lv.get("DELIST_DATE"), "EXPIRE_DATE": lv.get("EXPIRE_DATE", lr.get("EXPIRE_DATE")),
                     "RECORD_DATE_SH": lv.get("RECORD_DATE_SH"), "NOTICE_DATE_SH": lv.get("NOTICE_DATE_SH"),
                     "EXECUTE_REASON_SH": lv.get("EXECUTE_REASON_SH")},
        }
    fx = {
        "days": days, "i0": int(i0), "i1": int(i1),
        "shibor": col(D.cash_rate.values),
        "cash": col(D.cash_daily.values),
        "rf": rf,
        "index": col(D.h832.values),
        "months": months,
        "bonds": bonds,
        "x4Nav": col(nav_x4.values), "dlNav": col(nav_dl.values),
        "stats": {k: {m: v[m] for m in ("cagr", "mdd", "sharpe")} for k, v in st.items()},
    }
    assert len(fx["x4Nav"]) == i1 - i0 + 1
    out_path.write_text(json.dumps(fx, ensure_ascii=False, separators=(",", ":")))
    print("months", len(months), "bonds", len(bonds), {k: {m: round(x, 4) for m, x in v.items()} for k, v in fx["stats"].items()})


if __name__ == "__main__":
    main()
