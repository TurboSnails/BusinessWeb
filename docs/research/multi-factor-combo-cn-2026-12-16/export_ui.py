#!/usr/bin/env python3
"""L-147 → src/features/strategy-lab/data/multi-factor-combo-cn.json。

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
    "C1": "C1 择时管一半 × 沪深 300 / 红利低波各半 × 金债",
    "C2": "C2 五月卖出半仓 × 沪深 300 / 红利低波各半 × 金债",
    "R4": "你在用的 ④ 择时 + 只认金叉（按沪深 300 近似）",
    "MIXHOLD": "一直持有沪深 300 / 红利低波各半",
    "LVHOLD": "一直持有红利低波",
    "H": "一直持有沪深 300 全收益",
}
KIND = {"C1": "确认候选", "C2": "确认候选", "R4": "现行", "MIXHOLD": "参照", "LVHOLD": "参照", "H": "基准"}
ORDER = ["C1", "C2", "R4", "MIXHOLD", "LVHOLD", "H"]


def gates(c):
    x = g[c]
    h1, h2 = x["R1"]["detail"]["h1"], x["R1"]["detail"]["h2"]
    return [
        {"id": "O1", "label": "对持有沪深 300：年化多出的 > 回撤加深的", "pass": x["O1"]["pass"], "text": vs(x["O1"])},
        {"id": "O2", "label": "年化最多比持有少 1 个百分点", "pass": bool(x["O2"]), "text": f"{pct(m[c]['cagr'])} 对 {pct(m['H']['cagr'])}"},
        {"id": "O3", "label": "对你在用的 ④ 也要过线", "pass": x["O3"]["pass"], "text": vs(x["O3"])},
        {"id": "R1", "label": "前后两半各自对持有过线", "pass": x["R1"]["pass"], "text": f"前半 {vs(h1['O1'])}；后半 {vs(h2['O1'])}"},
        {"id": "R2", "label": "晚一天执行", "pass": x["R2"]["pass"], "text": f"对持有 {vs(x['R2']['O1'])}；对 ④ {vs(x['R2']['O3'])}"},
        {"id": "R3", "label": "成本翻倍", "pass": x["R3"]["pass"], "text": f"对持有 {vs(x['R3']['O1'])}；对 ④ {vs(x['R3']['O3'])}"},
        {"id": "R4", "label": "只看 2014 年起（红利低波指数发布后）", "pass": x["R4"]["pass"], "text": f"对持有 {vs(x['R4']['O1'])}"},
    ]


EXP = {"M": "五月卖出半仓", "G50": "择时管一半", "G": "择时全进全出"}
EQ = {"MKT": "沪深 300", "LV": "红利低波", "MIX": "两者各半"}
NE = {"CASH": "现金", "BOND": "国债", "GB": "15% 黄金 + 国债"}
DIM = [("exp", "① 仓位", EXP), ("eq", "② 股票放什么", EQ), ("ne", "③ 不放股票的钱", NE)]
marginal = [
    {"dim": dl, "opt": k, "label": lab, **r(d["marginal"][dk][k])}
    for dk, dl, labels in DIM for k, lab in labels.items()
]
cells = [c for c in d["grid"] if c["exp"] != "FULL"]  # FULL（满仓三种股票）是参照
top = max(cells, key=lambda c: c["cagr"])
topLabel = f"{EXP[top['exp']]} × {EQ[top['eq']]} × {NE[top['ne']]}"
passCur = [c for c in cells if c["vsR4"]["pass"]]

segs = [s for s in d["segments"] if not s["name"].startswith("牛")]
COLS = ["H", "R4", "C1", "C2", "LVHOLD"]
cb = d["cbondWindow"]["stats"]
out = {
    "ledger": "L-147", "asOf": "2026-12-16", "window": d["window"][:2],
    "spec": d["spec_sha256"][:8],
    "benchmark": {"label": "持有沪深 300 全收益", **r(m["H"])},
    "current": {"label": "你的规则 ④（择时 + 只认金叉，按沪深 300 近似）", **r(m["R4"])},
    "cands": [
        {"key": "C1", "label": "择时管一半 + 300 / 红利低波各半 + 金债", **r(m["C1"]), "verdict": g["C1"]["verdict"]},
        {"key": "C2", "label": "五月卖出半仓 + 300 / 红利低波各半 + 金债", **r(m["C2"]), "verdict": g["C2"]["verdict"]},
    ],
    "beatsCurrent": any(g[k]["O3"]["pass"] for k in ("C1", "C2")),
    "main": [{"key": k, "label": LABEL[k], "kind": KIND[k], **r(m[k])} for k in ORDER],
    "gates": {c: gates(c) for c in ("C1", "C2")},
    "marginal": marginal,
    "grid": {"cells": len(cells), "top": {"label": topLabel, **r(top), "later": r(top["w14"]), "vsCur": {k: round(v, 2) for k, v in top["vsR4"].items() if k != "pass"}},
             "passCur": len(passCur),
             "passCurRows": [{"label": f"{EXP[c['exp']]} × {EQ[c['eq']]} × {NE[c['ne']]}", **r(c), "later": r(c["w14"])} for c in passCur]},
    "later": {"label": "2014 年起", "rows": [{"key": k, "label": LABEL[k], **r(d["subwindows"]["2014起"][k])} for k in ("H", "R4", "C1", "C2", "LVHOLD")]},
    "crisis": {"cols": COLS, "rows": [{"name": s["name"], "from": s["from"], "to": s["to"], **{k: round(s[k] * 100, 1) for k in COLS}} for s in segs]},
    "cbond": {"from": d["cbondWindow"]["from"], "to": d["cbondWindow"]["to"],
              "rows": [{"key": k, **r(cb[k])} for k in ("H", "CB", "C1", "C1+CB", "C2", "C2+CB") if k in cb]},
}
assert len(out["main"]) == 6 and all(len(v) == 7 for v in out["gates"].values())
assert all(x["later"]["cagr"] < out["later"]["rows"][1]["cagr"] for x in out["grid"]["passCurRows"])  # 2014 年起都不如 ④
assert len(out["crisis"]["rows"]) >= 4 and len(out["cbond"]["rows"]) >= 4
p = ROOT / "src/features/strategy-lab/data/multi-factor-combo-cn.json"
p.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(p)
