#!/usr/bin/env python3
"""L-096 页面数据：results.json → src/features/strategy-lab/data/calendar-cn.json（百分数，两位小数）。

第二实现（replication.json）不一致时拒绝导出。
用法：python3 -I docs/research/calendar-cn-2026-11-30/export_ui.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())["compare"]
if not rep["ok"]:
    raise SystemExit("第二实现不一致，不导出")

p = lambda x: round(x * 100, 2)
pts = lambda x: f"{'+' if x > 0.00005 else '−' if x < -0.00005 else ''}{abs(x) * 100:.2f}"
C1, C2, HOLD = r["C1"], r["C2"], r["hold"]
H = HOLD["H00300"]


def s(m, avg=None):
    return {"cagr": p(m["cagr"]), "mdd": p(m["mdd"]), "sharpe": round(m["sharpe"], 3), "avgPos": avg}


main = [
    {"key": "H", "label": "一直持有沪深 300 全收益", "kind": "对照", **s(H["main"], 1.0)},
    {"key": "C1", "label": "C1 五月卖出：5–10 月只拿一半", "kind": "防守型", **s(C1["periods"]["main"], round(C1["wbar"], 3))},
    {"key": "Bavg", "label": "C1 的同平均仓位恒定持有", "kind": "对照", **s(C1["bavg"], round(C1["wbar"], 3))},
    {"key": "C2", "label": "C2 春节前后各 3 个交易日换成中证 1000", "kind": "进攻型", **s(C2["periods"]["main"], 1.0)},
    {"key": "H852", "label": "一直持有中证 1000 全收益（参考）", "kind": "参考", **s(HOLD["H00852"]["main"], 1.0)},
]

PER = [("h1", "前半 2005–2015"), ("h2", "后半 2016 年起"), ("r6", "2015 年起（近期门槛）"), ("y2020", "2020 年起（只报告）"), ("y2023", "2023 年起（只报告）")]
periods = [{"key": k, "label": lab,
            "H": {"cagr": p(H[k]["cagr"]), "mdd": p(H[k]["mdd"])},
            "C1": {"cagr": p(C1["periods"][k]["cagr"]), "mdd": p(C1["periods"][k]["mdd"])},
            "C2": {"cagr": p(C2["periods"][k]["cagr"]), "mdd": p(C2["periods"][k]["mdd"])}} for k, lab in PER]

g1, g2 = C1["gates"], C2["gates"]
h1, h2 = g1["R1"]["value"]
gates_c1 = [
    {"id": "D1", "label": "最大回撤比持有浅 ≥ 10 个百分点", "pass": g1["D1"]["pass"], "text": f"{pts(g1['D1']['value'])} 个百分点"},
    {"id": "D2", "label": "年化不低于持有 − 1 个百分点", "pass": g1["D2"]["pass"], "text": f"{pts(g1['D2']['value'])} 个百分点"},
    {"id": "D3", "label": "年化胜过同平均仓位恒定持有", "pass": g1["D3"]["pass"], "text": f"{pts(g1['D3']['value'])} 个百分点"},
    {"id": "R1", "label": "前后两半都成立", "pass": g1["R1"]["pass"], "text": f"回撤差 {pts(h1['mdd_diff'])} / {pts(h2['mdd_diff'])}，年化差 {pts(h1['cagr_diff'])} / {pts(h2['cagr_diff'])}"},
    {"id": "R2", "label": "晚一个月（6–11 月半仓）", "pass": g1["R2"]["pass"], "text": f"回撤差 {pts(g1['R2']['value']['mdd_diff'])}，年化差 {pts(g1['R2']['value']['cagr_diff'])}"},
    {"id": "R3", "label": "924 种「任选 6 个月半仓」里排名（Holm）", "pass": g1["R3"]["pass"], "text": f"第 {g1['R3']['value']['rank']} 名，p {g1['R3']['value']['p']:.3f}，校正后 {g1['R3']['value']['holm']:.3f}"},
    {"id": "R4", "label": "去掉防守最多的一段大跌", "pass": g1["R4"]["pass"], "text": f"去掉 {g1['R4']['value']['removed'][0][:7]} 段后回撤差 {pts(g1['R4']['value']['mdd_diff'])}"},
    {"id": "R5", "label": "成本翻倍", "pass": g1["R5"]["pass"], "text": f"回撤差 {pts(g1['R5']['value']['mdd_diff'])}，年化差 {pts(g1['R5']['value']['cagr_diff'])}"},
    {"id": "R6", "label": "2015 年起仍成立", "pass": g1["R6"]["pass"], "text": f"回撤差 {pts(g1['R6']['value']['mdd_diff'])}，年化差 {pts(g1['R6']['value']['cagr_diff'])}"},
]
a1, a2 = g2["R1"]["value"]
gates_c2 = [
    {"id": "O1", "label": "年化比持有多 ≥ 2 个百分点", "pass": g2["O1"]["pass"], "text": f"{pts(g2['O1']['value'])} 个百分点"},
    {"id": "O2", "label": "最大回撤不比持有深超过 3 个百分点", "pass": g2["O2"]["pass"], "text": f"{pts(g2['O2']['value'])} 个百分点"},
    {"id": "O3", "label": "夏普不低于持有", "pass": g2["O3"]["pass"], "text": f"{C2['periods']['main']['sharpe']:.2f} 对 {H['main']['sharpe']:.2f}"},
    {"id": "R1", "label": "前后两半都成立", "pass": g2["R1"]["pass"], "text": f"年化差 {pts(a1['cagr_diff'])} / {pts(a2['cagr_diff'])}，回撤差 {pts(a1['mdd_diff'])} / {pts(a2['mdd_diff'])}"},
    {"id": "R2", "label": "晚 1 个交易日", "pass": g2["R2"]["pass"], "text": f"年化差 {pts(g2['R2']['value']['cagr_diff'])}，回撤差 {pts(g2['R2']['value']['mdd_diff'])}"},
    {"id": "R3", "label": "窗口挪到一年里其他日子（238 种，Holm）", "pass": g2["R3"]["pass"], "text": f"第 {g2['R3']['value']['rank']} 名，p {g2['R3']['value']['p']:.4f}，校正后 {g2['R3']['value']['holm']:.4f}"},
    {"id": "R4", "label": "去掉多赚最多的一年", "pass": g2["R4"]["pass"], "text": f"去掉 {g2['R4']['value']['removed_year']} 年后年化差 {pts(g2['R4']['value']['cagr_diff'])}"},
    {"id": "R5", "label": "成本翻倍", "pass": g2["R5"]["pass"], "text": f"年化差 {g2['R5']['value']['cagr_diff'] * 100:+.3f}（门槛 +2.00），回撤差 {pts(g2['R5']['value']['mdd_diff'])}"},
    {"id": "R6", "label": "2015 年起仍成立", "pass": g2["R6"]["pass"], "text": f"年化差 {pts(g2['R6']['value']['cagr_diff'])}，回撤差 {pts(g2['R6']['value']['mdd_diff'])}"},
]

crisis = [{"peak": c["peak"], "trough": c["trough"], "H": p(c["h_loss"]), "C1": p(c["c_loss"])} for c in C1["crisis"]]

py = C2["per_year"]
win = r["seasonality"]
cny = {
    "years": len(py), "positive": sum(1 for y in py if y["diff"] > 0), "meanDiff": p(sum(y["diff"] for y in py) / len(py)),
    "best": [{"year": y["cny"][:4], "diff": p(y["diff"])} for y in sorted(py, key=lambda y: -y["diff"])[:3]],
    "pre300": p(win["H00300"]["windows"]["cny_pre3"]["main"]["diff"]), "pre1000": p(win["H00852"]["windows"]["cny_pre3"]["main"]["diff"]),
    "post300": p(win["H00300"]["windows"]["cny_post3"]["main"]["diff"]), "post1000": p(win["H00852"]["windows"]["cny_post3"]["main"]["diff"]),
    "post1000t": round(win["H00852"]["windows"]["cny_post3"]["main"]["t"], 2),
}
seasonal = {
    "t300": round(win["H00300"]["main"]["t"], 2), "t300r6": round(win["H00300"]["r6"]["t"], 2),
    "winter300": p(win["H00300"]["main"]["winter_mean"]), "summer300": p(win["H00300"]["main"]["summer_mean"]),
    "medianMdd": p(g1["R3"]["value"]["median_mdd"]), "r3Rank": g1["R3"]["value"]["rank"],
    "april1000": p(win["H00852"]["windows"]["april_last10"]["main"]["diff"]), "april1000t": round(win["H00852"]["windows"]["april_last10"]["main"]["t"], 2),
}

rp = r["reports"]
others = []
for key, lab, hk in [("C1_H00905", "C1 规则 × 中证 500 全收益", "H00905"), ("C1_H00852", "C1 规则 × 中证 1000 全收益", "H00852"), ("C2_H00905", "C2 改换中证 500", "H00300")]:
    o = rp[key]
    others.append({"key": key, "label": lab, "cagr": p(o["periods"]["main"]["cagr"]), "hCagr": p(HOLD[hk]["main"]["cagr"]),
                   "mdd": p(o["periods"]["main"]["mdd"]), "hMdd": p(HOLD[hk]["main"]["mdd"]),
                   "r6Cagr": p(o["periods"]["r6"]["cagr"]), "r6H": p(HOLD[hk]["r6"]["cagr"]),
                   "y2020Cagr": p(o["periods"]["y2020"]["cagr"]), "y2020H": p(HOLD[hk]["y2020"]["cagr"]),
                   "verdict": o["verdict_if_judged"], "failed": o["failed"]})

EX = [("E1_H00300", "E1", "四月（年报季）半仓 · 沪深 300"), ("E1_H00905", "E1", "四月半仓 · 中证 500"), ("E1_H00852", "E1", "四月半仓 · 中证 1000"),
      ("E2", "E2", "中证 1000：4 月最后 10 个交易日半仓"), ("E3a", "E3a", "春节窗口满仓、其余 85%"), ("E3b", "E3b", "春节窗口满仓、其余 50%"),
      ("E4", "E4", "节前 3 日 + 正月 20 个交易日换中证 1000"), ("E5a", "E5a", "只节前 3 日换中证 1000"), ("E5b", "E5b", "只节前 5 日换中证 1000"),
      ("E6", "E6", "5–10 月全部清仓"), ("E7", "E7", "5–10 月 70%"), ("E8", "E8", "两会前后 22 日换中证 1000"),
      ("E9", "E9", "国庆前后 3 日换中证 1000"), ("E10", "E10", "C1 + C2 合并"), ("E11", "E11", "中证 1000 一月半仓")]
explore = []
for k, eid, lab in EX:
    e = r["explore"][k]
    explore.append({"key": k, "id": eid, "label": lab, "cagr": p(e["main"]["cagr"]), "mdd": p(e["main"]["mdd"]), "sharpe": round(e["main"]["sharpe"], 3),
                    "dCagr": p(e["d_cagr"]), "dMdd": p(e["d_mdd"]), "dCagrR6": p(e["d_cagr_r6"])})

early = r["early"]
out = {
    "date": "2026-11-30", "study": "L-096", "prereg": r["prereg"], "window": {"start": r["window"][0], "end": r["window"][1]},
    "verdict": {"C1": C1["verdict"], "C2": C2["verdict"]}, "failed": {"C1": C1["failed"], "C2": C2["failed"]},
    "main": main, "periods": periods, "gates": {"C1": gates_c1, "C2": gates_c2}, "crisis": crisis, "cny": cny, "seasonal": seasonal,
    "others": others, "explore": explore,
    "early": {"start": early["window"][0], "end": early["window"][1], "c1": p(early["c1"]["cagr"]), "c1Mdd": p(early["c1"]["mdd"]),
              "h": p(early["hold"]["cagr"]), "hMdd": p(early["hold"]["mdd"])},
    "replication": {"fields": rep["n"], "maxDiff": rep["max_abs_diff"]},
}
dst = ROOT / "src/features/strategy-lab/data/calendar-cn.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("wrote", dst)
