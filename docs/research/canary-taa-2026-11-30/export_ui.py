#!/usr/bin/env python3
"""L-089 导出页面数据：results.json（主实现）+ replication.json（第二实现一致才导出）→ src/features/strategy-lab/data/canary-taa.json。"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = json.loads((HERE / "results.json").read_text())
REP = json.loads((HERE / "replication.json").read_text())
if not REP["ok"]:
    raise SystemExit("第二实现不一致，不导出")


def p2(x):
    return round(x * 100, 2)


def pts(x):
    return f"{'+' if x > 0 else '−' if x < 0 else ''}{abs(x):.2f}"


def pc(x):
    return f"{'−' if x < 0 else ''}{abs(x * 100):.2f}%"


def g(c, i):
    return next(r for r in R["gates"][c] if r["id"] == i)


main = {}
for k in ("C1", "C2", "B", "H"):
    s = R["main"][k]
    main[k] = {"cagr": p2(s["cagr"]), "mdd": p2(s["mdd"]), "sharpe": round(s["sharpe"], 2), "vol": p2(s["vol"]),
               "avgEquity": round(s["avgEquity"] * 100, 1), "ddPeak": s["ddPeak"], "ddTrough": s["ddTrough"]}
    for seg, key in [("pre", "pre"), ("post", "post"), ("s2015", "2015"), ("s2020", "2020"), ("s2023", "2023")]:
        main[k][seg] = {"cagr": p2(R["periods"][key][k]["cagr"]), "mdd": p2(R["periods"][key][k]["mdd"])}

B, C1, C2 = R["main"]["B"], R["main"]["C1"], R["main"]["C2"]
d3 = g("C1", "D3")
r1a, r1b = g("C1", "R1")["halves"], g("C2", "R1")["halves"]
gates = {
    "C1": [
        {"id": "D1", "label": "回撤至少浅 3 个百分点", "pass": g("C1", "D1")["pass"],
         "text": f"{pc(C1['mdd'])} 对 {pc(B['mdd'])}，浅 {g('C1', 'D1')['val']:.2f}"},
        {"id": "D2", "label": "年化不低于现行 − 0.5", "pass": g("C1", "D2")["pass"],
         "text": f"{pc(C1['cagr'])} 对 {pc(B['cagr'])}，{pts(g('C1', 'D2')['val'])}"},
        {"id": "D3", "label": "胜过同平均比例静态缩放", "pass": d3["pass"],
         "text": f"{pc(C1['cagr'])} 对静态 {pc(d3['static']['cagr'])}（平均保留 {d3['kappa'] * 100:.1f}% 股票）"},
        {"id": "R1", "label": "两半都成立", "pass": g("C1", "R1")["pass"],
         "text": f"回撤浅 {r1a[0]['dMdd']:.2f} / {r1a[1]['dMdd']:.2f}；年化 {pts(r1a[0]['dCagr'])} / {pts(r1a[1]['dCagr'])}（后半要 ≥ −1）"},
        {"id": "R2", "label": "晚一个月执行", "pass": g("C1", "R2")["pass"],
         "text": f"回撤浅 {g('C1', 'R2')['dMdd']:.2f}，年化 {pts(g('C1', 'R2')['dCagr'])}"},
        {"id": "R3", "label": "信号随机平移（安慰剂）", "pass": g("C1", "R3")["pass"],
         "text": f"p {g('C1', 'R3')['p']:.3f}（校正后 {g('C1', 'R3')['q']:.3f}）；353 次平移回撤中位 {pc(g('C1', 'R3')['medianMdd'])}"},
        {"id": "R4", "label": "去掉防守最好的一段危机", "pass": g("C1", "R4")["pass"],
         "text": f"去掉 {g('C1', 'R4')['dropped'][0]} 至 {g('C1', 'R4')['dropped'][1]} 后仍浅 {g('C1', 'R4')['dMdd']:.2f}"},
        {"id": "R5", "label": "成本翻倍", "pass": g("C1", "R5")["pass"],
         "text": f"回撤浅 {g('C1', 'R5')['dMdd']:.2f}，年化 {pts(g('C1', 'R5')['dCagr'])}"},
        {"id": "R6", "label": "2015 年起仍成立", "pass": g("C1", "R6")["pass"],
         "text": f"回撤浅 {g('C1', 'R6')['dMdd']:.2f}，年化 {pts(g('C1', 'R6')['dCagr'])}（要 ≥ −1）；2020 年起 {pts(g('C1', 'R6')['since2020']['dCagr'])}，2023 年起 {pts(g('C1', 'R6')['since2023']['dCagr'])}"},
    ],
    "C2": [
        {"id": "O1", "label": "年化至少高 1 个百分点", "pass": g("C2", "O1")["pass"],
         "text": f"{pc(C2['cagr'])} 对 {pc(B['cagr'])}，{pts(g('C2', 'O1')['val'])}"},
        {"id": "O2", "label": "回撤不深超过 3 个百分点", "pass": g("C2", "O2")["pass"],
         "text": f"{pc(C2['mdd'])} 对 {pc(B['mdd'])}，深 {-g('C2', 'O2')['val']:.2f}（2000–2003 年）"},
        {"id": "O3", "label": "夏普不低于现行", "pass": g("C2", "O3")["pass"],
         "text": f"{C2['sharpe']:.3f} 对 {B['sharpe']:.3f}"},
        {"id": "R1", "label": "两半都成立", "pass": g("C2", "R1")["pass"],
         "text": f"年化 {pts(r1b[0]['dCagr'])} / {pts(r1b[1]['dCagr'])}；前半回撤深 {-r1b[0]['dMdd']:.2f}（容差 6）"},
        {"id": "R2", "label": "晚一个月执行", "pass": g("C2", "R2")["pass"],
         "text": f"年化 {pts(g('C2', 'R2')['dCagr'])}，回撤深 {-g('C2', 'R2')['dMdd']:.2f}"},
        {"id": "R3", "label": "信号随机平移（安慰剂）", "pass": g("C2", "R3")["pass"],
         "text": f"p {g('C2', 'R3')['p']:.3f}（校正后 {g('C2', 'R3')['q']:.3f}）；平移年化中位 {pc(g('C2', 'R3')['medianCagr'])}"},
        {"id": "R4", "label": "去掉最好一年", "pass": g("C2", "R4")["pass"],
         "text": f"去掉 {g('C2', 'R4')['droppedYear']} 年后仍多 {pts(g('C2', 'R4')['dCagr'])}"},
        {"id": "R5", "label": "成本翻倍", "pass": g("C2", "R5")["pass"],
         "text": f"年化 {pts(g('C2', 'R5')['dCagr'])}，回撤深 {-g('C2', 'R5')['dMdd']:.2f}"},
        {"id": "R6", "label": "2015 年起仍成立", "pass": g("C2", "R6")["pass"],
         "text": f"年化 {pts(g('C2', 'R6')['dCagr'])}，回撤深 {-g('C2', 'R6')['dMdd']:.2f}；2020 年起 {pts(g('C2', 'R6')['since2020']['dCagr'])}，2023 年起 {pts(g('C2', 'R6')['since2023']['dCagr'])}"},
    ],
}
crisis = [{"peak": r["peak"], "trough": r["trough"], "mkt": p2(r["mktDd"]), "B": p2(r["B"]), "C1": p2(r["C1"]),
           "C2": p2(r["C2"]), "H": p2(r["H"])} for r in R["crisis"]]
state = [{"bad": int(k), "months": v["months"], "mkt": p2(v["mkt"]), "z": p2(v["z"])} for k, v in sorted(R["canary"]["byState"].items())]
explore = []
for r in R["explore"]:
    explore.append({"id": r["id"], "label": r["label"], "start": r["start"], "cagr": p2(r["cagr"]), "mdd": p2(r["mdd"]),
                    "sharpe": round(r["sharpe"], 2), "refCagr": p2(r["H"]["cagr"] if r["id"] == "X2" else r["B"]["cagr"]),
                    "refMdd": p2(r["H"]["mdd"] if r["id"] == "X2" else r["B"]["mdd"]), "ref": "持有标普" if r["id"] == "X2" else "现行",
                    "postCagr": p2(r["post"]["cagr"]), "postRef": p2(r["post"]["Hcagr"] if r["id"] == "X2" else r["post"]["Bcagr"]),
                    "s2015Cagr": p2(r["s2015"]["cagr"]), "s2015Mdd": p2(r["s2015"]["mdd"]),
                    "s2015Ref": p2(r["s2015"]["Hcagr"] if r["id"] == "X2" else r["s2015"]["Bcagr"]),
                    "s2015RefMdd": p2(r["s2015"]["Hmdd"] if r["id"] == "X2" else r["s2015"]["Bmdd"])})
standalone = []
for r in R["standalone"]:
    row = {"id": r["id"], "label": r["label"], "published": r["published"]}
    for seg in ("full", "pre", "post", "s2015"):
        s = r[seg]
        row[seg] = {"cagr": p2(s["cagr"]), "mdd": p2(s["mdd"]), "H": p2(s["Hcagr"]), "Hmdd": p2(s["Hmdd"]),
                    "r6040": p2(s["r6040cagr"]), "months": s["months"], "type": s["type"]}
    standalone.append(row)
sp = R["special"]
out = {
    "study": R["study"], "prereg": R["prereg"], "date": R["date"], "window": R["window"],
    "prepost": R["prepost"], "standaloneWindow": {"start": R["standaloneWindow"][0], "end": R["standaloneWindow"][1]},
    "verdicts": R["verdicts"], "main": main, "gates": gates, "crisis": crisis, "state": state,
    "special": {k: {kk: p2(vv) for kk, vv in v.items()} for k, v in sp.items()},
    "canaryMonths": {k: v for k, v in sorted(R["canary"]["badCount"].items())},
    "explore": explore, "standalone": standalone,
    "spy": {seg: {"cagr": p2(v["cagr"]), "mdd": p2(v["mdd"])} for seg, v in R["standaloneRefs"]["SPY"].items()},
    "placebo": {c: {"p": round(g(c, "R3")["p"], 4), "q": round(g(c, "R3")["q"], 4)} for c in ("C1", "C2")},
    "replicationMaxDiff": REP["maxDiff"], "replicationCompared": REP["compared"],
}
dst = ROOT / "src/features/strategy-lab/data/canary-taa.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("wrote", dst)
