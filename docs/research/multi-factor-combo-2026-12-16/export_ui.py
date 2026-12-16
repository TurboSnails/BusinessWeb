#!/usr/bin/env python3
"""L-146 → src/features/strategy-lab/data/multi-factor-combo-us.json。

研究库总览「各市场首选」读 benchmark / current / cands / beatsCurrent；
研究卡片（MultiFactorComboStudy.tsx）读其余字段。数字全部来自 results.json，不手抄。
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
d = json.loads((HERE / "results.json").read_text())
m, g = d["main"], d["gates"]


def r(s):
    out = {"cagr": round(s["cagr"] * 100, 2), "mdd": round(s["mdd"] * 100, 2)}
    if "sharpe" in s:
        out["sharpe"] = round(s["sharpe"], 3)
    return out


def pp(v):
    return f"{'−' if v < 0 else '+'}{abs(v):.2f}"


def pct(v):
    return f"{'−' if v < 0 else ''}{abs(v) * 100:.2f}%"


def vs(o):
    return f"Δ年化 {pp(o['dCagr'])} / Δ回撤 {pp(o['dMdd'])}"


LABEL = {
    "C1": "C1 仓位 v2.2 + 回补 × 股票 板块动量 / 低波各半 × 管理期货",
    "C2": "C2 仓位 v2.2 与趋势票平均 + 回补 × 同上 × 管理期货",
    "R2": "你在用的 ① + ③（v2.2 + 谷底回补 + 管理期货）",
    "K2": "K2 v2.2 + 板块动量 + 管理期货（L-077，前推 L-141）",
    "B": "v2.2 单独，降档部分放现金",
    "H": "一直持有标普 500",
}
KIND = {"C1": "确认候选", "C2": "确认候选", "R2": "现行", "K2": "参照", "B": "参照", "H": "基准"}
ORDER = ["C1", "C2", "R2", "K2", "B", "H"]


def gates(c):
    x = g[c]
    h1, h2 = x["R1"]["detail"]["h1"], x["R1"]["detail"]["h2"]
    rows = [
        {"id": "O1", "label": "对持有标普：年化多出的 > 回撤加深的", "pass": x["O1"]["pass"], "text": vs(x["O1"])},
        {"id": "O2", "label": "年化最多比持有少 1 个百分点", "pass": bool(x["O2"]), "text": f"{pct(m[c]['cagr'])} 对 {pct(m['H']['cagr'])}"},
        {"id": "O3", "label": "对你在用的 R2 也要过线", "pass": x["O3"]["pass"], "text": vs(x["O3"])},
        {"id": "R1", "label": "前后两半各自对持有过线", "pass": x["R1"]["pass"], "text": f"前半 {vs(h1['O1'])}；后半 {vs(h2['O1'])}"},
        {"id": "R2", "label": "晚一个月执行", "pass": x["R2"]["pass"], "text": f"对持有 {vs(x['R2']['O1'])}；对 R2 {vs(x['R2']['O3'])}"},
        {"id": "R3", "label": "成本翻倍", "pass": x["R3"]["pass"], "text": f"对持有 {vs(x['R3']['O1'])}；对 R2 {vs(x['R3']['O3'])}"},
    ]
    return rows


EXP = {"V": "v2.2", "VR": "v2.2 + 谷底回补", "T": "只看十个月均线", "A": "v2.2 与趋势票平均", "AR": "平均 + 回补"}
EQ = {"MKT": "宽基", "SEC": "板块动量（12 行业）", "MIX": "板块动量 / 低波各半"}
NE = {"CASH": "现金", "MF": "最多 15% 管理期货"}
DIM = [("exp", "① 仓位", EXP), ("eq", "② 股票放什么", EQ), ("ne", "③ 不放股票的钱", NE)]
marginal = [
    {"dim": dl, "opt": k, "label": lab, **r(d["marginal"][dk][k])}
    for dk, dl, labels in DIM for k, lab in labels.items()
]
cells = [c for c in d["grid"] if c["exp"] != "FULL"]  # 30 格；FULL（满仓三种股票）是参照
assert len(cells) == 30
top = max(cells, key=lambda c: c["cagr"])
topLabel = f"{EXP[top['exp']]} × {EQ[top['eq']]} × {NE[top['ne']]}"
passR2 = [c for c in cells if c["vsR2"]["pass"]]

segs = [s for s in d["segments"] if not s["name"].startswith("牛")]
out = {
    "ledger": "L-146", "asOf": "2026-12-16", "window": d["window"][:2], "months": d["window"][2],
    "spec": d["spec_sha256"][:8],
    "benchmark": {"label": "持有标普 500", **r(m["H"])},
    "current": {"label": "你的规则 ① + ③（v2.2 + 谷底回补 + 管理期货）", **r(m["R2"])},
    "cands": [
        {"key": "C1", "label": "加板块动量 + 低波", **r(m["C1"]), "verdict": g["C1"]["verdict"]},
        {"key": "C2", "label": "再加趋势票", **r(m["C2"]), "verdict": g["C2"]["verdict"]},
    ],
    "beatsCurrent": any(g[k]["O3"]["pass"] for k in ("C1", "C2")),
    "main": [{"key": k, "label": LABEL[k], "kind": KIND[k], **r(m[k])} for k in ORDER],
    "gates": {c: gates(c) for c in ("C1", "C2")},
    "marginal": marginal,
    "grid": {"cells": len(cells), "top": {"label": topLabel, **r(top), "vsCur": {k: round(v, 2) for k, v in top["vsR2"].items() if k != "pass"}},
             "passCur": len(passR2)},
    "later": {"label": "2010-01 至 2026-05", "rows": [{"key": k, "label": LABEL[k], **r(d["post2010"][k])} for k in ("H", "C1", "C2", "R2", "K2")]},
    "crisis": {"cols": ["H", "R2", "C1", "C2", "B"], "rows": [{"name": s["name"], "from": s["from"], "to": s["to"], **{k: round(s[k] * 100, 1) for k in ("H", "R2", "C1", "C2", "B")}} for s in segs]},
    "corrMfMkt": d["corr"]["excessCash"][0][3],
}
assert len(out["main"]) == 6 and all(len(v) == 6 for v in out["gates"].values())
assert out["grid"]["passCur"] >= 1 and len(out["crisis"]["rows"]) >= 5
p = ROOT / "src/features/strategy-lab/data/multi-factor-combo-us.json"
p.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(p)
