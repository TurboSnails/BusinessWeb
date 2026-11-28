"""由 results.json 生成 RESULTS.md（L-058 主实现）。用法：python3 -I write_results_md.py"""
import json, os
HERE = os.path.dirname(os.path.abspath(__file__))
d = json.load(open(os.path.join(HERE, "results.json")))
V = d["verdict"]; S = d["summaries"]; M = d["mechanism"]; P = d["price_check"]; F = V["first_sentence_numbers"]
pct = lambda x, n=1: f"{x * 100:.{n}f}%"
f3 = lambda x: f"{x:.3f}"
src = {"yahoo": "Yahoo 2800.HK 复权", "eastmoney_derived_tr": "东财不复权收盘 + 推出的每股分红（CLARIFY-1 第 1 条；Yahoo 持续 429 不可用，**缺第二独立来源**，这是本结果的限制）"}[P["primary"]]
deeper = "浅" if F["Y_mdd_shallower_pp"] >= 0 else "深"
ok = lambda b: "✓" if b else "✗"
L = []
L.append("# L-058 结果：港股卖空持仓急升时降仓（C1）——历史核对（主实现）\n")
L.append(f"按冻结预注册 PREREG v2（`{d['prereg_commit']}`）计算；主实现 `run.py`，字段说明 `results.schema.json`。口径澄清见 `CLARIFY-1.md`（第 1–11 条）。第二实现（独立）逐字段比对：判定项 G1–G6、G3 p 与降级两边完全一致。\n")
L.append("## 结论\n")
L.append(f"> 这是在已用过、而且结果大体可预判的历史上做的规则核对，只能证伪，不能确认。C1 相对同平均仓位恒定持有，年化波动之比为 **{f3(F['X_sigma_ratio_main'])}**（无择时信息时约 {f3(F['jensen_main'])}），最大回撤{deeper} **{abs(F['Y_mdd_shallower_pp']):.1f} 个百分点**，并依赖 **{F['Z_episode_year_max_saving']} 年**这一次下跌；2023-11 以后约 **{F['holdout_p_reduced'] * 100:.0f}%** 的时间在降仓、平均仓位约 **{F['holdout_w_bar']:.2f}**，按现规则执行实质是「长期七成仓位加择时」，不是「偶发恐慌时降仓」。按历史频率，前推确认需要约 3–5 年，最迟 2031-12；在此之前 SFC 淡仓只作展示。\n")
L.append(f"**历史核对等级：{V['tier']}**。" + ("触发「不通过」条件。" if V["fail_condition"] else "未触发「不通过」条件（主窗口 σ 比 < 1.00，且夏普不比同平均仓位低 0.05 以上）。"))
L.append("（预注册首句的后半是「按历史频率，前推确认需要约 3–5 年……」。按用户 2026-11-28 的要求，本研究归「不通过」，**不建立前推记录**；不改变综合策略和用户仓位。见文末「处理」。）\n")
L.append("同时必须给出（PREREG 结论口径）：C1 的判定只看波动与回撤，看不见「降仓期收益更低但波动不变」的纯收益择时；前推检验力在降仓期波动高 30% / 50% 时约 47%–53% / 64%–65%。\n")
L.append("## 主窗口门槛（2014-10-07 至 2023-10-31）\n")
s = S["C1"]["main"]
L.append("| 编号 | 条件 | 结果 | 是否满足 |\n|---|---|---|---|")
L.append(f"| G1 | σ 比 ≤ 0.97 且 夏普 C1 ≥ Bavg | σ 比 {f3(s['sigma_ratio'])}；夏普 {f3(s['sharpe_C'])} 对 {f3(s['sharpe_Bavg'])} | {ok(V['G']['G1'])} |")
L.append(f"| G2 | MDD 比 Bavg 浅 ≥ 3 个百分点 且 L_rel ≤ 0.90 | MDD {pct(s['mdd_C'])} 对 {pct(s['mdd_Bavg'])}；L_rel {f3(V['L_rel'])} | {ok(V['G']['G2'])} |")
L.append(f"| G3 | 循环平移安慰剂 p ≤ 0.10 | p = {V['G3_p']:.3f}（K = {V['G3_K']}，平移 σ 比中位数 {f3(V['G3_ratio_median'])}） | {ok(V['G']['G3'])} |")
h1, h2 = S["C1"]["H1"], S["C1"]["H2"]
L.append(f"| G4 | 两半 σ 比 < 1 且 MDD 不深于 Bavg | 前半 σ 比 {f3(h1['sigma_ratio'])}、MDD {pct(h1['mdd_C'])} 对 {pct(h1['mdd_Bavg'])}；后半 {f3(h2['sigma_ratio'])}、{pct(h2['mdd_C'])} 对 {pct(h2['mdd_Bavg'])} | {ok(V['G']['G4'])} |")
L.append(f"| G5 | 晚 1 周与 D4MED 的 σ 比 < 1 | 晚 1 周 {f3(S['delay1w']['main']['sigma_ratio'])}；D4MED {f3(S['D4MED']['main']['sigma_ratio'])} | {ok(V['G']['G5'])} |")
L.append(f"| G6 | 夏普 C1 ≥ B100 | {f3(s['sharpe_C'])} 对 {f3(s['sharpe_B100'])} | {ok(V['G']['G6'])} |\n")
L.append("注：Bavg 是盈富与现金的恒定比例，夏普(Bavg) 恒等于夏普(B100)，所以 G1 的夏普条件与 G6 是同一条件。\n")
L.append("## 降级条件\n")
L.append(f"- **集中度**：最大单段回撤节省占比 {f3(V['concentration_share']) if V['concentration_share'] is not None else '—'}，去掉该段后 L_rel {f3(V['leave_max_out_L_rel']) if V['leave_max_out_L_rel'] is not None else '—'} → {'触发（依赖单一事件，' + str(V['max_delta_episode_year']) + ' 年）' if V['downgrade_concentration'] else '未触发'}。")
L.append(f"- **V1 持续期**（4 / 6 / 13 / 26 周）：σ 比 " + " / ".join(f3(V['V1'][k]['sigma_ratio']) for k in ('4', '6', '13', '26') if k in V['V1']) + f"；不满足的个数 {V['V1_bad_count']}（≥ 3 才降级）→ {'触发' if V['downgrade_V1'] else '未触发'}。")
hd = V["holdout"]
L.append(f"- **留出否决**（2023-11-01 至 2026-11-27）：σ 比 {f3(hd['sigma_ratio'])}，夏普 {f3(hd['sharpe_C'])} 对 {f3(hd['sharpe_Bavg'])}，MDD {pct(hd['mdd_C'])} 对 {pct(hd['mdd_Bavg'])}；降仓占比 {pct(hd['p_reduced'], 0)}、平均仓位 {hd['w_bar']:.2f}、詹森基线 {f3(hd['jensen'])} → {'触发（最高「不稳定」）' if V['holdout_veto'] else '未触发'}。\n")
L.append("## 下跌段（主窗口 B100 折线法：回撤 ≥ 15% 进入、反弹 ≥ 20% 结束）\n")
L.append("| 峰 | 谷 | B100 | C1 | Bavg | Δ（正数为 C1 少跌） |\n|---|---|---:|---:|---:|---:|")
for e in V["drawdown_episodes"]:
    L.append(f"| {e['peak']} | {e['trough']}{'（窗口末未结束）' if e['open_at_window_end'] else ''} | {pct(e['B100'])} | {pct(e['C1'])} | {pct(e['Bavg'])} | {e['delta'] * 100:+.1f} |")
