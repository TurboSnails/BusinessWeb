#!/usr/bin/env python3
"""L-132 页面数据：results.json（第二实现一致后）→ src/features/strategy-lab/data/vol-defense-frontier.json。只导出汇总数字。"""
import json
import sys
from pathlib import Path

sys.dont_write_bytecode = True
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
r = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())["compare"]
if rep["maxDiff"] > 1e-9 or not rep["r4_removed_same"]:
    raise SystemExit("第二实现不一致，不导出")


def p(v):
    return round(v * 100, 2)


def s(x):
    return {"cagr": p(x["cagr"]), "mdd": p(x["mdd"]), "sharpe": round(x["sharpe"], 3)}


def f2(v):
    return f"{v * 100:.2f}%".replace("-", "−")


def d(v):
    return f"{'+' if v >= 0 else '−'}{abs(v) * 100:.2f}"


m, rb, v = r["main"], r["robust"], r["verdict"]


def gate_rows(c):
    g = v[c]["gates"]
    h = rb["halves"][c]
    lg, c2, r6 = rb["lag"][c], rb["cost2"][c], r["recent"]["2015"]
    d3 = v[c]["d3"]
    d3t = (f"同波动的现行（k = {d3['k']:.3f}）{f2(d3['Bk']['cagr'])}" if c == "C1"
           else f"同平均比例缩小的现行（c = {d3['c']:.3f}）{f2(d3['Bs']['cagr'])}")
    return [
        {"id": "D1", "label": "D1 回撤比现行浅 ≥ 3 个百分点", "pass": g["D1"], "text": d(m[c]["mdd"] - m["B"]["mdd"])},
        {"id": "D2", "label": "D2 年化不低于现行 − 0.5", "pass": g["D2"], "text": d(m[c]["cagr"] - m["B"]["cagr"])},
        {"id": "D3", "label": "D3 不是只靠降风险", "pass": g["D3"], "text": f"{f2(m[c]['cagr'])} 对 {d3t}"},
        {"id": "R1", "label": "R1 前后两半", "pass": g["R1"],
         "text": " / ".join(f"{f2(x['c']['cagr'])}、{f2(x['c']['mdd'])} 对 {f2(x['b']['cagr'])}、{f2(x['b']['mdd'])}" for x in h)},
        {"id": "R2", "label": "R2 信号晚一个月", "pass": g["R2"],
         "text": f"{f2(lg['c']['cagr'])}、{f2(lg['c']['mdd'])} 对 {f2(lg['b']['cagr'])}、{f2(lg['b']['mdd'])}"},
        {"id": "R3", "label": "R3 安慰剂（p ≤ 0.025）", "pass": g["R3"], "text": f"p {rb['r3'][c]['p']:.3f}"},
        {"id": "R4", "label": "R4 去掉最好一段危机", "pass": g["R4"],
         "text": f"去掉 {rb['r4'][c]['removed'][0]}～{rb['r4'][c]['removed'][1]} 后 {d(rb['r4'][c]['dMDD'])}"},
        {"id": "R5", "label": "R5 成本翻倍", "pass": g["R5"],
         "text": f"{f2(c2['c']['cagr'])}、{f2(c2['c']['mdd'])} 对 {f2(c2['b']['cagr'])}、{f2(c2['b']['mdd'])}"},
        {"id": "R6", "label": "R6 2015 年起", "pass": g["R6"],
         "text": f"{f2(r6[c]['cagr'])}、{f2(r6[c]['mdd'])} 对 {f2(r6['B']['cagr'])}、{f2(r6['B']['mdd'])}"},
    ]


