"""L-134 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/rotation-frontier.json

数字一律从 results.json 取（百分数保留两位）；文字说明摘自 RESULTS.md / FRONTIER.md。
"""

from __future__ import annotations

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
OUT = REPO / "src/features/strategy-lab/data/rotation-frontier.json"


def p(v: float) -> float:
    return round(v * 100, 2)


def trio(s: dict) -> dict:
    return {"cagr": p(s["cagr"]), "mdd": p(s["maxDd"]), "sharpe": round(s["sharpe"], 3)}


def main() -> None:
    r = json.loads((HERE / "results.json").read_text())
    rep = json.loads((HERE / "replication.json").read_text())
    assert rep["allWithin1e-9"], "第二实现不一致，不导出"
    m, g = r["main"], r["gates"]
    wbar = r["wbar"]["main"]

    main_rows = [
        {"key": "C1", "label": "C1 残差板块动量（进攻型）", **trio(m["C1"])},
        {"key": "C2", "label": f"C2 波动管理板块动量（防守型，平均仓位 {wbar * 100:.1f}%）", **trio(m["C2"])},
        {"key": "S1", "label": "S1 纯动量（现行通过项，对照）", **trio(m["S1"])},
        {"key": "K2", "label": f"同平均仓位恒定持有（{wbar * 100:.1f}% × S1 + 现金）", **trio(m["K2"])},
        {"key": "EW", "label": "11 个板块等权", **trio(m["EW"])},
        {"key": "H", "label": "持有大盘", **trio(m["H"])},
    ]
    seg_label = {"full": "2002–2026 全段", "2012": "2012 年起", "2015": "2015 年起（近期门槛）", "2020": "2020 年起", "2023": "2023 年起"}
    etf = [{"seg": k, "label": lab, **{c: trio(r["etf"][k][c]) for c in ("C1", "C2", "S1", "EW", "H")}} for k, lab in seg_label.items()]
    crisis = [{"name": n, **{k: p(v) for k, v in row.items()}} for n, row in r["crisis"].items()]

    def pts(v: float) -> str:
        return f"{'+' if v >= 0 else '−'}{abs(v) * 100:.2f}"

    def shp(v: float) -> str:
        return f"{'+' if v >= 0 else '−'}{abs(v):.3f}"

    c1, c2 = g["C1"], g["C2"]
    gates = {
        "C1": [
            {"id": "O1", "label": "年化比大盘多 ≥ 2 个百分点", "pass": c1["O1"]["ok"], "text": pts(c1["O1"]["v"])},
            {"id": "O2", "label": "回撤不比大盘深超过 3", "pass": c1["O2"]["ok"], "text": f"浅 {c1['O2']['v'] * 100:.2f}"},
            {"id": "O3", "label": "夏普不低于大盘", "pass": c1["O3"]["ok"], "text": shp(c1["O3"]["v"])},
            {"id": "O4", "label": "改进条件：夏普高于 S1、年化高于等权", "pass": c1["O4"]["ok"], "text": f"夏普 {shp(c1['O4']['v'][0])}，年化 {pts(c1['O4']['v'][1])}"},
            {"id": "R1", "label": "前后两半都成立", "pass": c1["R1"]["ok"], "text": f"{pts(c1['R1']['v'][0][0])} / {pts(c1['R1']['v'][1][0])}"},
            {"id": "R2", "label": "晚一个月执行", "pass": c1["R2"]["ok"], "text": pts(c1["R2"]["v"][0])},
            {"id": "R3", "label": "随机平移检验（时机是否有用）", "pass": c1["R3"]["ok"], "text": f"p {c1['R3']['v'][1]:.4f}"},
            {"id": "R4", "label": "去掉最好的一年", "pass": c1["R4"]["ok"], "text": f"去掉 {c1['R4']['v']['year']} 年后 {pts(c1['R4']['v']['diff'])}"},
            {"id": "R5", "label": "成本翻倍", "pass": c1["R5"]["ok"], "text": f"{pts(c1['R5']['v'][0])}（要 ≥ 2）"},
            {"id": "R6", "label": "近期：ETF 2015 年起胜过 SPY", "pass": c1["R6"]["ok"], "text": pts(c1["R6"]["v"][0])},
        ],
        "C2": [
            {"id": "D1", "label": "回撤比大盘浅 ≥ 10 个百分点", "pass": c2["D1"]["ok"], "text": f"浅 {c2['D1']['v'] * 100:.2f}"},
            {"id": "D2", "label": "年化不低于大盘 − 1", "pass": c2["D2"]["ok"], "text": pts(c2["D2"]["v"])},
            {"id": "D3", "label": "年化胜过同平均仓位恒定持有", "pass": c2["D3"]["ok"], "text": pts(c2["D3"]["v"])},
            {"id": "D4", "label": "改进条件：回撤比 S1 浅 ≥ 10 且夏普不低于 S1", "pass": c2["D4"]["ok"], "text": f"浅 {c2['D4']['v'][0] * 100:.2f}，夏普 {shp(c2['D4']['v'][1])}"},
            {"id": "R1", "label": "前后两半都成立", "pass": c2["R1"]["ok"], "text": f"浅 {c2['R1']['v'][0][0] * 100:.2f} / {c2['R1']['v'][1][0] * 100:.2f}"},
            {"id": "R2", "label": "晚一个月执行", "pass": c2["R2"]["ok"], "text": f"浅 {c2['R2']['v'][0] * 100:.2f}"},
            {"id": "R3", "label": "随机平移检验（时机是否有用）", "pass": c2["R3"]["ok"], "text": f"p {c2['R3']['v'][1]:.4f}"},
            {"id": "R4", "label": "去掉防守最好的一段危机", "pass": c2["R4"]["ok"], "text": f"去掉 {c2['R4']['v']['episode']} 仍浅 {c2['R4']['v']['diff'] * 100:.2f}"},
            {"id": "R5", "label": "成本翻倍", "pass": c2["R5"]["ok"], "text": f"浅 {c2['R5']['v'][0] * 100:.2f}"},
            {"id": "R6", "label": "近期：ETF 2015 年起回撤更浅、年化不低于 SPY − 2", "pass": c2["R6"]["ok"], "text": f"回撤浅 {c2['R6']['v'][0] * 100:.2f}，年化 {pts(c2['R6']['v'][1])}"},
        ],
    }
    for k in gates:
        gates[k] = {"verdict": r["verdict"][k], "failed": [x["id"] for x in gates[k] if not x["pass"]], "rows": gates[k]}

    es, ex = r["explore"]["sector"], r["explore"]
    explore = [
        {"id": "X1", "study": "板块轮动", "label": "12−7 月中期动量", "main": trio(es["X1"]["main"]), "recent": trio(es["X1"]["etf2015"]), "note": "略好于 S1，差距小"},
        {"id": "X2", "study": "板块轮动", "label": "持前 5 个板块", "main": trio(es["X2"]["main"]), "recent": trio(es["X2"]["etf2015"]), "note": "比持前 3 差"},
        {"id": "X3", "study": "板块轮动", "label": "残差选板块 + 波动管理", "main": trio(es["X3"]["main"]), "recent": trio(es["X3"]["etf2015"]), "note": "两个好处不叠加"},
        {"id": "X4", "study": "板块轮动", "label": "波动管理目标 12%", "main": trio(es["X4_0.12"]["main"]), "recent": trio(es["X4_0.12"]["etf2015"]), "note": "回撤最浅，近期年化最低"},
        {"id": "X5", "study": "启动型板块", "label": "加速度：近 5 个月强、远端弱", "main": trio(es["X5"]["main"]), "recent": trio(es["X5"]["etf2015"]), "note": "明显更差，与文献预测一致"},
        {"id": "X6", "study": "发散再研究", "label": "只在熊市状态下按波动减仓", "main": trio(es["X6"]["main"]), "recent": trio(es["X6"]["etf2015"]), "note": "年化几乎不变、回撤浅约 14 个百分点；事后挑的状态，只作线索"},
        {"id": "X7", "study": "多资产趋势", "label": "四资产 DAA 金丝雀（1978–2023）", "main": trio(ex["X7"]["DAA"]["full"]), "recent": trio(ex["X7"]["DAA"]["2015"]), "note": "回撤最浅，2015 年后几乎不赚钱"},
        {"id": "X8", "study": "多资产趋势", "label": "ETF 版 DAA（2006–2026）", "main": trio(ex["X8"]["DAA"]["full"]), "recent": trio(ex["X8"]["DAA"]["2015"]), "note": "回撤 −16% 对 SPY −51%，年化少 2–6 个百分点"},
        {"id": "X9", "study": "跨国动量", "label": "上月最强 5 国（1980–2023）", "main": trio(ex["X9_X10"]["X9_1m"]["full"]), "recent": trio(ex["X9_X10"]["X9_1m"]["2015"]), "note": "比 14 国等权、只持美国都差"},
        {"id": "X10", "study": "跨国动量", "label": "残差国家动量", "main": trio(ex["X9_X10"]["X10_resid"]["full"]), "recent": trio(ex["X9_X10"]["X10_resid"]["2015"]), "note": "与等权打平，远不如只持美国"},
        {"id": "X11", "study": "三地合成", "label": "三块等风险贡献（2014-12 至 2026-10）",
         "main": {"cagr": p(ex["X11"]["ERC"]["ann"]), "mdd": p(ex["X11"]["ERC"]["mdd"]), "sharpe": round(ex["X11"]["ERC"]["sharpe"], 3)}, "recent": None,
         "note": f"与波动倒数（{p(ex['X11']['C2_invvol']['ann']):.2f}% / {p(ex['X11']['C2_invvol']['mdd']):.2f}%）几乎相同"},
    ]
    frontier = [
        {"id": "lab-sector-rotation", "title": "板块轮动（纯动量）", "tested": True,
         "text": "顶刊给出两条改法：按「去掉大盘影响后的残差」排序（Blitz 等 2011）、波动高时减仓（Barroso-Santa-Clara 2015，行业版 Grobys 等 2018）。本页两个确认候选就是它们。"},
        {"id": "lab-sector-early-climb", "title": "启动型板块", "tested": True,
         "text": "Novy-Marx 2012、Goyal-Wahal 2015 的美国证据都说远端（12–7 个月前）的强势更可靠，「刚转强」应更差；探索 X5 证实明显更差。"},
        {"id": "lab-divergent-rotation", "title": "轮动族发散再研究", "tested": True,
         "text": "Daniel-Moskowitz 2016 用连续的风险预测而不是开关；探索 X6 只在熊市状态下按波动减仓，回撤浅、年化几乎不变，但状态定义来自已证伪的 L-073，只作线索。"},
        {"id": "lab-tier-switch", "title": "按宏观档位切行业", "tested": False,
         "text": "没找到新的可靠证据；同数据变体冷却到 2027-02-26，本轮不测。"},
        {"id": "lab-trend-momentum", "title": "多资产趋势 + 动量", "tested": True,
         "text": "Keller-Keuning 的 DAA 用「金丝雀」资产的宽度决定现金比例；探索 X7 / X8 回撤很浅，但 2015 年后收益明显落后。"},
        {"id": "lab-country-momentum", "title": "跨国动量", "tested": True,
         "text": "国家层面的短期动量、残差动量都试了（X9 / X10），2015 年后仍远不如只持美国。"},
        {"id": "lab-cross-market-combo", "title": "三地合成", "tested": True,
         "text": "等风险贡献（Maillard 等 2010）在三块之间与波动倒数几乎一样（X11），回撤离门槛仍差约 1.5 个百分点。"},
    ]
    out = {
        "id": "lab-rotation-frontier", "study": "L-134", "date": "2026-12-06", "prereg": r["prereg"],
        "window": {"main": r["windows"]["main"], "etf": r["windows"]["etf"]},
        "verdict": r["verdict"], "wbar": round(wbar * 100, 1), "wMin": round(r["wMin"]["main"] * 100, 1),
        "main": main_rows, "etf": etf, "crisis": crisis, "gates": gates, "explore": explore, "frontier": frontier,
        "placebo": {"C1": round(r["placebo"]["holm2"]["C1"], 4), "C2": round(r["placebo"]["holm2"]["C2"], 4)},
        "turnover": {k: round(v, 2) for k, v in r["turnover"].items()},
        "replication": {"n": rep["n"], "maxDiff": rep["maxAbsDiff"]},
    }
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("wrote", OUT)


if __name__ == "__main__":
    main()