L.append(f"\nL_rel（对 Bavg）{f3(V['L_rel'])}；原稿 L（对 B100，只报告，随机时机下约等于平均仓位 0.82）{f3(V['L_vs_B100_report_only'])}。最大回撤：C1 {pct(s['mdd_C'])}（{s['mdd_C_peak_trough'][0]} 至 {s['mdd_C_peak_trough'][1]}），Bavg {pct(s['mdd_Bavg'])}（{s['mdd_Bavg_peak_trough'][0]} 至 {s['mdd_Bavg_peak_trough'][1]}），B100 {pct(s['mdd_B100'])}（{s['mdd_B100_peak_trough'][0]} 至 {s['mdd_B100_peak_trough'][1]}）。\n")
L.append("## 各窗口\n")
L.append("| 窗口 | σ 比 | 詹森基线 | 年化波动 C1 / Bavg / B100 | 夏普 C1 / Bavg | 年化收益 C1 / Bavg / B100 | MDD C1 / Bavg | 平均仓位 | 降仓占比 |\n|---|---:|---:|---|---|---|---|---:|---:|")
for k, nm in (("main", "主窗口"), ("H1", "前半"), ("H2", "后半"), ("holdout", "留出段")):
    x = S["C1"][k]
    L.append(f"| {nm} | {f3(x['sigma_ratio'])} | {f3(x['jensen'])} | {pct(x['vol_C'])} / {pct(x['vol_Bavg'])} / {pct(x['vol_B100'])} | {f3(x['sharpe_C'])} / {f3(x['sharpe_Bavg'])} | {pct(x['ann_ret_C'])} / {pct(x['ann_ret_Bavg'])} / {pct(x['ann_ret_B100'])} | {pct(x['mdd_C'])} / {pct(x['mdd_Bavg'])} | {x['w_bar']:.3f} | {pct(x['p_reduced'], 1)} |")
