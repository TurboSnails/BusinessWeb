"""L-104 页面数据：results.json → src/features/strategy-lab/data/sell-in-may-intl.json（只含汇总数字，不含 MSCI 月度序列）。

第二实现（replication.json）不一致时拒绝导出。
用法（worktree 根目录）：
  /Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/sell-in-may-intl-2026-11-30/export_ui.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["all_match"]:
    raise SystemExit("第二实现不一致，不导出")

p = lambda x: round(x * 100, 2)
q = lambda x: round(x, 2)
C1, C2 = r["C1"], r["C2"]
M = C1["main"]


def pts(x):
    return f"{'+' if x > 0.005 else '−' if x < -0.005 else ''}{abs(x):.2f}"


def s(m):
    return {"cagr": p(m["ann"]), "mdd": p(m["mdd"]), "sharpe": round(m["sharpe"], 3)}


main = [
    {"key": "H", "label": "一直持有 20 个市场等权（美元、含股息）", "kind": "对照", **s(M["H"]), "avgPos": 1.0},
    {"key": "C1", "label": "C1 五月卖出：5–10 月只拿一半", "kind": "防守型", **s(M["C"]), "avgPos": round(M["wbar"], 3)},
    {"key": "Bavg", "label": "同平均仓位恒定持有", "kind": "对照", **s(M["Bavg"]), "avgPos": round(M["wbar"], 3)},
]
PER = [("h1", "前半 2001-01 至 2013-11"), ("h2", "后半 2013-12 起"), ("from2003", "2003 年起（原论文刊出后）"),
       ("from2012_05", "2012-05 起（所有论文都没看过）"), ("from2015", "2015 年起（近期门槛）"),
       ("from2020", "2020 年起（只报告）"), ("from2023", "2023 年起（只报告）")]
periods = []
for k, lab in PER:
    x = C1["halves"][k] if k in ("h1", "h2") else C1["segments"][k]
    n = C2["R1_counts"][k] if k in ("h1", "h2") else C2["segment_counts"][k]
    periods.append({"key": k, "label": lab, "H": {"cagr": p(x["H"]["ann"]), "mdd": p(x["H"]["mdd"])},
                    "C1": {"cagr": p(x["C"]["ann"]), "mdd": p(x["C"]["mdd"])}, "count": n})

R = C1["R"]
h1, h2 = C1["halves"]["h1"], C1["halves"]["h2"]
gates_c1 = [
    {"id": "D1", "label": "最大回撤比持有浅 ≥ 10 个百分点", "pass": C1["D"]["D1"], "text": f"{pts(M['mdd_diff'])} 个百分点"},
    {"id": "D2", "label": "年化不低于持有 − 1 个百分点", "pass": C1["D"]["D2"], "text": f"{pts(M['ann_diff'])} 个百分点"},
    {"id": "D3", "label": "年化胜过同平均仓位恒定持有", "pass": C1["D"]["D3"], "text": f"{pts(M['ann_vs_bavg'])} 个百分点"},
    {"id": "R1", "label": "前后两半都成立", "pass": R["R1"], "text": f"回撤差 {pts(h1['mdd_diff'])} / {pts(h2['mdd_diff'])}，年化差 {pts(h1['ann_diff'])} / {pts(h2['ann_diff'])}"},
    {"id": "R2", "label": "晚一个月（6–11 月半仓）", "pass": R["R2"], "text": f"回撤差 {pts(C1['lag']['mdd_diff'])}，年化差 {pts(C1['lag']['ann_diff'])}"},
    {"id": "R3", "label": "924 种「任选 6 个月半仓」比回撤（20 个市场同步，Holm）", "pass": R["R3"], "text": f"第 {C1['R3']['rank']} 名，p {C1['R3']['p']:.3f}，校正后 {C1['R3']['holm']:.3f}"},
    {"id": "R4", "label": "去掉防守最多的一段大跌", "pass": R["R4"], "text": f"去掉 {C1['r4']['dropped']['peak']} 至 {C1['r4']['dropped']['trough']} 后回撤差 {pts(C1['r4']['mdd_diff'])}"},
    {"id": "R5", "label": "成本翻倍", "pass": R["R5"], "text": f"回撤差 {pts(C1['cost2']['mdd_diff'])}，年化差 {pts(C1['cost2']['ann_diff'])}"},
    {"id": "R6", "label": "2015 年起仍成立", "pass": R["R6"], "text": f"回撤差 {pts(C1['segments']['from2015']['mdd_diff'])}，年化差 {pts(C1['segments']['from2015']['ann_diff'])}"},
]
R2_ = C2["R"]
X = r["X"]
gates_c2 = [
    {"id": "主门槛", "label": f"同时满足 D1–D3 的市场 ≥ {X} 个", "pass": C2["K"] >= X, "text": f"{C2['K']} / 20"},
    {"id": "R1", "label": "两半各自「回撤更浅、年化差 ≥ −2」的市场数", "pass": R2_["R1"], "text": f"{C2['R1_counts']['h1']} / {C2['R1_counts']['h2']}"},
    {"id": "R2", "label": "晚一个月仍满足 D1–D2 的市场数", "pass": R2_["R2"], "text": f"{C2['R2_count']}"},
    {"id": "R3", "label": "924 种同步挑法里，达标市场数的排名（Holm）", "pass": R2_["R3"], "text": f"p {C2['R3']['p']:.3f}，校正后 {C2['R3']['holm']:.3f}"},
    {"id": "R4", "label": "各自去掉防守最多一段后回撤仍更浅的市场数", "pass": R2_["R4"], "text": f"{C2['R4_count']}"},
    {"id": "R5", "label": "成本翻倍仍满足 D1–D2 的市场数", "pass": R2_["R5"], "text": f"{C2['R5_count']}"},
    {"id": "R6", "label": "2015 年起「回撤更浅、年化差 ≥ −2」的市场数", "pass": R2_["R6"], "text": f"{C2['segment_counts']['from2015']}"},
]
season = r["report"]["season"]
markets = []
for m in C2["markets"]:
    markets.append({"key": m["market"], "zh": m["zh"], "class": "发达" if m["market"] in
                    ("Austria", "Finland", "Ireland", "NewZealand", "Portugal", "Singapore") else "新兴",
                    "hCagr": p(m["H"]["ann"]), "hMdd": p(m["H"]["mdd"]), "cCagr": p(m["C"]["ann"]), "cMdd": p(m["C"]["mdd"]),
                    "bCagr": p(m["Bavg"]["ann"]), "D1": m["D1"], "D2": m["D2"], "D3": m["D3"],
                    "seasonDiff": q(season["full"][m["market"]]["diff"]), "seasonT": q(season["full"][m["market"]]["nw_t"])})
sens = r["report"]["sensitivity"]
sens_rows = [
    {"key": "GRTR", "label": "主判定：含毛股息（美元）", "dMdd": q(M["mdd_diff"]), "dCagr": q(M["ann_diff"]), "dBavg": q(M["ann_vs_bavg"]), "count": f"{C2['K']} / 20"},
    {"key": "NETR", "label": "扣股息预扣税（美元）", "dMdd": q(sens["NETR_USD"]["C1"]["mdd_diff"]), "dCagr": q(sens["NETR_USD"]["C1"]["ann_diff"]), "dBavg": q(sens["NETR_USD"]["C1"]["ann_vs_bavg"]), "count": f"{sens['NETR_USD']['K']} / 20"},
    {"key": "STRD", "label": "价格指数、不含股息（论文常用口径）", "dMdd": q(sens["STRD_USD"]["C1"]["mdd_diff"]), "dCagr": q(sens["STRD_USD"]["C1"]["ann_diff"]), "dBavg": q(sens["STRD_USD"]["C1"]["ann_vs_bavg"]), "count": f"{sens['STRD_USD']['K']} / 20"},
    {"key": "LOCAL", "label": f"本币、半仓部分不计利息（{sens['GRTR_LOCAL_zero_cash']['markets_n']} 个市场）", "dMdd": q(sens["GRTR_LOCAL_zero_cash"]["C1"]["mdd_diff"]), "dCagr": q(sens["GRTR_LOCAL_zero_cash"]["C1"]["ann_diff"]), "dBavg": q(sens["GRTR_LOCAL_zero_cash"]["C1"]["ann_vs_bavg"]), "count": f"{sens['GRTR_LOCAL_zero_cash']['K']} / {sens['GRTR_LOCAL_zero_cash']['markets_n']}"},
]
for nm, lab in (("DM6", "只看 6 个发达市场"), ("EM14", "只看 14 个新兴 / 前沿市场")):
    x = r["report"]["dm_em"][nm]
    sens_rows.append({"key": nm, "label": lab, "dMdd": q(x["mdd_diff"]), "dCagr": q(x["ann_diff"]), "dBavg": q(x["ann_vs_bavg"]), "count": "—"})
EXL = {"E1_summer0": ("E1", "夏季全清（原论文写法）"), "E2_summer70": ("E2", "夏季 70%"), "E3_apr_sep": ("E3", "提前一个月（4–9 月半仓）")}
explore = [{"key": k, "id": EXL[k][0], "label": EXL[k][1], "cagr": p(v["C1"]["C"]["ann"]), "mdd": p(v["C1"]["C"]["mdd"]),
            "dCagr": q(v["C1"]["ann_diff"]), "dMdd": q(v["C1"]["mdd_diff"]), "dBavg": q(v["C1"]["ann_vs_bavg"]), "count": v["K"],
            "dCagr2015": q(v["C1_2015"]["ann_diff"])} for k, v in r["explore"].items()]
crisis = [{"peak": c["peak"], "trough": c["trough"], "H": p(c["H_loss"]), "C1": p(c["C_loss"])} for c in C1["crisis_segments"]]

out = {
    "study": "L-104", "date": "2026-11-30", "prereg": r["prereg"], "window": {"start": r["window"][0], "end": r["window"][1]},
    "verdict": {"C1": C1["verdict"], "C2": C2["verdict"]}, "answer": r["answer"],
    "failed": {"C1": [k for k, v in C1["R"].items() if not v], "C2": [k for k, v in C2["R"].items() if not v]},
    "main": main, "periods": periods, "gates": {"C1": gates_c1, "C2": gates_c2}, "markets": markets,
    "count": C2["K"], "X": X,
    "r3": {"c1Rank": C1["R3"]["rank"], "c1P": round(C1["R3"]["p"], 4), "c1Holm": round(C1["R3"]["holm"], 4),
           "c1MedianMdd": p(C1["R3"]["mdd_quantiles"]["0.5"]), "c2P": round(C2["R3"]["p"], 4), "c2Holm": round(C2["R3"]["holm"], 4),
           "c2Ge": int(sum(v for k, v in C2["R3"]["count_dist"].items() if int(k) >= C2["K"])),
           "c2Median": sorted([int(k) for k, v in C2["R3"]["count_dist"].items() for _ in range(v)])[462],
           "annRank": r["report"]["ann_rank_924"]},
    "season": {k: {"winter": q(season[k]["EW"]["winter"]), "summer": q(season[k]["EW"]["summer"]), "t": q(season[k]["EW"]["nw_t"])}
               for k in ("full", "from2012_05", "from2015")},
    "sensitivity": sens_rows, "explore": explore, "crisis": crisis,
    "replication": {"fields": rep["n_compared"], "maxDiff": rep["max_rel_diff"]},
}
dst = ROOT / "src" / "features" / "strategy-lab" / "data" / "sell-in-may-intl.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("wrote", dst)
