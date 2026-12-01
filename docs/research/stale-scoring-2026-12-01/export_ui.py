#!/usr/bin/env python3
"""L-118 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/stale-scoring.json。

先逐项比对第二实现（Node，生产 scoresAt），任一不一致就拒绝导出。
用法：research-py/.venv/bin/python -I docs/research/stale-scoring-2026-12-01/export_ui.py
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())

PREREG = "888b73533"

# ---------- 与第二实现比对 ----------
pairs = []
if not rep["prodSignalsReproduced"]:
    raise SystemExit("第二实现没能用生产代码复现生产信号，拒绝导出")
pairs += [("tierAgreement", r["replay"]["tierAgreement"], rep["replay"]["tierAgreement"]),
          ("heatAgreement", r["replay"]["heatAgreement"], rep["replay"]["heatAgreement"]),
          ("monthsWithAnyDrop", r["replay"]["monthsWithAnyDrop"], rep["replay"]["monthsWithAnyDrop"])]
for win in ("main", "half1", "half2", "since2015", "lag3", "cost2x"):
    for side in ("B", "C1"):
        for k in ("cagr", "maxDd", "sharpe"):
            pairs.append((f"{win}.{side}.{k}", r["replay"]["perf"][win][side][k], rep["replay"]["perf"][win][side][k]))
for k in ("cellsTier", "cellsHeat", "H_B", "H_C1", "G_B", "G_C1"):
    pairs.append((f"outage.{k}", r["outage"]["all"][k], rep["outage"][k]))
for i, v in rep["outage"]["perIndicator"].items():
    mine = r["outage"]["perIndicator"][i]
    pairs += [(f"outage.{i}.cells", mine["cellsTier"], v["cells"]),
              (f"outage.{i}.G_B", mine["G_B"], v["G_B"]), (f"outage.{i}.G_C1", mine["G_C1"], v["G_C1"])]
max_diff = 0.0
for name, a, b in pairs:
    if (a is None) != (b is None):
        raise SystemExit(f"第二实现不一致：{name} {a} 对 {b}")
    if a is not None:
        d = abs(a - b)
        max_diff = max(max_diff, d)
        if d > 1e-9:
            raise SystemExit(f"第二实现不一致：{name} {a} 对 {b}")

LABEL = {
    "baaChange": "企业债利差半年变化", "pe": "过去 12 个月市盈率", "erp": "股债利差",
    "equityShare": "家庭股票占比", "cashShare": "家庭现金占比", "finraDebtYoy": "融资余额同比",
    "breadth": "行业宽度", "volume": "量价", "epsYoy": "每股盈利同比",
}
FREQ = {"monthly": "月", "quarterly": "季"}


def p1(x):
    return None if x is None else round(x * 100, 1)


def p2(x):
    return round(x * 100, 2)


def perf_row(s):
    return {"cagr": p2(s["cagr"]), "mdd": p2(s["maxDd"]), "sharpe": round(s["sharpe"], 3)}


inputs = json.loads((HERE / "inputs/radar-inputs.json").read_text())["indicators"]
ages = [{"id": i, "label": LABEL[i], "freq": FREQ[inputs[i]["frequency"]], "limit": v["limit"], "maxAge": v["max"],
         "margin": v["limit"] - v["max"], "latest": v["latestObserved"]} for i, v in r["maxAge"].items()]

per = []
for i, v in r["outage"]["perIndicator"].items():
    per.append({"id": i, "label": LABEL[i], "cells": v["cellsTier"],
                "G_B": p1(v["G_B"]), "G_C1": p1(v["G_C1"]), "H_B": p1(v["H_B"]), "H_C1": p1(v["H_C1"])})

A = r["outage"]["all"]
N = r["N"]
R = r["R"]
P = r["replay"]["perf"]
fmt = lambda x: f"{x:.1f}%"
gates = [
    {"id": "N0", "label": "综合策略仓位不变", "pass": N["N0"], "text": "宏观攻守档位不经过雷达计分，逐月相同"},
    {"id": "N1", "label": "回测年化不差于现行 − 0.5", "pass": N["main"]["N1"], "text": f"年化差 {N['main']['dCagrPp']:+.2f} 个百分点"},
    {"id": "N2", "label": "回测回撤不深于现行 3 个百分点以上", "pass": N["main"]["N2"], "text": f"回撤差 {N['main']['dMddPp']:+.2f} 个百分点"},
    {"id": "N3", "label": "热度逐月一致率 ≥ 98%", "pass": N["N3"], "text": f"一致率 {N['N3_heatAgreement'] * 100:.1f}%（646 个月里 {r['replay']['monthsWithAnyDrop']} 个月有指标超期）"},
    {"id": "A1", "label": "数据中断时不明显变差（两项都 ≤ 现行 + 1 个百分点）", "pass": r["outage"]["A1"],
     "text": f"热度错配 {fmt(A['H_C1'] * 100)} 对 {fmt(A['H_B'] * 100)}；档位错配 {fmt(A['G_C1'] * 100)} 对 {fmt(A['G_B'] * 100)}"},
    {"id": "A2", "label": "数据中断时至少一项改善 ≥ 2 个百分点", "pass": r["outage"]["A2"],
     "text": f"热度 {r['outage']['improvementHpp']:+.1f}、档位 {r['outage']['improvementGpp']:+.1f} 个百分点（正数才是改善）"},
    {"id": "R1", "label": "前后两半", "pass": R["R1"]["pass"],
     "text": f"档位错配 1973–1999 起始 {fmt(R['R1']['first']['G_C1'] * 100)} 对 {fmt(R['R1']['first']['G_B'] * 100)}，2000 年后 {fmt(R['R1']['second']['G_C1'] * 100)} 对 {fmt(R['R1']['second']['G_B'] * 100)}"},
    {"id": "R2", "label": "晚一个月", "pass": R["R2"]["pass"], "text": f"年化差 {N['lag3']['dCagrPp']:+.2f}、回撤差 {N['lag3']['dMddPp']:+.2f}"},
    {"id": "R3", "label": "分块自助法显著性", "pass": R["R3"]["pass"], "text": f"改善 {R['R3']['improvementPp']:+.1f} 个百分点，单侧 p = {R['R3']['p']:.3f}（要求 ≤ 0.05）"},
    {"id": "R4", "label": "去掉最有利的一项", "pass": R["R4"]["pass"],
     "text": f"去掉{LABEL[R['R4']['dropped']]}后档位错配 {fmt(R['R4']['rates']['G_C1'] * 100)} 对 {fmt(R['R4']['rates']['G_B'] * 100)}"},
    {"id": "R5", "label": "成本翻倍", "pass": R["R5"]["pass"], "text": f"年化差 {N['cost2x']['dCagrPp']:+.2f}、回撤差 {N['cost2x']['dMddPp']:+.2f}"},
    {"id": "R6", "label": "2015 年起", "pass": R["R6"]["pass"],
     "text": f"2015 年后中断：热度错配 {fmt(R['R6']['outage2015']['H_C1'] * 100)} 对 {fmt(R['R6']['outage2015']['H_B'] * 100)}、档位错配 {fmt(R['R6']['outage2015']['G_C1'] * 100)} 对 {fmt(R['R6']['outage2015']['G_B'] * 100)}；实际重放 2015 年起年化差 {N['since2015']['dCagrPp']:+.2f}"},
]
import re
for g in gates:
    g["text"] = re.sub(r"-(?=\d)", "−", g["text"])
recent = [{"key": k, "label": lab, "H_B": p1(R["R6"][k]["H_B"]), "H_C1": p1(R["R6"][k]["H_C1"]),
           "G_B": p1(R["R6"][k]["G_B"]), "G_C1": p1(R["R6"][k]["G_C1"])}
          for k, lab in (("outage2015", "2015 年起"), ("outage2020", "2020 年起"), ("outage2023", "2023 年起"))]

E = r["explore"]
explore = [
    {"id": "E1", "label": "最长沿用期 × 0.5", "dropMonths": E["E1"]["replay"]["monthsWithAnyDrop"], "heatAgree": p1(E["E1"]["replay"]["heatAgreement"]),
     "cagrB": p2(E["E1"]["perfMain"]["B"]["cagr"]), "cagrC": p2(E["E1"]["perfMain"]["C1"]["cagr"]), "mddB": p2(E["E1"]["perfMain"]["B"]["maxDd"]), "mddC": p2(E["E1"]["perfMain"]["C1"]["maxDd"]),
     "G_B": p1(E["E1"]["outage"]["G_B"]), "G_C1": p1(E["E1"]["outage"]["G_C1"])},
    {"id": "E2", "label": "最长沿用期 × 1.5", "dropMonths": E["E2"]["replay"]["monthsWithAnyDrop"], "heatAgree": p1(E["E2"]["replay"]["heatAgreement"]),
     "cagrB": p2(E["E2"]["perfMain"]["B"]["cagr"]), "cagrC": p2(E["E2"]["perfMain"]["C1"]["cagr"]), "mddB": p2(E["E2"]["perfMain"]["B"]["maxDd"]), "mddC": p2(E["E2"]["perfMain"]["C1"]["maxDd"]),
     "G_B": p1(E["E2"]["outage"]["G_B"]), "G_C1": p1(E["E2"]["outage"]["G_C1"])},
    {"id": "E3", "label": "中断 6 个月", "G_B": p1(E["E3"]["outage"]["G_B"]), "G_C1": p1(E["E3"]["outage"]["G_C1"]),
     "H_B": p1(E["E3"]["outage"]["H_B"]), "H_C1": p1(E["E3"]["outage"]["H_C1"])},
    {"id": "E4", "label": "中断 24 个月", "G_B": p1(E["E4"]["outage"]["G_B"]), "G_C1": p1(E["E4"]["outage"]["G_C1"]),
     "H_B": p1(E["E4"]["outage"]["H_B"]), "H_C1": p1(E["E4"]["outage"]["H_C1"])},
    {"id": "E5", "label": "季度、行业宽度、融资余额再晚 1 个月发布", "dropMonths": E["E5"]["replay"]["monthsWithAnyDrop"], "heatAgree": p1(E["E5"]["replay"]["heatAgreement"])},
    {"id": "E6", "label": "题目示例沿用期：季度 4 个月、月度 2 个月", "dropMonths": E["E6"]["replay"]["monthsWithAnyDrop"], "heatAgree": p1(E["E6"]["replay"]["heatAgreement"]),
     "cagrB": p2(E["E6"]["perfMain"]["B"]["cagr"]), "cagrC": p2(E["E6"]["perfMain"]["C1"]["cagr"]), "mddB": p2(E["E6"]["perfMain"]["B"]["maxDd"]), "mddC": p2(E["E6"]["perfMain"]["C1"]["maxDd"])},
    {"id": "E7", "label": "企业债利差晚一个月可得（生产实时口径）", "dropMonths": E["E7"]["replay"]["monthsWithAnyDrop"], "heatAgree": p1(E["E7"]["replay"]["heatAgreement"])},
]

EXPLORE_KEYS = ("id", "label", "dropMonths", "heatAgree", "cagrB", "cagrC", "mddB", "mddC", "G_B", "G_C1", "H_B", "H_C1")
explore = [{k: e.get(k) for k in EXPLORE_KEYS} for e in explore]

out = {
    "study": "L-118", "date": "2026-12-01", "prereg": PREREG, "verdict": r["verdict"],
    "window": [P["main"]["B"]["from"], P["main"]["B"]["to"]],
    "replay": {"months": r["selfCheck"]["months"], "monthsWithAnyDrop": r["replay"]["monthsWithAnyDrop"],
               "heatAgreement": p1(r["replay"]["heatAgreement"]), "tierAgreement": p1(r["replay"]["tierAgreement"]),
               "B": perf_row(P["main"]["B"]), "C1": perf_row(P["main"]["C1"]),
               "since2015": {"B": perf_row(P["since2015"]["B"]), "C1": perf_row(P["since2015"]["C1"])},
               "since2020": {"B": perf_row(P["since2020"]["B"]), "C1": perf_row(P["since2020"]["C1"])},
               "since2023": {"B": perf_row(P["since2023"]["B"]), "C1": perf_row(P["since2023"]["C1"])}},
    "ages": ages,
    "outage": {"cellsTier": A["cellsTier"], "cellsHeat": A["cellsHeat"], "H_B": p1(A["H_B"]), "H_C1": p1(A["H_C1"]),
               "G_B": p1(A["G_B"]), "G_C1": p1(A["G_C1"]),
               "windowB": round(r["outage"]["windowReturns"]["maeWindowReturnB_pp"], 2),
               "windowC1": round(r["outage"]["windowReturns"]["maeWindowReturnC1_pp"], 2),
               "episodes": r["outage"]["windowReturns"]["episodes"], "perIndicator": per, "recent": recent},
    "gates": gates,
    "failed": [g["id"] for g in gates if not g["pass"]],
    "explore": explore,
    "replication": {"n": len(pairs), "maxDiff": max_diff},
}
dest = ROOT / "src/features/strategy-lab/data/stale-scoring.json"
dest.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(f"已导出 {dest.relative_to(ROOT)}；第二实现比对 {len(pairs)} 个数字，最大差 {max_diff:.1e}")
