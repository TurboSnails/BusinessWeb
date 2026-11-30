"""L-102 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/cn-us-allocation.json
只有第二实现全部一致（replication.json ok）才导出。用法：python3 -I export_ui.py"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
R = json.load(open(os.path.join(HERE, "results.json")))
REP = json.load(open(os.path.join(HERE, "replication.json")))
assert REP["ok"] and REP["max_abs_diff"] < 1e-9, "第二实现不一致，不导出"


def r2(x):
    return round(float(x), 2)


def sgn(x):
    return ("+" if x > 0.005 else "−" if x < -0.005 else "") + "%.2f" % abs(x)


def ab(x):
    return ("−" if x < 0 else "") + "%.2f" % abs(x)


def fp(x):
    return ("−" if x < 0 else "") + "%.2f%%" % abs(x)


S, D = R["stats"], R["detail"]
main = {k: {"cagr": r2(S[k]["ann"]), "mdd": r2(S[k]["mdd"]), "sharpe": r2(S[k]["sharpe"])} for k in ("A", "U", "B", "C1", "K", "C2")}
G, RB = R["gates"], R["robust"]


def rows_c1():
    m, h, la, db, pl = R["main"]["C1"], D["halves"]["C1"], D["late"]["C1"], D["cost_double"]["C1"], D["placebo"]["C1"]
    r4, r6 = D["r4"]["C1"], D["recent"]["2015"]["C1"]
    rm = r4["removed"]
    return [
        {"id": "D1", "label": "回撤比各半浅 ≥ 3 个百分点", "pass": G["C1"]["D1"],
         "text": "%s 对 %s，浅 %s" % (fp(S["C1"]["mdd"]), fp(S["B"]["mdd"]), ab(m["dmdd"]))},
        {"id": "D2", "label": "年化不比各半低超过 0.5", "pass": G["C1"]["D2"],
         "text": "%s 对 %s，差 %s" % (fp(S["C1"]["ann"]), fp(S["B"]["ann"]), sgn(m["dann"]))},
        {"id": "D3", "label": "年化高于「同平均比例一直不动」", "pass": G["C1"]["D3"],
         "text": "%s 对 %s（A 股 %.0f%% 不动）" % (fp(S["C1"]["ann"]), fp(S["K"]["ann"]), R["wbar_C1"] * 100)},
        {"id": "R1", "label": "前后两半回撤都更浅", "pass": RB["C1"]["R1"],
         "text": "前半浅 %s、后半浅 %s" % (ab(h[0]["dmdd"]), ab(h[1]["dmdd"]))},
        {"id": "R2", "label": "信号晚一个月仍成立", "pass": RB["C1"]["R2"], "text": "回撤只浅 %s" % ab(la["dmdd"])},
        {"id": "R3", "label": "时机安慰剂（两个候选校正后 p ≤ 0.10）", "pass": RB["C1"]["R3"],
         "text": "p %.3f，校正后 %.3f" % (pl["p"], pl["p_holm"])},
        {"id": "R4", "label": "去掉少亏最多的一段危机后仍更浅", "pass": RB["C1"]["R4"],
         "text": "去掉 %s 至 %s 后回撤差 %s" % (rm["peak"], rm["trough"], sgn(r4["after"]["dmdd"]))},
        {"id": "R5", "label": "成本翻倍仍成立", "pass": RB["C1"]["R5"], "text": "回撤只浅 %s" % ab(db["dmdd"])},
        {"id": "R6", "label": "2015 年起回撤仍更浅", "pass": RB["C1"]["R6"],
         "text": "浅 %s，年化差 %s" % (ab(r6["dmdd"]), sgn(r6["dann"]))},
    ]


def rows_c2():
    m, h, la, db, pl = R["main"]["C2"], D["halves"]["C2"], D["late"]["C2"], D["cost_double"]["C2"], D["placebo"]["C2"]
    r4, r6 = D["r4"]["C2"], D["recent"]["2015"]["C2"]
    return [
        {"id": "O1", "label": "年化比各半多 ≥ 1 个百分点", "pass": G["C2"]["O1"],
         "text": "%s 对 %s，多 %s" % (fp(S["C2"]["ann"]), fp(S["B"]["ann"]), ab(m["dann"]))},
        {"id": "O2", "label": "回撤不比各半深超过 3", "pass": G["C2"]["O2"],
         "text": "%s 对 %s，差 %s" % (fp(S["C2"]["mdd"]), fp(S["B"]["mdd"]), sgn(m["dmdd"]))},
        {"id": "O3", "label": "夏普不低于各半", "pass": G["C2"]["O3"], "text": "%.2f 对 %.2f" % (S["C2"]["sharpe"], S["B"]["sharpe"])},
        {"id": "R1", "label": "前后两半都多赚", "pass": RB["C2"]["R1"],
         "text": "前半 %s、后半 %s 个百分点" % (sgn(h[0]["dann"]), sgn(h[1]["dann"]))},
        {"id": "R2", "label": "信号晚一个月仍成立", "pass": RB["C2"]["R2"], "text": "年化差 %s" % sgn(la["dann"])},
        {"id": "R3", "label": "时机安慰剂（两个候选校正后 p ≤ 0.10）", "pass": RB["C2"]["R3"],
         "text": "p %.3f，校正后 %.3f" % (pl["p"], pl["p_holm"])},
        {"id": "R4", "label": "去掉最好一年仍多赚", "pass": RB["C2"]["R4"],
         "text": "去掉 %s 年后 %s" % (r4["removed_year"], sgn(r4["after"]["dann"]))},
        {"id": "R5", "label": "成本翻倍仍成立", "pass": RB["C2"]["R5"],
         "text": "多 %s、回撤差 %s" % (ab(db["dann"]), sgn(db["dmdd"]))},
        {"id": "R6", "label": "2015 年起仍多赚、回撤不深超过 6", "pass": RB["C2"]["R6"],
         "text": "多 %s、回撤差 %s" % (ab(r6["dann"]), sgn(r6["dmdd"]))},
    ]


gates = {}
for c, rows in (("C1", rows_c1()), ("C2", rows_c2())):
    gates[c] = {"verdict": R["verdict"][c], "failed": [r["id"] for r in rows if not r["pass"]], "rows": rows}

recent = []
for lab, key in (("2013-07（文献发表后）", "post_pub_2013_07"), ("2015 年起", "2015"), ("2020 年起", "2020"), ("2023 年起", "2023")):
    x = D["recent"][key]
    recent.append({"label": lab, "C1": r2(x["C1"]["c"]["ann"]), "C2": r2(x["C2"]["c"]["ann"]), "B": r2(x["C1"]["b"]["ann"]),
                   "A": r2(x["A"]["ann"]), "U": r2(x["U"]["ann"]),
                   "c1dMdd": r2(x["C1"]["dmdd"]), "c2dMdd": r2(x["C2"]["dmdd"])})
segments = [{"label": s["name"], "from": s["from"], "to": s["to"], **{k: round(s[k]["cum"], 1) for k in ("A", "U", "B", "C1", "C2")}}
            for s in R["segments"] if not s["name"].endswith("起")]
LBL = {"X1": "估值看绝对高低（A 股市盈率低于美股就偏 A 股）", "X2": "估值和 2005 年以来全部历史比", "X3": "估值分三档（中间各半）",
       "X4": "估值全换（100% / 0%）", "X5": "动量去掉最近一个月", "X6": "动量看 6 个月", "X7": "动量全换（100% / 0%）",
       "X8": "估值与动量各占一半", "X9": "5 年落后者补涨（偏向过去 5 年跌多的一边）", "X10": "动量从 2006 年算起",
       "X11": "只看美股长期市盈率（CAPE）", "X12_C1": "估值一年只调一次（12 月末）", "X12_C2": "动量一年只调一次（12 月末）"}
explore = [{"id": k.split("_")[0], "key": k, "label": LBL[k], "from": v["from"], "cagr": r2(v["ann"]), "mdd": r2(v["mdd"]),
            "dAnn": r2(v["dann"]), "dMdd": r2(v["dmdd"])} for k, v in R["explore"].items()]
q = R["qdii"]
qdii = {"window": ["2014-02", "2026-10"], "U": r2(q["U"]["ann"]), "Uidx": r2(q["index_same_window"]["U"]["ann"]),
        "B": r2(q["B"]["ann"]), "c1dAnn": r2(q["C1"]["dann"]), "c1dMdd": r2(q["C1"]["dmdd"]),
        "c2dAnn": r2(q["C2"]["dann"]), "c2dMdd": r2(q["C2"]["dmdd"]),
        "premC1": r2(q["premium_when_raising_us"]["C1"]["mean_pct"]), "premC1n": q["premium_when_raising_us"]["C1"]["n"],
        "premC2": r2(q["premium_when_raising_us"]["C2"]["mean_pct"]), "premC2n": q["premium_when_raising_us"]["C2"]["n"]}
v1 = R["v1_csindex"]
out = {
    "study": "L-102", "date": "2026-11-30", "prereg": R["spec_commit"], "window": R["window"], "months": R["n"],
    "main": main, "wbar": r2(R["wbar_C1"] * 100), "gates": gates, "recent": recent, "segments": segments,
    "states": {"c1Cn70": r2(R["states"]["C1"]["share_cn70"] * 100), "c2Cn70": r2(R["states"]["C2"]["share_cn70"] * 100),
               "same": r2(R["states"]["same_direction_share"] * 100)},
    "corr": r2(R["corr"]["main"]),
    "v1": {"csDMdd": r2(v1["csindex"]["dmdd"]), "lgDMdd": r2(v1["lg_same_window"]["dmdd"]), "agree": r2(v1["agree_share"] * 100)},
    "qdii": qdii, "explore": explore,
    "latest": {"month": R["signals_last"]["C1"]["month"], "peCn": r2(R["signals_last"]["C1"]["pe_cn"]),
               "peUs": r2(R["signals_last"]["C1"]["pe_us"]), "momGap": r2(R["signals_last"]["C2"]["mom"] * 100),
               "c1Cn": R["signals_last"]["C1"]["w_next"], "c2Cn": R["signals_last"]["C2"]["w_next"]},
    "replication": {"items": REP["n_compared"], "maxDiff": REP["max_abs_diff"]},
}
dst = os.path.join(ROOT, "src", "features", "strategy-lab", "data", "cn-us-allocation.json")
json.dump(out, open(dst, "w"), ensure_ascii=False, indent=1)
open(dst, "a").write("\n")
print("wrote", dst)
