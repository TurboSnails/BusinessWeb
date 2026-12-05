"""L-133 页面数据导出：results.json + replication.json → src/features/strategy-lab/data/options-calendar-frontier.json。

第二实现不一致（max_diff > 1e-9）时拒绝导出。
"""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
res = json.loads((HERE / "results.json").read_text())
rep = json.loads((HERE / "replication.json").read_text())
if rep["max_diff"] > 1e-9:
    raise SystemExit("第二实现不一致，不导出")

H = res["halloween"]
C1, C2 = H["C1"], H["C2"]
r2 = lambda v: round(float(v), 2)  # noqa: E731
mk = {m["code"]: m["zh"] for m in res["markets"]}
P = lambda v: f"{'−' if v < 0 else ''}{abs(v):.2f}%"  # noqa: E731
N = lambda v: f"{'−' if v < 0 else ''}{abs(v):.2f}"  # noqa: E731
ok = lambda b: "过" if b else "不过"  # noqa: E731
m = C2["main"]

markets = [{"code": c, "zh": mk[c], "hCagr": r2(p["h"]["cagr"]), "sCagr": r2(p["s"]["cagr"]), "hMdd": r2(p["h"]["mdd"]),
            "sMdd": r2(p["s"]["mdd"]), "pass": bool(p["P"])} for c, p in C1["per"].items()]
g = C2["gates"]
gates = [
    {"id": "main", "label": "主门槛",
     "c1": f"{C1['K']} / {H['N']}，{ok(C1['pass']['main'])}",
     "c2": f"回撤浅 {N(g['D1'])}（{ok(g['D1'] >= 10)}）；年化差 {N(g['D2'])}（{ok(g['D2'] >= -1)}）；比恒定 75% 多 {N(g['D3'])}（{ok(g['D3'] > 0)}）"},
    {"id": "R1", "label": "R1 前后两半", "c1": f"{C1['R1'][0]} / {C1['R1'][1]}，{ok(C1['pass']['R1'])}",
     "c2": f"前半 回撤 {N(C2['R1'][0]['d_mdd'])} / 年化 {N(C2['R1'][0]['d_cagr'])}；后半 {N(C2['R1'][1]['d_mdd'])} / {N(C2['R1'][1]['d_cagr'])}，{ok(C2['pass']['R1'])}"},
    {"id": "R2", "label": "R2 晚一个月（6–11 月）", "c1": f"{C1['R2']}，{ok(C1['pass']['R2'])}",
     "c2": f"回撤 {N(C2['R2']['d_mdd'])} / 年化 {N(C2['R2']['d_cagr'])}，{ok(C2['pass']['R2'])}"},
    {"id": "R3", "label": "R3 随便换 6 个月（924 种，Holm）", "c1": f"p {C1['R3']['p']:.3f}，Holm {C1['R3']['holm']:.3f}，{ok(C1['pass']['R3'])}",
     "c2": f"排第 {C2['R3']['rank']}，p {C2['R3']['p']:.3f}，Holm {C2['R3']['holm']:.3f}，{ok(C2['pass']['R3'])}"},
    {"id": "R4", "label": "R4 去掉最好的一段危机", "c1": f"{C1['R4']} / {H['N']}，{ok(C1['pass']['R4'])}",
     "c2": f"去掉 {C2['R4']['segment'][0]}～{C2['R4']['segment'][1]} 后回撤仍浅 {N(C2['R4']['d_mdd'])}，{ok(C2['pass']['R4'])}"},
    {"id": "R5", "label": "R5 成本翻倍", "c1": f"{C1['R5']}，{ok(C1['pass']['R5'])}",
     "c2": f"回撤 {N(C2['R5']['d_mdd'])} / 年化 {N(C2['R5']['d_cagr'])}，{ok(C2['pass']['R5'])}"},
    {"id": "R6", "label": "R6 2015 年起", "c1": f"{C1['R6']['2015-01']} / {H['N']}，{ok(C1['pass']['R6'])}",
     "c2": f"回撤 {N(C2['R6']['2015-01']['d_mdd'])} / 年化 {N(C2['R6']['2015-01']['d_cagr'])}，{ok(C2['pass']['R6'])}"},
]
recent = [{"from": a, "c1Count": C1["R6"][a], "c2dCagr": r2(C2["R6"][a]["d_cagr"]), "c2dMdd": r2(C2["R6"][a]["d_mdd"])}
          for a in ("2012-05", "2015-01", "2017-01", "2020-01", "2023-01")]

