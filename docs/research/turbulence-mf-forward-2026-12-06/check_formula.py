#!/usr/bin/env python3
"""L-138 核对：Python 复现 L-132 X4 那一格（只读 import L-132 common 与 L-077 modules），
与 JavaScript 前推库（scripts/lib/turbulence-mf-forward.mjs，经 check-formula.mjs）在同一历史数据上逐期对照。

- 湍流 d 与信号：KF 11 板块（L-132 原口径，1936-07 起的 d、1946-06 起的信号）；9 只 SPDR 板块 ETF（前推口径）。
- 组合净值：X4 / B / C2，KF 大盘、AQR 模拟管理期货、KF 现金，1987-01 至 2026-05（逐月）。
- 滚动 36 / 60 个月判定：每个起点的结论。
- 前推记录函数 buildRecord 在历史上的回放（2020-12 起点，ETF 湍流、SPY / DBMF+KMLM / BIL）对 Python 同口径逐月净值。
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
import overlap as O  # noqa: E402  （overlap 只读 import L-132 common / L-077 modules，并核对输入 SHA）

M, D, C = O.M, O.D, O.C


def main():
    kms, K, _, _ = D.extra["kf12"]
    kf_rows = [[m, [float(x) for x in K[j]]] for j, m in enumerate(kms)]
    etf_rows = [[m, [O.ETF[s][m] for s in O.SECTORS]] for m in O.ETF_MS]
    MF_MS = M.months("1987-01", M.MF_END)
    port = {"months": MF_MS, "prev": {t: M.add_month(t, -1) for t in MF_MS}, "w": {t: D.w(t) for t in MF_MS},
            "eq": {t: D.MKT[t] for t in MF_MS}, "mf": {t: D.sleeves["MF"][t] for t in MF_MS}, "cash": {t: D.RF[t] for t in MF_MS}}
    raw = json.loads((HERE / "inputs/etf_month_end.json").read_text())["series"]
    key = {s: s for s in O.SECTORS} | {"SPY": "spy", "DBMF": "dbmf", "KMLM": "kmlm", "BIL": "bil"}
    live_rows = [{"d": m, "final": D.TIER[m], "status": "official", "ruleVersion": "pageFinal"} for m in sorted(D.TIER) if m >= "2020-01"]
    payload = {"kf": {"rows": kf_rows}, "etfRows": etf_rows, "portfolio": port,
               "etf": {"series": {key[s]: rows for s, rows in raw.items()}, "liveRows": live_rows,
                       "generatedAt": "2026-12-06T00:00:00Z", "startReading": "2020-12"}}
    res = subprocess.run(["node", str(HERE / "check-formula.mjs")], input=json.dumps(payload).encode(), capture_output=True,
                         cwd=ROOT, check=True)
    js = json.loads(res.stdout)
    out = {}

    # 1) 湍流
    def cmp_turb(py_d, py_f, js_part):
        dd = max(abs(py_d[m] - js_part["d"][m]) for m in py_d)
        miss = sorted(set(py_d) ^ set(js_part["d"]))
        flip = [m for m in py_f if py_f[m] != js_part["flags"].get(m)]
        return {"nD": len(py_d), "maxAbsDiffD": dd, "monthMismatch": miss, "nFlags": len(py_f),
                "flagMismatch": flip, "flagsOn": sum(py_f.values())}
    out["turbulenceKF"] = cmp_turb(O.TURB_KF, O.FLAG_KF, js["kf"])
    out["turbulenceETF"] = cmp_turb(O.TURB_ETF, O.FLAG_ETF, js["etf"])

    # 2) 组合
    x4, b, c2 = O.portfolios(MF_MS, O.FLAG_KF, D.MKT, D.sleeves["MF"], D.RF)
    py = {"X4": x4, "B": b, "C2": c2}
    out["portfolio"] = {"window": [MF_MS[0], MF_MS[-1]], "months": len(MF_MS)}
    for k in py:
        out["portfolio"][k] = {"maxAbsDiff": max(abs(py[k][t] - js["portfolio"][k][i]) for i, t in enumerate(MF_MS)),
                               "cagrPy": M.cagr([py[k][t] for t in MF_MS]), "cagrJs": M.cagr(js["portfolio"][k]),
                               "mddPy": M.mdd([py[k][t] for t in MF_MS]), "mddJs": M.mdd(js["portfolio"][k])}
    ref = json.loads((ROOT / "docs/research/vol-defense-frontier-2026-12-06/results.json").read_text())["explore"]["X4"]
    out["portfolio"]["vsL132"] = {"X4cagr": abs(out["portfolio"]["X4"]["cagrJs"] - ref["X"]["cagr"]),
                                  "X4mdd": abs(out["portfolio"]["X4"]["mddJs"] - ref["X"]["mdd"]),
                                  "Bcagr": abs(out["portfolio"]["B"]["cagrJs"] - ref["B"]["cagr"]),
                                  "C2cagr": abs(out["portfolio"]["C2"]["cagrJs"] - ref["C2"]["cagr"])}

    # 3) 滚动判定
    out["rolling"] = {}
    for n in (36, 60):
        _, rows = O.rolling(MF_MS, O.FLAG_KF, D.MKT, D.sleeves["MF"], D.RF, n)
        pv = {r["start"]: r["v"] for r in rows}
        jv = js["rolling"][str(n)]["verdicts"]
        out["rolling"][str(n)] = {"starts": len(pv), "tallyJs": js["rolling"][str(n)]["tally"],
                                  "mismatch": [s for s in pv if pv[s] != jv.get(s)]}

    # 4) 前推记录函数的历史回放
    W = M.months("2021-01", "2026-10")
    x4, b, c2 = O.portfolios(W, O.FLAG_ETF, O.ETF["SPY"], O.MF_LIVE, O.ETF["BIL"])
    py = {"X4": x4, "B": b, "C2": c2, "H": {t: O.ETF["SPY"][t] for t in W}}
    jm = {r["t"]: r for r in js["live"]["months"]}
    jr = {r["m"]: r for r in js["live"]["readings"]}
    out["live"] = {"window": [W[0], W[-1]], "monthsJs": len(jm), "monthMismatch": sorted(set(W) ^ set(jm)),
                   "flagMismatch": [m for m in jr if bool(jr[m]["turbulent"]) != O.FLAG_ETF[m]],
                   "maxAbsDiffD": max(abs(jr[m]["d"] - O.TURB_ETF[m]) for m in jr),
                   "maxAbsDiffNet": {k: max(abs(py[k][t] - jm[t]["net"][k]) for t in W if t in jm) for k in py},
                   "summaryJs": js["live"]["summary"]["stats"],
                   "judgementJs": js["live"]["summary"]["judgement"]}
    ok = (not out["turbulenceKF"]["flagMismatch"] and not out["turbulenceETF"]["flagMismatch"]
          and out["turbulenceKF"]["maxAbsDiffD"] < 1e-9 and out["turbulenceETF"]["maxAbsDiffD"] < 1e-9
          and all(out["portfolio"][k]["maxAbsDiff"] < 1e-12 for k in ("X4", "B", "C2"))
          and all(not v["mismatch"] for v in out["rolling"].values())
          and not out["live"]["monthMismatch"] and not out["live"]["flagMismatch"]
          and all(v < 1e-5 for v in out["live"]["maxAbsDiffNet"].values()))
    out["ok"] = ok
    (HERE / "check-formula.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(json.dumps({k: v for k, v in out.items() if k not in ("live",)}, ensure_ascii=False)[:3000])
    print(json.dumps({k: v for k, v in out["live"].items() if k not in ("summaryJs",)}, ensure_ascii=False))
    if not ok:
        raise SystemExit("核对不一致")


if __name__ == "__main__":
    main()