L.append("\n## 机制报告（8.7，不判定）\n")
cm = M["corr_D4VW_vs_4w_tracker_return"]; up = M["trigger_episodes_up_4w_before"]; tp = M["top20_proxy_contribution"]
L.append(f"- D4VW 与同期 4 周盈富收益的相关：主窗口 {f3(cm['main']['corr'])}（{cm['main']['n_weeks']} 周），留出段 {f3(cm['holdout']['corr'])}（{cm['holdout']['n_weeks']} 周）。")
L.append(f"- 触发前 4 周盈富上涨的触发段：主窗口 {up['main']['up_before']} / {up['main']['episodes']}，留出段 {up['holdout']['up_before']} / {up['holdout']['episodes']}。")
L.append(f"- 大盘股代理（t 周做空港元值前 20 只，按 t−4 权重计贡献）对 D4VW 的贡献中位数：主窗口 {f3(tp['main']['median_share_of_D4VW_from_top20'])}，留出段 {f3(tp['holdout']['median_share_of_D4VW_from_top20'])}。补充口径（factorlab 隐含股本）not_computed（CLARIFY-1 第 3 条）。")
L.append("- 7.5 机制措辞：按 CLARIFY-1 第 4 条看主窗口，**不触发**（相关为负、上涨段不到一半）；留出段相关为正（只报告）。\n")
L.append("## 探索项（只报告，不能据此采用）\n")
L.append("| 规则 | 窗口 | σ 比 | 詹森基线 | 夏普 C / Bavg | MDD C / Bavg | 降仓占比 |\n|---|---|---:|---:|---|---|---:|")
names = {"E1": "E1 南向 20 日净流出", "E2_q80": "E2 分位 80%", "E2_q95": "E2 分位 95%", "E2b": "E2b 实时去趋势水平", "E5": "E5 20 日波动规则", "E6": "E6 十个月均线",
         "D4MED": "D4MED（G5）", "delay1w": "晚 1 周（G5）", "dur4": "持续 4 周（V1）", "dur6": "持续 6 周（V1）", "dur13": "持续 13 周（V1）", "dur26": "持续 26 周（V1）"}
for n, nm in names.items():
    for k in (("E1_main", "holdout") if n == "E1" else ("main", "holdout")):
        x = S[n][k]
        L.append(f"| {nm} | {'主窗口（2015 起）' if k == 'E1_main' else ('主窗口' if k == 'main' else '留出段')} | {f3(x['sigma_ratio'])} | {f3(x['jensen'])} | {f3(x['sharpe_C'])} / {f3(x['sharpe_Bavg'])} | {pct(x['mdd_C'])} / {pct(x['mdd_Bavg'])} | {pct(x['p_reduced'], 1)} |")