ex = r["explore"]
explore = [
    {"id": "X1", "study": "lab-spx-qqq-tilt", "label": "股票部分 30% 放真实纳斯达克综合", **s(ex["X1"]["X"]), "ref": s(ex["X1"]["B"]), "window": "1973–2026"},
    {"id": "X2", "study": "lab-factor-sleeve-us", "label": "股票部分一半低波一半大盘", **s(ex["X2"]["X"]), "ref": s(ex["X2"]["B"]), "window": "1973–2026"},
    {"id": "X3", "study": "lab-strategy-optimize", "label": "低波股票部分 + 现金放管理期货", **s(ex["X3"]["X"]), "ref": s(ex["X3"]["B"]), "window": "1987–2026"},
    {"id": "X4", "study": "lab-defensive-sleeve", "label": "湍流减下的仓位放管理期货", **s(ex["X4"]["X"]), "ref": s(ex["X4"]["B"]), "window": "1987–2026"},
    {"id": "X5", "study": "lab-vol-confirm", "label": "湍流阈值改成 90%", **s(ex["X5"]["X"]), "ref": s(ex["X5"]["B"]), "window": "1973–2026"},
    {"id": "X6", "study": "lab-multi-asset", "label": "湍流改用股、债、金三资产", **s(ex["X6"]["X"]), "ref": s(ex["X6"]["B"]), "window": "1995–2026"},
    {"id": "X7", "study": "lab-vol-target", "label": "100% 低波行业（对照：100% 大盘）", **s(ex["X7"]["LV"]), "ref": s(ex["X7"]["MKT"]), "window": "1973–2026"},
    {"id": "X8", "study": "lab-drawdown-control", "label": "低波股票部分 + 湍流减半", **s(ex["X8"]["X"]), "ref": s(ex["X8"]["B"]), "window": "1973–2026"},
    {"id": "X9", "study": "lab-factor-sleeve-us", "label": "现行档位 × 真实低波 ETF USMV（对照：× SPY）", **s(ex["X9"]["USMV"]), "ref": s(ex["X9"]["SPY"]), "window": "2011–2026"},
]
frontier = [
    {"id": "lab-vol-confirm", "text": "Cederburg 等 2020：波动管理的实时版本跨 103 个策略不系统性胜出，正好解释 VT3 跨市场一半成立；Barroso-Detzel 2021：只对市场组合、只在高情绪期有效。情绪条件化在冷却期，本轮测更严的湍流阈值（X5）。"},
    {"id": "lab-vol-target", "text": "最有文献支撑的改法是条件波动目标（Bongaerts 等 2020）和下行波动（Wang-Yan 2021），都属 L-019 的参数变体，冷却到 2027-02-23；本轮改测「换成低波资产」（X7）。"},
    {"id": "lab-drawdown-control", "text": "Rattray 等 2020：用趋势仓位的凸性代替止损更便宜；止损 / CPPI 变体冷却到 2027-02-28，本轮测两种独立防守叠加（X8）。"},
    {"id": "lab-multi-asset", "text": "Brixton 等 2023（AQR）：股债相关由增长 / 通胀波动决定，通胀不确定期要靠趋势、商品补分散；HRP 在三个资产上近似逆方差，属 L-021 变体。本轮测多资产湍流（X6）。"},
    {"id": "lab-divergent-vol", "text": "Daniel-Moskowitz 2016：恐慌状态下反弹与动量崩溃同时发生；信号族冷却到 2027-02-28，且 L-086 前推在跑，本轮不测。"},
    {"id": "lab-spx-qqq-tilt", "text": "集中度研究（Booth 2026、State Street 等）认为集中度不能择时；没有可靠的成长溢价文献。本轮用真实纳指补上代用品缺口（X1）。"},
    {"id": "lab-strategy-optimize", "text": "Frazzini-Pedersen 2014：不借钱的投资者该偏低贝塔——与「股票部分换板块轮动加深回撤」方向相反。本轮测低波股票部分 + 管理期货（X3）。"},
    {"id": "lab-factor-sleeve-us", "text": "低风险异象（Frazzini-Pedersen 2014、Blitz 等 2020 发表后复查；Novy-Marx 认为主要是盈利与估值敞口）→ 确认候选 C1；另有一半低波（X2）与真实 ETF（X9）。"},
    {"id": "lab-defensive-trend", "text": "Levine-Pedersen 2016：趋势滤波形式等价，重要的是执行；Faber GTAA 发表后衰减（CXO 复查）。L-030 冷却、美国版已在 L-077 探索，本轮不测。"},
    {"id": "lab-defensive-sleeve", "text": "Brixton 等 2023 说用通胀水平做开关本身不被支持，应长期多配趋势 / 商品；按状态选资产冷却，本轮测「湍流时减下的仓位放管理期货」（X4）。"},
    {"id": "lab-canary-taa", "text": "Keller 2022 BAA、2023 HAA（TIP 金丝雀）；Allocate Smartly 2023 复查写明 TIP 信号近十年较弱。L-089 已测原样且发表后衰减，冷却期内不测。"},
]
sens = [{"win": x["win"], "q": x["q"], "cagr": p(x["main"]["cagr"]), "mdd": p(x["main"]["mdd"]),
         "sharpe": round(x["main"]["sharpe"], 3), "flag1987": x["flagged1987_09"]} for x in r["posthoc_sensitivity"]["rows"]]
nc = r["report"]["named_crises"]
crises = [{"key": k, "label": lab, "B": p(nc[k]["B"]), "C1": p(nc[k]["C1"]), "C2": p(nc[k]["C2"]), "H": p(nc[k]["H"])}
          for k, lab in (("1987", "1987-09～11"), ("2008", "2007-11～2009-02"), ("2020", "2020-01～03"), ("2022", "2022-01～09"))]
rec = r["recent"]
out = {
    "study": "L-132", "date": "2026-12-06", "prereg": r["spec_commit"], "window": {"start": "1973-02", "end": "2026-09", "n": 644},
    "verdict": {c: {"surface": v[c]["grade_surface"], "official": v[c]["grade_official"],
                    "failed": [k for k, ok in v[c]["gates"].items() if not ok]} for c in ("C1", "C2")},
    "main": {k: {**s(m[k]), "vol": p(m[k]["vol"])} for k in ("C2", "C1", "B", "H")},
    "gates": {"C1": gate_rows("C1"), "C2": gate_rows("C2")},
    "recent": {y: {k: s(rec[y][k]) for k in ("C2", "C1", "B", "H")} for y in ("2015", "2020", "2023")},
    "pubC2": {"split": "2010-10", "post": {k: s(r["report"]["pub_C2"]["post"][k]) for k in ("C", "B", "H")}},
    "pubC1": {"split": "2007-01", "post": {k: s(r["report"]["pub_C1"]["post"][k]) for k in ("C", "B", "H")}},
    "crises": crises,
    "turbulence": {"n": r["report"]["turbulence"]["n"], "share": round(r["report"]["turbulence"]["share"] * 100, 1),
                   "overlap": round(r["report"]["turbulence"]["overlap"] * 100, 1),
                   "baseRate": round(r["report"]["turbulence"]["base_rate"] * 100, 1),
                   "nonOverlap": s(r["report"]["turbulence"]["nonOverlapOnly"]),
                   "lastSignal": r["signal_now"]["last_signal_month"], "turbulentNow": r["signal_now"]["turbulent"],
                   "turbulentMonths2026": [k for k, x in r["signal_now"]["last12"].items() if x and k.startswith("2026")]},
    "sensitivity": sens,
    "explore": explore,
    "frontier": frontier,
    "replication": {"n": rep["n"], "maxDiff": rep["maxDiff"]},
}
dst = ROOT / "src/features/strategy-lab/data/vol-defense-frontier.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(dst)
