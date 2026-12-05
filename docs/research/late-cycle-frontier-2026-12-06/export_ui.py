#!/usr/bin/env python3
"""L-130 导出页面数据：results.json + replication.json → src/features/strategy-lab/data/late-cycle-frontier.json。
第二实现不一致（replication.ok 为假）时停止。"""
from __future__ import annotations

import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = ROOT / "src/features/strategy-lab/data/late-cycle-frontier.json"

r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["ok"]:
    raise SystemExit("停止：第二实现不一致")

p2 = lambda x: round(x * 100, 2)  # noqa: E731


def s(d):
    return {"cagr": p2(d["cagr"]), "mdd": p2(d["mdd"]), "sharpe": round(d["sharpe"], 3)}


GATE_LABEL = {
    "D1": "D1 回撤比现行浅 ≥ 3 个百分点", "D2": "D2 年化不低于现行 − 0.5", "D3": "D3 胜过同平均仓位恒定持有",
    "R1": "R1 前后两半", "R2": "R2 信号晚一个月", "R3": "R3 时点安慰剂（p ≤ 0.10/18）",
    "R4": "R4 去掉最好一段危机", "R5": "R5 成本翻倍", "R6": "R6 2015 年起",
}


def gate_text(k, g):
    v = g["value"]
    if k in ("D1", "R4"):
        return f"浅 {p2(v):.2f}"
    if k in ("D2", "D3"):
        return f"{'+' if v >= 0 else '−'}{abs(p2(v)):.2f}"
    if k == "R3":
        return f"p {v:.4f}"
    if k == "R1":
        return "；".join(f"{'前半' if h == 'H1' else '后半'}回撤差 {p2(a):.2f}、年化差 {p2(b):+.2f}" for h, (a, b) in v.items())
    a, b = v
    return f"回撤差 {p2(a):.2f}、年化差 {p2(b):+.2f}"


def cand(k):
    c = r[k]
    return {
        "verdict": c["verdict"], "main": s(c["main"]["C"]), "avgShare": round(c["main"]["C"]["avgShare"] * 100, 1),
        "constCagr": p2(c["main"]["CONST"]["cagr"]),
        "gates": [{"id": g, "label": GATE_LABEL[g], "pass": c["gates"][g]["pass"], "text": gate_text(g, c["gates"][g])}
                  for g in GATE_LABEL],
        "segments": {seg: s(c["segments"][seg]["C"]) for seg in ("s2015", "s2020", "s2023")},
        "placeboP": round(c["gates"]["R3"]["value"], 4),
    }


EXPLORE = [
    ("E1", "lab-heat-more", "行业泡沫只看涨幅（不要加速度）"),
    ("E2", "lab-heat-more", "泡沫行业换成其余行业（不降股票比例）"),
    ("E4", "lab-liquidity", "只用住户 R 区降一档"),
    ("E5", "lab-liquidity", "只用企业 R 区降一档"),
    ("E15", "lab-liquidity", "私人信贷 / GDP 三年增幅高于中位数降一档（Davis-Taylor）"),
    ("E6a", "lab-predictor-zoo-us", "复杂模型（KMZ）单独择时：看多满仓、看空空仓"),
    ("E6b", "lab-predictor-zoo-us", "复杂模型看空时降一档"),
    ("E8", "lab-late-warning", "R 区且跌破十个月均线降两档"),
    ("E13", "lab-late-warning", "R 区阈值改用美国自身历史分位"),
    ("E9", "lab-divergent-late-cycle", "不在 R 区且趋势向上就满仓"),
    ("E10", "lab-radar-vix", "R 区且波动上升降一档"),
    ("E11a", "lab-stale-scoring", "季度数据晚到 6 个月"),
    ("E11b", "lab-stale-scoring", "季度数据不滞后（不可实现的上界）"),
    ("E14", "", "C1 + C2 叠加"),
]