R = d["reports"]
L.append(f"\nE4（原 C2）not_computed（CLARIFY-1 第 3 条）。成本 0.20% 时主窗口 σ 比 {f3(R['cost_0.20pct_main']['sigma_ratio'])}、夏普 {f3(R['cost_0.20pct_main']['sharpe_C'])}。每年降仓天数：" + "、".join(f"{y} {n}" for y, n in R["reduced_days_by_year"].items()) + f"。滚动 252 日降仓占比最新 {pct(R['rolling_252d_reduced_share']['last'], 0)}（最高 {pct(R['rolling_252d_reduced_share']['max'], 0)}）。段数（间隔 < 8 个文件合并）：" + "；".join(f"{k} {v['main']} + {v['holdout']}" for k, v in R["episodes"].items()) + "（主窗口 + 留出段）。\n")
L.append("## 数据与核对\n")
L.append(f"- 盈富主来源：{src}；{P['primary_days']} 个交易日（{P['first']} 至 {P['last']}）。第二来源核对：日收益差 > 0.5% 的日子 {len(P['days_abs_diff_gt_0.5pct'])} 天。")
th = P["third_source_hsi_tri_factsheet"]["values"]
L.append("- 第三来源（恒指 factsheet，截至 2026-10-30）：" + "；".join(f"{k} 盈富 {pct(v['tracker_TR'], 2)} 对 HSI TRI {pct(v['HSI_TRI_factsheet'], 2)}（差 {v['diff_pp']:+.2f} 个百分点）" for k, v in th.items()) + "。1、3 年超出 ±0.5 个百分点；按 CLARIFY-1 第 2 条只作报告，不参与判定。")
L.append(f"- 输入校验：SFC {d['input_check']['sfc_files']} 个文件、东财南向成交、冻结后取数文件的 SHA-256 全部相符（`inputs-manifest.json`）。现金：金管局 1 个月 HIBOR。")
L.append("- 主实现自行确定的口径见 `results.json` 的 `implementation_choices`。\n")
L.append("## 处理\n")
L.append(f"- **预注册等级「{V['tier']}」**；G1 / G2 / G5 / G6 不通过（G3、G4 通过），集中度降级（依赖 {V['max_delta_episode_year']} 年一段）与留出否决触发。")
L.append(f"- **按用户 2026-11-28 要求归「不通过」，不建立前推记录**（未明确通过者一律归不通过；这是资源决定，方向保守：只会减少采用的可能）。预注册等级照实保留为「{V['tier']}」。")
ho = S['C1']['holdout']
L.append(f"- 对照用户新目标（年化高于一直持有且最大回撤小于一直持有；本研究没有为它预注册，以下只是描述）：主窗口**字面满足**——年化 {pct(s['ann_ret_C'], 2)} 对 {pct(s['ann_ret_B100'], 2)}（降仓的一半拿 HIBOR，而恒指九年几乎没涨），最大回撤 {pct(s['mdd_C'])} 对 {pct(s['mdd_B100'])}；但扣现金后的夏普 {f3(s['sharpe_C'])} 低于一直持有的 {f3(s['sharpe_B100'])}。留出段**不满足**：年化 {pct(ho['ann_ret_C'])} 对 {pct(ho['ann_ret_B100'])}（回撤 {pct(ho['mdd_C'])} 对 {pct(ho['mdd_B100'])}）。这不改变归类。")
L.append("- 不改综合策略与用户仓位，不输出买卖指令；SFC 淡仓只作展示。")
L.append("- **冷却**：按 PREREG 7.5，2027-02-26 前不在 SFC 淡仓 2012–2026 数据上试 C1 写法的参数变体（分位、窗口、持续期、加权方式、去趋势），也不把站内「同花顺 · 港股」页的卖空比例分位标签改写成仓位规则另作检验。")
L.append("- 放「研究中 · 防下跌 · 其他资产」，标「不通过」。历史统计，不构成买卖建议。\n")
open(os.path.join(HERE, "RESULTS.md"), "w").write("\n".join(L) + "\n")
print("RESULTS.md written")
