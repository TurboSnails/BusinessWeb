#!/usr/bin/env python3
"""L-083 页面数据：results.json → src/features/strategy-lab/data/hk-timing.json（百分数，两位小数）。
第二实现（replication.json）不一致时拒绝导出。
用法：python3 -I docs/research/hk-timing-2026-11-30/export_ui.py"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["ok"]:
    raise SystemExit("第二实现不一致，不导出")

p = lambda x: None if x is None else round(x * 100, 2)
sp = lambda x: f"{'−' if x < 0 else ''}{abs(x):.2f}%"
pts = lambda x: f"{'+' if x > 0 else '−' if x < 0 else ''}{abs(x):.2f}"
H = r["H"]
C = r["candidates"]


def row(s, extra=None):
    o = {"cagr": p(s["cagr"]), "mdd": p(s["mdd"]), "sharpe": round(s["sharpe"], 2), "vol": p(s["vol"])}
    if "avg_exposure" in s:
        o["exposure"] = round(s["avg_exposure"] * 100, 1)
        o["switches"] = round(s["switches_per_year"], 2)
    if "mdd_span" in s:
        o["ddPeak"], o["ddTrough"] = s["mdd_span"]
    return {**o, **(extra or {})}


main = {"C1": row(C["C1"]["stats"], {"secondHalf": p(C["C1"]["R1"]["halves"][1]["C"]["cagr"]), "firstHalf": p(C["C1"]["R1"]["halves"][0]["C"]["cagr"])}),
        "C2": row(C["C2"]["stats"], {"secondHalf": p(C["C2"]["R1"]["halves"][1]["C"]["cagr"]), "firstHalf": p(C["C2"]["R1"]["halves"][0]["C"]["cagr"])}),
        "B1": row(C["C1"]["Bavg"], {"exposure": round(C["C1"]["stats"]["avg_exposure"] * 100, 1)}),
        "H": row(H, {"secondHalf": p(C["C1"]["R1"]["halves"][1]["H"]["cagr"]), "firstHalf": p(C["C1"]["R1"]["halves"][0]["H"]["cagr"]), "exposure": 100.0})}

LABEL = {"D1": "D1 最大回撤比持有浅 ≥ 10 个百分点", "D2": "D2 年化不低于持有 − 1 个百分点", "D3": "D3 年化胜过同平均仓位恒定持有",
         "R1": "R1 前后两半", "R2": "R2 信号晚一个月", "R3": "R3 时点安慰剂（循环平移，Holm）", "R4": "R4 去掉防守最好的一段危机", "R5": "R5 成本翻倍"}
gates = {}
for k in ("C1", "C2"):
    c = C[k]; h0, h1 = c["R1"]["halves"]
    txt = {
        "D1": (c["D1_ok"], f"{sp(p(c['stats']['mdd']))} 对 {sp(p(H['mdd']))}，浅 {p(c['D1']):.2f} 个百分点"),
        "D2": (c["D2_ok"], f"{p(c['stats']['cagr']):.2f}% 对 {p(H['cagr']):.2f}%，差 {pts(p(c['D2']))} 个百分点"),
        "D3": (c["D3_ok"], f"{p(c['stats']['cagr']):.2f}% 对恒定 {c['stats']['avg_exposure'] * 100:.0f}% 仓位 {p(c['Bavg']['cagr']):.2f}%"),
        "R1": (c["R1"]["ok"], f"前半回撤浅 {p(h0['mdd_diff']):.2f}、年化 {pts(p(h0['cagr_diff']))}；后半回撤浅 {p(h1['mdd_diff']):.2f}、年化 {pts(p(h1['cagr_diff']))}（年化容差 −2）"),
        "R2": (c["R2"]["ok"], f"回撤浅 {p(c['R2']['D1']):.2f}、年化 {pts(p(c['R2']['D2']))} 个百分点"),
        "R3": (c["R3"]["ok"], f"危机段合并损失比 {c['R3']['L0']:.2f}（平移中位 {c['R3']['L_placebo_median']:.2f}），p {c['R3']['p_raw']:.3f}，校正后 {c['R3']['p_holm']:.3f}"),
        "R4": (c["R4"]["ok"], f"去掉 {c['R4']['removed']['peak']} 至 {c['R4']['removed']['trough']} 后回撤 {sp(p(c['R4']['mdd_C']))} 对 {sp(p(c['R4']['mdd_H']))}"),
        "R5": (c["R5"]["ok"], f"回撤浅 {p(c['R5']['D1']):.2f}、年化 {pts(p(c['R5']['D2']))} 个百分点"),
    }
    gates[k] = {"verdict": c["verdict"], "failed": [g for g, (ok, _) in txt.items() if not ok],
                "rows": [{"id": g, "label": LABEL[g], "pass": bool(ok), "text": t} for g, (ok, t) in txt.items()]}

segs = [{"peak": s["peak"], "trough": s["trough"], "H": p(s["H"]), "C1": p(C["C1"]["seg_C"][i]), "C2": p(C["C2"]["seg_C"][i])}
        for i, s in enumerate(r["segments"])]

XL = {"X1_sma6": "均线 6 个月", "X1_sma8": "均线 8 个月", "X1_sma12": "均线 12 个月",
      "X2_tsmom3": "动量 3 个月", "X2_tsmom6": "动量 6 个月", "X2_tsmom9": "动量 9 个月",
      "X3_C1_half": "均线破位只降到 50%", "X3_C2_half": "动量转负只降到 50%",
      "X4_both_out": "均线、动量都破才出", "X5_either_out": "均线、动量任一破就出",
      "X6_daily_ma200": "日度 200 日均线（日收盘口径）", "X7_hsce_C1": "恒生国企 + 10 个月均线", "X7_hsce_C2": "恒生国企 + 12 个月动量",
      "X8_ah_low_half": "AH 溢价低（H 股相对偏贵）时 50%", "X8r_ah_high_half": "AH 溢价高（H 股相对便宜）时 50%",
      "X9_hibor_jump": "HIBOR 三个月升 ≥ 1 个百分点时 50%", "X10_aggbal_halve": "总结余半年腰斩时 50%",
      "X11_fed_hike": "美联储最近一次是加息时 50%", "X12_sell_in_may": "五月卖出（5–10 月持现金）", "X12b_sell_in_may_half": "五月卖出（5–10 月 50%）"}
explore = []
for k, v in r["exploration"].items():
    explore.append({"id": k.split("_")[0], "key": k, "label": XL[k], "window": f"{v['window'][0][:7]} 至 {v['window'][1][:7]}",
                    "cagr": p(v["C"]["cagr"]), "mdd": p(v["C"]["mdd"]), "exposure": round(v["C"]["avg_exposure"] * 100, 1),
                    "hCagr": p(v["H"]["cagr"]), "hMdd": p(v["H"]["mdd"])})

rp = r["report"]
report = {
    "dailyMdd": {k: p(v) for k, v in rp["daily_mdd"].items()},
    "from1987": {"C1": row(rp["C1_from_1987_10"]["C1"]), "H": row(rp["C1_from_1987_10"]["H"])},
    "tradable": {"window": rp["tradable_2800"]["window"], "H": row(rp["tradable_2800"]["H_2800"]),
                 "C1": row(rp["tradable_2800"]["C1"]), "C2": row(rp["tradable_2800"]["C2"])},
    "divSens": {y: {k: {"cagr": p(v["cagr"])} for k, v in d.items()} for y, d in rp["dividend_sensitivity"].items()},
    "gtr": {"approx": p(rp["gtr_check"]["approx_cagr"]), "gtr": p(rp["gtr_check"]["gtr_cagr"]), "corr": round(rp["gtr_check"]["monthly_corr"], 3)},
}

# 净值曲线（年末抽样，供小图）
months = r["months_list"]
curve = [{"m": m, "H": round(r["equity_H"][i], 4), "C1": round(C["C1"]["equity"][i], 4), "C2": round(C["C2"]["equity"][i], 4)}
         for i, m in enumerate(months) if m.endswith("-12") or i == len(months) - 1]

out = {"study": "L-083", "date": "2026-11-30", "prereg": "42d1d9a1", "window": {"start": r["meta"]["main_window"][0], "end": r["meta"]["main_window"][1], "months": r["meta"]["months"]},
       "main": main, "gates": gates, "segments": segs, "explore": explore, "report": report, "curve": curve,
       "replication": {"items": rep["n_items"], "maxDiff": rep["max_abs_diff"]}}
dst = ROOT / "src/features/strategy-lab/data/hk-timing.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("wrote", dst)
