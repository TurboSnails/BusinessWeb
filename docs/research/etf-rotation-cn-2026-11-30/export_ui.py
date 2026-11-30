"""L-092 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/etf-rotation-cn.json。
第二实现不一致（replication.json 的 n_bad ≠ 0）时拒绝导出。用法：python3 -I export_ui.py"""
import json, os, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
OUT = os.path.join(ROOT, "src", "features", "strategy-lab", "data", "etf-rotation-cn.json")
PREREG = "3b9882d4"

res = json.load(open(os.path.join(HERE, "results.json")))
rep = json.load(open(os.path.join(HERE, "replication.json")))
if rep["n_bad"] != 0:
    raise SystemExit("第二实现不一致，拒绝导出")

P = lambda x: round(100 * x, 2)  # 百分数
pp = lambda x: ("+" if x >= 0 else "−") + "%.2f" % abs(100 * x)


def st(s):
    o = {"cagr": P(s["ann"]), "mdd": P(s["mdd"]), "sharpe": round(s.get("sharpe", float("nan")), 3)}
    if "switches_per_year" in s:
        o["switchesPerYear"] = round(s["switches_per_year"], 1)
    return o


main = {k: st(res[k]["stats"]) for k in ("C1", "C2")}
for k in ("H", "EW5", "F"):
    main[k] = st(res["controls"][k])
main["F"]["exposure"] = round(100 * res["controls"]["F"]["avg_exposure"], 1)
for k in ("C1", "C2"):
    main[k]["timeShare"] = [round(100 * x, 1) for x in res[k]["stats"]["time_share"]]
    main["M_" + k] = st(res["report"]["M_" + k])

LABEL = {"O1": "O1 年化比持有沪深 300 高 ≥ 2 个百分点", "O2": "O2 最大回撤不比持有深超过 3 个百分点", "O3": "O3 夏普不低于持有",
         "O4": "O4 年化高于五资产等权（防止好处只来自分散）", "R1": "R1 前后两半都跑赢、回撤不深超 6 个百分点",
         "R2": "R2 再晚 1 个交易日调仓", "R3": "R3 随机挪动持仓时点（安慰剂，Holm 校正 ≤ 0.10）", "R4": "R4 去掉占便宜最多的一年",
         "R5": "R5 交易成本翻倍", "R6": "R6 近期有效：2015 年起仍跑赢、回撤不深超 6 个百分点"}


def gate_rows(c):
    g, ok = res[c]["gates"], res[c]["pass"]
    t = {
        "O1": "年化差 %s 个百分点" % pp(g["O1"]),
        "O2": "回撤差 %s 个百分点（正数 = 更浅）" % pp(g["O2"]),
        "O3": "夏普差 %+.3f" % g["O3"],
        "O4": "比等权高 %s 个百分点" % pp(g["O4"]),
        "R1": "前半 %s / 后半 %s 个百分点；回撤差 %s / %s" % (pp(g["R1"]["half1"]["dAnn"]), pp(g["R1"]["half2"]["dAnn"]),
                                                    pp(g["R1"]["half1"]["dMdd"]), pp(g["R1"]["half2"]["dMdd"])),
        "R2": "年化 %.2f%%（差 %s）、回撤差 %s" % (100 * g["R2"]["ann"], pp(g["R2"]["dAnn"]), pp(g["R2"]["dMdd"])),
        "R3": "p = %.4f，校正后 %.4f（挪动后年化中位数 %.2f%%）" % (g["R3"]["p"], g["R3"]["p_holm"], 100 * g["R3"]["placebo_median_ann"]),
        "R4": "去掉 %s 年后年化差 %s 个百分点" % (g["R4"]["year"], pp(g["R4"]["dAnn"])),
        "R5": "年化 %.2f%%（差 %s）、回撤差 %s" % (100 * g["R5"]["ann"], pp(g["R5"]["dAnn"]), pp(g["R5"]["dMdd"])),
        "R6": "年化差 %s、回撤差 %s 个百分点" % (pp(g["R6"]["dAnn"]), pp(g["R6"]["dMdd"])),
    }
    return [{"id": k, "label": LABEL[k], "pass": bool(ok[k]), "text": t[k]} for k in LABEL]


gates = {c: {"verdict": res[c]["verdict"], "failed": [k for k, v in res[c]["pass"].items() if not v], "rows": gate_rows(c),
             "nums": {"r2Cagr": P(res[c]["gates"]["R2"]["ann"]), "r5Cagr": P(res[c]["gates"]["R5"]["ann"]),
                      "placeboMedian": P(res[c]["gates"]["R3"]["placebo_median_ann"])}} for c in ("C1", "C2")}

