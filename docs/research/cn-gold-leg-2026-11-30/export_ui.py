"""L-103 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/cn-gold-leg.json。

第二实现不一致（replication.json 的 comparison.ok 不为 true）时拒绝导出。
用法（worktree 根目录）：
  /Users/hassan/WorkSpace/workspace/gupiaoWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/cn-gold-leg-2026-11-30/export_ui.py
"""
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
res = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
cmp_ = rep["comparison"]
assert cmp_["ok"] is True and not cmp_["mismatches"] and cmp_["max_rel_diff"] <= 1e-9, "第二实现不一致，拒绝导出"
assert cmp_["R3_p_identical"] and cmp_["R4_segment_identical"], "R3 / R4 不一致，拒绝导出"
assert res["meta"]["spec_commit"] == "69ed41b7"


def p(x):  # 小数 → 百分数，两位
    return round(x * 100, 2)


def r(x, n=2):
    return round(x, n)


def fmt(v):  # 百分点差值文字
    s = f"{abs(v):.2f}"
    return ("−" + s) if v < 0 else ("+" + s if v > 0 else s)


M = res["main"]
G = res["gates"]
W = res["windows"]

LABEL = {
    "H": ("一直持有沪深 300（含分红）", "另报", "100 / 0 / 0 / 0"),
    "B": ("70% 沪深 300 + 30% 国债（对照）", "对照", "70 / 30 / 0 / 0"),
    "K1": ("60% 沪深 300 + 40% 国债（C1 不放黄金）", "C1 的参照", "60 / 40 / 0 / 0"),
    "C1": ("C1：股 60 / 国债 25 / 黄金 15", "防守型", "60 / 25 / 15 / 0"),
    "K2": ("股 25 / 国债 50 / 现金 25（C2 不放黄金）", "C2 的参照", "25 / 50 / 0 / 25"),
    "C2": ("C2：股、债、金、现金各 25（永久组合）", "防守型", "25 / 25 / 25 / 25"),
    "GOLD": ("黄金单独（上海金，扣持有费）", "参考", "—"),
    "BOND": ("国债单独（上证国债指数）", "参考", "—"),
}
main = [{"key": k, "label": LABEL[k][0], "kind": LABEL[k][1], "weights": LABEL[k][2],
         "cagr": p(M[k]["ann"]), "mdd": p(M[k]["mdd"]), "sharpe": r(M[k]["sharpe"], 3)} for k in LABEL]

gold_effect = {c: {"mddVsK": r(G[c]["mdd_vs_K"] * 100), "annVsK": r(G[c]["D3_ann_vs_K"] * 100)} for c in ("C1", "C2")}


def gate_rows(c):
    g = G[c]
    h1, h2 = g["R1_halves"]
    rm = g["R4_removed"]
    kname = "60/40" if c == "C1" else "25/50/25"
    return [
        {"id": "D1", "label": "回撤比对照浅 ≥ 3 个百分点", "pass": g["D1"], "text": fmt(g["D1_mdd_diff"] * 100)},
        {"id": "D2", "label": "年化不低于对照 − 0.5", "pass": g["D2"], "text": fmt(g["D2_ann_diff"] * 100)},
        {"id": "D3", "label": f"年化胜过黄金换成国债的 {kname}", "pass": g["D3"], "text": fmt(g["D3_ann_vs_K"] * 100)},
        {"id": "R1", "label": "前后两半都成立", "pass": g["R1"],
         "text": f"回撤 {fmt(h1['mdd_diff'] * 100)} / {fmt(h2['mdd_diff'] * 100)}，年化 {fmt(h1['ann_diff'] * 100)} / {fmt(h2['ann_diff'] * 100)}"},
        {"id": "R2", "label": "改在月中调仓", "pass": g["R2"], "text": f"回撤 {fmt(g['R2_mdd_diff'] * 100)}，年化 {fmt(g['R2_ann_diff'] * 100)}"},
        {"id": "R3", "label": "黄金涨跌时间随机错开（安慰剂）", "pass": g["R3"], "text": f"p {g['R3_p']:.3f}，校正后 {g['R3_holm']:.2f}"},
        {"id": "R4", "label": "去掉帮得最多的一段大跌", "pass": g["R4"], "text": f"去掉 {rm['peak'][:7]}～{rm['trough'][:7]}，回撤 {fmt(g['R4_mdd_diff'] * 100)}"},
        {"id": "R5", "label": "成本翻倍", "pass": g["R5"], "text": f"回撤 {fmt(g['R5_mdd_diff'] * 100)}，年化 {fmt(g['R5_ann_diff'] * 100)}"},
        {"id": "R6", "label": "2015 年起仍成立", "pass": g["R6"], "text": f"回撤 {fmt(g['R6_mdd_diff'] * 100)}，年化 {fmt(g['R6_ann_diff'] * 100)}"},
    ]


