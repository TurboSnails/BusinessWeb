#!/usr/bin/env python3
"""L-084 页面数据：results.json → src/features/strategy-lab/data/offense-defense-rerank.json（百分数两位小数、夏普三位）。

用法：python3 -I docs/research/offense-defense-rerank-2026-11-30/export_ui.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())


def rd(x, n=2):
    return None if x is None else round(x, n)


def met(o):
    return {"ann": rd(o["ann"]), "mdd": rd(o["mdd"]), "sharpe": rd(o["sharpe"], 3)}


rows = []
for x in r["rows"]:
    rows.append({
        "id": x["id"], "study": x["study"], "market": x["market"], "scope": x["scope"], "kind": x["kind"],
        "name": x["name"], "window": x["window"], "ctrlName": x["ctrlName"], "lev": x["lev"],
        "cand": met(x["cand"]), "ctrl": met(x["ctrl"]),
        "dAnn": rd(x["dAnn"]), "dMdd": rd(x["dMdd"]), "dSharpe": rd(x["dSharpe"], 3),
        "cls": x["cls"], "clsNote": x["clsNote"], "orig": x["orig"], "origGate": x["origGate"],
        "caveat": x["caveat"], "flags": x["flags"], "clusters": x["clusters"], "multi": bool(x.get("medDiff")),
    })

out = {
    "study": r["study"], "date": r["date"], "nature": r["nature"], "rule": r["rule"],
    "thresholds": r["thresholds"], "counts": r["counts"], "picks": r["picks"], "runnersUp": r["runnersUp"],
    "notIncluded": r["notIncluded"], "rows": rows,
}
dst = ROOT / "src/features/strategy-lab/data/offense-defense-rerank.json"
head = {k: v for k, v in out.items() if k != "rows"}
text = json.dumps(head, ensure_ascii=False, indent=1)[:-2]  # 去掉末尾的 "\n}"
text += ',\n "rows": [\n' + ",\n".join("  " + json.dumps(x, ensure_ascii=False) for x in rows) + "\n ]\n}\n"
assert json.loads(text) == json.loads(json.dumps(out))  # 一行一条，内容不变
dst.write_text(text)
print("wrote", dst.relative_to(ROOT), len(rows), "rows")
