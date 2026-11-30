#!/usr/bin/env python3
"""L-098 页面数据：results.json → src/features/strategy-lab/data/hk-dividend.json（百分数，两位小数）。
第二实现（replication.json）不一致时拒绝导出。
用法：python3 -I docs/research/hk-dividend-2026-11-30/export_ui.py"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if rep["n_fail"] != 0:
    raise SystemExit("第二实现不一致，不导出")

p = lambda x: None if x is None else round(x * 100, 2)
sp = lambda x: f"{'−' if x < 0 else ''}{abs(x):.2f}%"
pts = lambda x: f"{'+' if x > 0 else '−' if x < 0 else ''}{abs(x):.2f}"
C = r["candidates"]
R = r["report"]


def st(s):
    o = {"cagr": p(s["ann"]), "mdd": p(s["mdd"]), "vol": p(s["vol"])}
    if "sharpe" in s:
        o["sharpe"] = round(s["sharpe"], 2)
    return o


main = {}
for k, bk in (("C1", "H"), ("C2", "H2")):
    m = C[k]["main"]; dd = R["mdd_dates"][k]
    main[k] = {**st(m["C"]), "ddPeak": dd["C"]["peak"], "ddTrough": dd["C"]["trough"], "ddRecovered": dd["C"]["recovered"],
               "window": C[k]["window"], "months": m["C"]["n"]}
    main[bk] = {**st(m["B"]), "ddPeak": dd["B"]["peak"], "ddTrough": dd["B"]["trough"], "ddRecovered": dd["B"]["recovered"],
                "window": C[k]["window"], "months": m["B"]["n"]}

LABEL = {"O1": "O1 年化比对照多 ≥ 2 个百分点", "O2": "O2 最大回撤不比对照深超过 3 个百分点", "O3": "O3 夏普不低于对照",
         "R1": "R1 前后两半", "R2": "R2 取样日推迟到月中", "R3": "R3 自助法显著（Holm）", "R4": "R4 去掉超额最大的一年",
         "R5": "R5 成本翻倍", "R6": "R6 2015 年起"}
gates = {}
for k in ("C1", "C2"):
    c = C[k]; m = c["main"]; h0, h1 = c["halves"]; g = c["gates"]
    txt = {
        "O1": f"{p(m['C']['ann']):.2f}% 对 {p(m['B']['ann']):.2f}%，差 {pts(p(m['d_ann']))} 个百分点",
        "O2": f"{sp(p(m['C']['mdd']))} 对 {sp(p(m['B']['mdd']))}，{'浅' if m['d_mdd'] >= 0 else '深'} {abs(p(m['d_mdd'])):.2f} 个百分点",
        "O3": f"{m['C']['sharpe']:.2f} 对 {m['B']['sharpe']:.2f}",
        "R1": f"前半年化差 {pts(p(h0['d_ann']))}、回撤{'浅' if h0['d_mdd'] >= 0 else '深'} {abs(p(h0['d_mdd'])):.2f}；后半年化差 {pts(p(h1['d_ann']))}、回撤{'浅' if h1['d_mdd'] >= 0 else '深'} {abs(p(h1['d_mdd'])):.2f}",
        "R2": f"年化差 {pts(p(c['R2']['d_ann']))}、回撤{'浅' if c['R2']['d_mdd'] >= 0 else '深'} {abs(p(c['R2']['d_mdd'])):.2f} 个百分点",
        "R3": f"p {c['R3']['p']:.3f}，校正后 {c['R3']['p_holm']:.3f}",
        "R4": f"去掉 {c['R4']['best_year']} 年后年化差 {pts(p(c['R4']['res']['d_ann']))} 个百分点",
        "R5": f"年化差 {pts(p(c['R5']['d_ann']))}、回撤{'浅' if c['R5']['d_mdd'] >= 0 else '深'} {abs(p(c['R5']['d_mdd'])):.2f} 个百分点",
        "R6": f"2015-01 起年化差 {pts(p(c['R6']['d_ann']))}、回撤{'浅' if c['R6']['d_mdd'] >= 0 else '深'} {abs(p(c['R6']['d_mdd'])):.2f}",
    }
    gates[k] = {"verdict": c["verdict"], "failed": c["failed"],
                "rows": [{"id": gid, "label": LABEL[gid], "pass": bool(g[gid]), "text": t} for gid, t in txt.items()]}

recent = {}
for k in ("C1", "C2"):
    recent[k] = {lab: {"from": frm, "C": p(C[k][key]["C"]["ann"]), "B": p(C[k][key]["B"]["ann"]),
                       "cMdd": p(C[k][key]["C"]["mdd"]), "bMdd": p(C[k][key]["B"]["mdd"])}
                 for lab, key, frm in (("2015 年起", "R6", "2015-01"), ("2020 年起", "since2020", "2020-01"), ("2023 年起", "since2023", "2023-01"))}

segments = []
for nm in R["segments"]["C1"]:
    a = R["segments"]["C1"][nm]; b = R["segments"]["C2"][nm]
    segments.append({"label": nm, "from": a["from"], "to": a["to"],
                     "C1": p(a["C"]["cum"]), "H": p(a["B"]["cum"]), "C2": p(b["C"]["cum"]), "H2": p(b["B"]["cum"]),
                     "c1Mdd": p(a["C"]["mdd"]), "hMdd": p(a["B"]["mdd"])})

calendar = []
for y in sorted(set(R["calendar"]["C1"]) | set(R["calendar"]["C2"]), key=int):
    a = R["calendar"]["C1"].get(y); b = R["calendar"]["C2"].get(y)
    calendar.append({"year": int(y), "C1": p(a["C"]) if a else None, "H": p(a["B"]) if a else None,
                     "C2": p(b["C"]) if b else None, "H2": p(b["B"]) if b else None,
                     "months": (a or b)["months"]})

pub = R["publication_c1"]; ph = R["publication_hshdyi_price"]; y8 = R["y2008"]
publication = {
    "c1Pre": {"C": p(pub["pre_backfill"]["C"]["ann"]), "B": p(pub["pre_backfill"]["B"]["ann"]), "from": "2014-12", "to": "2016-11"},
    "c1Post": {"C": p(pub["post"]["C"]["ann"]), "B": p(pub["post"]["B"]["ann"]), "cMdd": p(pub["post"]["C"]["mdd"]), "bMdd": p(pub["post"]["B"]["mdd"]), "from": "2016-12", "to": "2026-10"},
    "hshdyiPre": {"C": p(ph["pre_backfill"]["C"]["ann"]), "B": p(ph["pre_backfill"]["B"]["ann"]), "cMdd": p(ph["pre_backfill"]["C"]["mdd"]), "bMdd": p(ph["pre_backfill"]["B"]["mdd"]), "from": "2007-07", "to": "2012-11"},
    "hshdyiPost": {"C": p(ph["post"]["C"]["ann"]), "B": p(ph["post"]["B"]["ann"]), "cMdd": p(ph["post"]["C"]["mdd"]), "bMdd": p(ph["post"]["B"]["mdd"]), "from": "2012-12", "to": "2026-10"},
    "y2008": {"C": p(y8["cal2008"]["C"]), "B": p(y8["cal2008"]["B"]), "cMdd": p(y8["window_2007_07_2009_12"]["C"]["mdd"]), "bMdd": p(y8["window_2007_07_2009_12"]["B"]["mdd"])},
    "anchor": {"tri": p(R["hshdyi_tri_anchor"]["tri_ann"]), "price": p(R["hshdyi_tri_anchor"]["price_ann"]), "hsi": p(R["hshdyi_tri_anchor"]["hsi_tr_ann_same_window"])},
}

bc = R["beta_capture"]
report = {
    "beta": {k: {"beta": round(v["beta"], 2), "corr": round(v["corr"], 2), "up": round(v["up_capture"] * 100, 0), "down": round(v["down_capture"] * 100, 0)} for k, v in bc.items()},
    "tax": {k: {"dAnn": p(v["d_ann"]), "dMdd": p(v["d_mdd"])} for k, v in R["dividend_tax"].items()},
    "dailyMdd": {"C1": p(R["daily_mdd"]["C1_H20914"]), "H": p(R["daily_mdd"]["H_hsi_tr"])},
    "rolling36": {"sharePos": round(R["rolling36"]["share_pos"] * 100, 0), "min": p(R["rolling36"]["min"]), "max": p(R["rolling36"]["max"]), "n": R["rolling36"]["n"]},
    "hiborCorr": round(R["hibor_corr"], 2),
    "corrC1C2": round(R["corr_c1_c2"], 2),
    "cny": p(R["h20915_cny_ann"]),
    "c2VsIndex": {"C": p(R["c2_vs_index_H"]["C_ann"]), "B": p(R["c2_vs_index_H"]["B_ann"])},
    "gtr": {"approx": p(R["gtr_check"]["H_ann"]), "gtr": p(R["gtr_check"]["GTR_ann"])},
}

XL = {"X1": "高股息 + 10 个月均线（破位换港元现金）", "X2": "一半恒指一半高股息，每月再平衡",
      "X3": "换成中证港股通高股息精选（全收益）", "X4": "相对动量：过去 12 个月谁强持有谁"}
explore = []
for k, v in r["explore"].items():
    o = {"id": k, "label": XL[k], "window": f"{v['window'][0]} 至 {v['window'][1]}", "cagr": p(v["C"]["ann"]), "mdd": p(v["C"]["mdd"]),
         "sharpe": round(v["C"]["sharpe"], 2), "hCagr": p(v["B"]["ann"]), "hMdd": p(v["B"]["mdd"])}
    if "avg_pos" in v:
        o["note"] = f"平均仓位 {v['avg_pos'] * 100:.0f}%；同期一直持有高股息 {sp(p(v['C1_same_window']['ann']))} / {sp(p(v['C1_same_window']['mdd']))}"
    if "share_in_hdy" in v:
        o["note"] = f"{v['share_in_hdy'] * 100:.0f}% 的月份持有高股息，切换 {v['switches']} 次"
    explore.append(o)

out = {"study": "L-098", "date": "2026-11-30", "prereg": r["spec"], "main": main, "gates": gates, "recent": recent,
       "segments": segments, "calendar": calendar, "publication": publication, "report": report, "explore": explore,
       "replication": {"items": rep["n_checks"], "maxDiff": rep["max_abs_diff_deterministic"]}}
dst = ROOT / "src/features/strategy-lab/data/hk-dividend.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("wrote", dst)
