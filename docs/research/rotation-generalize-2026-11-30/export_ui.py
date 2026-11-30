"""L-099 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/rotation-generalize.json。
第二实现不一致时拒绝导出。用法：python3 -I docs/research/rotation-generalize-2026-11-30/export_ui.py"""
import json, os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
res = json.load(open(os.path.join(HERE, "results.json")))
rep = json.load(open(os.path.join(HERE, "replication.json")))
assert rep["all_ok"], "第二实现不一致，拒绝导出"

P = lambda x: round(100 * x, 2)
pp = lambda x: ("+" if x >= 0 else "−") + "%.2f" % abs(100 * x)


def s(st):
    o = {"cagr": P(st["ann"]), "mdd": P(st["mdd"])}
    if "sharpe" in st:
        o["sharpe"] = round(st["sharpe"], 3)
    if "switches_per_year" in st:
        o["switchesPerYear"] = round(st["switches_per_year"], 1)
    return o


LABELS = {"O1": "O1 年化 ≥ 持有 + 2 个百分点", "O2": "O2 回撤不比持有深超过 3 个百分点", "O3": "O3 夏普 ≥ 持有",
          "O4": "O4 年化高于池内等权", "R1": "R1 前后两半都领先", "R2": "R2 再晚一天换仓", "R3": "R3 随机挪动换仓时点",
          "R4": "R4 去掉最好的一年", "R5": "R5 成本翻倍", "R6": "R6 2015 年起仍领先"}
SEG_LABELS = {"half1": "前半", "half2": "后半", "since2013H2": "2013 年 7 月起", "since2015": "2015 年起",
              "since2020": "2020 年起", "since2023": "2023 年起"}


def gate_rows(E):
    g, ok = E["gates"], E["pass"]
    t = {
        "O1": "差 %s" % pp(g["O1"]), "O2": "差 %s" % pp(g["O2"]), "O3": "差 %+.3f" % g["O3"], "O4": "差 %s" % pp(g["O4"]),
        "R1": "前半 %s、后半 %s" % (pp(g["R1"]["half1"]["dAnn"]), pp(g["R1"]["half2"]["dAnn"])),
        "R2": "年化 %.2f%%（差 %s）" % (P(g["R2"]["ann"]), pp(g["R2"]["dAnn"])),
        "R3": "p %.3f（Holm %.3f）" % (g["R3"]["p"], g["R3"]["p_holm"]),
        "R4": "去掉 %s 年后差 %s" % (g["R4"]["year"], pp(g["R4"]["dAnn"])),
        "R5": "年化 %.2f%%（差 %s）" % (P(g["R5"]["ann"]), pp(g["R5"]["dAnn"])),
        "R6": "年化差 %s，回撤差 %s" % (pp(g["R6"]["dAnn"]), pp(g["R6"]["dMdd"])),
    }
    return [{"id": k, "label": LABELS[k], "pass": bool(ok[k]), "text": t[k]} for k in LABELS]


def cand(k, label, names):
    E = res[k]
    return {
        "label": label, "verdict": E["verdict"], "failed": [k2 for k2, v in E["pass"].items() if not v],
        "window": {"start": E["window"][0], "end": E["window"][1]},
        "C": s(E["stats"]), "H": s(E["H"]), "EW": s(E["EW"]), "M": s(E["report"]["M_static"]),
        "closeT": s(E["report"]["close_t"]),
        "best": {"name": E["report"]["best_single"]["name"], **s(E["report"]["best_single"])},
        "timeShare": [{"name": n, "pct": round(100 * v, 1)} for n, v in zip(names, E["stats"]["time_share"])],
        "placeboMedian": P(E["gates"]["R3"]["placebo_median_ann"]),
        "gates": gate_rows(E),
        "segments": [{"key": sk, "label": SEG_LABELS[sk], "start": v["start"], "C": s(v["C"]), "H": s(v["H"]),
                      "EW": s(E["segments_EW"][sk])} for sk, v in E["segments"].items()],
        "curves": E["curves"],
    }


