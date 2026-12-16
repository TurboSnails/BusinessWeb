#!/usr/bin/env python3
"""L-147 → src/features/strategy-lab/data/multi-factor-combo-cn.json（研究库总览「各市场首选」读，只含汇总数字）。"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
d = json.loads((HERE / "results.json").read_text())
m, g = d["main"], d["gates"]
r = lambda s: {"cagr": round(s["cagr"] * 100, 2), "mdd": round(s["mdd"] * 100, 2)}  # noqa: E731
out = {
    "ledger": "L-147", "asOf": "2026-12-16", "window": d["window"][:2],
    "benchmark": {"label": "持有沪深 300 全收益", **r(m["H"])},
    "current": {"label": "你的规则 ④（择时 + 只认金叉，按沪深 300 近似）", **r(m["R4"])},
    "cands": [
        {"key": "C1", "label": "择时管一半 + 300 / 红利低波各半 + 金债", **r(m["C1"]), "verdict": g["C1"]["verdict"]},
        {"key": "C2", "label": "五月卖出半仓 + 300 / 红利低波各半 + 金债", **r(m["C2"]), "verdict": g["C2"]["verdict"]},
    ],
    "beatsCurrent": any(g[k]["O3"]["pass"] for k in ("C1", "C2")),
}
p = ROOT / "src/features/strategy-lab/data/multi-factor-combo-cn.json"
p.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(p)
