#!/usr/bin/env python3
"""L-105 页面数据：results.json → src/features/strategy-lab/data/drawdown-control.json。

只有 replication.json 显示第二实现一致（最大差 ≤ 1e-8）才导出。数字统一为百分数、保留两位小数。
"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
OUT = ROOT / "src/features/strategy-lab/data/drawdown-control.json"

res = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["ok"]:
    raise SystemExit("第二实现不一致，不导出")


def p(x, nd=2):
    return None if x is None else round(x * 100, nd)


def s_row(s):
    return {"cagr": p(s["cagr"]), "mdd": p(s["mdd"]), "sharpe": round(s["sharpe"], 3),
            "peak": s.get("peak"), "trough": s.get("trough"),
            "avgShare": p(s.get("avgShare", 1.0), 1)}


M = res["main"]
G = res["gates"]
LABELS = {
    "D1": "回撤比现行浅 ≥ 3 个百分点",
    "D2": "年化不低于现行 − 0.5 个百分点",
    "D3": "年化胜过同平均仓位的恒定组合",
    "R1": "前后两半都更少跌、年化差在 1 个百分点内",
    "R2": "晚一个月执行仍成立",
    "R3": "减仓时点随机平移后明显更差（安慰剂）",
    "R4": "去掉防守最好的一段危机仍更少跌",
    "R5": "成本翻倍仍成立",
    "R6": "2015 年以后仍更少跌、年化差在 1 个百分点内",
}


def gate_text(c, gid):
    g = G[c]["gates"][gid]
    if gid == "D1":
        v = g["value"] * 100
        return f"{'浅' if v > 0 else '深'} {abs(v):.2f} 个百分点"
    if gid == "D2":
        return f"年化差 {g['value'] * 100:+.2f}"
    if gid == "D3":
        return f"{M[c]['cagr'] * 100:.2f}% 对 {g['kCagr'] * 100:.2f}%"
    if gid == "R1":
        a, b = g["H1"], g["H2"]
        return f"前半回撤差 {a['dMdd'] * 100:+.2f}、年化差 {a['dCagr'] * 100:+.2f}；后半 {b['dMdd'] * 100:+.2f} / {b['dCagr'] * 100:+.2f}"
    if gid in ("R2", "R5", "R6"):
        return f"回撤差 {g['dMdd'] * 100:+.2f}、年化差 {g['dCagr'] * 100:+.2f}"
    if gid == "R3":
        return f"p {g['p']:.3f}（Holm {g['holm']:.3f}）"
    if gid == "R4":
        return f"去掉 {g['dropped'][0]}～{g['dropped'][1]} 后回撤差 {g['diff'] * 100:+.2f}"
    return ""


gates = {c: {"verdict": G[c]["verdict"],
             "failed": [k for k, v in G[c]["gates"].items() if not v["pass"]],
             "rows": [{"id": k, "label": LABELS[k], "pass": G[c]["gates"][k]["pass"], "text": gate_text(c, k)}
                      for k in LABELS]}
         for c in ("C1", "C2")}

inc = {}
for c in ("C1", "C2"):
    i = res["increment"][c]
    inc[c] = {"nDerisk": i["nDerisk"], "overlap": p(i["overlapE"], 1), "base": p(i["baseE"], 1),
              "overlapTrend": p(i["overlapTrend"], 1), "baseTrend": p(i["baseTrend"], 1),
              "overlapVol": p(i["overlapVol"], 1), "baseVol": p(i["baseVol"], 1),
              "deltaMdd": p(i["deltaMdd"]), "ovDeltaMdd": p(i["ovDeltaMdd"]), "newDeltaMdd": p(i["newDeltaMdd"]),
              "newEvidence": i["newEvidence"], "reasons": i["reasons"]}

rebound = []
for nm, row in res["rebound"].items():
    rebound.append({"label": nm, **{k: {"cum": p(v["cum"], 1), "share": p(v["avgShare"], 0)} for k, v in row.items()}})

path = {}
for L in ("120", "60"):
    path[L] = {c: {"n": v["n"], "dMdd50": p(v["dMdd"]["50"]), "dMdd10": p(v["dMdd"]["10"]), "dMdd90": p(v["dMdd"]["90"]),
                   "dCagr50": p(v["dCagr"]["50"]), "shareBetter": p(v["shareMddBetter"], 0),
                   "share3": p(v["shareMdd3"], 0), "shareCagrOk": p(v["shareCagrOk"], 0)}
               for c, v in res["path"][L].items()}

EXPLORE_LABEL = {
    "X1": "C1 + 上月大盘涨就恢复（Kaminski–Lo 入场）", "X2": "C1，跌 15% 触发、7.5% 内恢复",
    "X3": "C1，跌 5% 触发、2.5% 内恢复", "X4": "C1，保护时只降一档", "X5": "C1，触发看现行账户的回撤",
    "X6": "C2，乘数 3", "X7": "C2，保护线 75%、乘数 4", "X8": "C2，保护线 85%、乘数 5",
    "X9": "C1 用在持有标普上", "X10": "经典 CPPI 用在持有标普上", "X11": "C1 + 波动率目标",
}
explore = [{"id": k, "label": EXPLORE_LABEL[k], "cagr": p(v["cagr"]), "mdd": p(v["mdd"]),
            "sharpe": round(v["sharpe"], 3), "dCagr": p(v["dCagr"]), "dMdd": p(v["dMdd"]),
            "r6dMdd": p(v["R6_dMdd"]), "r6dCagr": p(v["R6_dCagr"])} for k, v in res["explore"].items()]

W = res["windows"]
segments = []
for key, label in (("H1", "前半 1973-02～1999-11"), ("H2", "后半 1999-12～2026-09"), ("R6", "2015 年起"),
                   ("2020+", "2020 年起"), ("2023+", "2023 年起")):
    segments.append({"label": label, **{k: {"cagr": p(W[key][k]["cagr"]), "mdd": p(W[key][k]["mdd"])}
                                        for k in ("B", "C1", "C2", "VT3", "H")}})

cn = res["cn"]
cn_out = {"window": cn["window"], "H": s_row(cn["H"])}
for c in ("C1", "C2"):
    cn_out[c] = {**s_row(cn[c]), "K": s_row(cn[c]["K"])}

data = {
    "study": "L-105",
    "prereg": res["meta"]["spec"],
    "date": "2026-11-30",
    "window": {"start": res["meta"]["main"][0], "end": res["meta"]["main"][1], "months": 644},
    "main": {k: s_row(M[k]) for k in ("H", "B", "C1", "C2", "VT3")},
    "comparators": {c: {"share": p(res["comparators"][c]["share"], 1), "K": s_row(res["comparators"][c]["K"]),
                        "Bs": s_row(res["comparators"][c]["Bs"])} for c in ("C1", "C2")},
    "gates": gates,
    "increment": inc,
    "rebound": rebound,
    "path": path,
    "segments": segments,
    "triggers": {"c1Spans": len(res["triggers"]["C1"]["spans"]), "c1Months": res["triggers"]["C1"]["protectMonths"],
                 "c2Breaches": len(res["triggers"]["C2"]["breaches"])},
    "explore": explore,
    "cn": cn_out,
    "replicationMaxDiff": rep["maxDiff"],
    "replicationN": rep["n"],
}
OUT.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n")
print("写入", OUT.relative_to(ROOT))
