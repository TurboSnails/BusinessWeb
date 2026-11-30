#!/usr/bin/env python3
"""L-088 页面数据：results.json → src/features/strategy-lab/data/trend-offense-cn.json（百分数，两位小数）。
第二实现（replication.json）不一致时拒绝导出。
用法：python3 -I docs/research/trend-offense-cn-2026-11-30/export_ui.py"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["ok"]:
    raise SystemExit("第二实现不一致，不导出")

p = lambda x: None if x is None else round(x * 100, 2)
sp = lambda x: f"{'−' if x < 0 else ''}{abs(x):.2f}%"
pts = lambda x: f"{'+' if x > 0 else '−' if x < 0 else ''}{abs(x):.2f}"
M, G, A = r["main"], r["gates"], r["activity"]


def row(s, extra=None):
    o = {"cagr": p(s["cagr"]), "mdd": p(s["mdd"]), "sharpe": round(s["sharpe"], 3)}
    if "ddPeak" in s:
        o["ddPeak"], o["ddTrough"] = s["ddPeak"], s["ddTrough"]
    return {**o, **(extra or {})}


main = {
    "C1": row(M["C1"], {"inMarket": round(A["C1"]["inMarket"] * 100, 1), "tradesPerYear": round(A["C1"]["changesPerYear"], 1)}),
    "C2": row(M["C2"], {"inMarket": round(A["C2"]["inMarket"] * 100, 1), "cybShare": round(A["C2"]["cybShare"] * 100, 1)}),
    "H": row(M["H"], {"inMarket": 100.0}),
    "rule300": row(M["rule300"], {"inMarket": round(A["rule300"]["inMarket"] * 100, 1)}),
    "holdCyb": row(M["holdCyb"], {"inMarket": 100.0}),
    "sameC1": row(r["sameAvg"]["C1"], {"inMarket": round(r["sameAvg"]["C1"]["k"] * 100, 1)}),
}

LABEL = {"O1": "O1 年化比持有沪深 300 高 ≥ 2 个百分点", "O2": "O2 最大回撤不比持有深超过 3 个百分点", "O3": "O3 夏普不低于持有",
         "R1": "R1 前后两半（2011–2018 / 2019–2026）", "R2": "R2 成交晚 1 个交易日", "R3": "R3 时点安慰剂（循环平移，两个候选 Holm 校正）",
         "R4": "R4 去掉多赚最多的一年", "R5": "R5 成本翻倍（单边 0.2%）"}
gates = {}
H = M["H"]
for k in ("C1", "C2"):
    g, s = G[k], M[k]
    h0, h1 = g["R1"]["halves"]
    txt = {
        "O1": (g["O1"], f"{sp(p(s['cagr']))} 对 {sp(p(H['cagr']))}，差 {pts(p(g['O1_diff']))} 个百分点"),
        "O2": (g["O2"], f"{sp(p(s['mdd']))} 对 {sp(p(H['mdd']))}"),
        "O3": (g["O3"], f"{s['sharpe']:.3f} 对 {H['sharpe']:.3f}"),
        "R1": (g["R1"]["pass"], f"前半年化 {sp(p(h0['C']['cagr']))} 对 {sp(p(h0['H']['cagr']))}；后半 {sp(p(h1['C']['cagr']))} 对 {sp(p(h1['H']['cagr']))}"),
        "R2": (g["R2"]["pass"], f"年化 {sp(p(g['R2']['stats']['cagr']))}（差 {pts(p(g['R2']['O1_diff']))}），回撤 {sp(p(g['R2']['stats']['mdd']))}"),
        "R3": (g["R3"]["pass"], f"原始 p {g['R3']['p']:.3f}，校正后约 {min(1.0, g['R3']['p'] * 2):.3f}" if k == "C1" else f"p {g['R3']['p']:.3f}"),
        "R4": (g["R4"]["pass"], f"去掉 {g['R4']['year']} 年后 {sp(p(g['R4']['cagrC']))} 对 {sp(p(g['R4']['cagrH']))}"),
        "R5": (g["R5"]["pass"], f"年化 {sp(p(g['R5']['stats']['cagr']))}（差 {pts(p(g['R5']['O1_diff']))}），回撤 {sp(p(g['R5']['stats']['mdd']))}"),
    }
    gates[k] = {"verdict": g["verdict"], "failed": g["failed"],
                "rows": [{"id": i, "label": LABEL[i], "pass": bool(ok), "text": t} for i, (ok, t) in txt.items()]}

SEG_IDS = ["bull2015", "crash2015", "bear2018", "bull1921", "bear2124", "rally2409", "drop2026"]
segs = []
for sid in SEG_IDS:
    s = next(x for x in r["segments"] if x["id"] == sid)
    segs.append({"id": sid, "label": s["label"], "from": s["C1"]["from"], "to": s["C1"]["to"],
                 **{k: {"total": p(s[k]["total"]), "mdd": p(s[k]["mdd"])} for k in ("C1", "C2", "H", "rule300", "holdCyb")}})

costs = [{"cost": float(c), **{k: {"cagr": p(v[k]["cagr"]), "mdd": p(v[k]["mdd"])} for k in ("C1", "C2", "rule300")}} for c, v in r["costs"].items()]

etf = [{"code": e["code"], "name": e["name"], "from": e["ready"], "rule": row(e["rule"]), "hold": row(e["hold"]),
        "hold510300": row(e["hold510300"]), "rule510300": row(e["rule510300"])} for e in r["etf"]]
TAG_SHORT = {"510300": None, "159915": None, "512100": None, "510500": None, "588000": "样本短、事后挑出", "512480": "事后挑出", "512880": "事后挑出"}
for e in etf:
    e["tag"] = TAG_SHORT[e["code"]]

ORDER = ["E1", "E1b", "E2", "E3", "E4", "E5", "E6", "E7", "E8", "E9", "E10", "E11"]
explore = []
for k in ORDER:
    e = r["explore"][k]
    explore.append({"id": k, "label": e["label"], "tag": e["tag"], "from": e["window"][0], "cagr": p(e["cagr"]), "mdd": p(e["mdd"]),
                    "sharpe": round(e["sharpe"], 3), "diffVsH": p(e["cagrDiffVsH"]),
                    "hold": None if "hold" not in e else {"cagr": p(e["hold"]["cagr"]), "mdd": p(e["hold"]["mdd"])}})

cash = {k: row(v) for k, v in r["cashShibor"].items()}
recent = [{"id": x["id"], "label": x["label"], "base": x["base"],
           **{k: {"cagr": p(x[k]["cagr"]), "mdd": p(x[k]["mdd"])} for k in ("C1", "C2", "H", "rule300")},
           "r6": {n: bool(x["R6"][n]["pass"]) for n in ("C1", "C2")}} for x in r["recent"]]
out = {"study": "L-088", "date": "2026-11-30", "prereg": "07c439a0", "window": {"start": "2011-01-04", "end": r["window"]["end"]},
       "main": main, "gates": gates, "segments": segs, "years": {k: {y: p(v) for y, v in d.items()} for k, d in r["years"].items()},
       "costs": costs, "cash": cash, "recent": recent, "etf": etf, "etfC2": row(r["etfC2"]["C2etf"]), "explore": explore,
       "r4Year": G["C1"]["R4"]["year"], "placeboK": G["C1"]["R3"]["K"],
       "replication": {"items": rep["n"], "maxDiff": rep["maxAbsDiff"]}}
dst = ROOT / "src/features/strategy-lab/data/trend-offense-cn.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("wrote", dst)
