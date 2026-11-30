"""L-106 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/cross-market-combo.json
只有第二实现全部一致（replication.json ok）才导出。用法：python3 -I export_ui.py"""
import json
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
R = json.load(open(os.path.join(HERE, "results.json")))
REP = json.load(open(os.path.join(HERE, "replication.json")))
assert REP["ok"] and REP["max_abs_diff"] < 1e-9, "第二实现不一致，不导出"


def p2(x):
    return round(float(x) * 100, 2)


def r2(x):
    return round(float(x), 2)


def sg(x):
    v = float(x) * 100
    return ("+" if v > 0.005 else "−" if v < -0.005 else "") + "%.2f" % abs(v)


def ab(x):
    return "%.2f" % abs(float(x) * 100)


def fp(x):
    v = float(x) * 100
    return ("−" if v < 0 else "") + "%.2f%%" % abs(v)


M = R["main"]


def st(k):
    return {"cagr": p2(M[k]["ann"]), "mdd": p2(M[k]["mdd"]), "sharpe": r2(M[k]["sharpe"]), "vol": p2(M[k]["vol"])}


main = {k: st(k) for k in ("C1", "C2", "B", "H300", "SPXi", "K_C1", "K_C2", "US", "Acomp", "HK", "HSIi")}


def gate_rows(c):
    g = R["gates"][c]
    h = g["R1"]["halves"]
    return [
        {"id": "D1", "label": "回撤比「三个指数等权」浅 ≥ 10 个百分点", "pass": g["D1"]["pass"],
         "text": "%s 对 %s，浅 %s" % (fp(M[c]["mdd"]), fp(M["B"]["mdd"]), ab(g["D1"]["val"]))},
        {"id": "D2", "label": "年化不比它低超过 1 个百分点", "pass": g["D2"]["pass"],
         "text": "%s 对 %s，差 %s" % (fp(M[c]["ann"]), fp(M["B"]["ann"]), sg(g["D2"]["val"]))},
        {"id": "D3", "label": "年化高于「同样平均仓位一直不动」", "pass": g["D3"]["pass"],
         "text": "%s 对 %s" % (fp(g["D3"]["C"]), fp(g["D3"]["K"]))},
        {"id": "R1", "label": "前后两半都更好", "pass": g["R1"]["pass"],
         "text": "前半 %s / 浅 %s；后半 %s / 浅 %s" % (sg(h[0]["d_ann"]), ab(h[0]["d_mdd"]), sg(h[1]["d_ann"]), ab(h[1]["d_mdd"]))},
        {"id": "R2", "label": "规则晚一个月执行仍达标", "pass": g["R2"]["pass"],
         "text": "回撤浅 %s（要 10）、年化 %s" % (ab(g["R2"]["d_mdd"]), sg(g["R2"]["d_ann"]))},
        {"id": "R3", "label": "重抽样后优势仍在（校正后 p ≤ 0.10）", "pass": g["R3"]["pass"],
         "text": "p %.3f，校正后 %.3f" % (g["R3"]["p"], g["R3"]["holm"])},
        {"id": "R4", "label": "去掉帮得最多的一段下跌仍更浅", "pass": g["R4"]["pass"],
         "text": "去掉 %s 后仍浅 %s" % (g["R4"]["dropped"], ab(g["R4"]["d_mdd"]))},
        {"id": "R5", "label": "成本翻倍仍达标", "pass": g["R5"]["pass"],
         "text": "回撤浅 %s（要 10）、年化 %s" % (ab(g["R5"]["d_mdd"]), sg(g["R5"]["d_ann"]))},
        {"id": "R6", "label": "2015 年起仍更好", "pass": g["R6"]["pass"],
         "text": "年化 %s，浅 %s" % (sg(g["R6"]["d_ann"]), ab(g["R6"]["d_mdd"]))},
    ]


SEGL = {"2008": "2008 年（港股为替身）", "2015": "2015-06 至 2016-02 A 股股灾", "2018": "2018 年", "2020": "2020 年 1–3 月疫情急跌", "2022": "2022 年"}
segments = []
for k in ("2008", "2015", "2018", "2020", "2022"):
    s = R["segments"][k]
    segments.append({"label": SEGL[k], **{n: (None if s[n] is None else round(s[n]["cum"] * 100, 1)) for n in ("C1", "C2", "B", "H300", "SPXi", "US", "Acomp", "HK", "HSIi")}})
recent = []
for k, lab in (("2015", "2015-01 起"), ("2020", "2020-01 起"), ("2023", "2023-01 起")):
    x = R["recent"][k]
    recent.append({"label": lab, **{n: {"cagr": p2(x[n]["ann"]), "mdd": p2(x[n]["mdd"])} for n in ("C1", "C2", "B", "H300", "SPXi")}})
