#!/usr/bin/env python3
"""L-077 页面数据：results.json → src/features/strategy-lab/data/strategy-optimize.json（百分数，两位小数）。

用法：research-py/.venv/bin/python -I docs/research/strategy-optimize-2026-11-30/export_ui.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["pass"]:
    raise SystemExit("第二实现不一致，不导出")

p = lambda x: round(x * 100, 2)
pp = lambda x: round(x * 100, 2)  # 百分点差
sp = lambda x: f"{'−' if x < 0 else ''}{abs(x):.2f}%"  # 页面用 U+2212 负号


def row(s):
    return {"cagr": p(s["cagr"]), "mdd": p(s["mdd"]), "vol": p(s["vol"]), "sharpe": round(s["sharpe"], 2)}


sub = r["report"]["subperiods"]
main = {}
for n in ["K1", "K2", "B", "H"]:
    main[n] = {**row(r["main"][n]), "pre2010": p(sub["pre2010"][n]["cagr"]), "post2010": p(sub["post2010"][n]["cagr"])}

LABEL = {"G1": "年化高于现行和持有标普", "G2": "回撤不比现行深超过 1 个百分点", "G3": "两半都更好", "G4": "晚一个月执行",
         "G5": "安慰剂", "G6": "去掉最好一年", "G7": "成本翻倍", "G8": "1973–2026 长窗口"}
gates = {}
for n in ["K1", "K2"]:
    g = r["gates"][n]
    b = g["basic"]
    mB = r["main"]["B"]["mdd"]
    h1, h2 = g["halves"]["h1"], g["halves"]["h2"]
    pl = g["placebo"]
    txt = {
        "G1": f"{p(r['main'][n]['cagr']):.2f}% 对现行 {p(r['main']['B']['cagr']):.2f}%、持有 {p(r['main']['H']['cagr']):.2f}%",
        "G2": f"{sp(p(r['main'][n]['mdd']))} 对 {sp(p(mB))}，深 {pp(mB - r['main'][n]['mdd']):.2f} 个百分点（1987 年股灾）",
        "G3": f"年化 +{pp(h1['dCagrB']):.2f} / +{pp(h2['dCagrB']):.2f} 个百分点，但回撤深 {pp(h1['B']['mdd'] - h1['cand']['mdd']):.2f} / {pp(h2['B']['mdd'] - h2['cand']['mdd']):.2f}",
        "G4": f"年化 {p(g['late']['cand']['cagr']):.2f}% 对 {p(g['late']['B']['cagr']):.2f}%，回撤深 {pp(g['late']['B']['mdd'] - g['late']['cand']['mdd']):.2f}",
        "G5": (f"板块标签置换 p {pl['label_p']:.3f}（校正后 {pl['holm']:.3f}）" if n == "K1"
               else f"板块标签 p {pl['label_p']:.3f}，管理期货时点平移 p {pl['time_p']:.2f}"),
        "G6": f"去掉 {g['dropBest']['year']} 年后 {p(g['dropBest']['cand']):.2f}% 对现行 {p(g['dropBest']['B']):.2f}%、持有 {p(g['dropBest']['H']):.2f}%",
        "G7": f"年化 {p(g['cost2']['cand']['cagr']):.2f}% 对 {p(g['cost2']['B']['cagr']):.2f}%，回撤深 {pp(g['cost2']['B']['mdd'] - g['cost2']['cand']['mdd']):.2f}",
    }
    if n == "K1":
        L = g["long"]
        txt["G8"] = f"年化 {p(L['cand']['cagr']):.2f}% 对 {p(L['B']['cagr']):.2f}% / 持有 {p(L['H']['cagr']):.2f}%，回撤深 {pp(L['B']['mdd'] - L['cand']['mdd']):.2f}"
    gates[n] = {"verdict": g["verdict"], "failed": g["failed"],
                "rows": [{"id": k, "label": LABEL[k], "pass": bool(b[k]), "text": txt[k]} for k in txt]}

etf = r["report"]["etf"]
crises_lbl = {"C08": "1987 股灾", "C09": "1990", "C10": "1998", "C11": "2000–02", "C12": "2007–09", "C13": "2020 急跌", "C14": "2022"}
crises = [{"id": c["id"], "label": crises_lbl[c["id"]], **{n: p(c[n]) for n in ["H", "B", "K1", "K2"]}} for c in r["report"]["crises"]]
lastbull = r["report"]["bulls"][-1]
explore = [{"id": k, "label": v["label"], "window": v["window"][0], "cagr": p(v["cand"]["cagr"]), "mdd": p(v["cand"]["mdd"]),
            "sharpe": round(v["cand"]["sharpe"], 2), "dB": pp(v["dCagrB"]), "dH": pp(v["dCagrH"]), "dMdd": pp(v["dMddB"]),
            "dPost2011": pp(v["dCagrB_post2011"])} for k, v in r["explore"].items()]
c3 = r["explore_E3_check"]
out = {
    "study": "L-077", "prereg": "f6ec1011", "date": "2026-11-30",
    "window": {"start": r["windows"]["main"][0], "end": r["windows"]["main"][1], "months": r["windows"]["main"][2]},
    "main": main, "gates": gates,
    "etf": {"start": etf["window"][0], "B": p(etf["B"]["cagr"]), "K1kf": p(etf["K1_kf"]["cagr"]), "K1etf": p(etf["K1_etf"]["cagr"]),
            "K2kf": p(etf["K2_kf"]["cagr"]), "K2etf": p(etf["K2_etf"]["cagr"])},
    "crises": crises,
    "lastBull": {"first": lastbull["first"], "last": lastbull["last"], **{n: p(lastbull[n]) for n in ["H", "B", "K1", "K2"]}},
    "explore": explore,
    "e3": {"cagr": p(r["explore"]["E3"]["cand"]["cagr"]), "mdd": p(r["explore"]["E3"]["cand"]["mdd"]),
           "timeP": round(c3["time_p"], 2), "post2010": p(c3["subperiods"]["post2010"]["cagr"]),
           "lateCagr": p(c3["late"]["cand"]["cagr"]), "cost2Cagr": p(c3["cost2"]["cand"]["cagr"]),
           "avgMf": round(c3["avgMF"] * 100)},
    "placebo": {"k1LabelP": round(r["gates"]["K1"]["placebo"]["label_p"], 3), "k2TimeP": round(r["gates"]["K2"]["placebo"]["time_p"], 2)},
    "replicationMaxDiff": rep["maxDiff"],
}
dst = ROOT / "src/features/strategy-lab/data/strategy-optimize.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("写入", dst.relative_to(ROOT))
