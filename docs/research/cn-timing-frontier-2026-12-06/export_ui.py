"""L-135 页面数据导出：results.json → src/features/strategy-lab/data/cn-timing-frontier.json
用法（仓库根目录）：research-py/.venv/bin/python -I docs/research/cn-timing-frontier-2026-12-06/export_ui.py
先确认 replicate.py 输出 ALL MATCH。"""
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[2]
R = json.load(open(HERE / "results.json"))
REP = json.load(open(HERE / "replicate-results.json"))
assert abs(REP["C1"]["cagr"] - R["C1"]["C"]["cagr"]) < 0.01 and abs(REP["C2"]["mdd"] - R["C2"]["C"]["mdd"]) < 0.01


def r2(x):
    return round(float(x), 2)


def sgn(x):
    return f"{'+' if x >= 0 else '−'}{abs(x):.2f}"


def gate_rows(c):
    g = c["gates"]
    h1, h2 = g["R1"]["halves"]
    s = c["segments"]
    return [
        {"id": "D1", "label": "D1 回撤比持有浅 ≥ 10 个百分点", "pass": g["D1"]["pass"], "text": f"{sgn(g['D1']['diff'])} 个百分点"},
        {"id": "D2", "label": "D2 年化不低于持有 − 1", "pass": g["D2"]["pass"], "text": f"{sgn(g['D2']['diff'])} 个百分点"},
        {"id": "D3", "label": "D3 年化胜过同平均仓位", "pass": g["D3"]["pass"], "text": f"{sgn(g['D3']['diff'])} 个百分点（仓位 {round(c['wbar'] * 100)}%）"},
        {"id": "R1", "label": "R1 前后两半都成立", "pass": g["R1"]["pass"],
         "text": f"回撤差 {sgn(h1['mddDiff'])} / {sgn(h2['mddDiff'])}，年化差 {sgn(h1['cagrDiff'])} / {sgn(h2['cagrDiff'])}"},
        {"id": "R2", "label": "R2 信号再晚一期", "pass": g["R2"]["pass"], "text": f"回撤差 {sgn(g['R2']['mddDiff'])}，年化差 {sgn(g['R2']['cagrDiff'])}"},
        {"id": "R3", "label": "R3 时机安慰剂（Holm，2 个候选）", "pass": g["R3"]["pass"], "text": f"p = {g['R3']['p']:.3f}"},
        {"id": "R4", "label": "R4 去掉防守最好的一段危机", "pass": g["R4"]["pass"],
         "text": f"去掉 {g['R4']['dropped']['start'][:7]} 起一段后回撤差 {sgn(g['R4']['mddDiff'])}"},
        {"id": "R5", "label": "R5 成本翻倍", "pass": g["R5"]["pass"], "text": f"回撤差 {sgn(g['R5']['mddDiff'])}，年化差 {sgn(g['R5']['cagrDiff'])}"},
        {"id": "R6", "label": "R6 2015 年起", "pass": g["R6"]["pass"], "text": f"回撤差 {sgn(s['2015']['mddDiff'])}，年化差 {sgn(s['2015']['cagrDiff'])}"},
    ]


def mainrow(key, label, kind, m, w=None):
    return {"key": key, "label": label, "kind": kind, "cagr": r2(m["cagr"]), "mdd": r2(m["mdd"]),
            "sharpe": r2(m.get("sharpe", 0)), "avgPos": None if w is None else round(w, 3)}


C1, C2 = R["C1"], R["C2"]
seg_rows = []
for lab, name in [("2015", "2015 年起"), ("2020", "2020 年起"), ("2023", "2023 年起")]:
    seg_rows.append({"label": name, "H": [r2(C1["segments"][lab]["H"]["cagr"]), r2(C1["segments"][lab]["H"]["mdd"])],
                     "C1": [r2(C1["segments"][lab]["C"]["cagr"]), r2(C1["segments"][lab]["C"]["mdd"])],
                     "C2": [r2(C2["segments"][lab]["C"]["cagr"]), r2(C2["segments"][lab]["C"]["mdd"])]})
pp = R["reports"]["c1PostPub"]
seg_rows.append({"label": "光大发表后（2017-05 起）", "H": [r2(pp["H"]["cagr"]), r2(pp["H"]["mdd"])],
                 "C1": [r2(pp["C"]["cagr"]), r2(pp["C"]["mdd"])], "C2": None})

