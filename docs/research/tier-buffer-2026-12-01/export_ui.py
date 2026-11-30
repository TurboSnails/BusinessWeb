#!/usr/bin/env python3
"""L-115 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/tier-buffer.json。

第二实现不一致时拒绝导出。用法：research-py/.venv/bin/python -I docs/research/tier-buffer-2026-12-01/export_ui.py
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
if not rep["ok"]:
    raise SystemExit("第二实现不一致，拒绝导出")

PREREG = "5bc2d490"


def p2(x):
    return round(x * 100, 2)


def row(s, extra=()):
    out = {"cagr": p2(s["cagr"]), "mdd": p2(s["mdd"]), "sharpe": round(s["sharpe"], 3)}
    for k in extra:
        if k in s:
            out[k] = round(s[k], 2) if isinstance(s[k], float) else s[k]
    return out


F = r["full"]
keys = ("peak", "trough", "turnoverPerYear", "switchesPerYear", "aba", "costBpPerYear")
main = {k: row(F[k], keys) for k in ("B", "C1", "H", "K1")}
for k in ("B", "C1"):
    main[k]["avgEquity"] = round(F[k]["avgEquity"] * 100, 1)
    main[k]["turnoverPerYear"] = round(F[k]["turnoverPerYear"] * 100, 1)

G = r["gates"]


def gate(gid, label, text, ok):
    return {"id": gid, "label": label, "text": text, "pass": bool(ok)}


def pp(x):
    v = round(x * 100, 2)
    return f"{'+' if v > 0 else '−' if v < 0 else ''}{abs(v):.2f}"


gates = [
    gate("D1", "回撤明显更浅", f"回撤差 {pp(G['D1']['value'])} 个百分点（要求浅 ≥ 3）", G["D1"]["pass"]),
    gate("D2", "年化差不多", f"年化差 {pp(G['D2']['value'])} 个百分点（要求 ≥ −0.5）", G["D2"]["pass"]),
    gate("D3", "不是只降仓位", f"对同平均仓位等比缩放 {pp(G['D3']['value'])} 个百分点（要求 > 0）", G["D3"]["pass"]),
    gate("R1", "前后两半", f"1973–1999 回撤差 {pp(G['R1']['h1']['dMdd'])}、1999–2026 {pp(G['R1']['h2']['dMdd'])}（都要 > 0）", G["R1"]["pass"]),
    gate("R2", "晚一个月", f"回撤差 {pp(G['R2']['dMdd'])}、年化差 {pp(G['R2']['dCagr'])}", G["R2"]["pass"]),
    gate("R3", "随机推迟安慰剂", f"p = {G['R3']['p']:.3f}（要求 ≤ 0.05）", G["R3"]["pass"]),
    gate("R4", "去掉最有利的一段", f"去掉 {G['R4']['segment'][0]}～{G['R4']['segment'][1]} 后回撤差 {pp(G['R4']['dMdd'])}", G["R4"]["pass"]),
    gate("R5", "成本翻倍", f"回撤差 {pp(G['R5']['dMdd'])}、年化差 {pp(G['R5']['dCagr'])}", G["R5"]["pass"]),
    gate("R6", "2015 年起", f"回撤差 {pp(G['R6']['dMdd'])}、年化差 {pp(G['R6']['dCagr'])}", G["R6"]["pass"]),
]

W = r["windows"]
windows = []
for key, label in (("h1", "1973–1999"), ("h2", "1999-12 至 2026-09"), ("r2015", "2015 年起"),
                   ("r2020", "2020 年起"), ("r2023", "2023 年起")):
    w = W[key]
    windows.append({"key": key, "label": label, "B": row(w["B"]), "C1": row(w["C1"]),
                    "switchesB": round(w["switchesB"], 2), "switchesC1": round(w["switchesC1"], 2)})

seg1987 = next(s for s in r["segments"] if s["peak"] == "1987-08")
seg2020 = next(s for s in r["segments"] if s["peak"] == "2020-01")
explore = [{"id": x["id"], "label": x["label"], "cagr": p2(x["cagr"]), "mdd": p2(x["mdd"]),
            "sharpe": round(x["sharpe"], 3), "switchesPerYear": round(x["switchesPerYear"], 2),
            "dCagr": p2(x["dCagr"]), "dMdd": p2(x["dMdd"]), "r2015dMdd": p2(x["r2015"]["dMdd"])} for x in r["explore"]]
daily = {k: {y: v.get(y) for y in ("2024", "2025", "2026")} for k, v in r["dailyFlips"].items()}

out = {
    "study": "L-115", "prereg": PREREG, "date": "2026-12-01", "verdict": r["verdict"], "delta": r["delta"],
    "window": r["window"], "main": main, "gates": gates, "failed": [g["id"] for g in gates if not g["pass"]],
    "windows": windows, "seg1987": {k: p2(seg1987[k]) for k in ("H", "B", "C1")},
    "seg2020": {k: p2(seg2020[k]) for k in ("H", "B", "C1")},
    "placeboP": round(r["placebo"]["p"], 3), "explore": explore, "daily": daily,
    "monthsDiffering": r["monthsDiffering"], "latest": r["latest"],
    "replication": {"n": rep["compared"], "maxDiff": rep["maxAbsDiff"], "p3": round(rep["p3_mine"], 3)},
}
dst = ROOT / "src/features/strategy-lab/data/tier-buffer.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(f"写出 {dst.relative_to(ROOT)}")
