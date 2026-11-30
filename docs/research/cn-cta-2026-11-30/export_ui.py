"""L-101 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/cn-cta.json。

第二实现不一致（replication.json 的 compare.ok 不为 true）时拒绝导出。
用法（worktree 根目录）：
  /Users/hassan/AndroidStudioProjects/WebWS/BusinessWeb/research-py/.venv/bin/python -I docs/research/cn-cta-2026-11-30/export_ui.py
"""
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
res = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
assert rep["compare"]["ok"] is True, "第二实现不一致，拒绝导出"


def r2(x, n=2):
    return round(x, n)


def p(x):  # 小数 → 百分数
    return round(x * 100, 2)


T = res["table"]
G = res["gates"]

LABEL = {
    "H": ("一直持有沪深 300 全收益", "另报"),
    "B": ("70% 沪深 300 + 30% 国债（对照）", "对照"),
    "K": ("70% 沪深 300 + 30% 现金", "同仓位参照"),
    "C1": ("C1：70% 沪深 300 + 30% 商品趋势多空", "防守型"),
    "C2": ("C2：70% 沪深 300 + 30% 商品趋势只做多（否则国债）", "进攻型"),
}
main = [{"key": k, "label": LABEL[k][0], "kind": LABEL[k][1], "cagr": p(T["main"][k]["ann"]), "mdd": p(T["main"][k]["mdd"]), "sharpe": r2(T["main"][k]["sharpe"], 3)} for k in ("H", "B", "K", "C1", "C2")]

PER = [
    ("half1", "前半 2005-07 至 2015", "ann"), ("half2", "后半 2016 至今", "ann"), ("r6_2015", "2015 年起（R6）", "ann"),
    ("from_2020", "2020 年起", "ann"), ("from_2023", "2023 年起", "ann"),
    ("y2008", "2008 年", "total"), ("y2015", "2015 年", "total"), ("y2018", "2018 年", "total"), ("y2022", "2022 年", "total"),
    ("from_2024", "2024 年起", "ann"),
]
periods = []
for key, label, f in PER:
    row = {"key": key, "label": label, "measure": "年化" if f == "ann" else "当年收益"}
    for k in ("H", "B", "C1", "C2"):
        row[k] = {"ret": p(T[key][k][f]), "mdd": p(T[key][k]["mdd"])}
    periods.append(row)


def fmt(v, sign=True):
    s = f"{abs(v):.2f}"
    if v < 0:
        return "−" + s
    return ("+" if sign and v > 0 else "") + s


g1, g2 = G["C1"], G["C2"]
gates = {
    "C1": [
        {"id": "D1", "label": "回撤比对照浅 ≥ 3 个百分点", "pass": g1["D1"]["pass"], "text": f"{fmt(g1['D1']['value'])}"},
        {"id": "D2", "label": "年化不低于对照 − 0.5", "pass": g1["D2"]["pass"], "text": f"{fmt(g1['D2']['value'])}"},
        {"id": "D3", "label": "年化胜过 30% 放现金", "pass": g1["D3"]["pass"], "text": f"{fmt(g1['D3']['value'])}"},
        {"id": "R1", "label": "前后两半都成立", "pass": g1["R1"]["pass"], "text": f"回撤 {fmt(g1['R1']['half1']['mdd'])} / {fmt(g1['R1']['half2']['mdd'])}，年化 {fmt(g1['R1']['half1']['ann'])} / {fmt(g1['R1']['half2']['ann'])}"},
        {"id": "R2", "label": "信号晚一个月", "pass": g1["R2"]["pass"], "text": f"回撤 {fmt(g1['R2']['mdd'])}，年化 {fmt(g1['R2']['ann'])}"},
        {"id": "R3", "label": "方向随机平移（安慰剂）", "pass": g1["R3"]["pass"], "text": f"p {g1['R3']['p']:.3f}，校正后 {g1['R3']['p_holm']:.3f}"},
        {"id": "R4", "label": "去掉帮得最多的一段大跌", "pass": g1["R4"]["pass"], "text": f"去掉 {g1['R4']['removed'][:7]}～{g1['R4']['removed'][-10:-3]}，回撤 {fmt(g1['R4']['mdd_diff'])}"},
        {"id": "R5", "label": "成本翻倍", "pass": g1["R5"]["pass"], "text": f"回撤 {fmt(g1['R5']['mdd'])}，年化 {fmt(g1['R5']['ann'])}"},
        {"id": "R6", "label": "2015 年起仍成立", "pass": g1["R6"]["pass"], "text": f"回撤 {fmt(g1['R6']['mdd'])}，年化 {fmt(g1['R6']['ann'])}"},
    ],
    "C2": [
        {"id": "O1", "label": "年化比对照高 ≥ 1 个百分点", "pass": g2["O1"]["pass"], "text": f"{fmt(g2['O1']['value'])}"},
        {"id": "O2", "label": "回撤不比对照深超过 3", "pass": g2["O2"]["pass"], "text": f"{fmt(g2['O2']['value'])}"},
        {"id": "O3", "label": "夏普不低于对照", "pass": g2["O3"]["pass"], "text": f"{fmt(g2['O3']['value'])}"},
        {"id": "R1", "label": "前后两半都成立", "pass": g2["R1"]["pass"], "text": f"年化 {fmt(g2['R1']['half1']['ann'])} / {fmt(g2['R1']['half2']['ann'])}，回撤 {fmt(g2['R1']['half1']['mdd'])} / {fmt(g2['R1']['half2']['mdd'])}"},
        {"id": "R2", "label": "信号晚一个月", "pass": g2["R2"]["pass"], "text": f"年化 {fmt(g2['R2']['ann'])}，回撤 {fmt(g2['R2']['mdd'])}"},
        {"id": "R3", "label": "方向随机平移（安慰剂）", "pass": g2["R3"]["pass"], "text": f"p {g2['R3']['p']:.3f}，校正后 {g2['R3']['p_holm']:.3f}"},
        {"id": "R4", "label": "去掉多赚最多的一年", "pass": g2["R4"]["pass"], "text": f"去掉 {g2['R4']['removed_year']} 年，年化 {fmt(g2['R4']['ann_diff'])}"},
        {"id": "R5", "label": "成本翻倍", "pass": g2["R5"]["pass"], "text": f"年化 {fmt(g2['R5']['ann'])}，回撤 {fmt(g2['R5']['mdd'])}"},
        {"id": "R6", "label": "2015 年起仍成立", "pass": g2["R6"]["pass"], "text": f"年化 {fmt(g2['R6']['ann'])}，回撤 {fmt(g2['R6']['mdd'])}"},
    ],
}

