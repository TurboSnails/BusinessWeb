"""L-095 页面数据导出：results.json → src/features/strategy-lab/data/etf-adjust-audit.json。
先检查第二实现一致（replication-compare.json 无未解释不一致）才导出。用法：python3 -I export_ui.py"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "../../.."))
R = json.load(open(os.path.join(HERE, "results.json"), encoding="utf-8"))
CMP = json.load(open(os.path.join(HERE, "replication-compare.json"), encoding="utf-8"))
if CMP["mismatches"]:
    raise SystemExit("第二实现有未解释的不一致，不导出")


def r(x, d=2):
    return None if x is None else round(x, d)


def t1row(label, a, b):
    return {"label": label, "n": b["n"], "ruleQ": r(a["ruleAnnMed"]), "ruleP": r(b["ruleAnnMed"]), "holdQ": r(a["holdAnnMed"]), "holdP": r(b["holdAnnMed"]),
            "higherQ": a["higher"], "higherP": b["higher"], "ruleDdP": r(b["ruleDdMed"]), "holdDdP": r(b["holdDdMed"]), "shallowerQ": a["shallower"], "shallowerP": b["shallower"]}


q5, p5 = R["t1"]["qfq"]["fiveYear"], R["t1"]["P"]["fiveYear"]
t1 = [t1row("近五年 · 全部", q5["all"], p5["all"]), t1row("近五年 · A 股类", q5["aShare"], p5["aShare"]),
      t1row("近五年 · 海外、港股相关、商品", q5["nonA"], p5["nonA"]), t1row("近五年 · 起点已过预热", q5["fullFiveYears"], p5["fullFiveYears"])]
for a, b in zip(R["t1"]["qfq"]["periods"], R["t1"]["P"]["periods"]):
    t1.append(t1row(f"A 股类 · {a['label']}（{a['from'][:7]} 至 {a['to'][:7]}）", a, b))

t2 = []
for i, sp in enumerate(["2023-01-01", "2024-01-01", "2024-07-01"]):
    A, B = R["t2"]["A"][i], R["t2"]["B"][i]
    t2.append({"split": sp, "macdSelA": r(A["macdSel"]["excess"]), "macdSelB": r(B["macdSel"]["excess"]), "macdSelBeatB": f"{B['macdSel']['beat']}/{B['macdSel']['n']}",
               "hsAllA": r(A["hsAll"]["excess"]), "hsAllB": r(B["hsAll"]["excess"]), "hsAllBeatB": B["hsAll"]["beat"],
               "cybAllB": r(B["cybAll"]["excess"]), "hsSelB": r(B["hsSel"]["excess"]), "hsSelNB": f"{B['hsSel']['beat']}/{B['hsSel']['n']}",
               "ddB": r(B["hsAll"]["dd"], 1), "holdDdB": r(B["hsAll"]["holdDd"], 1), "macdSelGapD": r(R["t2"]["D"][i]["macdSel"]["excess"])})
pub = R["t2"]["published"]

w = R["t3"]
t3 = []
for wid, label in [("since2021", "2021 年起"), ("five", "近五年"), ("recent", "2019 年起"), ("all", "全部历史")]:
    for key, name in [("hs", "沪深 300 择时"), ("cyb", "创业板择时 Y1"), ("macd", "纯 MACD")]:
        k = ("full_" + key) if wid != "all" else key
        a, b = w["hfq"][wid][k], w["P"][wid][k]
        t3.append({"window": label, "plan": name, "n": b["n"], "annH": r(a["annual"]), "annP": r(b["annual"]), "holdH": r(a["hold"]), "holdP": r(b["hold"]),
                   "bothH": a["both"], "bothP": b["both"], "ddP": r(b["dd"], 1), "holdDdP": r(b["holdDd"], 1)})
big = sorted([x for x in w["perEtfAll"] if x["hsP"] is not None and x["hsH"] is not None], key=lambda x: -abs(x["hsP"] - x["hsH"]))[:6]

k1 = R["K1"]["510300"]
beta = [{"year": y, "P": r(k1["P"][y]["beta"]), "Q": r(k1["Q"][y]["beta"]), "H": r(k1["H"][y]["beta"])} for y in sorted(k1["P"])]

snaps = R["t4"]["snapshots"]
ev = R["eventCheck"]
out = {
    "study": "L-095", "date": "2026-11-30", "prereg": "23e0ce0d", "trials": 0,
    "events": {"etfs": len(ev), "divEtfs": sum(1 for e in ev if e["divs"]), "divs": sum(e["divs"] for e in ev), "divMatched": sum(e["e1"]["matched"] for e in ev),
               "splitEtfs": sum(1 for e in ev if e["splits"]), "splits": sum(len(e["splits"]) for e in ev)},
    "beta510300": beta,
    "worstEtf": next(x for x in R["distortion"] if x["code"] == "512690"),
    "negativeQ": [{"code": x["code"], "minQ": x["minQ"]} for x in R["distortion"] if x["minQ"] <= 0],
    "extremeDays": {"Q": sum(1 for x in R["extremes"] if abs(x["q"]) > 15), "P": sum(1 for x in R["extremes"] if abs(x["p"]) > 15)},
    "t1": t1,
    "t2": t2, "t2published": pub,
    "t3": t3, "t3PerEtfShift": w["perEtfShift"]["hs"], "t3Biggest": big,
    "t3bQvsP": w["t3b"]["qfqVsP"],
    "t4": {"snapshots": len(snaps), "compared": sum(s["compared"] for s in snaps), "qVsP": sum(s["qVsP"] for s in snaps), "pVsSnap": sum(s["pVsSnap"] for s in snaps),
           "latest": snaps[-1]["asOf"], "latestTiming": snaps[-1]["Ptiming"],
           "historyHs": {y: v["share"] for y, v in R["t4"]["history"]["hs"].items()}, "tradeDates": R["t4"]["tradeDates"]},
    "hfqPages": {"hs": [x["date"] for x in w["ratioDisagree"]["recentDates"]["hs_hfq"]], "cyb": [x["date"] for x in w["ratioDisagree"]["recentDates"]["cyb_hfq"]]},
    "tencentGaps": R["K3"]["510300"]["gaps"],
    "verdicts": [
        {"study": "L-063 朋友择时分时段回测", "verdict": "数字需更正，结论不变", "line": "规则年化中位 8.7% → 7.7%，持有不变，回撤更浅 81 / 81 不变"},
        {"study": "L-003 朋友策略样本外", "verdict": "结论不变（入选组小样本数字变动 1–2.5 个百分点）", "line": "择时全部 +3.1 / +1.8 / +2.2，回撤约减半；MACD 名单仍无预测力"},
        {"study": "Train 长历史回测", "verdict": "数字需更正，结论不变", "line": "2021 年起沪深 300 择时 6.0% → 8.2%；单只 ETF 54 / 91 只变动超过 1 个百分点"},
        {"study": "影子运行实时读数", "verdict": "不受影响", "line": "11 份快照逐项相同；2021 年以前的历史回放不可信"},
        {"study": "/lab/etf-signal-plans 等用后复权比值的页面", "verdict": "实时读数受影响", "line": "2026 年沪深 300 择时 6 天、创业板择时 8 天牛熊相反"},
    ],
    "replication": {"compared": CMP["compared"], "maxAbsDiff": CMP["maxAbsDiffExcludingTies"], "ties": len(CMP["knownTies"])},
}
dst = os.path.join(ROOT, "src/features/strategy-lab/data/etf-adjust-audit.json")
json.dump(out, open(dst, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("写入", dst)
