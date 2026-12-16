#!/usr/bin/env python3
"""L-146 → src/features/strategy-lab/data/multi-factor-combo-us.json（研究库总览「各市场首选」读，只含汇总数字）。"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
d = json.loads((HERE / "results.json").read_text())
m, g = d["main"], d["gates"]
r = lambda s: {"cagr": round(s["cagr"] * 100, 2), "mdd": round(s["mdd"] * 100, 2)}  # noqa: E731
out = {
    "ledger": "L-146", "asOf": "2026-12-16", "window": d["window"][:2],
    "benchmark": {"label": "持有标普 500", **r(m["H"])},
    "current": {"label": "你的规则 ① + ③（v2.2 + 谷底回补 + 管理期货）", **r(m["R2"])},
    "cands": [
        {"key": "C1", "label": "加板块动量 + 低波", **r(m["C1"]), "verdict": g["C1"]["verdict"]},
        {"key": "C2", "label": "再加趋势票", **r(m["C2"]), "verdict": g["C2"]["verdict"]},
    ],
    "beatsCurrent": any(g[k]["O3"]["pass"] for k in ("C1", "C2")),
}
p = ROOT / "src/features/strategy-lab/data/multi-factor-combo-us.json"
p.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(p)
