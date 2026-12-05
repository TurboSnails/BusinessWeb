"""L-136 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/etf-hk-cross-frontier.json（百分数）。
第二实现不一致时拒绝导出。"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
r = json.load(open(os.path.join(HERE, "results.json")))
rep = json.load(open(os.path.join(HERE, "replication.json")))
assert rep["all_match"], "第二实现不一致，拒绝导出"
pc = lambda x: round(x * 100, 2)


def st(s, exposure=None):
    return {"cagr": pc(s["cagr"]), "mdd": pc(s["mdd"]), "sharpe": round(s["sharpe"], 2),
            "exposure": round((exposure if exposure is not None else s.get("avg_exposure", 1.0)) * 100, 1)}


m, g = r["main"], r["gates"]
main = {"C1": st(m["C1"]), "B": st(m["B"], 1.0), "K": st(m["K"], m["K"]["exposure"]), "H": st(m["H"], 1.0)}
GATE_TXT = {
    "D1": ("D1 回撤比等权持有浅 ≥ 10 个百分点", f"浅 {g['D1']['diff_pp']:.2f} 个百分点"),
    "D2": ("D2 年化 ≥ 等权持有 − 1 个百分点", f"差 {g['D2']['diff_pp']:+.2f} 个百分点"),
    "D3": ("D3 年化胜过同平均仓位恒定持有", f"{pc(g['D3']['c1']):.2f}% 对 {pc(g['D3']['k']):.2f}%"),
    "R1": ("R1 前后两半都更浅、年化差 ≥ −2", "；".join(f"{h['win'][0][:4]}–{h['win'][1][:4]} 浅 {h['mdd_diff_pp']:.2f}、年化 {h['cagr_diff_pp']:+.2f}" for h in g["R1"]["halves"])),
    "R2": ("R2 信号晚一个月", f"浅 {g['R2']['mdd_diff_pp']:.2f}、年化 {g['R2']['cagr_diff_pp']:+.2f}"),
    "R3": ("R3 时点安慰剂（循环平移）p ≤ 0.10", f"p {g['R3']['p']:.3f}（{g['R3']['n_shifts']} 次平移，平移中位回撤 {pc(g['R3']['shift_mdd_median']):.1f}%）"),
    "R4": ("R4 去掉防守最好的一段", f"去掉 {g['R4']['removed']['peak']} → {g['R4']['removed']['trough']} 后仍浅 {g['R4']['mdd_diff_pp']:.2f}"),
    "R5": ("R5 成本翻倍", f"浅 {g['R5']['mdd_diff_pp']:.2f}、年化 {g['R5']['cagr_diff_pp']:+.2f}"),
    "R6": ("R6 2015 年起仍更浅、年化差 ≥ −2", f"浅 {g['R6']['mdd_diff_pp']:.2f}、年化 {g['R6']['cagr_diff_pp']:+.2f}"),
}
gates = [{"id": k, "label": GATE_TXT[k][0], "text": GATE_TXT[k][1], "pass": bool(g[k]["pass"])} for k in GATE_TXT]
recent = []
for stt, lab in [("2015-01", "2015 年起"), ("2020-01", "2020 年起"), ("2023-01", "2023 年起"), ("2007-04", "论文发表后（2007-04 起）")]:
    v = r["segments_recent"][stt]
    recent.append({"label": lab, **{k: {"cagr": pc(v[k]["cagr"]), "mdd": pc(v[k]["mdd"])} for k in ["C1", "B", "K", "H"]}})
E = r["exploration"]


def ex(key, cand, ref, label, study, note=""):
    s = E[key]["stats"]
    rc = E[key]["recent"]["2015-01"]
    return {"key": key, "label": label, "study": study, "window": f"{E[key]['window'][0]} 至 {E[key]['window'][1]}",
            "cand": {"cagr": pc(s[cand]["cagr"]), "mdd": pc(s[cand]["mdd"]), "sharpe": round(s[cand]["sharpe"], 2)},
            "ref": {"cagr": pc(s[ref]["cagr"]), "mdd": pc(s[ref]["mdd"]), "sharpe": round(s[ref]["sharpe"], 2)},
            "recent": {"cand": pc(rc[cand]["cagr"]), "ref": pc(rc[ref]["cagr"]), "candMdd": pc(rc[cand]["mdd"]), "refMdd": pc(rc[ref]["mdd"])},
            "refLabel": note}


explore = [
    ex("X1", "X1t", "X1s", "X1 风险平价权重 + 趋势过滤", "rotation-generalize", "风险平价不过滤"),
    ex("X2", "X2", "B", "X2 改用 12 个月动量过滤", "rotation-generalize", "五类等权持有"),
    ex("X3", "X3", "B", "X3 离场的那份放国债", "etf-timing-lowvol", "五类等权持有"),
    ex("X4", "X4", "B", "X4 离场只减一半", "hk-timing", "五类等权持有"),
    ex("X5", "X5", "X5s", "X5 A 股一格换成创业板", "trend-offense-cn", "同五类不过滤"),
    ex("X6", "X6", "EW4", "X6 L-092 原池四只各自过滤（国债兜底）", "rotation-generalize", "原池四只等权"),
    ex("X7", "X7", "H", "X7 美股在均线上才持恒指（港元）", "hk-timing", "持有恒指含息"),
    ex("X7", "X7b", "K7b", "X7b 同上，美股破位时留一半", "hk-timing", "同平均仓位恒定持有"),
    ex("X8", "X8", "B50", "X8 A 股、美股各半，每腿各自过滤", "cn-us-allocation", "一直各半"),
    ex("X8b", "X8b", "B50", "X8b A 股、美股按波动倒数分配", "cn-us-allocation", "一直各半"),
    ex("X9a", "rule", "K", "X9a 朋友规则 × 沪深 300 全收益", "etf-timing-confirm", "同平均仓位恒定持有"),
    ex("X9b", "rule_bond", "H", "X9b 朋友规则，空仓时持国债", "etf-timing-lowvol", "持有沪深 300 全收益"),
]
x9 = E["X9a"]
friend_recent = [{"label": lab, "rule": pc(x9["recent"][k]["rule"]["cagr"]), "ruleMdd": pc(x9["recent"][k]["rule"]["mdd"]),
                  "K": pc(x9["recent"][k]["K"]["cagr"]), "KMdd": pc(x9["recent"][k]["K"]["mdd"])}
                 for k, lab in [("2015-01", "2015 年起"), ("2020-01", "2020 年起"), ("2023-01", "2023 年起")]]
frontier = [
    {"id": "lab-etf-timing-confirm", "title": "朋友 ETF 规则 2005–2010 确认", "line": "没有 2021 年后支持「比值过滤 + MACD 金叉」的顶刊；规则冷却到 2027-02-26，只做了把试验次数折进夏普的描述（X9a）。", "tested": True},
    {"id": "lab-etf-timing-lowvol", "title": "空仓时改持红利低波", "line": "GTAA / 双动量把场外资金放国债而不是另一类股票；空仓持国债（X9b）保住了防守。", "tested": True},
    {"id": "lab-etf-timing-periods", "title": "朋友规则分时段", "line": "按 2015 / 2020 / 2023 年起对同平均仓位恒定持有分段（X9c 描述）。", "tested": True},
    {"id": "lab-trend-offense-cn", "title": "朋友规则换到创业板", "line": "趋势文献主张分散地做：把创业板放进五类组合的一格（X5），不再押单一标的。", "tested": True},
    {"id": "lab-rotation-generalize", "title": "ETF 动量轮动换池", "line": "文献主流是「每类各自绝对趋势过滤 + 等权」而不是每天挑第一（Faber 2007、Clare 等 2016）——本研究的确认候选。", "tested": True},
    {"id": "lab-hk-timing", "title": "港股趋势择时", "line": "美股领先其他市场（Rapach-Strauss-Zhou 2013 JF）：用标普趋势管恒指（X7）；快慢趋势混合属冷却期变体，没算。", "tested": True},
    {"id": "lab-hk-short-south", "title": "港股卖空急升降仓", "line": "卖空兴趣预测大盘（Rapach-Ringgenberg-Zhou 2016 JFE）的去趋势写法是同一数据上的变体，冷却到 2027-02-26；南向资金论文预测的是个股短期截面。本轮不测。", "tested": False},
    {"id": "lab-ah-rotation", "title": "A / H 同股不同价", "line": "2026 年 arXiv 研究发现沪港通后溢价平均扩大 18.4%、不收敛，另一篇结论相反；文献分歧且 L-100 冷却，本轮不测。", "tested": False},
    {"id": "lab-cn-us-allocation", "title": "A 股和美股倾斜", "line": "估值 + 动量合成已测过（L-102 X8、L-117）；改测 L-102 没用过的「每腿各自趋势过滤」（X8）与波动倒数（X8b）。", "tested": True},
]
out = {
    "study": "L-136", "date": "2026-12-06", "prereg": r["spec"], "window": r["window"],
    "gradeByGates": r["grade_by_gates"], "finalLabel": "超预算 · 只按探索",
    "main": main, "gates": gates, "recent": recent,
    "yearly2008": {k: pc(r["yearly"]["2008"][k]) for k in ["C1", "B", "H"]},
    "inMarket": {k: round(v * 100, 1) for k, v in r["asset_in_market"].items()},
    "explore": explore, "friendRecent": friend_recent,
    "friendDsr": {"psr": round(x9["psr_vs_K"], 3), "dsr10": round(x9["dsr_vs_K"]["10"], 3), "dsr30": round(x9["dsr_vs_K"]["30"], 3),
                  "avgPosition": round(x9["avg_position"] * 100, 1)},
    "frontier": frontier,
    "replication": {"items": rep["n"], "maxDiff": rep["max_abs_diff"]},
}
p = os.path.join(ROOT, "src", "features", "strategy-lab", "data", "etf-hk-cross-frontier.json")
json.dump(out, open(p, "w"), ensure_ascii=False, indent=1)
print("wrote", p)
