#!/usr/bin/env python3
"""L-078 页面数据：results.json → src/features/strategy-lab/data/strategy-optimize-r2.json（百分数，两位小数）。

用法：research-py/.venv/bin/python -I docs/research/strategy-optimize-r2-2026-11-30/export_ui.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["ok"]:
    raise SystemExit("第二实现不一致，不导出")

p = lambda x: None if x is None else round(x * 100, 2)
sp = lambda x: f"{'−' if x < 0 else ''}{abs(x):.2f}%"  # 页面用 U+2212 负号
pts = lambda x: f"{'+' if x > 0 else '−' if x < 0 else ''}{abs(x):.2f}"

sub = r["report"]["subperiods"]
main = {}
for n in ["R2", "R1", "E1", "B", "H"]:
    s = r["main"][n]
    dd = r["main"][n + "_dd"]
    main[n] = {"cagr": p(s["cagr"]), "mdd": p(s["mdd"]), "vol": p(s["vol"]), "sharpe": round(s["sharpe"], 2),
               "pre2010": p(sub["pre2010"][n]["cagr"]), "post2010": p(sub["post2010"][n]["cagr"]),
               "ddPeak": dd["peak"], "ddTrough": dd["trough"]}

LABEL = {"G1": "年化高于现行和持有标普", "G2": "回撤不比现行深超过 1 个百分点", "G3": "两半都更好", "G4": "晚一个月执行",
         "G5": "时点安慰剂（信号随机平移）", "G6": "去掉最好一年 / 最好一段", "G7": "成本翻倍", "G8": "1973–2026 长窗口",
         "G9": "对「现行 + 管理期货、不回补」仍有增量"}
mB = r["main"]["B"]["mdd"]
gates = {}
for n in ["R1", "R2"]:
    g = r["gates"][n]
    b = g["basic"]
    h1, h2 = g["halves"]["h1"], g["halves"]["h2"]
    pl = g["placebo"]
    dy, dw = g["dropBestYear"], g["dropBestWindow"]
    L, c2 = g["late"], g["cost2"]
    deeper = lambda a, bb: f"深 {p(bb - a):.2f}" if a < bb - 1e-12 else (f"浅 {p(a - bb):.2f}" if a > bb + 1e-12 else "相同")
    txt = {
        "G1": f"{p(r['main'][n]['cagr']):.2f}% 对现行 {p(r['main']['B']['cagr']):.2f}%、持有 {p(r['main']['H']['cagr']):.2f}%",
        "G2": f"{sp(p(r['main'][n]['mdd']))} 对 {sp(p(mB))}，{deeper(r['main'][n]['mdd'], mB)} 个百分点（{r['main'][n + '_dd']['trough'][:4]} 年）",
        "G3": f"年化 {pts(p(h1['dCagrB']))} / {pts(p(h2['dCagrB']))} 个百分点；回撤{deeper(h1['cand']['mdd'], h1['B']['mdd'])} / {deeper(h2['cand']['mdd'], h2['B']['mdd'])}",
        "G4": f"年化 {p(L['cand']['cagr']):.2f}% 对 {p(L['B']['cagr']):.2f}%、持有 {p(L['H']['cagr']):.2f}%；回撤{deeper(L['cand']['mdd'], L['B']['mdd'])}",
        "G5": f"p {pl['p']:.3f}（校正后 {pl['holm']:.3f}）；{pl['shifts']} 次平移年化中位 {p(pl['median']):.2f}%",
        "G6": f"去掉 {dy['year']} 年 {p(dy['cand']):.2f}% 对 {p(dy['B']):.2f}% / {p(dy['H']):.2f}%；去掉 {dw['window'][0]} 至 {dw['window'][1]} 段 {p(dw['cand']):.2f}% 对 {p(dw['B']):.2f}% / {p(dw['H']):.2f}%",
        "G7": f"年化 {p(c2['cand']['cagr']):.2f}% 对 {p(c2['B']['cagr']):.2f}%、持有 {p(c2['H']['cagr']):.2f}%；回撤{deeper(c2['cand']['mdd'], c2['B']['mdd'])}",
    }
    if n == "R1":
        LL = g["long"]
        txt["G8"] = f"年化 {p(LL['cand']['cagr']):.2f}% 对 {p(LL['B']['cagr']):.2f}% / 持有 {p(LL['H']['cagr']):.2f}%；回撤{deeper(LL['cand']['mdd'], LL['B']['mdd'])}"
    else:
        v = g["vsE1"]
        txt["G9"] = f"全期 {pts(p(v['main']))}、前半 {pts(p(v['h1']))}、后半 {pts(p(v['h2']))} 个百分点"
    gates[n] = {"verdict": g["verdict"], "failed": g["failed"],
                "rows": [{"id": k, "label": LABEL[k], "pass": bool(b[k]), "text": txt[k]} for k in txt]}

bottoms = [{"trough": b["trough"], "from": b["from"], "to": b["to"], "H": p(b["H"]), "B": p(b["B"]), "R1": p(b["R1"]),
            "R2": p(b["R2"]), "refillMonths": b["refillMonths"], "longWindow": bool(b.get("longWindow"))} for b in r["report"]["bottoms"]]
fb = r["report"]["fakeBottom2002"]
fake = [{"key": k, "cum": p(fb["cum"][k]), "dd": p(fb["episodeDD"][k]["mdd"]), "peak": fb["episodeDD"][k]["peak"],
         "trough": fb["episodeDD"][k]["trough"]} for k in ["H", "B", "E1", "R1", "R2", "X1"]]
explore = [{"id": k, "label": v["label"], "cagr": p(v["cagr"]), "mdd": p(v["mdd"]), "sharpe": round(v["sharpe"], 2),
            "dB": p(v["dB"]), "dH": p(v["dH"]), "dMdd": p(v["ddDiff"]), "post2010dB": p(v["post2010dB"])}
           for k, v in r["explore"].items()]
lit = r["postHoc"]["R2_literal"]
out = {
    "study": "L-078", "prereg": "76c585a7", "date": "2026-11-30",
    "window": {"start": r["windows"]["main"][0], "end": r["windows"]["main"][1], "months": r["windows"]["main"][2]},
    "main": main, "gates": gates, "bottoms": bottoms, "fake2002": fake, "explore": explore,
    "refill": {"months": r["refill"]["mainMonths"], "runs": len(r["refill"]["mainRuns"]),
               "avgEquityB": round(r["refill"]["avgEquityMain"]["B"] * 100, 1), "avgEquityR1": round(r["refill"]["avgEquityMain"]["R1"] * 100, 1),
               "avgMfR2": round(r["refill"]["avgMFMain"]["R2"] * 100, 1),
               "windowWins": r["report"]["windowWins"]["R1"], "windowCount": r["report"]["windowWins"]["n"]},
    "r2Literal": {"cagr": p(lit["cagr"]), "mdd": p(lit["mdd"])},
    "x1": {"cagr": p(r["explore"]["X1"]["cagr"]), "mdd": p(r["explore"]["X1"]["mdd"])},
    "placeboP": round(r["gates"]["R2"]["placebo"]["p"], 3),
    "replicationMaxDiff": rep["maxDiff"],
}
dst = ROOT / "src/features/strategy-lab/data/strategy-optimize-r2.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("写入", dst.relative_to(ROOT))