x = res["explore"]
x4 = x["X4_random"]["by_L"]["25"]
a = x4["all"]
out = {
    "study": "L-099", "date": "2026-11-30", "prereg": res["meta"]["prereg"], "generalize": res["generalize"],
    "l092": s(x["L092_pool"]), "l092H": s(x["L092_pool"]["H"]), "l092EW": s(x["L092_pool"]["EW"]),
    "C1": cand("C1", "C1 美元同构池：SPY / QQQ / EFA / GLD，IEF 兜底", ["SPY 美国大盘", "QQQ 纳指 100", "EFA 海外发达", "GLD 黄金", "IEF 中期国债"]),
    "C2": cand("C2", "C2 A 股机械选池：上证 50 / 恒生 / 黄金，国债兜底", ["上证 50", "恒生指数", "黄金", "国债"]),
    "c2SameDay": s(res["C2"]["report"]["same_day_hk"]),
    "x4": {
        "nCombos": x["X4_random"]["n_combos"], "H": s(x["X4_random"]["H"]),
        "ann": {k: P(v) for k, v in a["ann"].items()}, "mdd": {k: P(v) for k, v in a["mdd"].items()},
        "dAnnEW": {k: P(v) for k, v in a["d_ann_EW"].items()}, "ewAnn": {k: P(v) for k, v in x4["ew_all"].items()},
        "shareO1": round(100 * a["share_O1"], 1), "shareGtEW": round(100 * a["share_gt_EW"], 1), "shareGtH": round(100 * a["share_gt_H"], 1),
        "l092Pct": round(x4["l092_pool"]["pct_rank"], 2), "l092Rank": x4["l092_pool"]["rank"],
        "random": {"median": P(x4["random1000"]["ann"]["50"]), "shareO1": round(100 * x4["random1000"]["share_O1"], 1),
                   "shareGtEW": round(100 * x4["random1000"]["share_gt_EW"], 1), "l092Pct": round(x4["random1000"]["l092_pct_rank"], 1),
                   "unique": x4["random1000"]["unique_combos"]},
        "since2015": {"H": P(x4["since2015_clarify1"]["H_ann"]), "median": P(x4["since2015_clarify1"]["ann"]["50"]),
                      "shareGtH": round(100 * x4["since2015_clarify1"]["share_gt_H"], 1),
                      "shareGtEW": round(100 * x4["since2015_clarify1"]["share_gt_EW"], 1),
                      "dAnnEWMedian": P(x4["since2015_clarify1"]["d_ann_EW"]["50"]),
                      "l092": P(x4["since2015_clarify1"]["l092_ann"]), "l092Pct": round(x4["since2015_clarify1"]["l092_pct_rank"], 2)},
        "hist": x4["hist"], "histEdges": [round(100 * e) for e in x4["hist_edges"]],
        "top10": [{"pool": t["pool"], "cagr": P(t["ann"]), "mdd": P(t["mdd"])} for t in x4["top10"]],
        "assetMean": sorted([{"name": k, "cagr": P(v)} for k, v in x4["asset_mean_ann"].items()], key=lambda r: -r["cagr"]),
    },
    "lookback": {
        "looks": res["meta"]["looks"],
        "rows": [{"key": k, "label": lab, "cagr": [P(x["X1_lookback"][k][str(L)]["ann"]) for L in res["meta"]["looks"]]}
                 for k, lab in [("L092_pool", "L-092 原池"), ("C1", "C1 美元同构池"), ("C2", "C2 A 股机械选池"),
                                ("X2_industry", "A 股 10 个行业"), ("X3_hk", "港股池（2014 年 7 月起）")]]
                + [{"key": "X4_median", "label": "全部 5,985 种 4 只组合的中位数", "cagr": [P(x["X1_lookback"]["X4_median"][str(L)]) for L in res["meta"]["looks"]]}],
    },
    "explore": [
        {"key": k, "id": i, "label": lab, **s(x[k]), "hCagr": P(x[k]["H"]["ann"]), "ewCagr": P(x[k]["EW"]["ann"]) if "EW" in x[k] else None}
        for k, i, lab in [
            ("X2_industry", "X2", "A 股 10 个一级行业（全收益），国债兜底；对照沪深 300"),
            ("X3_hk", "X3", "港股池 2800 / 2828 / 3110 / 2840，港元现金兜底（2014-07 起）；对照盈富"),
            ("X3b_hk_3033", "X3b", "港股池再加恒生科技 3033（2020-10 起）；对照盈富"),
            ("X5_spy_qqq_gld_tlt_shy", "X5", "任务书版美元池 SPY / QQQ / GLD / TLT，SHY 兜底；对照 SPY"),
            ("X6_iwm_for_qqq", "X6", "C1 把 QQQ 换成小盘 IWM；对照 SPY"),
            ("X8_no_QQQ", "X8", "C1 去掉 QQQ"), ("X8_no_EFA", "X8", "C1 去掉 EFA"), ("X8_no_GLD", "X8", "C1 去掉 GLD"),
            ("X7_hsce", "X7", "C2 跨境腿换成国企指数（510900）；对照沪深 300"),
            ("X9_l092_spx", "X9", "L-092 原池把纳指换成人民币标普 500；对照沪深 300"),
        ]],
    "replication": {"items": rep["n_checks"], "maxDiff": float("%.1e" % rep["max_abs_diff"]), "allOk": rep["all_ok"]},
}
dst = os.path.join(ROOT, "src", "features", "strategy-lab", "data", "rotation-generalize.json")
json.dump(out, open(dst, "w"), ensure_ascii=False, indent=1)
print("written", dst)