S = res["sleeve"]
sleeve = []
for key, label in (("ls", "趋势多空"), ("lo", "趋势只做多（否则国债）"), ("buyhold", "一直做多南华商品"), ("bond", "上证国债")):
    x = S[key]
    sleeve.append({"key": key, "label": label, "cagr": p(x["main"]["ann"]), "vol": p(x["main"]["vol"]), "sharpe": r2(x["main"]["sharpe"], 2), "mdd": p(x["main"]["mdd"]),
                   "half1": p(x["half1"]["ann"]), "half2": p(x["half2"]["ann"]), "r6": p(x["r6_2015"]["ann"]), "corrH": r2(x["corr_H"], 2)})

crisis = [{"peak": c["peak"], "trough": c["trough"], **{k: p(c[k]) for k in ("H", "B", "C1", "C2")}} for c in res["crisis"]]

EXPL_ORDER = ["E1a", "E1b", "E1c", "E2a", "E2b", "E3", "E4", "E5a", "E5b", "E6", "E7", "E8", "E9"]
explore = []
for k in EXPL_ORDER:
    e = res["explore"][k]
    explore.append({"key": k, "label": e["desc"], "cagr": p(e["main"]["ann"]), "mdd": p(e["main"]["mdd"]), "sharpe": r2(e["main"]["sharpe"], 2),
                    "dCagr": r2(e["main"]["d_ann"]), "dMdd": r2(e["main"]["d_mdd"]), "dCagrR6": r2(e["r6_2015"]["d_ann"]), "dMddR6": r2(e["r6_2015"]["d_mdd"])})

years = [{"year": y, **{k: p(v[k]) for k in ("H", "B", "C1", "C2")}} for y, v in res["years"].items()]

ra = res["robust_api"]
out = {
    "study": "L-101",
    "date": "2026-11-30",
    "prereg": "83286442",
    "verdict": {"C1": g1["verdict"], "C2": g2["verdict"]},
    "failedMain": {"C1": [k for k in ("D1", "D2", "D3") if not g1[k]["pass"]], "C2": [k for k in ("O1", "O2", "O3") if not g2[k]["pass"]]},
    "failedRobust": {"C1": g1["robust_fail"], "C2": g2["robust_fail"]},
    "window": {"start": "2005-07", "end": T["main"]["B"]["to"]},
    "costs": res["costs"],
    "main": main,
    "periods": periods,
    "gates": gates,
    "sleeve": sleeve,
    "months": S["months"],
    "maxNotionalRatio": r2(S["max_notional_to_equity_C1"], 2),
    "crisis": crisis,
    "years": years,
    "explore": explore,
    "postPub": {k: {c: {"dCagr": r2((T[k][c]["ann"] - T[k]["B"]["ann"]) * 100), "dMdd": r2((T[k][c]["mdd"] - T[k]["B"]["mdd"]) * 100)} for c in ("C1", "C2")} for k in ("post_mop_2012", "post_cn_2018")},
    "robustApi": {"D1": r2(ra["D1"]), "D2": r2(ra["D2"]), "O1": r2(ra["O1"]), "O2": r2(ra["O2"]), "dirChanged": ra["dir_changed_months"]},
    "replication": {"fields": rep["compare"]["n_numbers"], "maxDiff": rep["compare"]["max_rel_diff"]},
}
dst = ROOT / "src/features/strategy-lab/data/cn-cta.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("wrote", dst)
