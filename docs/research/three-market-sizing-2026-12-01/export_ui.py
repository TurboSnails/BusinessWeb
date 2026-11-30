"""L-117 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/three-market-sizing.json
只有第二实现全部一致（replication.json ok）才导出。用法：python3 -I export_ui.py"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
R = json.load(open(os.path.join(HERE, "results.json")))
REP = json.load(open(os.path.join(HERE, "replication.json")))
assert REP["ok"] and REP["max_absdiff"] < 1e-9, "第二实现不一致，不导出"


def p2(x):
    return round(float(x) * 100, 2)


def d2(x):  # 百分点差，带符号文字
    v = float(x) * 100
    return ("+" if v > 0.005 else "−" if v < -0.005 else "") + "%.2f" % abs(v)


def fp(x):
    v = float(x) * 100
    return ("−" if v < 0 else "") + "%.2f%%" % abs(v)


def st(s):
    return {"cagr": p2(s["cagr"]), "mdd": p2(s["mdd"]), "sharpe": round(float(s["sharpe"]), 2)}


C = R["candidates"]
B = R["B"]
main = {"B": st(B), "C1": st(C["C1"]["main"]), "C2": st(C["C2"]["main"]),
        "K1": st(C["C1"]["K"]), "K2": st(C["C2"]["K"]),
        "US": st(R["reference"]["US"]), "A": st(R["reference"]["A"]), "H": st(R["reference"]["H"])}


def gates(c):
    d = C[c]
    h = d["R1"]["halves"]
    rows = [
        {"id": "D1", "label": "最大回撤比对照浅 ≥ 10 个百分点", "pass": d["D1"]["pass"],
         "text": f"{fp(d['main']['mdd'])} 对 {fp(B['mdd'])}，浅 {d2(d['D1']['diff'])}"},
        {"id": "D2", "label": "年化不低于对照 − 1 个百分点", "pass": d["D2"]["pass"],
         "text": f"{fp(d['main']['cagr'])} 对 {fp(B['cagr'])}，差 {d2(d['D2']['diff'])}"},
        {"id": "D3", "label": "年化胜过同平均仓位一直持有", "pass": d["D3"]["pass"],
         "text": f"对 A 股 {round(d['avg_fA'] * 100)}% / 港股 {round(d['avg_fH'] * 100)}% 恒定持有 {fp(d['K']['cagr'])}（回撤 {fp(d['K']['mdd'])}），差 {d2(d['D3']['diff'])}"},
        {"id": "R1", "label": "前后两半都更浅、年化差在 2 个百分点内", "pass": d["R1"]["pass"],
         "text": f"前半浅 {d2(h[0]['mdd_diff'])}、年化 {d2(h[0]['cagr_diff'])}；后半浅 {d2(h[1]['mdd_diff'])}、年化 {d2(h[1]['cagr_diff'])}"},
        {"id": "R2", "label": "信号晚一个月仍过 D1、D2", "pass": d["R2"]["pass"],
         "text": f"浅 {d2(d['R2']['mdd_diff'])}、年化 {d2(d['R2']['cagr_diff'])}"},
        {"id": "R3", "label": "进出时点打乱（循环平移）后明显变差", "pass": d["R3"]["pass"],
         "text": f"p {d['R3']['p']:.3f}，两个候选校正后 {d['R3']['p_holm']:.3f}（门槛 0.10）；平移中位回撤 {fp(d['R3']['median_shift_mdd'])}"},
        {"id": "R4", "label": "去掉帮得最多的一段下跌后仍更浅", "pass": d["R4"]["pass"],
         "text": f"去掉 {d['R4']['removed']['peak']} → {d['R4']['removed']['trough']} 后浅 {d2(d['R4']['diff'])}"},
        {"id": "R5", "label": "交易成本翻倍仍过 D1、D2", "pass": d["R5"]["pass"],
         "text": f"浅 {d2(d['R5']['mdd_diff'])}、年化 {d2(d['R5']['cagr_diff'])}"},
        {"id": "R6", "label": "2015 年起仍更浅、年化差在 2 个百分点内", "pass": d["R6"]["pass"],
         "text": f"浅 {d2(d['R6']['2015']['mdd_diff'])}、年化 {d2(d['R6']['2015']['cagr_diff'])}"},
    ]
    return {"verdict": d["verdict"], "failed": d["failed"], "rows": rows, "switches": round(d["switches_per_year"], 1),
            "avgA": round(d["avg_fA"] * 100), "avgH": round(d["avg_fH"] * 100)}


recent = []
for lab, name in (("2015", "2015 年起"), ("2020", "2020 年起"), ("2023", "2023 年起")):
    recent.append({"label": name, "B": st(R["B_r6"][lab]), "C1": st(C["C1"]["R6"][lab]["C"]), "C2": st(C["C2"]["R6"][lab]["C"])})

Y = R["report"]["yearly"]
years = [{"year": y, "B": p2(Y["B"][str(y)]), "C1": p2(Y["C1"][str(y)]), "C2": p2(Y["C2"][str(y)])} for y in (2008, 2011, 2015, 2018, 2020, 2022, 2024, 2025)]

rep = R["report"]
p1 = rep["P1_2005"]
p2r = rep["P2_v22_us"]
p3 = rep["P3_eq35_bond"]
p5 = rep["P5_eq_for_mdd25"]
report = {
    "p1": {k: st(p1[k]) for k in ("B", "C1", "C2")},
    "p2": {k: st(p2r[k]) for k in ("B", "C1", "C2")},
    "p2r6": {k: st(p2r[k + "_r6"]) for k in ("B", "C1", "C2")},
    "p3": {k: st(p3[k]) for k in ("B", "C1", "C2")},
    "daily": {k: p2(v) for k, v in rep["P4_daily_mdd"].items()},
    "eq25": {"B": round(p5["B"]["max_eq_mdd25"] * 100), "C1": round(p5["C1"]["max_eq_mdd25"] * 100)},
    "split": {"A_only": st(rep["split"]["C1"]["A_only"]), "H_only": st(rep["split"]["C1"]["H_only"])},
}

EX = R["explore"]
labels = [
    ("X_V_only", "只看估值：PE 分位 ≥ 80% 就清仓该市场"),
    ("X_T_only", "只看趋势：跌破 10 个月均线就清仓该市场"),
    ("X_L_only", "只看资金面：短端利率 3 个月升 ≥ 1 个百分点就清仓"),
    ("X_G_only", "只看美国：v2.2 偏防守 / 防守就清仓 A 股、港股"),
    ("X5_local3", "只用本地三张票（不看美国）按比例"),
    ("X6_C1_bond", "C1，不用的仓位放上证国债"),
    ("X7_C2_bond", "C2，不用的仓位放上证国债"),
    ("X8_V70", "C1，估值阈值改 70%"),
    ("X9_V90", "C1，估值阈值改 90%"),
    ("X10_C1_A_only", "C1 只管 A 股（港股一直满仓）"),
    ("X11_C1_H_only", "C1 只管港股（A 股一直满仓）"),
    ("X12_C2_maj3", "四票里至少 3 张有利才满仓，否则清仓"),
]
explore = [{"id": k, "label": l, **st(EX[k])} for k, l in labels]

V = R["vote_unfavorable_share"]
votes = {m: {k: round(V[m][k] * 100) for k in ("V", "T", "L", "G")} for m in ("A", "H")}
p = C["C1"]["R3"]["p"]
out = {
    "study": "L-117", "date": "2026-12-01", "prereg": "76046f0d",
    "window": R["window"], "months": B["n"],
    "main": main, "gates": {"C1": gates("C1"), "C2": gates("C2")},
    "recent": recent, "years": years, "report": report, "explore": explore, "votes": votes,
    "holm": {"p": round(p, 3), "x3": round(min(1, 3 * p), 3), "x4": round(min(1, 4 * p), 3)},
    "replication": {"n": REP["n"], "maxDiff": REP["max_absdiff"]},
}
dst = os.path.join(ROOT, "src/features/strategy-lab/data/three-market-sizing.json")
json.dump(out, open(dst, "w"), ensure_ascii=False, indent=1)
print("wrote", dst)
