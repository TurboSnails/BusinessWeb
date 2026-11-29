#!/usr/bin/env python3
"""L-085 页面数据：results.json → src/features/strategy-lab/data/defensive-sleeve.json（百分数，两位小数）。

用法：research-py/.venv/bin/python -I docs/research/defensive-sleeve-us-2026-11-30/export_ui.py
第二实现（replication.json）不一致时拒绝导出。
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["ok"]:
    raise SystemExit("第二实现不一致，不导出")

p = lambda x: None if x is None else round(x * 100, 2)  # noqa: E731
sp = lambda x: f"{'−' if x < 0 else ''}{abs(x):.2f}%"  # noqa: E731
pts = lambda x: f"{'+' if x > 0 else '−' if x < 0 else ''}{abs(x):.2f}"  # noqa: E731

sub = r["report"]["subperiods"]
main = {}
for n in ["C1", "C2", "R2", "E1", "B", "H"]:
    s = r["main"][n]
    main[n] = {"cagr": p(s["cagr"]), "mdd": p(s["mdd"]), "vol": p(s["vol"]), "sharpe": round(s["sharpe"], 3),
               "pre2010": p(sub["pre2010"][n]["cagr"]), "post2010": p(sub["post2010"][n]["cagr"]),
               "ddPeak": s["dd"]["peak"], "ddTrough": s["dd"]["trough"]}

LABEL = {"O1": "明显优势：年化至少比现行高 1 个百分点", "O2": "回撤差不多：不比现行深超过 3 个百分点", "O3": "夏普不低于现行",
         "R1": "前后两半都更好", "R2": "晚一个月执行", "R3": "安慰剂（状态随机平移）", "R4": "去掉最好的一年",
         "R5": "成本翻倍"}
mB = r["main"]["B"]


def rel(a, b):
    return f"深 {p(b - a):.2f}" if a < b - 1e-12 else (f"浅 {p(a - b):.2f}" if a > b + 1e-12 else "相同")


gates = {}
for n in ["C1", "C2"]:
    g = r["gates"][n]
    b = g["basic"]
    c = r["main"][n]
    h1, h2 = g["halves"]["h1"], g["halves"]["h2"]
    L, c2, pl, dy = g["late"], g["cost2"], g["placebo"], g["dropBestYear"]
    txt = {
        "O1": f"{p(c['cagr']):.2f}% 对 {p(mB['cagr']):.2f}%，多 {p(c['cagr'] - mB['cagr']):.2f} 个百分点",
        "O2": f"{sp(p(c['mdd']))} 对 {sp(p(mB['mdd']))}，{rel(c['mdd'], mB['mdd'])} 个百分点",
        "O3": f"{c['sharpe']:.3f} 对 {mB['sharpe']:.3f}",
        "R1": f"年化 {pts(p(h1['dCagr']))} / {pts(p(h2['dCagr']))} 个百分点；回撤{rel(h1['cand']['mdd'], h1['B']['mdd'])} / {rel(h2['cand']['mdd'], h2['B']['mdd'])}",
        "R2": f"年化 {p(L['cand']['cagr']):.2f}% 对 {p(L['B']['cagr']):.2f}%（多 {p(L['cand']['cagr'] - L['B']['cagr']):.2f}）；回撤{rel(L['cand']['mdd'], L['B']['mdd'])}",
        "R3": f"p {pl['p']:.3f}（校正后 {pl['holm']:.2f}）；{pl['shifts']} 次平移年化中位 {p(pl['median']):.2f}%，比实际还高",
        "R4": f"去掉 {dy['year']} 年后 {p(dy['cand']):.2f}% 对 {p(dy['B']):.2f}%（多 {p(dy['d']):.2f}）",
        "R5": f"年化 {p(c2['cand']['cagr']):.2f}% 对 {p(c2['B']['cagr']):.2f}%（多 {p(c2['cand']['cagr'] - c2['B']['cagr']):.2f}）；回撤{rel(c2['cand']['mdd'], c2['B']['mdd'])}",
    }
    gates[n] = {"verdict": g["verdict"], "failed": g["failed"], "type": r["type"][n],
                "placeboP": round(pl["p"], 3), "placeboMedian": p(pl["median"]),
                "rows": [{"id": k, "label": LABEL[k], "pass": bool(b[k]), "text": txt[k]} for k in txt]}

st = r["report"]["states"]
states = {}
for n in ["C1", "C2"]:
    s = st[n]
    states[n] = {"bondShare": round(s["bondShare"] * 100, 1), "switches": s["switches"],
                 "byState": {lab: {"months": row["months"], **{a: p(row[a]["annRet"]) for a in ("BONDF", "MF", "GOLDF", "CASH", "MKT")},
                                   "bondCorr": round(row["BONDF"]["corrMKT"], 2)} for lab, row in s["byState"].items()}}

EP_LABEL = {"1987-08": "1987 年股灾", "2020-01": "2020 年疫情急跌", "2000-03": "2000–02 年科网熊市", "2007-10": "2007–09 年金融危机",
            "2011-04": "2011 年欧债", "1998-06": "1998 年长期资本", "2021-12": "2022 年上半年加息", "2018-09": "2018 年四季度"}
episodes = []
for e in r["report"]["episodes"]:
    lab = e.get("label") or EP_LABEL.get(e["peak"], e["peak"])
    episodes.append({"label": lab, "from": e["peak"], "to": e["trough"], **{k: p(e[k]) for k in ("H", "B", "E1", "R2", "C1", "C2")}})

explore = []
for k, v in r["explore"].items():
    explore.append({"id": k, "label": v["label"], "window": v["window"], "cagr": p(v["cagr"]), "mdd": p(v["mdd"]),
                    "sharpe": round(v["sharpe"], 3), "dB": p(v["dB"]), "dMdd": p(v["ddDiff"]),
                    "post2010dB": p(v["post2010dB"]) if "post2010dB" in v else None})
rr = r["report"]["risingRate"]
out = {
    "study": "L-085", "prereg": "da6c449b", "date": "2026-11-30",
    "window": {"start": r["windows"]["main"][0], "end": r["windows"]["main"][1], "months": r["windows"]["main"][2]},
    "main": main, "gates": gates, "states": states, "episodes": episodes, "explore": explore,
    "risingRate": {"share": round(rr["share"] * 100, 1), "C1": p(rr["C1"]), "C2": p(rr["C2"]), "E1": p(rr["E1"])},
    "x13": {"B": p(r["explore"]["X13"]["sameWindow"]["B"]["cagr"]), "X1": p(r["explore"]["X13"]["sameWindow"]["X1"]["cagr"])},
    "x12": {"B": p(r["explore"]["X12a"]["sameWindow"]["B"]["cagr"]), "C1": p(r["explore"]["X12a"]["sameWindow"]["C1"]["cagr"])},
    "replicationMaxDiff": rep["maxDiff"], "replicationItems": rep["items"],
}
dst = ROOT / "src/features/strategy-lab/data/defensive-sleeve.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("写入", dst.relative_to(ROOT))