X = res
pp = X["X1_X2"]["PPUT"]
x3 = X["X3"]["PUT"]
x5 = X["X5"]
x6 = X["X6"]
x8 = X["X8"]
x9 = X["X9"]
x2 = X["X1_X2"]["X2"]
explore = [
    {"id": "X1", "label": "买看跌 vs 直接降仓", "study": "期权保护防急跌",
     "result": f"每月买看跌（PPUT）对同波动的「{pp['2015-01']['k'] * 100:.0f}% 股票 + 现金」：2015 年起年化 {P(pp['2015-01']['X']['cagr'])} 对 {P(pp['2015-01']['static']['cagr'])}，回撤 {P(pp['2015-01']['X']['mdd'])} 对 {P(pp['2015-01']['static']['mdd'])}——近期直接降仓更好"},
    {"id": "X2", "label": "看跌 vs 管理期货当保险", "study": "期权保护防急跌",
     "result": f"5 段标普 ≥ 15% 下跌里两者都赚，但平时看跌每年比标普少 {N(abs(x2['calm_pput_minus_sptr_ann']))} 个百分点，管理期货每年比国库券多 {N(x2['calm_mf_minus_rf_ann'])} 个百分点"},
    {"id": "X3", "label": "卖期权的额外收益还在吗", "study": "卖期权收入",
     "result": f"PUT 扣掉同等股票暴露后，指数发布前每年 +{N(x3['1986-07~2006-12']['resid'])}，2015 年起 {N(x3['2015-01~2026-09']['resid'])}（毛收益）——额外收益基本消失"},
    {"id": "X4", "label": "VIX 期限结构", "study": "期权读数当仓位信号",
     "result": f"预测下月波动（t {X['X4']['2009-10']['var_t']:.2f}），不预测下月涨跌（t {X['X4']['2009-10']['ret_t']:.2f}）"},
    {"id": "X5", "label": "议息前漂移", "study": "美股日历效应",
     "result": f"议息日平均 1994–2011 年 +{x5['1994-09~2011-03']['ann_mean_bp']:.1f} 基点（t {x5['1994-09~2011-03']['t_ann_vs_other']:.2f}），2015 年起 +{x5['2015-01~2026-11']['ann_mean_bp']:.1f} 基点（t {x5['2015-01~2026-11']['t_ann_vs_other']:.2f}）——已消失"},
    {"id": "X6", "label": "月末月初", "study": "美股日历效应",
     "result": f"1926–1972 年 4 天占全部超额 {x6['1926~1972']['tom_share_of_excess'] * 100:.0f}%（t {x6['1926~1972']['t']:.1f}），2001 年起 t {x6['2001~2026']['t']:.2f}、2015 年起 t {x6['2015~2026']['t']:.2f}——已消失"},
    {"id": "X7", "label": "金银比信号往前延伸", "study": "金银比 + VIX 买白银（前推中）",
     "result": f"2000–2005 年只多 {len(X['X7']['trades'])} 笔（2003-02）：白银 {P(X['X7']['trades'][0]['silver'])}、标普 +{P(X['X7']['trades'][0]['spx_price'])}。不改前推规则"},
    {"id": "X8", "label": "压力信号后补满一个月", "study": "美银临界压力信号",
     "result": f"年化 {P(x8['1990-02']['X8']['cagr'])} 对现行 {P(x8['1990-02']['B']['cagr'])}，但回撤 {P(x8['1990-02']['X8']['mdd'])} 对 {P(x8['1990-02']['B']['mdd'])}（2008 年补满）"},
    {"id": "X9", "label": "指数层面熊市反弹", "study": "美股暴跌后反弹回避",
     "result": f"{x9['h63']['n_events']} 次之后 63 日平均 +{P(x9['h63']['event_mean'])}，同样深跌的日子平均 +{P(x9['h63']['base_mean'])}——反弹之后并没有更差，次数太少"},
]
frontier = [
    {"id": "lab-sell-in-may-intl", "title": "五月卖出（多市场）", "line": "Zhang & Jacobsen 2021 说全球普遍、但前沿市场较弱；本轮换 10 个新国家正面检验，不通过（确认候选）。"},
    {"id": "lab-option-hedge", "title": "期权保护", "line": "Israelov 2019：买看跌通常不如直接降仓；Harvey 等 2019：时序动量是更划算的危机保险。本站探索 X1 / X2 方向一致。"},
    {"id": "lab-option-income-us", "title": "卖期权收入", "line": "Israelov & Nielsen 2015：备兑的收益主要来自股票暴露；本站 X3 看到扣掉股票后的额外收益 2007 年后消失。0DTE 开源回测样本太短、不计成本，不可信。"},
    {"id": "lab-option-sentiment-us", "title": "期权读数择时", "line": "Johnson 2017：VIX 期限结构预测波动而非股票收益；方差风险溢价 2008 年后预测力消失（L-080）。改阈值类变体在冷却期内。"},
    {"id": "lab-sentiment-us", "title": "投资者情绪", "line": "PLS 对齐情绪与 L-097 同类（冷却期内）；管理层情绪（JFE 2019）公开数据只到 2017 年，本轮不测。"},
    {"id": "lab-calendar-us", "title": "美股日历效应", "line": "Kurov 等 2021：议息前漂移 2015 年后消失；Han 等 2025：月末月初 2001 年后消失。本站 X5 / X6 复查一致。"},
    {"id": "lab-gsr-silver-forward", "title": "金银比 + VIX 买白银", "line": "没有找到可靠的同行评审文献；只能靠前推。往前延伸只多 1 笔且白银输（X7）。规则与前推不变。"},
    {"id": "lab-bofa-css", "title": "美银压力信号", "line": "金融压力指数预测股票收益的文献只在含 2008 年的样本里成立；接到现行策略上回撤明显变深（X8）。"},
    {"id": "lab-dead-cat-bounce-us", "title": "死猫跳", "line": "Savor 2012：有新闻的暴跌延续、无新闻的反转，笼统回避混了两种效应；Goetzmann & Kim 2018：极端下跌后多反弹（X9 方向一致）。个股层面冷却期内且缺退市股。"},
]
out = {
    "study": "L-133", "date": "2026-12-06", "prereg": "1cf75afcf",
    "title": "期权、情绪、日历与恐慌信号：前沿文献逐项复查，「五月卖出」换 10 个新国家再测",
    "headline": "没有更好的写法：「五月卖出半仓」换到 10 个本站没用过的国家，回撤都浅了，但少赚太多，两个确认候选都不通过。",
    "answer": (f"印度、波兰、捷克、匈牙利、哥伦比亚、秘鲁、巴基斯坦、斯里兰卡、摩洛哥、埃及，{res['window'][0]} 至 {res['window'][1]}，5–10 月只拿一半：10 个市场的最大回撤全部变浅，"
               f"但只有 {C1['K']} 个同时做到「回撤浅 10 个百分点以上、年化少不超过 1 个百分点、胜过一直拿 75%」（门槛 {H['X']} 个）。"
               f"10 国等权一起做年化 {P(m['C2']['cagr'])}，持有 {P(m['H']['cagr'])}（少 {N(abs(g['D2']))} 个百分点，容差 1）；回撤 {P(m['C2']['mdd'])} 对 {P(m['H']['mdd'])}，好处几乎都在 2008 年。"
               "上一轮 20 个市场 19 个达标，这批只有 4 个——效应集中在较大的新兴 / 发达市场，与文献「前沿市场较弱」一致。"
               "其余 8 项研究按前沿文献各做了一格探索：议息前漂移、月末月初都已消失，卖期权的额外收益 2007 年后没了，买看跌不如直接降仓。综合策略不改。"),
    "method": ("逐项读了 9 项「研究中」研究的旧结论，再查 2015–2026 年的新论文与开源项目（FRONTIER.md）。冷却期规则挡住了旧方法换参数，2026 年 12 月美股的确认名额也已用完，"
               "所以唯一的确认检验放在本站从未计算过的数据上：MSCI 含息国家指数（美元）里另一批 10 个国家，写法、门槛与上一轮（L-104）完全相同，预注册在算任何收益前提交。"
               "第二套独立代码重算 32 个关键数字，最大差 2e-14。"),
    "window": {"start": res["window"][0], "end": res["window"][1]},
    "C1": {"verdict": C1["verdict"], "K": C1["K"], "N": H["N"], "X": H["X"]},
    "C2": {"verdict": C2["verdict"], "mainRows": [
        {"key": "C2", "label": "C2 10 国等权，5–10 月半仓（防守型）", "cagr": r2(m["C2"]["cagr"]), "mdd": r2(m["C2"]["mdd"]), "sharpe": round(m["C2"]["sharpe"], 3)},
        {"key": "H", "label": "持有 10 国等权（含息）", "cagr": r2(m["H"]["cagr"]), "mdd": r2(m["H"]["mdd"]), "sharpe": round(m["H"]["sharpe"], 3)},
        {"key": "Bavg", "label": "一直拿 75%（同平均仓位）", "cagr": r2(m["Bavg"]["cagr"]), "mdd": r2(m["Bavg"]["mdd"]), "sharpe": round(m["Bavg"]["sharpe"], 3)},
    ]},
    "markets": markets, "gates": gates, "recent": recent, "frontier": frontier, "explore": explore,
    "caveats": [
        "匈牙利、巴基斯坦、斯里兰卡三个市场只靠 MSCI 代码惯例识别（极端月份与已知事件吻合）。",
        "海湾国家（2005 年起）、沙特（2014 年起）、以色列（接口无数据）和多数前沿市场按事先规则排除，结论只代表这 10 个市场。",
        "学术界已用价格指数看过多数样本；对本站是首次计算，所以「不通过」是有信息的。",
        "探索格只是描述，不能据此采用；金银比延伸、压力信号、熊市反弹三格样本都很少。",
        "情绪研究本轮没有可测的新改法（冷却期 + 数据只到 2017 年）。",
    ],
}
dst = ROOT / "src/features/strategy-lab/data/options-calendar-frontier.json"
dst.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print("写入", dst)