SEG = [("half1", "前半 %s 至 %s" % tuple(res["meta"]["halves"][0])), ("half2", "后半 %s 至 %s" % tuple(res["meta"]["halves"][1])),
       ("since2013H2", "2013-07 起（AMP 论文发表后，ETF 都已上市）"), ("since2015", "2015 年起"), ("since2020", "2020 年起"), ("since2023", "2023 年起")]
segments = []
for key, lab in SEG:
    row = {"key": key, "label": lab}
    for c in ("C1", "C2"):
        row[c] = st(res[c]["segments"][key])
    for c in ("H", "EW5"):
        row[c] = st(res["controls_segments"][c][key])
    segments.append(row)

years = sorted(res["yearly"]["H"])
yearly = [{"year": y, "C1": P(res["C1"]["yearly"][y]), "C2": P(res["C2"]["yearly"][y]), "H": P(res["yearly"]["H"][y]),
           "EW5": P(res["yearly"]["EW5"][y])} for y in years]

r = res["report"]
report = {
    "closeT": {"C1": st(r["close_t_C1"]), "C2": st(r["close_t_C2"])},
    "alt500": {"C1": st(r["alt500_C1"]), "C2": st(r["alt500_C2"]), "EW5": st(r["alt500_EW5"])},
    "etf": {"H": st(r["etf_H"]), "hold510300": st(r["etf_hold510300"]), "C1a": st(r["etf_a_C1"]), "C1b": st(r["etf_b_C1"]),
            "C2a": st(r["etf_a_C2"]), "C1proxy": st(r["proxy_same_window_C1"]), "C2proxy": st(r["proxy_same_window_C2"])},
    "proxyError": {k: {"corrWeekly": round(v["corr_weekly"], 3), "annProxy": P(v["ann_proxy_nofee"]), "annEtf": P(v["ann_etf"])}
                   for k, v in r["proxy_error"].items()},
    "premium": {
        "byYear": [{"year": y, "mean": P(v["mean"]), "max": P(v["max"]), "gt5": P(v["share_gt5"]), "gt10": P(v["share_gt10"])}
                   for y, v in sorted(r["premium_by_year"].items())],
        "C1": {"gt5": P(r["premium_C1"]["share_gt5"]), "gt10": P(r["premium_C1"]["share_gt10"]),
               "market": P(r["premium_C1"]["cum_market_while_held_since_etf"]), "nav": P(r["premium_C1"]["cum_nav_while_held_since_etf"])},
        "C2": {"gt5": P(r["premium_C2"]["share_gt5"]), "gt10": P(r["premium_C2"]["share_gt10"]),
               "market": P(r["premium_C2"]["cum_market_while_held_since_etf"]), "nav": P(r["premium_C2"]["cum_nav_while_held_since_etf"])},
        "suspendedDays": {y: v.get("暂停申购", 0) + v.get("限制大额申购", 0) for y, v in r["subscription_status_counts"].items()},
    },
}

XL = {"X1_L20": ("X1", "C1 回看 20 日"), "X1_L60": ("X1", "C1 回看 60 日"), "X1_L120": ("X1", "C1 回看 120 日"),
      "X2_roc20": ("X2", "20 日涨幅"), "X2_roc21": ("X2", "21 日涨幅"), "X2_roc25": ("X2", "25 日涨幅"),
      "X3_weekly": ("X3", "C1 每周调仓"), "X4_top2": ("X4", "C1 持前 2 名各半"),
      "X5_no_ndx": ("X5", "C1 去掉纳指"), "X5_no_gold": ("X5", "C1 去掉黄金"), "X5_no_cyb": ("X5", "C1 去掉创业板位置"),
      "X6_bond_ranked": ("X6", "C1 国债也参加排名"), "X7_12m_noskip": ("X7", "C2 改 12 个月不跳月"), "X7_6_1": ("X7", "C2 改 6−1 月"),
      "X7_1_3_6_12avg": ("X7", "C2 改 1/3/6/12 月平均"), "X7_top2": ("X7", "C2 持前 2 名"),
      "X8_90d_daily": ("X8", "Clenow 原书 90 日，每日"), "X8_90d_monthly": ("X8", "Clenow 原书 90 日，月末"),
      "X9_er_ba": ("X9", "二八轮动（沪深 300 对创业板位置，20 日）")}
explore = [{"key": k, "id": XL[k][0], "label": XL[k][1], **st(v)} for k, v in res["explore"].items()]

out = {
    "study": "L-092", "date": "2026-11-30", "prereg": PREREG,
    "window": {"start": res["meta"]["window"][0], "end": res["meta"]["window"][1]},
    "main": main, "gates": gates, "segments": segments, "yearly": yearly, "report": report, "explore": explore,
    "curves": res["curves"],
    "replication": {"items": rep["n_items"], "maxDiff": float("%.3g" % rep["max_abs_diff"])},
}
json.dump(out, open(OUT, "w"), ensure_ascii=False, indent=1)
print("wrote", OUT)
