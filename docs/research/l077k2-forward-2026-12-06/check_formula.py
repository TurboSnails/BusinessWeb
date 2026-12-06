#!/usr/bin/env python3
"""L-141 核对：Python（overlap.py：L-077 modules.run_portfolio + 本研究独立写的 S1 与判定）与
JavaScript 前推库（scripts/lib/l077k2-forward.mjs，经 check-formula.mjs）在同一冻结输入上逐期对照。

1. 9 只板块 ETF 的 12−1 动量与入选（1999-12 至 2026-11 共 324 个信号月）；
2. 板块部分逐月净收益、毛收益与内部换手（2000-01 至 2026-11）；
3. K2 / K1 / B / H 逐月净值：前推口径的拼接回放（2000-01 至 2026-10）与 L-077 原口径（1987-01 至 2026-05），
   并对 L-077 results.json 的 K1 / K2 / B / H 年化与回撤；
4. 第 5 节判定公式的滚动 36 / 60 个月回放，每个起点的结论；
5. 前推记录函数 buildRecord 在 2020-12 起点上的历史回放（SPY / 板块 ETF / DBMF+KMLM / BIL）对 Python 同口径逐月净值
   （前推库把收益存到 6 位小数，容差 1e-5）。
AQR 序列只经标准输入传给 node，不写盘；check-formula.json 只存差值与汇总。

用法：research-py/.venv/bin/python -I check_formula.py
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
sys.path.insert(0, str(HERE))
import overlap as O  # noqa: E402

M, D = O.M, O.D
TOL = 1e-12


def main():
    hold = O.M.months("2000-01", "2026-11")
    MAIN_MS = M.months("1987-01", M.MF_END)
    w = {t: D.w(t) for t in sorted(set(O.SPL_MS) | set(MAIN_MS))}
    sets = {
        "replay": {"months": O.SPL_MS, "w": {t: w[t] for t in O.SPL_MS}, "eq": {t: O.SPY[t] for t in O.SPL_MS},
                   "mf": O.MF_SPL, "cash": O.CASH_SPL},
        "l077": {"months": MAIN_MS, "w": {t: w[t] for t in MAIN_MS}, "sec": {t: O.SEC_KF[t] for t in MAIN_MS},
                 "eq": {t: O.MKT[t] for t in MAIN_MS}, "mf": {t: O.MF_AQR[t] for t in MAIN_MS}, "cash": {t: O.RF[t] for t in MAIN_MS}},
    }
    raw = json.loads((HERE / "inputs/etf_month_end.json").read_text())["series"]
    key = {s: s for s in O.SECTORS} | {"SPY": "spy", "DBMF": "dbmf", "KMLM": "kmlm", "BIL": "bil"}
    live_rows = [{"d": m, "final": D.TIER[m], "status": "official", "ruleVersion": "pageFinal"} for m in sorted(D.TIER) if m >= "2020-01"]
    payload = {"px": {s: O.PX[s] for s in O.SECTORS}, "signalMonths": O.SIG_MS, "holdMonths": hold, "sets": sets,
               "live": {"series": {key[s]: rows for s, rows in raw.items()}, "liveRows": live_rows,
                        "generatedAt": "2026-12-06T00:00:00Z", "startReading": "2020-12"}}
    res = subprocess.run(["node", str(HERE / "check-formula.mjs")], input=json.dumps(payload).encode(), capture_output=True,
                         cwd=ROOT, check=True)
    js = json.loads(res.stdout)
    out = {}

    # 1) 入选
    out["select"] = {"signalMonths": len(O.SIG_MS),
                     "pickMismatch": [m for m in O.SIG_MS if js["select"][m]["picks"] != O.SEL[m][0]],
                     "maxAbsDiffMom": max(abs(a - b) for m in O.SIG_MS for a, b in zip(js["select"][m]["mom"], O.SEL[m][1])),
                     "minGap34": round(min(v[2] for v in O.SEL.values()), 10)}
    # 2) 板块部分
    out["sleeve"] = {"months": len(hold),
                     "maxAbsDiffNet": max(abs(js["sleeve"][t]["net"] - O.SEC_ETF[t]) for t in hold),
                     "maxAbsDiffGross": max(abs(js["sleeve"][t]["gross"] - O.SEC_ETF_GROSS[t]) for t in hold),
                     "maxAbsDiffTurnover": max(abs(js["sleeve"][t]["turnover"] - O.SEC_ETF_TO[t]) for t in hold)}
    # 3) 组合
    py = {"replay": O.portfolios(O.SPL_MS, O.SEC_ETF, O.MF_SPL, O.SPY, O.CASH_SPL),
          "l077": O.portfolios(MAIN_MS, O.SEC_KF, O.MF_AQR, O.MKT, O.RF)}
    out["portfolio"] = {}
    for tag, ms in (("replay", O.SPL_MS), ("l077", MAIN_MS)):
        out["portfolio"][tag] = {"window": [ms[0], ms[-1], len(ms)]}
        for k in ("K2", "K1", "B", "H"):
            out["portfolio"][tag][k] = {
                "maxAbsDiff": max(abs(py[tag][k][t] - js["portfolio"][tag][k][i]) for i, t in enumerate(ms)),
                "cagrJs": M.cagr(js["portfolio"][tag][k]), "mddJs": M.mdd(js["portfolio"][tag][k])}
    ref = json.loads((ROOT / "docs/research/strategy-optimize-2026-11-30/results.json").read_text())["main"]
    out["portfolio"]["l077"]["vsL077results"] = {k: {"cagr": abs(out["portfolio"]["l077"][k]["cagrJs"] - ref[k]["cagr"]),
                                                     "mdd": abs(out["portfolio"]["l077"][k]["mddJs"] - ref[k]["mdd"])}
                                                 for k in ("K2", "K1", "B", "H")}
    # 4) 滚动判定
    out["rolling"] = {}
    for tag, (ms, sec, mf, eq, cash) in {"replay": (O.SPL_MS, O.SEC_ETF, O.MF_SPL, O.SPY, O.CASH_SPL),
                                         "l077": (MAIN_MS, O.SEC_KF, O.MF_AQR, O.MKT, O.RF)}.items():
        for n in (36, 60):
            rows = O.rolling(ms, sec, mf, eq, cash, n)
            pv = {r["start"]: r["v"] for r in rows}
            jv = js["rolling"][tag][str(n)]
            out["rolling"][f"{tag}_{n}"] = {"starts": len(pv), "tally": O.tally(rows),
                                            "mismatch": [s for s in pv if pv[s] != jv.get(s)] + sorted(set(jv) - set(pv))}
    # 5) 前推记录函数的历史回放
    W = M.months("2021-01", "2026-10")
    sec_live, _, _ = O.sec_sleeve(O.ETF, O.SEL, W)
    P = O.portfolios(W, sec_live, O.MF_LIVE, O.SPY, O.ETF["BIL"])
    jm = {r["t"]: r for r in js["live"]["months"]}
    jr = {r["m"]: r for r in js["live"]["readings"]}
    out["live"] = {"window": [W[0], W[-1]], "monthsJs": len(jm), "monthMismatch": sorted(set(W) ^ set(jm)),
                   "readingsJs": [min(jr), max(jr), len(jr)],
                   "pickMismatch": [m for m in jr if jr[m]["picks"] != O.SEL[m][0]],
                   "maxAbsDiffSec": max(abs(sec_live[t] - jm[t]["sec"]) for t in W if t in jm),
                   "maxAbsDiffNet": {k: max(abs(P[k][t] - jm[t]["net"][k]) for t in W if t in jm) for k in ("K2", "K1", "B", "H")},
                   "summaryJs": js["live"]["summary"]["stats"],
                   "judgementJs": js["live"]["summary"]["judgement"]}
    ok = (not out["select"]["pickMismatch"] and out["select"]["maxAbsDiffMom"] < TOL
          and all(out["sleeve"][k] < TOL for k in ("maxAbsDiffNet", "maxAbsDiffGross", "maxAbsDiffTurnover"))
          and all(out["portfolio"][tag][k]["maxAbsDiff"] < TOL for tag in ("replay", "l077") for k in ("K2", "K1", "B", "H"))
          and all(v["cagr"] < 1e-9 and v["mdd"] < 1e-9 for v in out["portfolio"]["l077"]["vsL077results"].values())
          and all(not v["mismatch"] for v in out["rolling"].values())
          and not out["live"]["monthMismatch"] and not out["live"]["pickMismatch"]
          and out["live"]["maxAbsDiffSec"] < 1e-5
          and all(v < 1e-5 for v in out["live"]["maxAbsDiffNet"].values()))
    out["ok"] = ok
    (HERE / "check-formula.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(json.dumps({k: v for k, v in out.items() if k != "live"}, ensure_ascii=False)[:3000])
    print(json.dumps({k: v for k, v in out["live"].items() if k not in ("summaryJs",)}, ensure_ascii=False))
    if not ok:
        raise SystemExit("核对不一致")


if __name__ == "__main__":
    main()
