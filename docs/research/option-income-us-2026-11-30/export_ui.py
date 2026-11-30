#!/usr/bin/env python3
"""L-091 页面数据：results.json → src/features/strategy-lab/data/option-income-us.json（百分数，两位小数）。

第二实现（replication.json）不一致时拒绝导出。
用法：python3 -I docs/research/option-income-us-2026-11-30/export_ui.py
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if not rep["match"]:
    raise SystemExit("第二实现不一致，不导出")


def p(x):
    return round(x * 100, 2)


def p1(x):
    return round(x * 100, 1)


def sgn(x, d=2):
    v = x * 100
    return f"{'+' if v > 0 else '−' if v < 0 else ''}{abs(v):.{d}f}"


def s(x):
    return {"cagr": p(x["cagr"]), "mdd": p(x["mdd"]), "vol": p(x["vol"]), "sharpe": round(x["sharpe"], 3),
            "ddPeak": x["peak"], "ddTrough": x["trough"]}


main = {k: s(r["main"][k]) for k in ["C1", "C2", "B", "H", "K1", "K2"]}
G = r["gates"]


def dd_word(d):
    return f"{'浅' if d > 0 else '深'} {abs(d) * 100:.2f}"


def gate_rows(k):
    g = G[k]
    ref = "现行" if k == "C1" else "持有标普"
    d1, d2, d2tol = (3, 0.5, 1.0) if k == "C1" else (10, 1.0, 2.0)
    rows = [
        {"id": "D1", "label": f"回撤比{ref}浅至少 {d1} 个百分点", "pass": g["D1"]["pass"], "text": dd_word(g["D1"]["diff"])},
        {"id": "D2", "label": f"年化不低于{ref}超过 {d2} 个百分点", "pass": g["D2"]["pass"], "text": sgn(g["D2"]["diff"])},
        {"id": "D3", "label": "胜过同波动的直接降仓", "pass": g["D3"]["pass"], "text": sgn(g["D3"]["diff"])},
    ]
    h1, h2 = g["R1"]["halves"]
    rows.append({"id": "R1", "label": f"前后两半（回撤更浅、年化差在 {d2tol} 以内）", "pass": g["R1"]["pass"],
                 "text": f"前半{dd_word(h1['mdd_diff'])} / {sgn(h1['cagr_diff'])}；后半{dd_word(h2['mdd_diff'])} / {sgn(h2['cagr_diff'])}"})
    if k == "C1":
        rows.append({"id": "R2", "label": "档位晚一个月仍成立", "pass": g["R2"]["pass"],
                     "text": f"回撤{dd_word(g['R2']['mdd_diff'])}，年化 {sgn(g['R2']['cagr_diff'])}"})
    else:
        rows.append({"id": "R2", "label": "按日收盘回撤仍浅 10 个百分点以上", "pass": g["R2"]["pass"],
                     "text": f"{p(g['R2']['put']):.2f}% 对 {p(g['R2']['sptr']):.2f}%".replace("-", "−")})
    rows.append({"id": "R3", "label": "回撤优势不是运气（重抽 1 万次，Holm）", "pass": g["R3"]["pass"],
                 "text": f"p {g['R3']['p']:.3f}（Holm {g['R3']['p_holm']:.3f}）"})
    rm = g["R4"]["removed"]
    rows.append({"id": "R4", "label": "去掉防守最好的一段危机仍更浅", "pass": g["R4"]["pass"],
                 "text": f"去掉 {rm['peak'][:4]}–{rm['trough'][:4]} 后{dd_word(g['R4']['diff'])}"})
    rows.append({"id": "R5", "label": "成本翻倍仍成立", "pass": g["R5"]["pass"],
                 "text": f"回撤{dd_word(g['R5']['mdd_diff'])}，年化 {sgn(g['R5']['cagr_diff'])}"})
    rows.append({"id": "R6", "label": "2015 年起仍成立", "pass": g["R6"]["pass"],
                 "text": f"回撤{dd_word(g['R6']['mdd_diff'])}，年化 {sgn(g['R6']['cagr_diff'])}"})
    for x in rows:
        x["pass"] = bool(x["pass"])
    return {"verdict": g["verdict"], "failed": g["failed"], "rows": rows}


gates = {k: gate_rows(k) for k in ["C1", "C2"]}
CR_LABEL = {"1987": "1987 年股灾", "2000-02": "2000–02 年科网熊市", "2008": "2008 年金融危机", "2020": "2020 年疫情急跌", "2022": "2022 年加息熊市"}
crises = [{"key": kk, "label": CR_LABEL[kk], "window": v["window"],
           **{f: p1(v[f]) for f in ["C1", "B", "K1", "C2", "H", "PUT_gross", "BXM_gross"]}} for kk, v in r["report"]["crises"].items()]
SEG = [("h1", "前半 1986-07 至 2006-08"), ("h2", "后半 2006-09 至 2026-09"), ("post_put", "PUT 指数发布后（2007-07 起）"),
       ("2010", "2010 年起"), ("2015", "2015 年起（R6 判定段）"), ("2020", "2020 年起（只报告）"), ("2023", "2023 年起（只报告）")]
segs = []
for key, label in SEG:
    if key in ("h1", "h2"):
        i = 0 if key == "h1" else 1
        a, b = G["C1"]["R1"]["halves"][i], G["C2"]["R1"]["halves"][i]
        row = {"C1": a["C1"], "B": a["B"], "C2": b["C2"], "H": b["H"]}
    else:
        row = r["report"]["segments"][key]
    segs.append({"key": key, "label": label, **{k: {"cagr": p(row[k]["cagr"]), "mdd": p(row[k]["mdd"])} for k in ["C1", "B", "C2", "H"]}})
RT = r["report"]["rates"]
rates = [{"key": kk, "label": lab, "n": RT[kk]["n"], "rf": p(RT[kk]["rf"]), "put": p(RT[kk]["put"]), "putEx": p(RT[kk]["put_ex"]),
          "mktEx": p(RT[kk]["mkt_ex"]), "ratio": round(RT[kk]["ratio"], 2)}
         for kk, lab in [("zero", "零利率月份"), ("hike", "加息期"), ("other", "其余月份"), ("all", "全部")]]
E = r["report"]["etf"]
etf = [{"key": k, "label": lab, "start": E[k]["window"][0], "end": E[k]["window"][1],
        "etf": {f: (p(E[k]["etf"][f]) if f != "sharpe" else round(E[k]["etf"][f], 2)) for f in ("cagr", "mdd", "sharpe")},
        "spy": {f: (p(E[k]["SPY"][f]) if f != "sharpe" else round(E[k]["SPY"][f], 2)) for f in ("cagr", "mdd", "sharpe")}}
       for k, lab in [("JEPI", "JEPI（低波选股 + 卖价外看涨）"), ("QYLD", "QYLD（纳指 100 备兑看涨）"), ("XYLD", "XYLD（标普 500 备兑看涨）")]]
v = E["v22_xyld_vs_spy"]
etf_v22 = {"start": v["window"][0], "end": v["window"][1], "xyld": {"cagr": p(v["XYLD"]["cagr"]), "mdd": p(v["XYLD"]["mdd"])},
           "spy": {"cagr": p(v["SPY"]["cagr"]), "mdd": p(v["SPY"]["mdd"])}}
XL = {"X1": "综合策略 · 股票一半 PUT 一半大盘", "X2": "综合策略 · 股票全换 BXM", "X3": "综合策略 · 股票一半 BXM 一半大盘",
      "X4": "综合策略 · 股票全换 BXMD（卖价外看涨）", "X5": "综合策略 · 股票全换 BXY（1988-07 起）", "X6": "综合策略 · 股票全换 CLL 领口（买保护）",
      "X7": "单独持有 BXM", "X8": "单独持有 BXMD", "X9": "单独持有 CNDR 铁鹰式", "X10": "单独持有一半 PUT 一半大盘"}
explore = []
for kk, lab in XL.items():
    x = r["explore"][kk]
    explore.append({"id": kk, "label": lab, "ref": "现行" if kk in ("X1", "X2", "X3", "X4", "X5", "X6") else "持有标普",
                    "cagr": p(x["main"]["cagr"]), "mdd": p(x["main"]["mdd"]), "sharpe": round(x["main"]["sharpe"], 3),
                    "dCagr": p(x["main"]["cagr_diff"]), "dMdd": p(x["main"]["mdd_diff"]), "h2dCagr": p(x["h2"]["cagr_diff"]),
                    "s2015dCagr": p(x["2015"]["cagr_diff"])})
out = {
    "study": "L-091", "date": "2026-11-30", "prereg": r["prereg"], "type": "防守型",
    "window": {"start": r["window"][0], "end": r["window"][1], "months": r["window"][2]},
    "main": main, "k1": round(r["k1_scale"], 3), "k2": round(r["k2_share"], 3),
    "avgEquity": p(r["main"]["B"]["avg_equity"]),
    "gates": gates, "crises": crises, "segments": segs, "rates": rates,
    "rfShare": p(RT["rf_share_of_put_mean"]),
    "beta": {"all": round(r["report"]["beta"]["all"], 2), "up": round(r["report"]["beta"]["up"], 2), "down": round(r["report"]["beta"]["down"], 2),
             "yearsWin": r["report"]["beta"]["years_put_beats_mkt"]},
    "dailyMdd": {"put": p(G["C2"]["R2"]["put"]), "sptr": p(G["C2"]["R2"]["sptr"]), "putPeak": G["C2"]["R2"]["put_peak"], "putTrough": G["C2"]["R2"]["put_trough"]},
    "etf": etf, "etfV22": etf_v22, "explore": explore,
    "replicationN": rep["n"], "replicationMaxDiff": rep["maxAbsDiff"],
}
dst = ROOT / "src/features/strategy-lab/data/option-income-us.json"
dst.write_text(json.dumps(out, indent=2, ensure_ascii=False) + "\n")
print(dst)