FRONTIER = [
    ("lab-heat-more", "更多过热读数", "Greenwood-Shleifer-You 2019：大涨后平均收益不降、崩盘概率升高；可操作写法是「两年翻倍 + 加速」后卖出该行业。", "确认候选 C2，探索 E1、E2"),
    ("lab-nasdaq-semis", "纳指与半导体过热", "同一规则用于纳指 / SOX；Pástor-Veronesi 2009 说技术革命期泡沫事后可见、事前难测。", "探索 E3（指数层面只有 1–2 次事件）"),
    ("lab-liquidity", "流动性", "前沿说的「流动性」更多指私人信贷周期：Greenwood 等 2022 的 R 区、Baron-Xiong 2017、Davis-Taylor 2019。", "确认候选 C1，探索 E4、E5、E15"),
    ("lab-predictor-zoo-us", "几十个预测变量", "Goyal-Welch-Zafirov 2024：多数变量发表后失效；Kelly 等 2024 复杂模型被 Nagel 2025 指出其实是动量。", "探索 E6、E7；异象预测大盘（Dong 等 2022）缺数据未测"),
    ("lab-late-warning", "牛市后期多维预警", "旧裂缝都是同步指标；R 区是领先的慢变量（三年内危机概率 45%）。", "C1，探索 E8、E13"),
    ("lab-divergent-late-cycle", "预警反过来用", "把同步的裂缝换成领先的 R 区：「不在 R 区且趋势向上就满仓」。", "探索 E9"),
    ("lab-radar-vix", "雷达加利差与 VIX", "波动上升只在大涨背景下才是坏信号（GSY 表 4）；期权崩盘界需要个股期权，本站没有。", "探索 E10"),
    ("lab-stale-scoring", "数据过期不计分", "实时数据文献关心的是修订而不是过期；本轮只能测「晚到」。", "探索 E11；修订版本未测"),
    ("lab-druckenmiller", "德鲁肯米勒核查", "他说的「领涨板块过热」≈ GSY 行业大涨，「流动性」≈ 信贷周期；只能看现在亮不亮。", "描述 E12"),
]


def main():
    ex = r["explore"]
    e12 = ex["E12"]
    latest = [x for x in e12 if x["m"] != "GSY 最新"][-1]
    gsy_latest = [x for x in e12 if x["m"] == "GSY 最新"][0]
    out = {
        "study": "L-130", "date": "2026-12-06", "prereg": "8ec304a6",
        "window": {"start": r["window"][0], "end": r["window"][1]},
        "B": s(r["B"]), "H": s(r["H"]), "bAvgShare": round(r["B"]["avgShare"] * 100, 1),
        "segmentsHB": {k: {"B": s(r["segmentsHB"][k]["B"]), "H": s(r["segmentsHB"][k]["H"])} for k in ("s2015", "s2020", "s2023")},
        "C1": cand("C1"), "C2": cand("C2"),
        "crisis": [{"seg": f"{c['seg'][0] or '窗口初'} → {c['seg'][1]}", "H": p2(c["H"]), "B": p2(c["B"]),
                    "C1": p2(c["C1"]), "C2": p2(r["C2"]["crisis"][i]["C"])}
                   for i, c in enumerate({**x, "C1": x["C"]} for x in r["C1"]["crisis"])],
        "rzSpells": r["rzSpells"],
        "gsyEvents": r["gsyEvents"],
        "explore": [{"id": k, "study": st, "label": lab, "cagr": p2(ex[k]["cagr"]), "mdd": p2(ex[k]["mdd"]),
                     "sharpe": round(ex[k]["sharpe"], 3), "dCagr": p2(ex[k]["dCagr"]), "dMdd": p2(ex[k]["dMdd"]),
                     "d2015Cagr": p2(ex[k]["s2015"]["dCagr"]), "end": ex[k]["window"][1]} for k, st, lab in EXPLORE],
        "e3": {k: {"events": [e["m"] for e in ex["E3"][k]["events"]], "uncond": round(ex["E3"][k]["uncondCrashRate"] * 100, 1),
                   "strat": s({**ex["E3"][k]["strategy"], "sharpe": 0}), "hold": s({**ex["E3"][k]["hold"], "sharpe": 0})}
               for k in ("nasdaq", "sox")},
        "e6": {k: round(v, 3) for k, v in ex["E6desc"].items() if k != "n"},
        "e7": {k: {"avgEx12": p2(v["avgEx12"]), "dd20": round(v["dd20Rate24"] * 100, 1), "n": v["n"]} for k, v in ex["E7"].items()},
        "now": {"m": latest["m"], "rz": latest["rz"], "credB": p2(latest["credB"]), "credH": p2(latest["credH"]),
                "eq3": p2(latest["eq3"]), "hp3": p2(latest["hp3"]), "gsyMonth": gsy_latest["gsyMonth"],
                "gsyExcluded": gsy_latest["gsyExcluded"]},
        "frontier": [{"id": a, "title": b, "text": c, "tested": d} for a, b, c, d in FRONTIER],
        "replication": {"n": rep["n"], "maxDiff": rep["maxDiff"]},
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
    print(OUT)


if __name__ == "__main__":
    main()