gates = {c: gate_rows(c) for c in ("C1", "C2")}

PER = [
    ("2015起", "2015 年起", "ann"), ("2020起", "2020 年起", "ann"), ("2023起", "2023 年起", "ann"), ("2024起", "2024 年起", "ann"),
    ("2008", "2008 年", "total"), ("2015", "2015 年", "total"), ("2018", "2018 年", "total"), ("2022", "2022 年", "total"),
]
PK = ("H", "B", "K1", "C1", "K2", "C2", "GOLD")
periods = []
for key, label, f in PER:
    row = {"key": key, "label": label, "measure": "年化" if f == "ann" else "当年收益"}
    for k in PK:
        row[k] = {"ret": p(W[key][k][f]), "mdd": p(W[key][k]["mdd"])}
    periods.append(row)


def drop_recent(block):
    out = {}
    for c in ("C1", "C2"):
        g = block["gates"][c]
        out[c] = {"D1": r(g["D1_mdd_diff"] * 100), "D2": r(g["D2_ann_diff"] * 100), "D3": r(g["D3_ann_vs_K"] * 100),
                  "R1": g["R1"], "mainPass": g["main_pass"]}
    return out


DM = res["down_months"]
DM_LABEL = (("all", "全部月份"), ("up", "上涨月"), ("le_-5", "跌 5% 以上"), ("le_-10", "跌 10% 以上"), ("worst_decile", "最差的一成月份"))
down_months = [{"key": k, "label": lab, "n": DM[k]["n"], "H": p(DM[k]["H"]), "gold": p(DM[k]["GOLD"]), "goldPos": round(DM[k]["gold_pos"] * 100),
                "bond": p(DM[k]["BOND"]), "bondPos": round(DM[k]["bond_pos"] * 100)} for k, lab in DM_LABEL]
WD = res["worst_days"]
worst_days = {"n": WD["n"], "H": p(WD["H_avg"]), "goldSameDay": p(WD["gold_same_day"]), "goldNext15": p(WD["gold_next15"])}
corr = [{"label": k, "gold": r(v["gold_H"]), "bond": r(v["bond_H"])} for k, v in res["corr"].items()]

crisis = [{"peak": c["peak"], "trough": c["trough"], **{k: p(c[k]) for k in ("H", "B", "K1", "C1", "K2", "C2")}, "gold": p(c["GOLD_raw"])} for c in res["crisis"]]

frontier = {c: {"stockPct": round(res["frontier"][c]["w_star"] * 100, 1), "mdd": p(res["frontier"][c]["mdd"]), "mddDiff": r(res["frontier"][c]["mdd_diff"] * 100)} for c in ("C1", "C2")}
E = res["etf"]
etf = {"from": E["from"], **{k: {"au": {"cagr": p(E[k]["au9999"]["ann"]), "mdd": p(E[k]["au9999"]["mdd"])},
                                 "etf": {"cagr": p(E[k]["etf"]["ann"]), "mdd": p(E[k]["etf"]["mdd"])}} for k in ("B", "C1", "C2")}}

