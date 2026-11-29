#!/usr/bin/env python3
"""L-080 页面数据：results.json → src/features/strategy-lab/data/option-sentiment-us.json（百分数，两位小数）。

只在第二实现一致（replication.json ok）时导出。
用法：research-py/.venv/bin/python -I docs/research/option-sentiment-us-2026-11-30/export_ui.py
"""
import json
import re
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["ok"]:
    raise SystemExit("第二实现不一致，不导出")

p = lambda x: None if x is None else round(x * 100, 2)  # noqa: E731

main = {}
for n in ["C1", "C2", "B", "H"]:
    s = r["main"][n]
    main[n] = {"cagr": p(s["cagr"]), "mdd": p(s["mdd"]), "sharpe": round(s["sharpe"], 3), "avgEquity": round(s["avgEquity"], 3),
               "pre2010": p(s["pre2010"]), "post2010": p(s["post2010"]), "ddPeak": s["ddPeak"], "ddTrough": s["ddTrough"]}
const = {n: {"cagr": p(r["main"][f"CONST_{n}"]["cagr"]), "mdd": p(r["main"][f"CONST_{n}"]["mdd"]),
             "avgEquity": round(r["main"][f"CONST_{n}"]["avgEquity"], 3)} for n in ["C1", "C2"]}

gates = {}
for n in ["C1", "C2"]:
    g = r["gates"][n]
    gates[n] = {"verdict": g["verdict"], "failed": g["failed"],
                "rows": [{"id": x["id"], "label": x["label"], "pass": x["pass"], "text": re.sub(r"(?<!\d)-(?=\d)", "−", x["text"])} for x in g["rows"]]}
    for x in g["rows"]:
        if x["id"] == "R3":
            gates[n]["placeboP"] = round(x["p"], 4)
            gates[n]["placeboHolm"] = round(x["pHolm"], 4)

reg = r["report"]["regressions"]
regressions = [
    {"key": "VRP-pre", "label": "VRP，1990–2007（原论文样本）", **{k: round(reg["VRP"]["btz"][k], 3) for k in ("t", "r2", "perSd")}, "n": reg["VRP"]["btz"]["n"]},
    {"key": "VRP-post", "label": "VRP，2008–2026（论文发表后）", **{k: round(reg["VRP"]["post"][k], 3) for k in ("t", "r2", "perSd")}, "n": reg["VRP"]["post"]["n"]},
    {"key": "SKEW", "label": "SKEW，1990–2026", **{k: round(reg["SKEW"]["full"][k], 3) for k in ("t", "r2", "perSd")}, "n": reg["SKEW"]["full"]["n"]},
    {"key": "TS", "label": "VIX ÷ VIX3M，2007–2026", **{k: round(reg["TS"]["full"][k], 3) for k in ("t", "r2", "perSd")}, "n": reg["TS"]["full"]["n"]},
]
crises = [{"label": c["label"], **{k: p(c[k]) for k in ("H", "B", "C1", "C2")}} for c in r["report"]["crises"]]
runs = [{"first": x["first"], "last": x["last"], "n": x["n"], "avgW": round(x["avgW"], 2), "mkt": p(x["mkt"]), "rel": p(x["c1OverB"])}
        for x in r["report"]["refillRuns"]]
explore = [{"id": e["id"], "label": e["label"], "window": e["window"], "cagr": p(e["cagr"]), "mdd": p(e["mdd"]),
            "sharpe": round(e["sharpe"], 3), "dB": p(e["dB"]), "dH": p(e["dH"]), "dMdd": p(e["dMdd"])} for e in r["explore"]]
x12 = r["report"]["x12Followup"]
out = {
    "study": "L-080", "date": "2026-11-30", "prereg": "46465686",
    "window": r["window"], "main": main, "const": const, "gates": gates,
    "refill": {"months": r["report"]["refill"]["months"], "runs": len(runs), "avgW": round(r["report"]["refill"]["avgWInRefill"], 2)},
    "runs": runs, "crises": crises, "regressions": regressions, "explore": explore,
    "x12": {"bindingCuts": sum(c["binding"] for c in x12["cutMonths"]), "cuts": len(x12["cutMonths"]),
            "placeboP": round(x12["placeboMddP"], 3)},
    "replicationMaxDiff": rep["maxDiff"], "replicationN": rep["n"],
}
dst = ROOT / "src/features/strategy-lab/data/option-sentiment-us.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("wrote", dst.relative_to(ROOT))
