#!/usr/bin/env python3
"""L-081 页面数据：results.json → src/features/strategy-lab/data/factor-sleeve-us.json（百分数，两位小数）。

用法：research-py/.venv/bin/python -I docs/research/factor-sleeve-us-2026-11-30/export_ui.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["ok"]:
    raise SystemExit("第二实现不一致，不导出")

p = lambda x: round(x * 100, 2)
p1 = lambda x: round(x * 100, 1)


def s(x):
    return {"cagr": p(x["cagr"]), "mdd": p(x["mdd"]), "sharpe": round(x["sharpe"], 3), "ddPeak": x["peak"], "ddTrough": x["trough"]}


main = {k: s(r["main"][k]) for k in ["C1", "C2", "B", "H"]}
for k in main:
    main[k]["post2000"] = p(r["segments"]["post2000"][k]["cagr"])
    main[k]["post2010"] = p(r["segments"]["post2010"][k]["cagr"])

LABEL = {"O1": "年化至少比现行高 1 个百分点", "O2": "最大回撤不比现行深超过 3 个百分点", "O3": "夏普不低于现行",
         "R1": "前后两半都更高（回撤在 6 个百分点内）", "R2": "档位晚一个月仍成立", "R3": "增量不是运气（自助法）",
         "R4": "去掉增量最大的一年仍更高", "R5": "成本翻倍仍成立"}


def short(k, g):
    i = g["id"]
    if i == "O1":
        return f"+{g['value']*100:.2f}"
    if i == "O2":
        return f"{'深' if g['value'] < 0 else '浅'} {abs(g['value'])*100:.2f}"
    if i == "O3":
        c, b = r["main"][k]["sharpe"], r["main"]["B"]["sharpe"]
        return f"{c:.3f} 对 {b:.3f}"
    if i == "R1":
        h1, h2 = g["halves"]
        return f"前半 {h1['dCagr']*100:+.2f}、后半 {h2['dCagr']*100:+.2f}"
    if i in ("R2", "R5"):
        d = g["mdd"] - g["mddB"]
        return f"{(g['cagr']-g['cagrB'])*100:+.2f}，回撤{'深' if d < 0 else '浅'} {abs(d)*100:.2f}"
    if i == "R3":
        return f"p {g['p']:.3f}（Holm {g['pHolm']:.3f}）"
    if i == "R4":
        return f"去掉 {g['year']} 年后 {g['dCagr']*100:+.2f}"


gates = {}
for k in ["C1", "C2"]:
    G = r["gates"][k]
    gates[k] = {"verdict": G["verdict"], "failed": G["failed"],
                "rows": [{"id": g["id"], "label": LABEL[g["id"]], "pass": bool(g["pass"]), "text": short(k, g).replace("-", "−")} for g in G["rows"]]}

segs = []
for key, label in (("post2000", "2000 年起"), ("postPubMom", "动量发表后（1993-04 起）"), ("postPubProf", "盈利发表后（2013-05 起）"), ("post2010", "2010 年起")):
    sg = r["segments"][key]
    segs.append({"key": key, "label": label, "start": sg["window"][0], "end": sg["window"][1],
                 **{k: {"cagr": p(sg[k]["cagr"]), "mdd": p(sg[k]["mdd"])} for k in ["C1", "C2", "B", "H"]}})

cr = r["crash"]
crash = [{"key": nm, "label": lab, **{k: p1(cr[nm][k]) for k in ["C1", "C2", "B", "H"]},
          "legMOM": p1(cr[nm]["leg_MOM"]), "legPROF": p1(cr[nm]["leg_PROF"]), "legMKT": p1(cr[nm]["leg_MKT"])}
         for nm, lab in (("y2009", "2009 全年"), ("mar_may2009", "2009 年 3–5 月"))]
crises = [{"label": nm, **{k: p1(v[k]) for k in ["C1", "C2", "B", "H"]}} for nm, v in r["crises"].items()]

e = r["etf"]
etf = {"window": e["window"][:2], "months": e["window"][2],
       "rows": [{"key": k, **{f: (p(e[k][f]) if f != "sharpe" else round(e[k][f], 2)) for f in ("cagr", "mdd", "sharpe")}}
                for k in ["B_etf", "C1_etf", "C2_etf", "hold_SPY", "hold_MTUM", "hold_QUAL"]],
       "overlap": {"window": e["overlap"]["window"][:2], "B_etf": p(e["overlap"]["B_etf"]["cagr"]), "C1_etf": p(e["overlap"]["C1_etf"]["cagr"]),
                   "momVsMtum": {"corr": round(e["overlap"]["MOM_vs_MTUM"]["corr"], 2), "dCagr": p(e["overlap"]["MOM_vs_MTUM"]["dCagr"])},
                   "profVsQual": {"corr": round(e["overlap"]["PROF_vs_QUAL"]["corr"], 2), "dCagr": p(e["overlap"]["PROF_vs_QUAL"]["dCagr"])}},
       "after2023": {"window": e["after2023"]["window"][:2], **{k: p(e["after2023"][k]["cagr"]) for k in ["B_etf", "C1_etf", "hold_SPY", "hold_MTUM"]}}}

explore = [{"id": x["id"], "label": x["label"], "cagr": p(x["cagr"]), "mdd": p(x["mdd"]), "sharpe": round(x["sharpe"], 3),
            "dB": p(x["dB"]), "dMdd": p(x["dMdd"]), "post2010dB": p(x["post2010dB"])} for x in r["explore"]]

out = {
    "study": "L-081", "date": "2026-11-30", "prereg": r["spec"], "type": "进攻型",
    "window": {"start": r["window"]["main"][0], "end": r["window"]["main"][1], "months": r["window"]["main"][2]},
    "main": main, "gates": gates, "segments": segs, "crash": crash, "crises": crises, "etf": etf, "explore": explore,
    "replicationMaxDiff": rep["maxDiff"], "replicationN": rep["n"],
}
dst = ROOT / "src/features/strategy-lab/data/factor-sleeve-us.json"
dst.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
print(dst)