STUDY_MAP = {
    "E1": "lab-range-compression", "E2a": "lab-range-compression", "E2b": "lab-range-compression", "E13": "lab-range-compression",
    "E3": "lab-etf-volume", "E4": "lab-etf-volume", "E5": "lab-liquidity-defense", "E6": "lab-divergent-cn-timing",
    "E7": "lab-divergent-cn-timing", "E8": "lab-money-credit-cn", "E9": "lab-erp-timing-cn", "E12a": "lab-erp-timing-cn",
    "E12b": "lab-erp-timing-cn", "E10": "lab-dividend-spread-variants", "E11": "lab-dividend-spread-cycle",
}
explore = []
for e in R["explore"]:
    eid = e["name"].split(" ")[0]
    explore.append({"id": eid, "label": e["name"][len(eid) + 1:], "study": STUDY_MAP[eid], "start": e["window"][0], "end": e["window"][1],
                    "cagr": r2(e["C"]["cagr"]), "mdd": r2(e["C"]["mdd"]), "sharpe": r2(e["C"]["sharpe"]),
                    "hCagr": r2(e["H"]["cagr"]), "hMdd": r2(e["H"]["mdd"]), "vsK": r2(e["vsK"]),
                    "avgPos": round(e["C"]["avgW"], 2), "trades": e["C"]["trades"],
                    "since2020": r2(e["segments"]["2020"]["cagrDiff"]) if "2020" in e["segments"] else None})

frontier = [
    {"study": "lab-range-compression", "title": "缩量横盘突破", "text": "学术原型是 BLL 1992 的区间突破；实务界改用「支撑和阻力谁更强」来量，即光大 RSRS，信号不会过稀。本轮把 RSRS 原样作确认候选 C1。"},
    {"study": "lab-liquidity-defense", "title": "流动性踩踏防守", "text": "2023-11 以后的留出期还锁着；改阈值属冷却期。只试了「跌停潮管急跌 + RSRS 管慢熊」的叠加（E5，到 2023-10）。"},
    {"study": "lab-divergent-cn-timing", "title": "择时按专长分工", "text": "中国股市的趋势周期更短（Sun & Glabadanidis 2022），12 个月动量失灵不奇怪；波动率管理的样本外多数不胜原组合（Cederburg 等 2020）。试了钝化 RSRS 与高阶矩（E6、E7）。"},
    {"study": "lab-money-credit-cn", "title": "货币与信用", "text": "货币量指标都测过、在冷却期；能换的只有利率方向。10 年国债上行就半仓（E8）比持有还差。"},
    {"study": "lab-erp-timing-cn", "title": "股债性价比", "text": "Li & Yu 2012（JFE）：离 52 周高点近未来涨得多、离历史高点近涨得少，G7 都成立，A 股大盘没人做过——作确认候选 C2。另试 ERP 便宜时否决 RSRS 卖出（E9）。"},
    {"study": "lab-dividend-spread-variants", "title": "股息差 + 影子择时", "text": "问题在影子择时本身。把「半底仓 + 半仓朋友择时」的影子换成 RSRS（E10）。L-110 前推不动。"},
    {"study": "lab-dividend-spread-cycle", "title": "股息差大周期", "text": "原写法卡在 2008 年防不住；高位时改用 RSRS（E11）。"},
    {"study": "lab-etf-volume", "title": "ETF 择时加成交量", "text": "Neely 等 2014 的 OBV 成交量信号、光大 2019 的成交额加权 RSRS（E3、E4）；Han & Li 2017 发现中国情绪月频是顺势的，「过热不开仓」方向可能就错了。"},
]

out = {
    "study": "L-135", "date": "2026-12-06", "prereg": R["prereg"], "window": {"start": R["window"][0], "end": R["window"][1]},
    "verdict": {"C1": C1["verdict"], "C2": C2["verdict"]},
    "failed": {"C1": C1["failed"], "C2": C2["failed"]},
    "main": [
        mainrow("H", "一直持有沪深 300 全收益", "对照", C1["H"]),
        mainrow("C1", "C1 RSRS（光大 2019 跟踪口径）", "防守型", C1["C"], C1["wbar"]),
        mainrow("K1", f"同平均仓位恒定持有（{round(C1['wbar'] * 100)}%）", "对照", C1["K"], C1["wbar"]),
        mainrow("C2", "C2 52 周高点锚定（Li & Yu 2012）", "防守型", C2["C"], C2["wbar"]),
        mainrow("K2", f"同平均仓位恒定持有（{round(C2['wbar'] * 100)}%）", "对照", C2["K"], C2["wbar"]),
    ],
    "gates": {"C1": gate_rows(C1), "C2": gate_rows(C2)},
    "segments": seg_rows,
    "everbright": {"paperCagr": 10.9, "paperMdd": -13.7, "cagr": r2(R["reports"]["everbrightTrackPriceIndex"]["C"]["cagr"]),
                   "mdd": r2(R["reports"]["everbrightTrackPriceIndex"]["C"]["mdd"]),
                   "hCagr": r2(R["reports"]["everbrightTrackPriceIndex"]["H"]["cagr"]), "hMdd": r2(R["reports"]["everbrightTrackPriceIndex"]["H"]["mdd"])},
    "yearly": [{"year": y["year"], "H": round(y["H"], 1), "C1": round(y["C1"], 1), "C2": round(y["C2"], 1)} for y in R["yearly"]],
    "explore": explore,
    "frontier": frontier,
    "latest": {"date": R["latest"]["date"], "rsrs": r2(R["latest"]["rsrs"]), "c1": R["latest"]["c1Signal"], "c2": R["latest"]["c2Signal"]},
}
dst = ROOT / "src/features/strategy-lab/data/cn-timing-frontier.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("wrote", dst)