D = R["decomp"]
decomp = {X: {"WA_B": p2(D[X]["WA_B"]), "comp": p2(D[X]["COMP"]), "divC1": p2(D[X]["DIV_C1"]), "divB": p2(D[X]["DIV_B"]),
              "c1VsB": p2(D[X]["C1_vs_B"]["total"]), "c1VsAvg": p2(D[X]["C1_vs_avgIndex"]["total"])} for X in ("ann", "mdd", "vol")}
swap = {k: {"dAnn": p2(v["d_ann"]), "dMdd": p2(v["d_mdd"])} for k, v in D["swapOne"].items()}
C = R["corr"]
corr = [{"label": lab, "all": r2(C[k]["avgAll"]), "crash": r2(C[k]["avgCrash"]), "rest": r2(C[k]["avgRest"]), "n": C[k]["nCrash"]}
        for k, lab in (("main_components", "2014–2026 · 三个组件"), ("main_indexes", "2014–2026 · 三个指数"),
                       ("ext_components", "2007–2026 · 三个组件"), ("ext_indexes", "2007–2026 · 三个指数"))]
E = R["explore"]
explore = [
    {"id": "X1", "label": "再加可转债双低，四块各 1/4（2018-02 起）", "cagr": p2(E["X1_4blocks"]["C"]["ann"]), "mdd": p2(E["X1_4blocks"]["C"]["mdd"]),
     "ref": "四个指数 %s / %s" % (fp(E["X1_4blocks"]["B4"]["ann"]), fp(E["X1_4blocks"]["B4"]["mdd"]))},
    {"id": "X2", "label": "A 股 50%、港股 25%、美股 25%", "cagr": p2(E["X2_local50"]["C"]["ann"]), "mdd": p2(E["X2_local50"]["C"]["mdd"]),
     "ref": "同比例指数 %s / %s" % (fp(E["X2_local50"]["B"]["ann"]), fp(E["X2_local50"]["B"]["mdd"]))},
    {"id": "X3", "label": "三块之间按季度调回", "cagr": p2(E["X3_quarterly"]["ann"]), "mdd": p2(E["X3_quarterly"]["mdd"]), "ref": "—"},
    {"id": "X4", "label": "只要港股 + 美股两块", "cagr": p2(E["X4_HK+US"]["C"]["ann"]), "mdd": p2(E["X4_HK+US"]["C"]["mdd"]),
     "ref": "两指数各半 %s / %s" % (fp(E["X4_HK+US"]["B"]["ann"]), fp(E["X4_HK+US"]["B"]["mdd"]))},
    {"id": "X4b", "label": "只要 A 股 + 美股两块", "cagr": p2(E["X4_A+US"]["C"]["ann"]), "mdd": p2(E["X4_A+US"]["C"]["mdd"]),
     "ref": "两指数各半 %s / %s" % (fp(E["X4_A+US"]["B"]["ann"]), fp(E["X4_A+US"]["B"]["mdd"]))},
    {"id": "X7", "label": "C2 波动窗口改 12 个月", "cagr": p2(E["X7_sigma12"]["ann"]), "mdd": p2(E["X7_sigma12"]["mdd"]), "ref": "—"},
    {"id": "X8", "label": "港股换成能直接买的 3110 ETF", "cagr": p2(E["X8_3110"]["ann"]), "mdd": p2(E["X8_3110"]["mdd"]), "ref": "—"},
]
X_ = R["exec"]
out = {
    "study": "L-106", "date": "2026-11-30", "prereg": R["prereg"], "window": R["window"]["main"][:2], "months": R["window"]["main"][2],
    "main": main, "ebar": {"C1": round(M["C1"]["ebar"] * 100, 1), "C2": round(M["C2"]["ebar"] * 100, 1)},
    "w2": {k: round(v * 100, 1) for k, v in R["W2"]["mean"].items()},
    "gates": {c: {"verdict": R["gates"][c]["verdict"], "failed": R["gates"][c]["failed"], "rows": gate_rows(c)} for c in ("C1", "C2")},
    "decomp": decomp, "swap": swap, "segments": segments, "recent": recent, "corr": corr, "explore": explore,
    "ext": {k: {"cagr": p2(R["ext"][k]["ann"]), "mdd": p2(R["ext"][k]["mdd"])} for k in ("C1", "B", "H300", "SPXi")},
    "exec": {"premMean": p2(X_["prem513500"]["mainMean"]), "premMax": p2(X_["prem513500"]["mainMax"]),
             "prem2025Mean": p2(X_["prem513500"]["since2025Mean"]), "prem2025Max": p2(X_["prem513500"]["since2025Max"]),
             "taxC1": p2(X_["divTax20"]["C1"]["ann"]), "taxHK": p2(X_["divTax20"]["HK"]["ann"])},
    "replication": {"n": REP["n_checked"], "maxDiff": REP["max_abs_diff"], "pDiff": round(REP["R3"]["max_p_diff"], 4)},
}
path = os.path.join(ROOT, "src/features/strategy-lab/data/cross-market-combo.json")
json.dump(out, open(path, "w"), ensure_ascii=False, indent=1)
open(path, "a").write("\n")
print("wrote", path)