EXPL_LABEL = {
    "E1 70/25/5": ("E1", "股 70 / 债 25 / 金 5"), "E1 70/20/10": ("E1", "股 70 / 债 20 / 金 10"), "E1 70/15/15": ("E1", "股 70 / 债 15 / 金 15"),
    "E1 70/10/20": ("E1", "股 70 / 债 10 / 金 20"), "E1 70/0/30": ("E1", "股 70 / 金 30"),
    "E2 60/35/5": ("E2", "股 60 / 债 35 / 金 5"), "E2 60/30/10": ("E2", "股 60 / 债 30 / 金 10"), "E2 60/20/20": ("E2", "股 60 / 债 20 / 金 20"),
    "E2 60/15/25": ("E2", "股 60 / 债 15 / 金 25"),
    "E3a C1 季度": ("E3a", "C1 每季度调仓"), "E3b C1 年度": ("E3b", "C1 每年调仓"), "E3c C1 偏离5点": ("E3c", "C1 偏离 5 个百分点才调"),
    "E3a C2 季度": ("E3a", "C2 每季度调仓"), "E3b C2 年度": ("E3b", "C2 每年调仓"), "E3c C2 偏离5点": ("E3c", "C2 偏离 5 个百分点才调"),
    "E4 风险平价（2008 起）": ("E4", "按波动倒数配股债金，不借钱（2008 年起）"), "E5 永久组合·中证500": ("E5", "永久组合，股票换中证 500"),
    "E6b 50/0/50 股金": ("E6", "股 50 / 金 50"), "E7 股债金各1/3": ("E7", "股、债、金各三分之一"),
}
# E6a（70/0/30）与 E1 70/0/30 完全相同，只列一次
explore = []
for k, (code, label) in EXPL_LABEL.items():
    e = res["explore"][k]
    explore.append({"key": code, "label": label, "cagr": p(e["ann"]), "mdd": p(e["mdd"]),
                    "dCagr": r(e["ann_diff"] * 100), "dMdd": r(e["mdd_diff"] * 100), "dCagrR6": r(e["r6_ann_diff"] * 100), "dMddR6": r(e["r6_mdd_diff"] * 100)})
assert abs(res["explore"]["E6a 70/0/30 股金"]["ann"] - res["explore"]["E1 70/0/30"]["ann"]) < 1e-12

years = [{"year": a["year"], **{k: p(a[k]) for k in ("H", "B", "C1", "C2")}, "gold": p(a["GOLD_raw"])} for a in res["annual"]]

out = {
    "study": "L-103",
    "date": "2026-11-30",
    "prereg": "69ed41b7",
    "verdict": {c: G[c]["verdict"] for c in ("C1", "C2")},
    "failedMain": {c: [k for k in ("D1", "D2", "D3") if not G[c][k]] for c in ("C1", "C2")},
    "failedRobust": {c: [k for k in ("R1", "R2", "R3", "R4", "R5", "R6") if not G[c][k]] for c in ("C1", "C2")},
    "window": {"start": "2005-01", "end": res["meta"]["last_day"]},
    "main": main,
    "goldEffect": gold_effect,
    "gates": gates,
    "periods": periods,
    "dropRecent": {"ex2024": drop_recent(res["ex2024"]), "to2018": drop_recent(res["to2018"])},
    "downMonths": down_months,
    "worstDays": worst_days,
    "corr": corr,
    "crisis": crisis,
    "frontier": frontier,
    "etf": etf,
    "years": years,
    "explore": explore,
    "replication": {"fields": cmp_["n_compared"], "maxDiff": cmp_["max_rel_diff"]},
}
dst = ROOT / "src/features/strategy-lab/data/cn-gold-leg.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("wrote", dst)
