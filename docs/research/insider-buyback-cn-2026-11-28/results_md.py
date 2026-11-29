"""把 results.json 渲染成 RESULTS.md（run.py 末尾调用；也可单独运行：python results_md.py）。"""
from __future__ import annotations

import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def pct(x, d=2, sign=False):
    if x is None:
        return "—"
    s = f"{x * 100:+.{d}f}%" if sign else f"{x * 100:.{d}f}%"
    return s.replace("-", "−")


def num(x, d=2):
    return "—" if x is None else f"{x:.{d}f}".replace("-", "−")


def yn(b):
    return "满足" if b else "**不满足**"


def render(res: dict) -> str:
    e1, e2, rep = res["E1"], res["E2"], res["report"]
    san, sx = res["sanity"], rep["sanity_extra"]
    L = []
    a = L.append
    v1, v2 = e1["verdict"], e2["verdict"]
    p1, p2 = e1["portfolio"], e2["portfolio"]
    c1, c2 = e1["ct"], e2["ct"]
    a("# L-054 结果：A 股董监高聚集买入（E1）与回购完成（E2）")
    a("")
    a("主实现 `run.py`（规则只来自冻结于提交 c003ea12 的 `PREREG.md`；歧义处的读法见 `CLARIFY-1.md`）。数字全部来自同目录 `results.json`，本文件由 `results_md.py` 生成。"
      "**独立第二实现已逐项比对：判定用的 95 个字段全部一致（浮点最大差 8.5e-15），见第八节与 `CLARIFY-2.md`。**")
    a("")
    a(f"> L-054 在 2010–2023 年（E2 为 2019–2023 年）的 A 股上检验了「董监高聚集买入后买入持有 6 个月」（E1）与「回购完成后买入持有 12 个月」（E2），"
      f"扣费后的组合年化 E1 {pct(p1['S20']['ann'])} 对市场 {pct(p1['M']['ann'])}、E2 {pct(p2['S20']['ann'])} 对市场 {pct(p2['M']['ann'])}，"
      f"最大回撤 E1 {pct(p1['S20']['mdd'])} 对 {pct(p1['M']['mdd'])}、E2 {pct(p2['S20']['mdd'])} 对 {pct(p2['M']['mdd'])}；"
      f"30% 留出股票上对同市值、同前期涨跌的配对股票每月超额 E1 {pct(c1['validate']['mean'], sign=True)}（Holm 后 p = {num(e1['holm_p_validate'])}）、"
      f"E2 {pct(c2['validate']['mean'], sign=True)}（Holm 后 p = {num(e2['holm_p_validate'])}）。"
      f"结论：E1 {v1}，E2 {v2}。这是用过的价格数据上的样本内加截面留出证据，通过也要前推 3 年才能谈采用。")
    a("")
    if v1 == "不通过" and v2 == "不通过":
        a("两个候选都不通过。按预注册 8.2 的写法：**A 股董监高聚集买入与回购完成在本数据上没有看到扣费后跑赢市场且回撤更小的证据。**「不通过」应读作「没看到」，不是「证明无效」——预注册第九节事先估过，即使真实效应有每月 0.5%，E1 也只有约三分之一的把握过统计门槛。按 8.3，两个候选都只登记、不建立前推记录，并触发 90 天内不在同一数据上预注册参数变体的禁令。")
        a("")
    a("## 一、先看懂几个词")
    a("")
    a("- **市场（M）**：沪深全部 A 股按流通市值加权、每天再平衡的组合，不扣任何成本，是比较的基准。")
    a("- **组合（S₂₀）**：每个在持有期内的事件股票各占 1/max(事件数, 20)，不足 20 个事件时其余的钱放在市场组合里；扣全部交易成本。")
    a("- **配对股票**：事件发生当天，和事件股票在同一个流通市值五分之一档、同一个过去 120 日涨跌幅五分之一档的其他股票。用它们作对照，是为了把「小盘股本来就涨得多」「跌多了本来就会反弹」这两件事扣掉。")
    a("- **每月超额**：事件股票当月的收益减去它的配对股票同期的平均收益，再把当月所有在持事件取平均。")
    a("- **t 值、p 值**：衡量「这个平均超额是不是碰巧」。p 值是「假如真实超额为零，碰巧看到这么大或更大的数的概率」；p 越小越不像碰巧，本研究要求 p < 0.05 才算「显著」。因为同时检验了 E1、E2 两个候选，p 值按 Holm 方法放大过（两个里较小的那个乘 2），避免「试得多总有一个碰巧过」。")
    a("- **探索集 / 验证集**：把股票按代码固定分成 70% 和 30% 两堆。规则在看任何收益之前就写死了，两堆在同一次运行里一起算；验证集那 30% 是主要的判定依据。")
    a("- **最大回撤**：净值从此前最高点跌到最低点的最大跌幅。")
    a("")
    a("## 二、六条门槛逐条对照（全部满足才算「通过」）")
    a("")
    g1, g2 = e1["gates"], e2["gates"]
    a("| 门槛 | 要求 | E1 实际 | E1 | E2 实际 | E2 |")
    a("|---|---|---|---|---|---|")
    a(f"| G1 截面验证 | 验证集每月超额 > 0，且 Holm 后 p < 0.05 | {pct(c1['validate']['mean'], 3, True)}，t = {num(c1['validate']['t'])}，单边 p = {num(c1['validate']['p'], 3)}，Holm 后 {num(e1['holm_p_validate'], 3)}（{c1['validate']['months']} 个月） | {yn(g1['G1'])} | "
      f"{pct(c2['validate']['mean'], 3, True)}，t = {num(c2['validate']['t'])}，单边 p = {num(c2['validate']['p'], 3)}，Holm 后 {num(e2['holm_p_validate'], 3)}（{c2['validate']['months']} 个月） | {yn(g2['G1'])} |")
    a(f"| G2 一致 | 探索集每月超额 > 0，且验证集 ≥ 探索集的一半 | 探索 {pct(c1['explore']['mean'], 3, True)}（t = {num(c1['explore']['t'])}），一半为 {pct(c1['explore']['mean'] / 2, 3, True)}；验证 {pct(c1['validate']['mean'], 3, True)} | {yn(g1['G2'])} | "
      f"探索 {pct(c2['explore']['mean'], 3, True)}（t = {num(c2['explore']['t'])}），一半为 {pct(c2['explore']['mean'] / 2, 3, True)}；验证 {pct(c2['validate']['mean'], 3, True)} | {yn(g2['G2'])} |")
    a(f"| G3 年化收益 | S₂₀ 与验证集版 S₂₀ 的年化都 > 市场 | S₂₀ {pct(p1['S20']['ann'])}、验证集版 {pct(p1['S20_val']['ann'])}，市场 {pct(p1['M']['ann'])} | {yn(g1['G3'])} | "
      f"S₂₀ {pct(p2['S20']['ann'])}、验证集版 {pct(p2['S20_val']['ann'])}，市场 {pct(p2['M']['ann'])} | {yn(g2['G3'])} |")
    a(f"| G4 回撤 | S₂₀ 与验证集版的最大回撤都比市场浅 | S₂₀ {pct(p1['S20']['mdd'])}（{p1['S20']['peak']} 至 {p1['S20']['trough']}）、验证集版 {pct(p1['S20_val']['mdd'])}，市场 {pct(p1['M']['mdd'])}（{p1['M']['peak']} 至 {p1['M']['trough']}） | {yn(g1['G4'])} | "
      f"S₂₀ {pct(p2['S20']['mdd'])}（{p2['S20']['peak']} 至 {p2['S20']['trough']}）、验证集版 {pct(p2['S20_val']['mdd'])}，市场 {pct(p2['M']['mdd'])}（{p2['M']['peak']} 至 {p2['M']['trough']}） | {yn(g2['G4'])} |")
    ex = p1["S20_ex2015H2"]
    a(f"| G5 子期 | 全部代码的每月超额在前后两半都 > 0；E1 另要求去掉 2015 年下半年的事件后 S₂₀ 年化 > 市场、回撤不深于市场、每月超额 > 0 | 前半 {pct(c1['first_half_mean'], 3, True)}、后半 {pct(c1['second_half_mean'], 3, True)}；去掉 2015 年下半年后：年化 {pct(ex['ann'])}（市场 {pct(p1['M']['ann'])}）、回撤 {pct(ex['mdd'])}（市场 {pct(p1['M']['mdd'])}，更深）、每月超额 {pct(c1['ex2015H2_mean'], 3, True)} | {yn(g1['G5'])} | "
      f"前半 {pct(c2['first_half_mean'], 3, True)}、后半 {pct(c2['second_half_mean'], 3, True)} | {yn(g2['G5'])} |")
    a(f"| G6 可执行 | 买不进而放弃的事件 ≤ 10%；滑点加倍后 S₂₀ 年化仍 > 市场 | 放弃 {pct(e1['abandon_ratio'])}（{e1['events']['abandoned']} 个）；滑点加倍后年化 {pct(p1['S20_slip2x']['ann'])} | {yn(g1['G6'])} | "
      f"放弃 {pct(e2['abandon_ratio'])}（{e2['events']['abandoned']} 个）；滑点加倍后年化 {pct(p2['S20_slip2x']['ann'])} | {yn(g2['G6'])} |")
    a(f"| **结论** | | | **{v1}** | | **{v2}** |")
    a("")
    a("读法：")
    a(f"- **E1**：方向是对的——事件股票平均每月比配对股票多 {pct(c1['all']['mean'], 2)}（全部代码，t = {num(c1['all']['t'])}），探索集 {pct(c1['explore']['mean'], 2)}，验证集 {pct(c1['validate']['mean'], 2)}；年化也高于市场。但有三条没过：① 验证集上的超额不够「显著」（p = {num(e1['holm_p_validate'])}，远高于 0.05），不能排除是碰巧；② 最大回撤比市场更深（{pct(p1['S20']['mdd'])} 对 {pct(p1['M']['mdd'])}），与目标「回撤更小」相反——事件股票以中小盘为主，2015 年 6 月到 2018 年 10 月这一段跌得比市值加权的市场多（同一股票池等权同期跌 66%，见 5.4）；③ 去掉 2015 年下半年救市期间的事件后，每月超额仍为正（{pct(c1['ex2015H2_mean'], 2, True)}）、年化仍高于市场，但回撤更深（{pct(ex['mdd'])}）。")
    a(f"- **E2**：没有看到效应。全部代码每月超额 {pct(c2['all']['mean'], 3, True)}（t = {num(c2['all']['t'])}），验证集是负的（{pct(c2['validate']['mean'], 2, True)}）。S₂₀ 年化高于市场（{pct(p2['S20']['ann'])} 对 {pct(p2['M']['ann'])}），但验证集版低于市场（{pct(p2['S20_val']['ann'])}），回撤也更深；对配对股票没有超额，这点年化优势更像是中小盘暴露带来的，不是回购本身（同一股票池等权同期年化 {pct(rep['R10']['E2']['markets']['pool_equal_weight']['ann'])}，比 S₂₀ 还高）。")
    a("")
    a("## 三、数据核对（预注册 5.4，在算任何事件收益之前做）")
    a("")
    a("| 核对项 | 门槛 | 实际 | |")
    a("|---|---|---|---|")
    a(f"| (a) 自建「流通市值前 300」对官方沪深 300 全收益 H00300 的月收益相关系数 | ≥ 0.98 | {num(san['top300_vs_H00300_corr'], 4)} | {yn(sx['pass_a'])} |")
    a(f"| (b) 自建市场组合 M 对官方中证全指全收益 H00985 的月收益相关系数 | ≥ 0.98 | {num(san['M_vs_H00985_corr'], 4)} | {yn(san['M_vs_H00985_corr'] >= 0.98)} |")
    a(f"| (b) M 与 H00985 年化收益之差 | 绝对值 ≤ 3 个百分点 | {pct(san['M_minus_H00985_ann'], 2, True)}（M {pct(sx['M_ann'])}，H00985 {pct(sx['H00985_ann'])}） | {yn(abs(san['M_minus_H00985_ann']) <= 0.03)} |")
    a("")
    a(f"窗口为 E1 主窗口 {sx['window'][0]} 至 {sx['window'][1]}（{sx['months']} 个月、{sx['trading_days']} 个交易日）。H00985 用的是官方**全收益**序列（含分红）。两条相关系数都只比门槛高 0.009：自建组合按「流通市值」加权，官方指数按「自由流通市值」分档加权，自建的更偏大盘股（例如 2014 年 12 月大盘股急涨，自建 M 当月比 H00985 多涨 4.7 个百分点）。逐月、逐日看差异没有发现个别日期的数据错误。")
    a("")
    a("## 四、事件数的去向")
    a("")
    a("| | E1 | E2 |")
    a("|---|---:|---:|")
    ev1, ev2 = e1["events"], e2["events"]
    d1, d2 = rep["E1"]["events_detail"], rep["E2"]["events_detail"]
    a(f"| 冻结事件表的行数 | {ev1['csv_total']:,} | {ev2['csv_total']:,} |")
    a(f"| 落在主窗口内（持有期与窗口有交集、计划退出日 ≤ 2023-09-28） | {ev1['in_window']:,} | {ev2['in_window']:,} |")
    a(f"| 其中：信号日不在股票池（单列，见 R8） | {ev1['out_of_universe']} | {ev2['out_of_universe']} |")
    a(f"| 其中：入池但连续 6 个交易日买不进而放弃 | {ev1['abandoned']} | {ev2['abandoned']} |")
    a(f"| **实际采用** | **{ev1['used']:,}** | **{ev2['used']:,}** |")
    a(f"| 采用的事件里：探索集 / 验证集 | {ev1['used_explore']} / {ev1['used_validate']} | {ev2['used_explore']} / {ev2['used_validate']} |")
    a("")
    pf1, pf2 = d1["pool_fail_reasons_in_window"], d2["pool_fail_reasons_in_window"]
    a(f"- **股票池外的原因**：E1 {pf1.get('small_or_illiquid_or_new', 0)} 个是流通市值在最小 30% 或成交额不足，{pf1.get('suspended_on_signal_day', 0)} 个是信号日停牌；E2 分别为 {pf2.get('small_or_illiquid_or_new', 0)} 与 {pf2.get('suspended_on_signal_day', 0)} 个。也就是说，主窗口内约四分之一（E1）/ 五分之一（E2）的事件落在股票池外（绝大多数是流通市值排在最小的 30%），按预注册不进主口径。")
    a(f"- **ST 重判的差额**（预注册 3.4 要求报告）：计数阶段用点时 ST 表剔过一遍；回测阶段改用价格表的 `is_st` 在信号日重判，**没有再多剔出任何事件**（E1 {d1['st_on_signal_day_by_prices_is_st']} 个、E2 {d2['st_on_signal_day_by_prices_is_st']} 个）。回测与计数的差额全部来自股票池的市值 / 成交额 / 停牌条件、买不进、以及窗口与样本截止。")
    a(f"- **入场日**：事件表的 `entry_day` 列在事件日不是交易日时比预注册 5.2 的写法（事件日之后第一个交易日）晚一天，E1 有 {d1['csv_entry_day_mismatch']} 行、E2 有 {d2['csv_entry_day_mismatch']} 行不同。主实现按预注册正文重算入场日，没有用这一列（CLARIFY C36）。")
    a(f"- 采用的事件里：入场顺延的 E1 {sum(v for k, v in d1['entry_deferred_days_used'].items() if k != '0')} 个、E2 {sum(v for k, v in d2['entry_deferred_days_used'].items() if k != '0')} 个；卖出因停牌或跌停开盘而顺延的 E1 {d1['exit_deferred_used']} 个、E2 {d2['exit_deferred_used']} 个；持有期内退市的 E1 {d1['delisted_in_hold_used']} 个（吸收合并，不计 −100%）、E2 {d2['delisted_in_hold_used']} 个。配对组平均 {num(d1['matched_group_size_mean'], 0)}（E1）/ {num(d2['matched_group_size_mean'], 0)}（E2）只股票，最少 {d1['matched_group_size_min']} / {d2['matched_group_size_min']} 只，没有空组。")
    a("")
    a("## 五、只报告的数字（探索性质，不能据此采用）")
    a("")
    a("### 5.1 月超额的其他看法（预注册 6.2）")
    a("")
    x1, x2 = rep["E1"]["ct_extra"], rep["E2"]["ct_extra"]
    a("| | E1 | E2 |")
    a("|---|---:|---:|")
    a(f"| 全部代码每月超额（各月等权，主口径） | {pct(c1['all']['mean'], 3, True)}（t = {num(c1['all']['t'])}） | {pct(c2['all']['mean'], 3, True)}（t = {num(c2['all']['t'])}） |")
    a(f"| 按在持事件数加权的每月超额：全部 / 验证 | {pct(x1['all_n_weighted_mean'], 3, True)} / {pct(x1['validate_n_weighted_mean'], 3, True)} | {pct(x2['all_n_weighted_mean'], 3, True)} / {pct(x2['validate_n_weighted_mean'], 3, True)} |")
    a(f"| 平均在持事件数：全部 / 验证（验证集中位数） | {num(x1['mean_events_in_hold']['all'], 1)} / {num(x1['mean_events_in_hold']['validate'], 1)}（{num(x1['median_events_in_hold_validate'], 0)}） | {num(x2['mean_events_in_hold']['all'], 1)} / {num(x2['mean_events_in_hold']['validate'], 1)}（{num(x2['median_events_in_hold_validate'], 0)}） |")
    a(f"| 月超额的月度标准差：全部 / 验证 | {pct(x1['ct_monthly_std']['all'])} / {pct(x1['ct_monthly_std']['validate'])} | {pct(x2['ct_monthly_std']['all'])} / {pct(x2['ct_monthly_std']['validate'])} |")
    a(f"| 事件组合对市场的回归：每月 α / β | {pct(x1['capm_event_portfolio_vs_M']['alpha_monthly'], 2, True)} / {num(x1['capm_event_portfolio_vs_M']['beta'])} | {pct(x2['capm_event_portfolio_vs_M']['alpha_monthly'], 2, True)} / {num(x2['capm_event_portfolio_vs_M']['beta'])} |")
    a(f"| 配对组合对市场的回归：每月 α / β | {pct(x1['capm_matched_portfolio_vs_M']['alpha_monthly'], 2, True)} / {num(x1['capm_matched_portfolio_vs_M']['beta'])} | {pct(x2['capm_matched_portfolio_vs_M']['alpha_monthly'], 2, True)} / {num(x2['capm_matched_portfolio_vs_M']['beta'])} |")
    a(f"| 整段买入持有超额（事件 − 配对组）：均值 / 中位数 | {pct(x1['bhar']['all']['mean'], 2, True)} / {pct(x1['bhar']['all']['median'], 2, True)} | {pct(x2['bhar']['all']['mean'], 2, True)} / {pct(x2['bhar']['all']['median'], 2, True)} |")
    a(f"| 同上，验证集：均值 / 中位数 | {pct(x1['bhar']['validate']['mean'], 2, True)} / {pct(x1['bhar']['validate']['median'], 2, True)} | {pct(x2['bhar']['validate']['mean'], 2, True)} / {pct(x2['bhar']['validate']['median'], 2, True)} |")
    a("")
    a("α 是「扣掉跟着市场涨跌的部分以后，每月还多出来的收益」，β 是「市场涨 1% 时它大约涨多少」。配对组合自己对市场也有正的 α（小盘、反转暴露），所以看事件有没有用要看事件减配对，而不是事件减市场。买入持有超额的中位数为负，本身不说明事件更差：拿单只股票去和一篮子股票的平均数比，本来就是多数跑输（少数大涨的股票把平均数拉高）；判定用的是上面的每月超额均值。")
    a("")
    a("### 5.2 组合的其他度量（预注册 6.3）")
    a("")
    q1, q2 = rep["E1"]["portfolio_extra"], rep["E2"]["portfolio_extra"]
    m1, m2 = rep["E1"]["M_extra"], rep["E2"]["M_extra"]
    a("| | E1 S₂₀ | E1 验证集版 | E1 市场 | E2 S₂₀ | E2 验证集版 | E2 市场 |")
    a("|---|---:|---:|---:|---:|---:|---:|")
    a(f"| 年化波动 | {pct(q1['S20']['vol'], 1)} | {pct(q1['S20_val']['vol'], 1)} | {pct(m1['vol'], 1)} | {pct(q2['S20']['vol'], 1)} | {pct(q2['S20_val']['vol'], 1)} | {pct(m2['vol'], 1)} |")
    a(f"| 夏普（现金按 0） | {num(q1['S20']['sharpe'])} | {num(q1['S20_val']['sharpe'])} | {num(m1['sharpe'])} | {num(q2['S20']['sharpe'])} | {num(q2['S20_val']['sharpe'])} | {num(m2['sharpe'])} |")
    a(f"| Calmar（年化 ÷ 最大回撤） | {num(q1['S20']['calmar'])} | {num(q1['S20_val']['calmar'])} | {num(m1['calmar'])} | {num(q2['S20']['calmar'])} | {num(q2['S20_val']['calmar'])} | {num(m2['calmar'])} |")
    a(f"| 事件股票平均占比 | {pct(q1['S20']['mean_event_weight'], 0)} | {pct(q1['S20_val']['mean_event_weight'], 0)} | — | {pct(q2['S20']['mean_event_weight'], 0)} | {pct(q2['S20_val']['mean_event_weight'], 0)} | — |")
    a(f"| 在持事件不足 20 个的交易日占比 | {pct(q1['S20']['share_days_lt_20_events'], 0)} | {pct(q1['S20_val']['share_days_lt_20_events'], 0)} | — | {pct(q2['S20']['share_days_lt_20_events'], 0)} | {pct(q2['S20_val']['share_days_lt_20_events'], 0)} | — |")
    a(f"| 单边换手（每年，倍） | {num(q1['S20']['turnover_one_way_per_year'])} | {num(q1['S20_val']['turnover_one_way_per_year'])} | — | {num(q2['S20']['turnover_one_way_per_year'])} | {num(q2['S20_val']['turnover_one_way_per_year'])} | — |")
    a(f"| 成本（每年） | {pct(q1['S20']['cost_per_year'])} | {pct(q1['S20_val']['cost_per_year'])} | 0 | {pct(q2['S20']['cost_per_year'])} | {pct(q2['S20_val']['cost_per_year'])} | 0 |")
    a("")
    a(f"不扣任何成本时 S₂₀ 年化 E1 {pct(rep['E1']['S20_no_cost']['ann'])}、E2 {pct(rep['E2']['S20_no_cost']['ann'])}，成本每年拖累约 {pct(rep['E1']['cost_drag_ann'], 1)} / {pct(rep['E2']['cost_drag_ann'], 1)}。成本偏高的主要原因是预注册 5.3 规定「在持事件集合一变就把所有持仓调回等权」，事件多的时候几乎每天都在调仓。")
    a("")
    r9 = rep["R9"]
    a("### 5.3 R9 敏感性")
    a("")
    a("| 写法 | 采用事件 | 全部代码每月超额（t） | 验证集每月超额（t） | S₂₀ 年化 / 最大回撤 | 市场年化 / 最大回撤 |")
    a("|---|---:|---|---|---|---|")

    def row(label, v, mkt=None):
        s20 = v.get("S20")
        mk = v.get("M", mkt)
        a(f"| {label} | {v['n_used']:,} | {pct(v['ct_all']['mean'], 3, True)}（{num(v['ct_all']['t'])}） | {pct(v['ct_validate']['mean'], 3, True)}（{num(v['ct_validate']['t'])}） | "
          f"{(pct(s20['ann']) + ' / ' + pct(s20['mdd'])) if s20 else '—'} | {(pct(mk['ann']) + ' / ' + pct(mk['mdd'])) if mk else '—'} |")

    base1 = {"n_used": ev1["used"], "ct_all": c1["all"], "ct_validate": c1["validate"], "S20": p1["S20"], "M": p1["M"]}
    base2 = {"n_used": ev2["used"], "ct_all": c2["all"], "ct_validate": c2["validate"], "S20": p2["S20"], "M": p2["M"]}
    row("**E1 主口径**", base1)
    for k, lab in (("E1_announce_K3", "E1 保守公告日 K = 3"), ("E1_announce_K10", "E1 保守公告日 K = 10"),
                   ("E1_announce_drop_fallback", "E1 剔除用保守日的申报")):
        if k in r9:
            row(lab, r9[k])
    row("E1 滑点 ×2", r9["E1_slip2x"])
    row("E1 不扣费", r9["E1_no_cost"])
    row("E1 退市一律按最后收盘价", r9["E1_delist_at_last_close"])
    row("E1 只留 ≥ 3 人的事件", r9["E1_ge3_insiders"], p1["M"])
    row("E1 后来退市的股票的事件", r9["E1_later_delisted_subset"], p1["M"])
    row("E1 沪市", r9["E1_exchange_SSE"], p1["M"])
    row("E1 深市", r9["E1_exchange_SZSE"], p1["M"])
    row("**E2 主口径**", base2)
    row("E2 完成日后 10 个交易日入场", r9["E2_entry_finish_plus_10td"])
    row("E2 滑点 ×2", r9["E2_slip2x"])
    row("E2 不扣费", r9["E2_no_cost"])
    row("E2 退市一律按最后收盘价", r9["E2_delist_at_last_close"])
    row("E2 沪市", r9["E2_exchange_SSE"], p2["M"])
    row("E2 深市", r9["E2_exchange_SZSE"], p2["M"])
    a("")
    ov = r9["overlap_E1_E2_90d"]
    a(f"- **分散下限**：把「20」换成 10 时 S₂₀ 年化 / 回撤 E1 {pct(r9['E1_floor_K10']['ann'])} / {pct(r9['E1_floor_K10']['mdd'])}、E2 {pct(r9['E2_floor_K10']['ann'])} / {pct(r9['E2_floor_K10']['mdd'])}；纯事件等权（没有事件时持市场）E1 {pct(r9['E1_floor_Kinf']['ann'])} / {pct(r9['E1_floor_Kinf']['mdd'])}、E2 {pct(r9['E2_floor_Kinf']['ann'])} / {pct(r9['E2_floor_Kinf']['mdd'])}。回撤发生的那段时间在持事件都超过 20 个，所以三种写法的回撤相同。")
    a(f"- **E1 与 E2 同一股票 90 天内重叠**：事件表里 {ov['E1_side_csv']} 对；采用的 E1 侧 {ov['E1_side']['n_used']} 个、E2 侧 {ov['E2_side']['n_used']} 个，样本太少，不单独解读（数字在 `results.json`）。")
    a(f"- **E2 后来退市的子集**：采用 {r9['E2_later_delisted_subset']['n_used']} 个事件，买入持有超额均值 {pct(r9['E2_later_delisted_subset']['bhar']['mean'], 1, True)}。")
    a("- 换公告日、成本、退市这几种写法，结论都不变：E1 的验证集 t 值都在 1.0–1.2 之间，S₂₀ 回撤都比市场深；E2 的验证集超额都是负的。按子集看（只作描述）：沪市 E1 的超额明显弱于深市（沪市的「二级市场买卖」里混有大宗交易，剔不掉），沪市子集单独组成的 S₂₀ 回撤略浅于市场但年化优势很小；「≥ 3 人」的子集在验证集上是负的，没有「人越多越好」的迹象。")
    a("")
    a("### 5.4 R10 换几种「市场」来比")
    a("")
    r10 = rep["R10"]
    names = (("M_all_A_float_cap", "自建全 A 流通市值加权 M（判定用）"), ("H00985_official_total_return", "官方中证全指全收益 H00985"),
             ("H00300_official_total_return", "官方沪深 300 全收益 H00300"), ("top300_float_cap", "自建流通市值前 300"),
             ("pool_equal_weight", "同一股票池等权"))
    a("| 市场 | E1 窗口：年化 / 最大回撤 | S₂₀ 年化多出 | S₂₀ 回撤更浅？ | E2 窗口：年化 / 最大回撤 | S₂₀ 年化多出 | S₂₀ 回撤更浅？ |")
    a("|---|---|---:|---|---|---:|---|")
    for k, lab in names:
        u1, u2 = r10["E1"]["markets"][k], r10["E2"]["markets"][k]
        a(f"| {lab} | {pct(u1['ann'])} / {pct(u1['mdd'])} | {pct(r10['E1']['S20_minus_market_ann'][k], 2, True)} | {'是' if r10['E1']['S20_mdd_shallower_than_market'][k] else '否'} | "
          f"{pct(u2['ann'])} / {pct(u2['mdd'])} | {pct(r10['E2']['S20_minus_market_ann'][k], 2, True)} | {'是' if r10['E2']['S20_mdd_shallower_than_market'][k] else '否'} |")
    a(f"| （S₂₀ 本身） | {pct(p1['S20']['ann'])} / {pct(p1['S20']['mdd'])} | | | {pct(p2['S20']['ann'])} / {pct(p2['S20']['mdd'])} | | |")
    a("")
    a(f"E1 的 S₂₀ 对哪一种市值加权的市场都是「年化更高、回撤更深」；只有和同一股票池的等权组合（同样偏中小盘）比，回撤才更浅，年化仍多 {num(r10['E1']['S20_minus_market_ann']['pool_equal_weight'] * 100, 2)} 个百分点。E2 的 S₂₀ 年化不如同一股票池等权，它对市场的年化优势更像是中小盘暴露带来的。")
    a("")
    sub = rep["subperiods"]
    a("### 5.5 子期（预注册第七节）")
    a("")
    a("| E1 子样本（按事件日） | 采用事件 | 全部代码每月超额（t，月数） | 买入持有超额均值 / 中位数 |")
    a("|---|---:|---|---|")
    for k, lab in (("E1_events_2015H2", "2015 年下半年救市窗口的事件"), ("E1_ex2015H2", "去掉 2015 年下半年"),
                   ("E1_events_before_2018-10-26", "2018-10-26 以前"), ("E1_events_from_2018-10-26", "2018-10-26 起")):
        v = sub[k]
        a(f"| {lab} | {v['n_used']:,} | {pct(v['ct_all']['mean'], 3, True)}（{num(v['ct_all']['t'])}，{v['ct_all']['months']}） | {pct(v['bhar']['mean'], 2, True)} / {pct(v['bhar']['median'], 2, True)} |")
    a("")
    a(f"- 2016 年 1 月熔断月：E1 全部代码当月超额 {pct(sub['E1_CT_2016-01']['ct'], 2, True)}（{sub['E1_CT_2016-01']['n']} 个在持事件）。2015 年 7–12 月这六个月的月超额均值 {pct(sub['E1_CT_2015-07_to_2015-12_mean'], 2, True)}。")
    a("- E1 全部代码每月超额按年平均：" + "、".join(f"{y} 年 {pct(v, 2, True)}" for y, v in sub["E1_CT_by_year"].items()) + "。")
    a("- E2 按年平均：" + "、".join(f"{y} 年 {pct(v, 2, True)}" for y, v in sub["E2_CT_by_year"].items()) + "。")
    a(f"- E2 在 2019 年以前的事件：事件表 {sub['E2_events_before_2019']['csv']} 个，其中 {sub['E2_events_before_2019']['used_in_main_window']} 个在 2019 年仍在持、已计入主窗口。")
    a("")
    r8 = rep["R8"]
    a("### 5.6 R8 股票池外（微盘、成交额不足、信号日停牌）的事件")
    a("")
    a("这些事件没有配对组（它们不在股票池里），只能和市场比，而且**没有控制小盘与反转**，不能和主口径的超额直接比。")
    a("")
    a("| | 事件数 | 买入持有收益均值 | 减市场同期：均值 / 中位数 |")
    a("|---|---:|---:|---|")
    for X in ("E1", "E2"):
        o, u = r8[X]["entered_hypothetically"], r8[X]["used_events_for_comparison"]
        a(f"| {X} 股票池外（按同样的入场 / 退出规则假想买入） | {o['n']} | {pct(o['event_bh_mean'], 1, True)} | {pct(o['minus_M_mean'], 1, True)} / {pct(o['minus_M_median'], 1, True)} |")
        a(f"| {X} 采用的事件（对照） | {u['n']} | {pct(u['event_bh_mean'], 1, True)} | {pct(u['minus_M_mean'], 1, True)} / {pct(u['minus_M_median'], 1, True)} |")
    a("")
    a("股票池外的事件买入持有收益更高，但这正是微盘股在 2010–2016、2021–2023 年普遍大涨的时期，微盘股的实际成交成本与容量也远差于假设；这一行不构成任何证据。")
    a("")
    a("### 5.7 其他报告项（R1–R7，口径为本次实现时临时写定，只作参考）")
    a("")
    a("下面几项的事件定义不在预注册里逐字写明，是主实现为了「能用现有数据做的就做」临时定的最简单口径；配对、成本、入场 / 退出规则与主口径相同。")
    a("")
    a("| 项 | 口径 | 采用事件 | 全部代码每月超额（t） | 验证集每月超额（t） | 买入持有超额均值 |")
    a("|---|---|---:|---|---|---:|")

    def row2(label, defn, v):
        a(f"| {label} | {defn} | {v['n_used']:,} | {pct(v['ct_all']['mean'], 3, True)}（{num(v['ct_all']['t'])}） | {pct(v['ct_validate']['mean'], 3, True)}（{num(v['ct_validate']['t'])}） | {pct(v['bhar']['mean'], 2, True)} |")

    rr = rep.get("R1_R3_R4", {})
    if "R1_holder_decrease_ge5" in rr:
        row2("R1 大股东减持", "东方财富股东表，减持前持股 ≥ 5%，公告日次日买，持有 121 日，同一股票 180 天一次", rr["R1_holder_decrease_ge5"])
    if "R3_holder_increase_ge5" in rr:
        row2("R3 大股东增持", "增持前持股 ≥ 5%，去掉证金 / 汇金 / 社保等，90 天一次，持有 121 日", rr["R3_holder_increase_ge5"])
        row2("R3 其中变动 ≥ 0.5%", "同上，单次变动占总股本 ≥ 0.5%", rr["R3_holder_increase_ge5_chg05"])
    if "R4_repurchase_plan_ge1" in rr:
        row2("R4 回购预案", "计划上限 ≥ 总股本 1%、非纯激励，预案公告日次日买，持有 242 日，365 天一次（2019 年起）", rr["R4_repurchase_plan_ge1"])
    r7 = rep.get("R7", {})
    if "sell_cluster" in r7:
        row2("R7 董监高聚集卖出（对照）", "E1 的同一套规则换成公开市场卖出", r7["sell_cluster"])
        row2("R7 大宗交易买入", "E1 的同一套规则换成大宗交易买入", r7["block_buy"])
    row2("R5 2015 年下半年的 E1 事件", "主口径事件里事件日在 2015-07-01 至 2015-12-31 的", sub["E1_events_2015H2"])
    a("")
    if "R2" in rep:
        a("**R2 解禁**（" + rep["R2"]["definition"] + "）：")
        a("")
        a("| 类型 | 次数 | 解禁前 20 日减市场 | 解禁后 60 日减市场：均值 / 中位数 |")
        a("|---|---:|---:|---|")
        for k, v in rep["R2"]["by_kind"].items():
            if v["n"] >= 30:
                a(f"| {k} | {v['n']:,} | {pct(v['pre20_minus_M_mean'], 2, True)} | {pct(v['post60_minus_M_mean'], 2, True)} / {pct(v['post60_minus_M_median'], 2, True)} |")
        a("")
    a("读法：减持、增持、聚集卖出、大宗买入、回购预案对配对股票的全部代码每月超额都在 ±0.3% 以内、t 值绝对值都小于 1.2，没有看到可用的信号（包括「减持作负面过滤」）。首发原股东与定向增发的解禁前 20 日相对市场偏弱约 2 个百分点，解禁后 60 日的均值为正、中位数为负，没有看到「解禁后继续走弱」；这一项没有做配对、没有扣费，只是描述。")
    a("")
    a("**没做的报告项**：")
    for k, v in rep["not_done"].items():
        a(f"- {k}：{v}。")
    a("")
    a("## 六、局限与保留意见")
    a("")
    a("1. **两套实现一致只说明「没算错」，不说明「结论可靠」。** 预注册有三十多处没写死的细节（`CLARIFY-1.md` 共 36 条，都在出数前定下）；独立第二实现在其中 6 处读成了另一种，出数后由 manager 裁定统一到主实现的读法（第八节、`CLARIFY-2.md`）。裁定发生在出数之后，所以两种读法的数字都列在 CLARIFY-2 里。")
    a("2. **结论对这些读法不敏感**：两种读法下 G1–G6 逐条相同。差得最多的一处是「去掉 2015 年下半年事件」的组合（年化 6.31% 对 5.72%，回撤 −66.90% 对 −69.36%），两种都比市场的 −51.49% 深。E1 的回撤比市场深 8 个百分点以上、验证集 p 值 0.27，E2 验证集超额为负——这些差距远大于读法差异带来的变动。")
    a("3. **市场基准偏大盘。** 自建 M 按流通市值加权，比官方中证全指更偏大盘股，月收益相关系数 0.989，只是刚过 0.98 的核对线。换成官方 H00985（E1 窗口回撤 −55.8%）来比，E1 的 S₂₀ 回撤（−60.0%）仍然更深，G4 的结论不变。")
    a("4. **流通市值是估算的。** factorlab 的 `mcap_float` 由成交量与换手率反推（数据说明里写中位误差约 0.7%），股票池的「最小 30%」与配对的市值五分位都依赖它。")
    a("5. **检验力低。** E1 验证集平均在持 16 个事件（中位数 10 个），月超额的月度标准差 3.3%，要每月超额约 0.9% 才有八成把握过门槛；实际看到的是 0.25%。所以 E1 的「不通过」是「证据不足」，不是「证明没有」。E2 只有 57 个月。")
    a("6. **四分之一的事件在股票池外**（微盘、成交额不足），主口径不含它们；它们的假想收益更高，但没有可比的对照，也难以实际成交。")
    a("7. **事件数据的已知问题**（预注册第二、三节已写明）：上交所的「二级市场买卖」混有大宗交易；约 9% 的申报没有巨潮公告日，用保守日代替；东方财富回购表没有完成公告日，一半以上用完成日后第 3 个交易日代替。敏感性（5.3）显示这些替代写法不改变结论。")
    a("8. **样本内性质。** 2007–2023 年的 A 股价格被本站多项研究用过，这里的历史结果只是「样本内加截面留出」，挡不住时间上的运气。")
    a("9. **成本模型偏粗。** 按固定费率与成交额分档滑点计，不考虑整手、冲击成本随资金规模变化、涨跌停日的排队成交；调仓日把停牌或涨跌停的已持仓股票也按当日价调回目标权重（C11），略偏乐观。")
    a("")
    a("## 七、纪律执行情况")
    a("")
    a("- 没有读 2023-10-31 以后的任何 A 股价格、市值、成交数据：价格只经 factorlab 数据层的 explore / validate 模式读取（数据层在锁箱起点 2023-11-01 之前截断）。需要如实说明两点：① 数据层自身的实现是先读整列再截断（这是 factorlab 的既有做法，不是本实现另读）；② 官方指数的本机快照 `asset_H00300.json` / `asset_H00985.json` 是整份 JSON，含 2023-10-31 以后的行，解析时这些行进过内存、随即丢弃，没有参与任何计算、没有打印（CLARIFY C34）。")
    a("- 没有调任何参数、没有改任何规则或门槛；出数后没有改过任何读法；没有发现需要修正的实现错误（`CLARIFY-1.md` 第二节为「无」）。")
    a("- 出数与对账期间主实现没有读 `replication/` 目录（第八节的对账信息取自 `CLARIFY-2.md`）；`run.py`、`results.json` 没有因对账改动。没有改冻结文件。")
    a(f"- 数据快照 `{rep['conventions']['data_snapshot']}`；事件表 SHA-256 与预注册第十四节一致；交易所董监高合并表按 `count2.py` 的逻辑重建后 SHA-256 与预注册一致，重建的 E1 事件与冻结的 `events-e1.csv` 逐行相同。")
    a("")
    a("## 八、独立复核")
    a("")
    a("- **第二实现**：`replication/`（DuckDB + numpy，不引用 factorlab），只凭 `PREREG.md` 与输入文件出数，出数前两路互相看不到对方的代码与结果。")
    a("- **结果**：`results.json` 里除 `report` 以外的全部 95 个字段一致——46 个浮点数最大绝对差 8.5e-15，49 个整数 / 布尔 / 字符串字段全部相同。两路采用的 1,254（E1）+ 606（E2）个事件及其信号日、入场日、退出日逐个相同。")
    a("- **6 处读法分歧**：最初两路的数字没有到预注册要求的 1e-8。逐项排查后没有发现任何一方的实现错误，差异全部来自预注册没写死的 6 处（`CLARIFY-2.md` 的 D1–D6）：① 五分位的切点与并列规则；② 配对股票退市损失记在哪一天；③ 事件股票自己退市时配对组怎么结算；④ 市场组合成分退市损失的入账日；⑤ 组合在窗口首日从哪种持仓状态起算；⑥「去掉 2015 年下半年的事件（其权重给 M）」怎么去。manager 裁定 6 处都取主实现的读法（理由是更贴近字面或沿用 factorlab 既有口径），第二实现按裁定改后两路一致；主实现的代码与数字没有改动。")
    a("- **裁定发生在出数之后**，所以 CLARIFY-2 同时列出了两种读法各自的数字：G1–G6 逐条相同，E1、E2 都是「不通过」，不构成事后挑选。")
    a("- **事件表独立重建**：第二实现只凭预注册第三、四节与原始文件重建事件表。E2 的 1,008 个事件与冻结表完全相同；E1 重建 1,761 个，全部在冻结表里且事件日相同，差的 1 个是 `600141`（事件日 2023-11-06，超出数据截止日 2023-10-31；两路回测都没有用到它）。")
    a("- **对账顺带发现、读本文件时要注意的两点**（都不影响判定，详见 CLARIFY-2 第三节）：冻结事件表的 `n_insiders`、`amount` 两列记的是「刚凑齐 2 人、100 万元」那一刻的数，不是整簇的规模，所以 5.3 里「E1 只留 ≥ 3 人的事件」一行按这一列取，事件数明显偏少，只作参考；「CMP 例行」一句有两种读法（18 次对 114 次），冻结表用的是与预注册「全样本 18 次」对得上的那一种。")
    a("")
    a("## 九、复现")
    a("")
    a("```")
    a("cd research-py && uv sync --frozen")
    a("uv run python ../docs/research/insider-buyback-cn-2026-11-28/run.py            # 约 2 分钟；加 --ledger 才写登记簿")
    a("```")
    a("")
    a("产出：`results.json`（判定数字与报告项）、`ct-monthly.csv`（每月超额序列）、`events-run.csv`（逐事件的信号日、入场、退出、买入持有收益，便于与第二实现逐事件比对）、`RESULTS.md`（本文件）。`sens_events.py` 只为 R7 / R9 等报告项重建事件表变体。")
    a("")
    return "\n".join(L)


if __name__ == "__main__":
    res = json.load(open(HERE / "results.json", encoding="utf-8"))
    (HERE / "RESULTS.md").write_text(render(res), encoding="utf-8")
    print("RESULTS.md 已生成")
