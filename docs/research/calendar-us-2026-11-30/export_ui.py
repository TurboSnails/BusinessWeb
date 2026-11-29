#!/usr/bin/env python3
"""L-079 页面数据：results.json → src/features/strategy-lab/data/calendar-us.json（百分数，两位小数）。

用法：research-py/.venv/bin/python -I docs/research/calendar-us-2026-11-30/export_ui.py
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
sp = lambda x: f"{'−' if x < 0 else ''}{abs(x):.2f}%"  # U+2212 负号
pts = lambda x: f"{'+' if x > 0 else '−' if x < 0 else ''}{abs(x):.2f}"


def row(s, dd=None, avg=None, extra=None):
    o = {"cagr": p(s["cagr"]), "mdd": p(s["mdd"]), "sharpe": round(s["sharpe"], 3)}
    if dd:
        o["ddPeak"], o["ddTrough"] = dd["peak"], dd["trough"]
    if avg is not None:
        o["avgEquity"] = round(avg * 100, 1)
    if extra:
        o.update(extra)
    return o


M, I, sub = r["main"], r["indep"], r["subperiods"]
main = {
    "C1": row(M["C1"]["stats"], M["C1"]["dd"], M["C1"]["avgEquity"], {"postpub": p(sub["postpub"]["C1"]["cagr"]), "post2010": p(sub["post2010"]["C1"]["cagr"])}),
    "C2": row(M["C2"]["stats"], M["C2"]["dd"], M["C2"]["avgEquity"], {"postpub": p(sub["postpub"]["C2"]["cagr"]), "post2010": p(sub["post2010"]["C2"]["cagr"])}),
    "B": row(M["B"], M["B_dd"], M["avgEquityB"], {"postpub": p(sub["postpub"]["B"]["cagr"]), "post2010": p(sub["post2010"]["B"]["cagr"])}),
    "H": row(M["H"], M["H_dd"], 1.0, {"postpub": p(sub["postpub"]["H"]["cagr"]), "post2010": p(sub["post2010"]["H"]["cagr"])}),
    "K1": row(M["C1"]["K1"]["stats"], None, M["C1"]["avgEquity"]),
}
indep = {
    "C1": row(I["C1"]["stats"], I["C1"]["dd"], I["C1"]["avgEquity"]),
    "C2": row(I["C2"]["stats"], I["C2"]["dd"], I["C2"]["avgEquity"]),
    "B": row(I["B"], I["B_dd"], 0.85),
    "K1": row(I["C1"]["K1"]["stats"], None, 0.775),
    "H": row(I["H"], I["H_dd"], 1.0),
}


def deeper(a, b):
    d = p(a - b)
    return f"浅 {d:.2f}" if d > 0 else (f"深 {-d:.2f}" if d < 0 else "相同")


def gate_rows(W, n, base_name):
    c = W[n]
    g, s, B = c["gates"], c["stats"], W["B"]
    h = list(c["halves"].values())
    L, c2, pl, dr = c["late"], c["cost2"], c["placebo"], c["drop"]
    if n == "C1":
        txt = [
            ("D1", "回撤比现行浅 ≥ 3 个百分点", f"{sp(p(s['mdd']))} 对 {sp(p(B['mdd']))}，{deeper(s['mdd'], B['mdd'])}"),
            ("D2", "年化不低于现行 0.5 个百分点以上", f"{sp(p(s['cagr']))} 对 {sp(p(B['cagr']))}（{pts(p(s['cagr'] - B['cagr']))}）"),
            ("D3", "胜过同样少持股票的对照", f"{sp(p(s['cagr']))} 对 {sp(p(c['K1']['stats']['cagr']))}"),
            ("R1", "前后两半都成立", "；".join(f"回撤{deeper(x['C']['mdd'], x['B']['mdd'])}、年化 {pts(p(x['C']['cagr'] - x['B']['cagr']))}" for x in h)),
            ("R2", "晚一个月", f"回撤{deeper(L['C']['mdd'], L['B']['mdd'])}、年化 {pts(p(L['C']['cagr'] - L['B']['cagr']))}"),
            ("R3", "换成别的 6 个月（924 种）", f"排第 {pl['rank']} / 924，p {pl['p']:.3f}（校正后 {pl['holm']:.3f}）"),
            ("R4", "去掉帮忙最大的一段危机", f"去掉 {dr['segment'][0] or '起点'} 至 {dr['segment'][1]} 后回撤{deeper(dr['mddC'], dr['mddB'])}"),
            ("R5", "成本翻倍", f"回撤{deeper(c2['C']['mdd'], c2['B']['mdd'])}、年化 {pts(p(c2['C']['cagr'] - c2['B']['cagr']))}"),
        ]
    else:
        txt = [
            ("O1", "年化比现行高 ≥ 1 个百分点", f"{sp(p(s['cagr']))} 对 {sp(p(B['cagr']))}（{pts(p(s['cagr'] - B['cagr']))}）"),
            ("O2", "回撤不比现行深超过 3 个百分点", f"{sp(p(s['mdd']))} 对 {sp(p(B['mdd']))}，{deeper(s['mdd'], B['mdd'])}"),
            ("O3", "夏普不低于现行", f"{s['sharpe']:.3f} 对 {B['sharpe']:.3f}"),
            ("R1", "前后两半都成立", "；".join(f"年化 {pts(p(x['C']['cagr'] - x['B']['cagr']))}、回撤{deeper(x['C']['mdd'], x['B']['mdd'])}" for x in h)),
            ("R2", "晚一个月", f"年化 {pts(p(L['C']['cagr'] - L['B']['cagr']))}、回撤{deeper(L['C']['mdd'], L['B']['mdd'])}"),
            ("R3", "换成别的 6 个月（924 种）", f"排第 {pl['rank']} / 924，p {pl['p']:.3f}（校正后 {pl['holm']:.3f}）"),
            ("R4", "去掉最好的一年", f"去掉 {dr['year']} 年后年化 {pts(p(dr['cagrC'] - dr['cagrB']))}"),
            ("R5", "成本翻倍", f"年化 {pts(p(c2['C']['cagr'] - c2['B']['cagr']))}、回撤{deeper(c2['C']['mdd'], c2['B']['mdd'])}"),
        ]
    rows = [{"id": k, "label": lab, "pass": bool(g[k]), "text": t.replace("现行", base_name) if base_name != "现行" else t} for k, lab, t in txt]
    return {"rows": rows, "failed": c["failed"], "allPass": c["allPass"], "primaryPass": c["primaryPass"]}


gates = {"main": {n: gate_rows(M, n, "现行") for n in ("C1", "C2")},
         "indep": {n: gate_rows(I, n, "85% 底仓") for n in ("C1", "C2")}}
for n in ("C1", "C2"):
    for rr in gates["indep"][n]["rows"]:
        rr["label"] = rr["label"].replace("现行", "85% 底仓")

SEASON_LABEL = {"ia": "1871–1926（席勒）", "ib": "1926–1972", "indep": "1871–1972 合计", "main": "1973–2026",
                "main_exMP": "1973–2026 去掉 1987-10、1998-08", "postpub": "1999–2026（发表后）", "post2010": "2010–2026"}
seasons = [{"key": k, "label": SEASON_LABEL[k], "winter": round(v["winter"] * 100, 2), "summer": round(v["summer"] * 100, 2),
            "diff": round(v["diff"] * 100, 2), "t": round(v["t"], 2), "diffExJan": round(v["diffExJan"] * 100, 2)}
           for k, v in r["seasons"].items()]
order = ["ia", "ib", "indep", "main", "main_exMP", "postpub", "post2010"]
seasons.sort(key=lambda x: order.index(x["key"]))

explore = [{"id": k, "label": v["label"], "cagr": p(v["cagr"]), "mdd": p(v["mdd"]), "sharpe": round(v["sharpe"], 3),
            "dB": p(v["dB"]), "dMdd": p(v["ddDiff"])} for k, v in r["explore"].items() if k not in ("X4a", "X4b")]
x4 = [{"id": k, "label": r["explore"][k]["label"].replace("持有标普：", ""),
       "main": {"cagr": p(r["explore"][k]["cagr"]), "mdd": p(r["explore"][k]["mdd"])},
       "postpub": {"cagr": p(r["x4postpub"][k]["cagr"]), "mdd": p(r["x4postpub"][k]["mdd"])},
       "indep": {"cagr": p(r["exploreIndep"][k]["cagr"]), "mdd": p(r["exploreIndep"][k]["mdd"])}} for k in ("X4a", "X4b")]
hold = {"main": {"cagr": main["H"]["cagr"], "mdd": main["H"]["mdd"]},
        "postpub": {"cagr": p(r["x4postpub"]["X4a"]["H"]), "mdd": p(r["x4postpub"]["X4a"]["Hmdd"])},
        "indep": {"cagr": indep["H"]["cagr"], "mdd": indep["H"]["mdd"]}}
x6 = r["x6"]
tom = {k: {n: {"cagr": p(v["cagr"]), "mdd": p(v["mdd"]), "sharpe": round(v["sharpe"], 2)} for n, v in x6[k].items()} for k in ("pre", "main")}
tom["dayShare"] = round(x6["tomDayShare"] * 100, 1)

segC1 = M["C1"]["segLoss"]
seg1987 = next(s for s in segC1 if s["trough"] == "1987-11")
seg2020 = next(s for s in segC1 if s["trough"] == "2020-03")

out = {
    "study": "L-079", "prereg": "07ac62a5", "date": "2026-11-30",
    "verdict": r["verdict"],
    "window": {"main": M["window"], "indep": I["window"]},
    "main": main, "indep": indep, "gates": gates, "seasons": seasons,
    "explore": explore, "x4": x4, "hold": hold, "tom": tom,
    "seg1987": {"C1": p(seg1987["C"]), "B": p(seg1987["B"])},
    "seg2020": {"C1": p(seg2020["C"]), "B": p(seg2020["B"])},
    "indepRank": I["C1"]["placebo"]["rank"], "indepHolm": round(I["C1"]["placebo"]["holm"], 3),
    "mainRank": M["C1"]["placebo"]["rank"],
    "replicationMaxDiff": rep["maxDiff"], "replicationN": rep["n"],
}
dst = ROOT / "src/features/strategy-lab/data/calendar-us.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("写入", dst.relative_to(ROOT))
