#!/usr/bin/env python3
"""L-082 页面数据：results.json → src/features/strategy-lab/data/money-credit-cn.json（百分数，两位小数）。

第二实现（replicate-results.json）不一致时拒绝导出。
用法：python3 -I docs/research/money-credit-cn-2026-11-30/export_ui.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replicate-results.json").read_text())
if not rep["ok"]:
    raise SystemExit("第二实现不一致，不导出")

p = lambda x: round(x * 100, 2)
d2 = lambda x: round(x, 2)
pts = lambda x: f"{'+' if x > 0.005 else '−' if x < -0.005 else ''}{abs(x):.2f}"
C, E = r["confirm"], r["explore"]


def row(key, label, kind, s, src):
    return {"key": key, "label": label, "kind": kind, "cagr": p(s["cagr"]), "mdd": p(s["mdd"]), "sharpe": round(s["sharpe"], 3),
            "avgPos": None if src is None else round(src["avg_pos"], 2), "switches": None if src is None else src["switches"]}


main = [
    row("H", "持有沪深 300 全收益", "对照", C["C1"]["H"], None),
    row("C1", "C1 货币环境：M2 增速近 6 个月下降就半仓", "防守型", C["C1"]["C"], C["C1"]),
    row("C1avg", "C1 的同平均仓位恒定持有", "对照", C["C1"]["Bavg"], None),
    row("C2", "C2 信用过热：BIS 信贷缺口 > 10 就半仓", "防守型", C["C2"]["C"], C["C2"]),
    row("C2avg", "C2 的同平均仓位恒定持有", "对照", C["C2"]["Bavg"], None),
    row("E1", "探索 E1：M1−M2 剪刀差近 6 个月下降就半仓", "探索", E["E1_sc_d6"]["C"], E["E1_sc_d6"]),
    row("E4", "探索 E4：M1 增速近 6 个月下降就半仓", "探索", E["E4_m1_d6"]["C"], E["E4_m1_d6"]),
]
main[1]["verdict"] = C["C1"]["verdict"]
main[3]["verdict"] = C["C2"]["verdict"]


def gates(c):
    h1, h2 = c["R1_halves"]
    pl = c["R3_placebo"]
    drop = c["R4_drop_best"]
    return {
        "verdict": c["verdict"],
        "rows": [
            {"id": "D1", "label": "最大回撤比持有浅 ≥ 10 个百分点", "pass": c["D1"], "text": f"{pts(c['D1_diff_pp'])} 个百分点"},
            {"id": "D2", "label": "年化不低于持有 − 1.0 个百分点", "pass": c["D2"], "text": f"{pts(c['D2_diff_pp'])} 个百分点"},
            {"id": "D3", "label": "年化胜过同平均仓位恒定持有", "pass": c["D3"], "text": f"{pts(c['D3_diff_pp'])} 个百分点"},
            {"id": "R1", "label": "前后两半都成立", "pass": c["R1"], "text": f"回撤差 {pts(h1['mdd_diff_pp'])} / {pts(h2['mdd_diff_pp'])}，年化差 {pts(h1['cagr_diff_pp'])} / {pts(h2['cagr_diff_pp'])}"},
            {"id": "R2", "label": "信号晚一个月仍成立", "pass": c["R2"], "text": f"回撤差 {pts(c['R2_lag']['D1_diff_pp'])}，年化差 {pts(c['R2_lag']['D2_diff_pp'])}"},
            {"id": "R3", "label": "时机安慰剂（循环平移 202 次，Holm）", "pass": c["R3"], "text": f"p {pl['p_raw']:.3f}，校正后 {pl['p_holm']:.3f}"},
            {"id": "R4", "label": "去掉防守贡献最大的一段危机", "pass": c["R4"], "text": f"去掉 {drop['dropped']['peak'][:7]} 段后回撤差 {pts(drop['mdd_diff_pp'])}"},
            {"id": "R5", "label": "成本翻倍仍成立", "pass": c["R5"], "text": f"回撤差 {pts(c['R5_cost']['D1_diff_pp'])}，年化差 {pts(c['R5_cost']['D2_diff_pp'])}"},
        ],
    }


eps = []
for i, e in enumerate(C["C1"]["episodes"]):
    eps.append({"peak": e["peak"], "trough": e["trough"], "H": p(e["H_ret"]), "C1": p(e["C_ret"]), "C2": p(C["C2"]["episodes"][i]["C_ret"]),
                "E1": p(E["E1_sc_d6"]["episodes"][i]["C_ret"]), "E4": p(E["E4_m1_d6"]["episodes"][i]["C_ret"])})

EXPL = [
    ("E1_sc_d6", "E1", "剪刀差 6 个月下降 → 半仓", ""),
    ("E2_sc_d12_sf", "E2", "剪刀差 12 个月下降（春节平均）", ""),
    ("E3_sc_level", "E3", "剪刀差为负 → 半仓", ""),
    ("E4_m1_d6", "E4", "M1 增速 6 个月下降", ""),
    ("E5b_m2_d12", "E5", "C1 改看 12 个月", ""),
    ("E6_davis_taylor", "E6", "信贷 / GDP 三年变化高于历史中位数", "2008 年满仓"),
    ("E7_loan_impulse", "E7", "信贷脉冲（新增贷款）为负", "2010 年起"),
    ("E8_tsf_impulse", "E8", "社融脉冲为负", "2017 年起"),
    ("E9b_margin_030", "E9", "两融净加杠杆过快（阈值事后定）", "2010-11 起；原定写法从未触发"),
    ("E10_E1_zero", "E10", "剪刀差信号改为全清", "晚一个月不成立"),
    ("E11b_C1_and_E1", "E11", "M2 与剪刀差同时下降才半仓", ""),
    ("E12_E1_H00906", "E12", "剪刀差信号用在中证 800", "对照持有中证 800"),
    ("E13_E1_report", "E13", "剪刀差信号 2023-11 至 2026-11", "只报告段"),
]
explore = []
for k, i, label, note in EXPL:
    v = E[k]
    pl = v.get("R3_placebo")
    explore.append({"id": i, "label": label, "note": note, "start": v["window"][0][:7], "cagr": p(v["C"]["cagr"]), "hCagr": p(v["H"]["cagr"]),
                    "mdd": p(v["C"]["mdd"]), "hMdd": p(v["H"]["mdd"]), "sharpe": round(v["C"]["sharpe"], 3), "hSharpe": round(v["H"]["sharpe"], 3),
                    "p": None if pl is None else round(pl["p_raw"], 3)})

out = {
    "study": "L-082", "date": "2026-11-30", "prereg": "cf764d64",
    "window": {"start": "2005-02", "end": "2023-10"},
    "main": main,
    "gates": {"C1": gates(C["C1"]), "C2": gates(C["C2"])},
    "episodes": eps,
    "explore": explore,
    "placebo": {"C1median": d2(C["C1"]["R3_placebo"]["S_q10_50_90"][1]), "E1median": d2(E["E1_sc_d6"]["R3_placebo"]["S_q10_50_90"][1]),
                "E1p": round(E["E1_sc_d6"]["R3_placebo"]["p_raw"], 3), "E4p": round(E["E4_m1_d6"]["R3_placebo"]["p_raw"], 3)},
    "e1": {"dropBest": d2(E["E1_sc_d6"]["R4_drop_best"]["mdd_diff_pp"]), "h2Mdd": d2(E["E1_sc_d6"]["R1_halves"][1]["mdd_diff_pp"]),
           "reportCagr": p(E["E13_E1_report"]["C"]["cagr"]), "reportH": p(E["E13_E1_report"]["H"]["cagr"])},
    "replication": {"maxDiff": rep["max_abs_diff"], "fields": rep["fields"]},
}
dst = ROOT / "src/features/strategy-lab/data/money-credit-cn.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
print("written", dst)
