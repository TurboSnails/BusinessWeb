#!/usr/bin/env python3
"""L-084 攻守二选一口径下重排已算过的策略（描述性，不判定，0 次新试验）。

只读各研究目录里已有的 results.json（少数只在 RESULTS.md 表格里的数字照抄并注明来源），
不重算任何收益；唯一的「计算」是：两个已有数字相减、在已有的逐指数数字上取中位数、按
docs/research/OFFENSE-OR-DEFENSE-2026-11-30.md 的门槛做比较。

用法：python3 -I docs/research/offense-defense-rerank-2026-11-30/build.py
输出：同目录 results.json
"""
import json
import statistics as st
from pathlib import Path

HERE = Path(__file__).resolve().parent
RES = HERE.parent
_cache = {}


def J(study_dir, *keys):
    """读 docs/research/<study_dir>/results.json 里的一个值。"""
    if study_dir not in _cache:
        _cache[study_dir] = json.loads((RES / study_dir / "results.json").read_text())
    o = _cache[study_dir]
    for k in keys:
        o = o[k]
    return o


def m(ann=None, mdd=None, sharpe=None, frac=True):
    """统一成百分数（年化、最大回撤）与夏普。frac=True 表示原值是小数。"""
    f = 100.0 if frac else 1.0
    return {
        "ann": None if ann is None else ann * f,
        "mdd": None if mdd is None else -abs(mdd) * f,  # L-039 的回撤记为正数，统一成负数
        "sharpe": sharpe,
    }


def sg(x):
    """小数 → 带正负号的百分点字符串（U+2212 负号）。"""
    v = x * 100
    return f"{'+' if v > 0 else '−' if v < 0 else ''}{abs(v):.2f}"


def S(study_dir, *keys, a="cagr", d="mdd", s="sharpe"):
    o = J(study_dir, *keys)
    return m(o.get(a), o.get(d), o.get(s))


# ---------------------------------------------------------------- 门槛（OFFENSE-OR-DEFENSE 第 2 节）
TH = {
    "us": {"O1": 1.0, "D1": 3.0, "D2": -0.5, "label": "美股综合策略：对照现行 v2.2（不借钱）"},
    "single": {"O1": 2.0, "D1": 10.0, "D2": -1.0, "label": "单一市场 / 单一组合：对照持有该市场（或该研究的持有基准）"},
}
O2 = -3.0  # 两类都是：最大回撤不比对照深超过 3 个百分点


def classify(row):
    t = TH[row["scope"]]
    c, b = row["cand"], row["ctrl"]
    dA = None if c["ann"] is None or b["ann"] is None else c["ann"] - b["ann"]
    dD = None if c["mdd"] is None or b["mdd"] is None else c["mdd"] - b["mdd"]  # 正数 = 更浅
    dS = None if c["sharpe"] is None or b["sharpe"] is None else c["sharpe"] - b["sharpe"]
    if row.get("medDiff"):  # 多指数：用逐指数差的中位数，不用「中位数之差」
        dA, dD = row["medDiff"]["ann"], row["medDiff"]["mdd"]
    row["dAnn"], row["dMdd"], row["dSharpe"] = dA, dD, dS
    if dA is None or dD is None:
        row["O"] = row["D"] = None
        row["cls"] = "无法判断"
        row["clsNote"] = "缺年化或最大回撤"
        return row
    O = {"O1": dA >= t["O1"], "O2": dD >= O2, "O3": None if dS is None else dS >= 0}
    avg = row.get("avg")
    if avg is None or avg.get("ann") is None:
        d3 = None
    elif c["ann"] >= avg["ann"]:
        d3 = True
    elif avg.get("mdd") is not None and c["mdd"] > avg["mdd"]:
        d3 = "待定"  # 年化更低但回撤更浅：要按同年化比较，本文不重算
    else:
        d3 = False
    D = {"D1": dD >= t["D1"], "D2": dA >= t["D2"], "D3": d3}
    off = O["O1"] and O["O2"] and O["O3"] is not False
    dfn = D["D1"] and D["D2"] and D["D3"] is not False
    notes = []
    if off and O["O3"] is None:
        notes.append("缺夏普，O3 无法核对")
    if dfn and D["D3"] is None:
        notes.append("D3 无数据")
    if dfn and D["D3"] == "待定":
        notes.append("D3 待定（年化低于同平均仓位、回撤更浅）")
    if D["D1"] and D["D2"] and D["D3"] is False:
        notes.append("D1、D2 过，D3 不过")
    if off and dfn:
        cls = "攻守都够格"
    elif off:
        cls = "进攻型够格"
    elif dfn:
        cls = "防守型够格"
    else:
        cls = "都不够"
        miss = []
        if O["O1"] and not O["O2"]:
            miss.append(f"年化够进攻但回撤深 {abs(dD):.2f}（容差 3）")
        if O["O1"] and O["O2"] and O["O3"] is False:
            miss.append("O3 夏普低于对照")
        if D["D1"] and not D["D2"]:
            miss.append(f"回撤够防守但年化少 {abs(dA):.2f}（容差 {abs(t['D2']):.1f}）")
        notes.extend(miss)
    if row.get("lev"):
        notes.insert(0, "借钱（超过 1 倍），按本口径默认不适用")
    row["O"], row["D"], row["cls"], row["clsNote"] = O, D, cls, "；".join(notes)
    return row


ROWS = []


def add(**kw):
    kw.setdefault("lev", False)
    kw.setdefault("avg", None)
    kw.setdefault("kind", "确认候选")
    ROWS.append(kw)


# ================================================================ 美股综合策略（对照现行 v2.2，不借钱）
# ---- L-077 / L-078：统一月末口径，1987-01 至 2026-05（473 个月）
SO = "strategy-optimize-2026-11-30"
B77 = S(SO, "main", "B")
G77 = "年化 > 现行且 > 持有、回撤不比现行深超过 1 个百分点、两半、晚一个月、安慰剂（Holm）、去掉最好一年、成本翻倍、1973–2026 长窗口"
for k, name in [("K1", "股票部分换成板块轮动 S1"), ("K2", "K1 + 现金部分放 ≤15% 管理期货")]:
    add(id=f"L-077-{k}", study="L-077", market="美股", scope="us", name=f"{k} {name}", window="1987-01～2026-05",
        ctrlName="现行 v2.2", cand=S(SO, "main", k), ctrl=B77, orig="不通过", origGate=G77,
        caveat="回撤比现行深 1.7–2.2 个百分点（1987、2020 急跌）；2010 年后跑输持有标普；板块 ETF 版 2000 年后只多 0.03 个百分点" if k == "K1"
        else "同 K1；管理期货部分时点平移 p 0.26；2010 年后 12.44% 对持有 14.39%",
        source=f"{SO}/results.json main.{k}")
for k, v in J(SO, "explore").items():
    add(id=f"L-077-{k}", study="L-077", market="美股", scope="us", kind="探索", name=f"{k} {v['label']}",
        window="1990-01～2026-05" if v["cand"]["n"] == 437 else ("1991-11～2026-05" if v["cand"]["n"] == 415 else "1987-01～2026-05"),
        ctrlName="现行 v2.2（同窗口）", cand=m(v["cand"]["cagr"], v["cand"]["mdd"], v["cand"]["sharpe"]),
        ctrl=m(v["B"]["cagr"], v["B"]["mdd"], v["B"]["sharpe"]), orig="探索，不能采用", origGate="探索（无门槛）",
        caveat=f"两半对现行 {sg(v['dCagrB_h1'])} / {sg(v['dCagrB_h2'])}，2011 年后 {sg(v['dCagrB_post2011'])} 个百分点；看过探索网格后才挑出",
        source=f"{SO}/results.json explore.{k}")

R2D = "strategy-optimize-r2-2026-11-30"
B78 = S(R2D, "main", "B")
G78 = G77 + "；R2 另要求对「现行 + 管理期货」有增量"
add(id="L-078-R2", study="L-078", market="美股", scope="us", name="R2 谷底回补 + 现金部分放 ≤15% 管理期货",
    window="1987-01～2026-05", ctrlName="现行 v2.2", cand=S(R2D, "main", "R2"), ctrl=B78, orig="历史未证伪", origGate=G78,
    caveat="「跌回均线就停」是知道 2002 年假底后加的（去掉后回撤 −33.07%）；2010 年后 12.80% 仍低于持有 14.39%",
    source=f"{R2D}/results.json main.R2")
add(id="L-078-R1", study="L-078", market="美股", scope="us", name="R1 谷底回补（带续持）",
    window="1987-01～2026-05", ctrlName="现行 v2.2", cand=S(R2D, "main", "R1"), ctrl=B78, orig="不通过", origGate=G78,
    caveat="年化没跑赢持有标普；回撤余量 0.07", source=f"{R2D}/results.json main.R1")
add(id="L-078-E1", study="L-078", market="美股", scope="us", kind="参照", name="E1 现行 + 现金部分放 ≤15% 管理期货（L-055 E1 写法，不回补）",
    window="1987-01～2026-05", ctrlName="现行 v2.2", cand=S(R2D, "main", "E1"), ctrl=B78, orig="参照（L-055 报告项）", origGate="无（对照组）",
    caveat="两半对现行 +1.87 / +0.56 个百分点（L-078 两半口径）；管理期货为 AQR 因子模拟收益、扣 1.5%/年；2010 年后增量约 +0.34（L-055）",
    source=f"{R2D}/results.json main.E1")
for k, v in J(R2D, "explore").items():
    if k == "E3":
        continue  # 与 L-077 E3 相同
    add(id=f"L-078-{k}", study="L-078", market="美股", scope="us", kind="探索", name=f"{k} {v['label']}",
        window="1987-01～2026-05", ctrlName="现行 v2.2", cand=m(v["cagr"], v["mdd"], v["sharpe"]), ctrl=B78,
        orig="探索，不能采用", origGate="探索（无门槛）",
        caveat="看过 R1 / R2 结果后的变体，共用回补信号" + ("与管理期货模块" if k in ("X5a", "X5b", "X9") else ""),
        source=f"{R2D}/results.json explore.{k}")

# ---- L-055 管理期货（同一窗口，v2.2 不计成本）
MF = "managed-futures-2026-11-28"
add(id="L-055-E1", study="L-055", market="美股", scope="us", kind="参照", name="E1 v2.2 不借钱 + 管理期货卫星（报告项）",
    window="1987-01～2026-05", ctrlName="现行 v2.2（不计成本）", cand=S(MF, "E1_report", "cand"), ctrl=S(MF, "E1_report", "base"),
    orig="报告项（C1 通过（历史））", origGate="C1：对 M13 年化增量 > 0（NW t）、回撤不比 M13 深超过 1 个百分点、两半、费率 3%、晚一个月、1929–1972 代理",
    caveat="前半 +1.77、后半 +0.43 个百分点；与 L-078 E1 是同一写法的两次计算", source=f"{MF}/results.json E1_report")
add(id="L-055-C1", study="L-055", market="美股", scope="us", lev=True, name="C1 M13（v2.2 × 1.3）+ 管理期货卫星",
    window="1987-01～2026-05", ctrlName="现行 v2.2（不计成本）", cand=S(MF, "C1", "cand"), ctrl=S(MF, "E1_report", "base"),
    orig="通过（历史）", origGate="对 M13 年化增量 > 0、回撤不比 M13 深超过 1 个百分点等",
    caveat="底座是 1.3 倍杠杆；2010–2026 仍低于持有标普", source=f"{MF}/results.json C1.cand；对照取 E1_report.base")

# ---- RETURN-OBJECTIVE（1973-03 至 2026-10，月度，不计成本）
RO = "return-objective-2026-11-28"
V22g = S(RO, "us", "monthly", "gross", "v22", "periods", "full", d="maxDd")
for k, nm in [("M13", "M13：v2.2 仓位 × 1.3（上限 1.3）"), ("M13o", "M13o：只有进攻档 1.3 倍")]:
    add(id=f"RO-{k}", study="RETURN-OBJECTIVE", market="美股", scope="us", lev=True, kind="描述", name=nm, window="1973-03～2026-10",
        ctrlName="现行 v2.2", cand=S(RO, "us", "monthly", "gross", k, "periods", "full", d="maxDd"), ctrl=V22g,
        orig="描述，不判定", origGate="新目标「年化 > 大盘且回撤更浅」（只描述）",
        caveat="全期优势全部来自 2000 年以后；L-028 审计认为 v2.2 优势可能部分来自挑选；日收盘回撤 −32.6%", source=f"{RO}/results.json us.monthly.gross.{k}")

# ---- L-071 趋势族（1973-03 至 2026-10，含 0.1% 成本）
DT = "divergent-trend-2026-11-30"
V71 = S(DT, "rules", "v22", "full", d="maxDd")
G71 = "年化 > 持有且回撤浅于持有、晚一个月、时点安慰剂（Holm）、去掉最好一年、两半、RF + 3%"
add(id="L-071-C1", study="L-071", market="美股", scope="us", lev=True, name="C1 趋势管杠杆（站上均线 1.3 倍、跌破 0.5 倍）", window="1973-03～2026-10",
    ctrlName="现行 v2.2", cand=S(DT, "rules", "C1", "full", d="maxDd"), ctrl=V71, orig="不稳定", origGate=G71,
    caveat="时点安慰剂 Holm p 0.119；1935–1972 晚一个月不行", source=f"{DT}/results.json rules.C1.full")
add(id="L-071-C2", study="L-071", market="美股", scope="us", lev=True, name="C2 M13 + 快速回场", window="1973-03～2026-10",
    ctrlName="现行 v2.2", cand=S(DT, "rules", "C2", "full", d="maxDd"), ctrl=V71, orig="不稳定", origGate=G71,
    caveat="随机解除破位安慰剂 p 0.994", source=f"{DT}/results.json rules.C2.full")
for k, nm in [("E1_1.0_0.0", "趋势不加杠杆：站上满仓、跌破清仓"), ("E1_1.0_0.3", "趋势不加杠杆：跌破 30%"),
              ("E1_1.0_0.5", "趋势不加杠杆：跌破 50%"), ("E1_1.0_0.7", "趋势不加杠杆：跌破 70%")]:
    add(id=f"L-071-{k}", study="L-071", market="美股", scope="us", kind="探索", name=nm, window="1973-03～2026-10",
        ctrlName="现行 v2.2", cand=S(DT, "explore", k, "full", d="maxDd"), ctrl=V71, orig="探索，不能采用", origGate="探索（无门槛）",
        caveat="纯价格趋势，与 L-027 / L-031 同一信号", source=f"{DT}/results.json explore.{k}.full")
add(id="L-071-E5c", study="L-071", market="美股", scope="us", lev=True, kind="探索", name="E5c 只在宏观中性或更防守时听均线（1.3 倍底座）", window="1973-03～2026-10",
    ctrlName="现行 v2.2", cand=S(DT, "explore", "E5c", "full", d="maxDd"), ctrl=V71, orig="探索，不能采用", origGate="探索（无门槛）",
    caveat="32 个探索里最好看的一格，事后挑选", source=f"{DT}/results.json explore.E5c.full")

# ---- L-072 牛市后期族（同窗口）
DL = "divergent-late-cycle-2026-11-30"
V72 = S(DL, "perf", "v22", "full", d="maxDd")
G72 = "G1 年化 > 持有且回撤更浅（月度与日收盘）、两半、对 v2.2 增量且不被 M13 支配、同平均仓位、晚一个月、时点安慰剂、去掉最好一段、对只看趋势有增量"
for k, nm, kind, cav in [
    ("C1", "C1 全清满仓（趋势向上且裂缝 ≤ 1 → 100%）", "确认候选", "前段对 v2.2 −0.10；安慰剂 p 0.449"),
    ("C2", "C2 = C1 + 双确认减仓", "确认候选", "减仓没有增量（比 C1 低 0.30）"),
    ("T", "T 只看趋势的地板（对照）", "参照", "前段低于持有、晚一个月不如持有、安慰剂 p 0.138；作用来自更高平均仓位"),
    ("E1b", "E1b 全清允许 2 道裂缝", "探索", "22 格中挑出（p 0.093）"),
]:
    add(id=f"L-072-{k}", study="L-072", market="美股", scope="us", kind=kind, name=nm, window="1973-03～2026-10",
        ctrlName="现行 v2.2", cand=S(DL, "perf", k, "full", d="maxDd"), ctrl=V72,
        orig="不通过" if kind == "确认候选" else ("对照，未判定" if kind == "参照" else "探索，不能采用"),
        origGate=G72 if kind == "确认候选" else "—", caveat=cav, source=f"{DL}/results.json perf.{k}.full")

# ---- L-074 波动族（同窗口）
DV = "divergent-vol-2026-11-30"
V74 = S(DV, "strategies", "V22", "full")
G74 = "年化 > 持有且回撤更浅、对 v2.2 增量、回撤不比 v2.2 深超过 2 个百分点、两段、晚一个月 / 5 日、循环平移安慰剂、去掉最好一段、≥ 8 窗口、胜过同暴露恒定"
add(id="L-074-C1", study="L-074", market="美股", scope="us", lev=True, name="C1 恐慌消退后 1.3 倍标普", window="1973-03～2026-10",
    ctrlName="现行 v2.2", cand=S(DV, "strategies", "C1", "full"), ctrl=V74, orig="不通过（G3）", origGate=G74,
    caveat="2002 年假底窗口回撤比 v2.2 深 15.9 个百分点", source=f"{DV}/results.json strategies.C1.full")
add(id="L-074-C2", study="L-074", market="美股", scope="us", name="C2 恐慌消退后满仓纳指（不借钱）", window="1973-03～2026-10",
    ctrlName="现行 v2.2", cand=S(DV, "strategies", "C2", "full"), ctrl=V74, orig="不通过（G3）", origGate=G74,
    caveat="2002 年假底窗口回撤比 v2.2 深 16.5 个百分点", source=f"{DV}/results.json strategies.C2.full")
for k, nm, lev in [("X2_S100", "同窗口满仓标普（不借钱）", False), ("X2_S70X30", "同窗口 0.7 标普 + 0.3 白银（不借钱）", False),
                   ("X2_S50N50", "同窗口 0.5 标普 + 0.5 纳指（不借钱）", False),
                   ("X5", "金银比双高 + 消退 + 站回均线 · 1.3 倍", True), ("X5_silver", "同上 · 1.0 标普 + 0.3 白银", True)]:
    add(id=f"L-074-{k}", study="L-074", market="美股", scope="us", lev=lev, kind="探索", name=f"{k} {nm}", window="1973-03～2026-10",
        ctrlName="现行 v2.2", cand=S(DV, "explore", k), ctrl=V74, orig="探索，不能采用", origGate="探索（无门槛）",
        caveat="与 L-060 同一批金银比窗口，只作线索" if k.startswith("X5") else "与 C1 同一组窗口",
        source=f"{DV}/results.json explore.{k}")
ED = J(DV, "exploreDaily")
add(id="L-074-Db", study="L-074", market="美股", scope="us", kind="探索", name="(b) v2.2 × 只在波动上升时降仓（日度口径）", window="1973-02～2026-10（日度）",
    ctrlName="现行 v2.2（日度执行口径）", cand=m(ED["b_asym"]["cagr"], ED["b_asym"]["mdd"]), ctrl=m(ED["base_v22"]["cagr"], ED["base_v22"]["mdd"]),
    orig="探索，不能采用", origGate="探索（无门槛）",
    caveat="日度执行属 L-017 / L-019 同类（冷却期内），没有夏普；v2.2 日度最大回撤在 2020-03（−28.92%），(b) 的最大回撤在 2003-03（−20.38%），回撤差主要来自 2020 年这一次急跌", source=f"{DV}/results.json exploreDaily.b_asym")

# ---- L-060 金银比 + 波动双高（同窗口）
GV = "gsr-vix-bottom-2026-11-29"
V60 = S(GV, "strategies", "V22", "full")
G60 = "对 M13：年化增量、回撤不比 M13 深、安慰剂（Holm）、胜过只看波动等"
add(id="L-060-C1", study="L-060", market="美股", scope="us", lev=True, name="C1 双高后 t+2～t+7 月美股 1.3 倍", window="1973-03～2026-10",
    ctrlName="现行 v2.2", cand=S(GV, "strategies", "C1", "full"), ctrl=V60, orig="证伪：不通过", origGate=G60,
    caveat="2008-10 信号后又跌约 30%", source=f"{GV}/results.json strategies.C1.full")
add(id="L-060-C2", study="L-060", market="美股", scope="us", lev=True, name="C2 双高后 1.0 标普 + 0.3 白银", window="1973-03～2026-10",
    ctrlName="现行 v2.2", cand=S(GV, "strategies", "C2", "full"), ctrl=V60, orig="历史未证伪（强），页面归不通过", origGate=G60,
    caveat="看过站内图形后提出；好处集中在几次知名白银大涨", source=f"{GV}/results.json strategies.C2.full")
add(id="L-060-E10", study="L-060", market="美股", scope="us", kind="探索", name="E10 v2.2 底座 + 双高窗口 1.0 倍（不借钱）", window="1973-03～2026-10",
    ctrlName="现行 v2.2", cand=S(GV, "reports", "E10", "full"), ctrl=V60, orig="报告项，不能采用", origGate="—",
    caveat="看过数据后的报告项", source=f"{GV}/results.json reports.E10.full")

# ---- 2026-11-25～26 早期 v2.2 改法（按日净值的月度口径，1973-02～2026-10）
LC = "late-cycle-2026-11-25"
base16 = J(LC, "B", "full", "base")
for k, nm in [("K1", "K1 跌破 200 日线降一档"), ("K2", "K2 K1 且离一年高点 ≥ 5%"), ("K3", "K3 偏热 + 进攻侧 + 跌破 200 日线 → 中性"), ("K4", "K4 偏热版 K2")]:
    c = J(LC, "B", "full", k)
    add(id=f"L-016-{k}", study="L-016", market="美股", scope="us", name=nm, window="1973-02～2026-10（日度执行）",
        ctrlName="现行 v2.2（同口径）", cand=m(c["cagr"], c["dailyMaxDd"], c["sharpe"]), ctrl=m(base16["cagr"], base16["dailyMaxDd"], base16["sharpe"]),
        orig="不通过", origGate="训练期夏普比基线高 ≥ 0.02 且回撤不深，再看验证期",
        caveat="K3 的验证期优势几乎全部来自 2020-02 一期（去掉后验证期落后）；按日执行，L-016 / L-017 冷却至 2027-02-23" if k == "K3" else "急跌少亏、反弹少赚回",
        source=f"{LC}/results.json B.full.{k}（回撤取按日最大回撤）")
VT = "vol-target-2026-11-25"
bvt = J(VT, "full", "base")
for k in ["VT1", "VT2", "VT3"]:
    c = J(VT, "full", k)
    add(id=f"L-019-{k}", study="L-019", market="美股", scope="us", name=f"{k} 波动率目标叠加 v2.2", window="1973-02～2026-10（日度）",
        ctrlName="现行 v2.2（同口径）", cand=m(c["cagr"], c["dailyMaxDd"], c["sharpe"]), ctrl=m(bvt["cagr"], bvt["dailyMaxDd"], bvt["sharpe"]),
        orig="不通过（VT3 差 0.002）", origGate="训练期 / 验证期夏普提高且回撤更浅",
        caveat="L-020 在 1959–1972 与 9 个海外指数上确认为「部分成立」，未纳入", source=f"{VT}/results.json full.{k}（回撤取按日）")
LW = "late-cycle-warning-2026-11-26"
for k in ["W1", "W2"]:
    add(id=f"L-023-{k}", study="L-023", market="美股", scope="us", name=f"{k} 牛市后期多维预警降一档", window="1973-02～2026-10（日度执行）",
        ctrlName="现行 v2.2（同口径）", cand=S(LW, "full", k, d="maxDd"), ctrl=S(LW, "full", "base", d="maxDd"),
        orig="不通过", origGate="训练期 / 验证期夏普不低于基线", caveat="裂缝同步或滞后，做不成预警", source=f"{LW}/results.json full.{k}")
PD = "post-defense-2026-11-25"
for k in ["R1", "R2"]:
    add(id=f"L-013-{k}", study="L-013", market="美股", scope="us", name=f"{k} 防守结束后加码", window="1973-03～2026-10",
        ctrlName="现行 v2.2", cand=S(PD, "candidates", k, "full", d="maxDd"), ctrl=S(PD, "base", "full", d="maxDd"),
        orig="不采用", origGate="训练期 / 测试期夏普", caveat="—", source=f"{PD}/results.json candidates.{k}.full")
LQ = "liquidity-2026-11-26"
add(id="L-033-Q1", study="L-033", market="美股", scope="us", name="Q1 实际 M2 增速并入宏观攻守", window="1973-03～2026-10",
    ctrlName="现行 v2.2", cand=S(LQ, "Q1", "full", "cand", d="maxDd"), ctrl=S(LQ, "Q1", "full", "base", d="maxDd"),
    orig="不采用", origGate="两段夏普提高、回撤不深", caveat="—", source=f"{LQ}/results.json Q1.full")
add(id="L-033-Q2", study="L-033", market="美股", scope="us", name="Q2 美联储净流动性 13 周变化并入", window="2003～2026-10",
    ctrlName="现行 v2.2（同窗口）", cand=S(LQ, "Q2", "full", "cand", d="maxDd"), ctrl=S(LQ, "Q2", "full", "base", d="maxDd"),
    orig="不采用", origGate="两段夏普提高、回撤不深", caveat="只有 2003 年以后", source=f"{LQ}/results.json Q2.full")
DTL = "defensive-tilt-2026-11-26"
for k in ["P1", "P2"]:
    add(id=f"L-026-{k}-veto", study="L-026", market="美股", scope="us", name=f"{k} 股票部分 30% 防守倾斜，叠加在 v2.2 上（否决窗口）", window="1973～2026",
        ctrlName="现行 v2.2（同口径）", cand=S(DTL, "results", k, "veto", "tilt", d="maxDd"), ctrl=S(DTL, "results", k, "veto", "base", d="maxDd"),
        orig="通过（主判定 1934–1972，取 P2）", origGate="1934–1972 夏普提高（Holm）且同波动不更差；1973–2026 只作否决",
        caveat="好处是效率不是少跌；2012 年后 P1 持平、P2 更差", source=f"{DTL}/results.json results.{k}.veto")
TS = "tier-switch-tilt-2026-11-28"
for k in ["C1", "C2"]:
    add(id=f"L-041-{k}", study="L-041", market="美股", scope="us", name=f"{k} 按宏观档位切换行业模块", window="1959～1972（留出档位）",
        ctrlName="v2.2 档位 + 全买宽基", cand=S(TS, k, "main", "stats", "switch", d="maxDd"), ctrl=S(TS, k, "main", "stats", "B0", d="maxDd"),
        orig="不稳定" if k == "C1" else "不通过", origGate="主窗口夏普差 ≥ +0.03、时机检验、1950–1972 与 1973–2026 否决",
        caveat="进攻行业在进攻侧不跑赢宽基", source=f"{TS}/results.json {k}.main.stats")

# ================================================================ 单一市场 / 单一组合（对照持有）
SR = "sector-rotation-2026-11-26"
for k in ["S1", "S2"]:
    add(id=f"L-037-{k}", study="L-037", market="美股", scope="single", name=f"{k} 板块轮动（KF 11 个板块，{'12−1 月动量' if k == 'S1' else '3/6/12 月平均动量'}前 3）",
        window="1927-07～2026", ctrlName="持有大盘（KF）", cand=S(SR, "main", k, "vsMKT", "full", "cand", d="maxDd"),
        ctrl=S(SR, "main", k, "vsMKT", "full", "bench", d="maxDd"), orig="通过", origGate="对等权夏普差 > 0（平移 Holm）、两半、2000 年后、对大盘、晚一个月、ETF 确认",
        caveat="2011 年后对大盘夏普差为负；回撤 −76% 级别（1929–32）；已在影子记录（2026-12 至 2027-11）", source=f"{SR}/results.json main.{k}.vsMKT.full")
    add(id=f"L-037-{k}-ETF", study="L-037", market="美股", scope="single", kind="确认（ETF）", name=f"{k} 板块轮动（9 只板块 SPDR）",
        window="2000～2026", ctrlName="持有 SPY", cand=S(SR, "main", k, "etf", "vsSPY", "full", "cand", d="maxDd"),
        ctrl=S(SR, "main", k, "etf", "vsSPY", "full", "bench", d="maxDd"), orig="通过（ETF 确认为正）", origGate="同上",
        caveat="0.3% 成本下 2000 年后超额归零；2011 年后跑输 SPY", source=f"{SR}/results.json main.{k}.etf.vsSPY.full")
ROT = "divergent-rotation-2026-11-30"
MKT73 = S(ROT, "main", "table", "MKT", "full", d="maxDd")
for k, nm, kind in [("C1", "C1 动量崩溃开关", "确认候选"), ("C2", "C2 弱势才轮动", "确认候选")]:
    add(id=f"L-073-{k}", study="L-073", market="美股", scope="single", kind=kind, name=nm, window="1927-07～2023-10",
        ctrlName="持有大盘（KF）", cand=S(ROT, "main", "table", k, "full", d="maxDd"), ctrl=MKT73, orig="证伪：不通过",
        origGate="年化 > 大盘且回撤更浅、夏普胜 S1 与等权、晚一个月、状态平移安慰剂、去掉最好一年、ETF 与 2011 年后",
        caveat=("回撤比大盘还深（1930 年底触发后吃满 1931–32 年）；夏普低于原写法 S1；时点安慰剂 Holm p 0.56" if k == "C1"
                else "夏普 0.461 低于 S1 的 0.569；去掉 1931 年后年化与大盘持平"), source=f"{ROT}/results.json main.table.{k}.full")
for k, nm, cav in [("X1_bearCash", "X1 过去 24 个月大盘为负时改持国库券", "2011 年后 ETF 跑输 SPY 1.41 个百分点"),
                   ("X8_dual", "X8 双动量（跑输国库券放现金）", "L-037 均线 / 现金变体的近亲；2011 年后 ETF 跑输 SPY 1.73 个百分点"),
                   ("X5_momLowVol", "X5 动量前 5 取低波 3 个", "2011 年后 ETF 跑输 SPY 2.88 个百分点")]:
    add(id=f"L-073-{k}", study="L-073", market="美股", scope="single", kind="探索", name=nm, window="1927-07～2023-10",
        ctrlName="持有大盘（KF）", cand=S(ROT, "explore", k, "kf", d="maxDd"), ctrl=MKT73, orig="探索，不能采用", origGate="探索（无门槛）",
        caveat=cav, source=f"{ROT}/results.json explore.{k}.kf")
for k in ["P1", "P2"]:
    add(id=f"L-026-{k}", study="L-026", market="美股", scope="single", name=f"{k} 股票部分固定 30% {'防守九行业' if k == 'P1' else '低波十行业'}",
        window="1934～1972", ctrlName="持有大盘（KF）", cand=S(DTL, "results", k, "main", "S", d="maxDd"), ctrl=S(DTL, "results", k, "main", "M", d="maxDd"),
        orig="通过（取 P2）", origGate="夏普提高（Holm）且同波动不更差",
        caveat="同波动下合并跌幅比约 1.00；2012 年后 P1 持平、P2 更差；ETF 影子运行中", source=f"{DTL}/results.json results.{k}.main")
QT = "spx-qqq-tilt-2026-11-28"
k1 = J(QT, "K1", "main")
add(id="L-049-K1", study="L-049", market="美股", scope="single", name="K1 股票部分 30% 大盘成长倾斜", window="1927～1972",
    ctrlName="持有大盘（KF）", cand=m(k1["K1"]["daily"]["cagr"], k1["K1"]["daily"]["maxDd"], k1["K1"]["monthly"]["sharpe"]),
    ctrl=m(k1["M"]["daily"]["cagr"], k1["M"]["daily"]["maxDd"], k1["M"]["monthly"]["sharpe"]), orig="不通过",
    origGate="月夏普差、大跌损失比、1973–1984 与 SPY / QQQ 否决", caveat="代用品与大盘相关 0.984，不能外推到纳指",
    source=f"{QT}/results.json K1.main（年化与回撤按日，夏普按月）")
TM = "trend-momentum-2026-11-26"
for k, nm in [("T1", "T1 四类资产动量选前 2 再按均线过滤"), ("T2", "T2 四类资产各自十个月均线过滤")]:
    add(id=f"L-036-{k}", study="L-036", market="多资产", scope="single", name=nm, window="1978～2025",
        ctrlName="四类资产等权（美股、海外股、5 年期国债、黄金）", cand=S(TM, "main", k, "full", "cand", d="maxDd"),
        ctrl=S(TM, "main", k, "full", "bench", d="maxDd"), orig="不稳定", origGate="夏普差（平移 Holm）、两半、晚一个月、2010 年后",
        caveat=("晚一个月执行夏普差 −0.072、回撤 −31.3% 反而深于等权；不是用户现在的组合结构" if k == "T1"
                else "2010 年后夏普差 −0.074，后半段好处来自股票腿（与 L-031 同一证据）；不是用户现在的组合结构"), source=f"{TM}/results.json main.{k}.full")
CM = "country-momentum-2026-11-26"
for k, nm, bn in [("C1", "C1 美国 / 海外二选一", "美国 50% + 海外等权 50%"), ("C2", "C2 14 个市场挑最强 5 个", "14 个市场等权")]:
    add(id=f"L-034-{k}", study="L-034", market="多市场", scope="single", name=nm, window="1978～2025",
        ctrlName=bn, cand=S(CM, "main", k, "full", "cand", d="maxDd"), ctrl=S(CM, "main", k, "full", "bench", d="maxDd"),
        orig="不通过" if k == "C1" else "不稳定", origGate="夏普差（平移）、两半、2002 / 2014 年后",
        caveat="2014–2025 所有轮动都不如只持有美国", source=f"{CM}/results.json main.{k}.full")
SY = "style-rotation-2026-11-28"
for mk, mname in [("dxus", "除美国外发达市场 1991–2023-10"), ("em", "新兴市场 1993–2023-10"), ("us", "美国 1964–2023-10（否决窗口）")]:
    for k in ["R1", "R2"]:
        add(id=f"L-042-{k}-{mk}", study="L-042", market="多市场", scope="single", name=f"{k} 风格轮动（{mname}）", window=mname.split(" ")[1],
            ctrlName="持有该地区大盘", cand=S(SY, "markets", mk, k, d="maxDd"), ctrl=S(SY, "markets", mk, "MKT", d="maxDd"),
            orig="通过（锁箱：R2 确认、R1 方向一致幅度不足）", origGate="对 10 条腿等权夏普差（Holm）、两半、跨地区",
            caveat="事后对照：一直持有五条正向腿与 R1 打平；好处来自风格溢价不是轮动；ETF 影子 2026-12 至 2027-11", source=f"{SY}/results.json markets.{mk}.{k}")
OH = "option-hedge-2026-11-26"
for k, nm in [("PPUT", "C1 每月 5% 价外看跌（CBOE PPUT）"), ("CLLZ", "C2 零成本领口（CBOE CLLZ）")]:
    add(id=f"L-029-{k}", study="L-029", market="美股", scope="single", name=nm, window="1986～2026",
        ctrlName="现行组合 B80（0.8 标普 + 0.2 现金）", cand=S(OH, "confirm", k, "cand", d="maxDd"), ctrl=S(OH, "confirm", k, "B80", d="maxDd"),
        orig="部分成立" if k == "PPUT" else "不起作用", origGate="对同波动调低仓位：急跌合并损失比等",
        caveat="同等急跌损失下直接降仓代价几乎相同", source=f"{OH}/results.json confirm.{k}")
CT = "crypto-trend-2026-11-27"
add(id="L-039-K1", study="L-039", market="加密", scope="single", name="K1 BTC 日收盘对 MA200 切换现金", window="2012-03～2017-12",
    ctrlName="持有 BTC", cand=S(CT, "history", "base", "K1"), ctrl=S(CT, "history", "base", "B0"), orig="旧史不通过",
    origGate="对月调回同波动参考 ΔCER 与 MDD、相对持有波动低 15% 等", caveat="BTC 年化百分之几百，量级与股票不可比", source=f"{CT}/results.json history.base")

# ================================================================ A 股 / 港股（对照持有该指数）
EP = "etf-timing-periods-2026-11-29"


def med_rows(rows):
    da = st.median([r["rule"] - r["hold"] for r in rows])
    dd = st.median([r["ruleDd"] - r["holdDd"] for r in rows])
    return da, dd, st.median([r["rule"] for r in rows]), st.median([r["hold"] for r in rows]), \
        st.median([r["ruleDd"] for r in rows]), st.median([r["holdDd"] for r in rows])


periods = {p["id"]: p for p in J(EP, "indices", "periods")}
for pid, sid, orig, gate in [("2011-2026", "L-004", "部分通过（回撤 14/15，年化 9/15），影子运行中", "回撤更浅且年化不低于持有 1 个百分点（按指数计数）"),
                             ("2005-2010", "L-056", "部分确认（页面归不通过）", "2008 段回撤 ≤ 持有 70%、年化 ≥ 持有 − 1、同平均仓位对照、时机安慰剂")]:
    p = periods[pid]
    da, dd, ra, ha, rd, hd = med_rows(p["rows"])
    r = dict(id=f"{sid}-15", study=sid, market="A 股", scope="single", name="朋友 ETF「择时 + 只认金叉」（15 个中证全收益指数中位数）",
             window=f"{p['from']}～{p['to']}", ctrlName="各自持有该指数（逐指数相减取中位数）",
             cand={"ann": ra, "mdd": rd, "sharpe": None}, ctrl={"ann": ha, "mdd": hd, "sharpe": None}, orig=orig, origGate=gate,
             caveat=("2019 年起是规则设计期（3/15 年化更高）；指数数据已被 L-003 / L-018 等反复使用" if sid == "L-004"
                     else "11/15 指数窗口内 100% 回填；平均仓位 33–41%，靠低仓位少亏"),
             source=f"{EP}/results.json indices.periods[{pid}].rows（中位数为逐指数差的中位数）")
    add(**r)
    ROWS[-1]["medDiff"] = {"ann": da, "mdd": dd}
add(id="L-056-H00300", study="L-056", market="A 股", scope="single", name="朋友 ETF「择时 + 只认金叉」交易沪深 300 全收益",
    window="2005-07～2010-12", ctrlName="持有沪深 300 全收益",
    cand=m(J("etf-timing-confirm-2005-2026-11-28", "main", "perIndex", "H00300", "W", "rule", "annual"), J("etf-timing-confirm-2005-2026-11-28", "main", "perIndex", "H00300", "W", "rule", "dd"), frac=False),
    ctrl=m(J("etf-timing-confirm-2005-2026-11-28", "main", "perIndex", "H00300", "W", "hold", "annual"), J("etf-timing-confirm-2005-2026-11-28", "main", "perIndex", "H00300", "W", "hold", "dd"), frac=False),
    avg=m(J("etf-timing-confirm-2005-2026-11-28", "main", "perIndex", "H00300", "W", "M", "annual"), J("etf-timing-confirm-2005-2026-11-28", "main", "perIndex", "H00300", "W", "M", "dd"), frac=False),
    orig="部分确认（页面归不通过）", origGate="同上", caveat="择时分母 000922 在窗口内 52% 回填", source="etf-timing-confirm-2005-2026-11-28/results.json main.perIndex.H00300.W")
fy = J(EP, "etfs", "fiveYear")
da, dd, ra, ha, rd, hd = med_rows(fy["rows"])
add(id="L-063-ETF", study="L-063", market="A 股", scope="single", kind="描述", name="同一规则交易 81 只 ETF（近五年，中位数）",
    window=f"{fy['window'][0]}～{fy['window'][1]}", ctrlName="各自持有该 ETF（逐只相减取中位数）",
    cand={"ann": ra, "mdd": rd, "sharpe": None}, ctrl={"ann": ha, "mdd": hd, "sharpe": None}, orig="描述，不判定", origGate="无",
    caveat="2019 年以后是规则设计期；ETF 名单部分来自按全历史收益筛出的列表；不足五年的 ETF 也计入（完整五年 49 只年化差中位 +13.70）",
    source=f"{EP}/results.json etfs.fiveYear.rows")
ROWS[-1]["medDiff"] = {"ann": da, "mdd": dd}
LV = "etf-timing-lowvol-2026-11-29"
P = J(LV, "perIndex")
add(id="L-062-ALL", study="L-062", market="A 股", scope="single", kind="探索", name="同一规则空仓时改持红利低波（15 个指数中位数）",
    window="2006-01～2026-11", ctrlName="各自持有该指数（逐指数相减取中位数）",
    cand={"ann": st.median([P[c]["ALL"]["RLV"]["annual"] for c in P]), "mdd": st.median([P[c]["ALL"]["RLV"]["dd"] for c in P]), "sharpe": None},
    ctrl={"ann": st.median([P[c]["ALL"]["hold"]["annual"] for c in P]), "mdd": st.median([P[c]["ALL"]["hold"]["dd"] for c in P]), "sharpe": None},
    orig="探索，不判定", origGate="无",
    caveat="对同比例静态混合（不看信号）年化中位 −0.32：好处来自多拿红利低波，不是时机；红利低波 2013-12 前为回填；2026-12-01 起并行记录（只记录不判定）",
    source=f"{LV}/results.json perIndex.*.ALL")
ROWS[-1]["medDiff"] = {"ann": st.median([P[c]["ALL"]["RLV"]["annual"] - P[c]["ALL"]["hold"]["annual"] for c in P]),
                       "mdd": st.median([P[c]["ALL"]["RLV"]["dd"] - P[c]["ALL"]["hold"]["dd"] for c in P])}
DS = "dividend-spread-cycle-2026-11-29"
add(id="L-064", study="L-064", market="A 股", scope="single", kind="探索", name="股息差大周期高位才用「择时 + 只认金叉」", window="2011-01～2026-11",
    ctrlName="持有沪深 300 全收益", cand=m(J(DS, "strategies", "cycle", "full", "annual"), J(DS, "strategies", "cycle", "full", "mdd"), J(DS, "strategies", "cycle", "full", "sharpe")),
    ctrl=m(J(DS, "strategies", "hold", "full", "annual"), J(DS, "strategies", "hold", "full", "mdd"), J(DS, "strategies", "hold", "full", "sharpe")),
    avg=m(J(DS, "strategies", "cycle", "full", "static", "annual"), J(DS, "strategies", "cycle", "full", "static", "mdd")),
    orig="探索，不判定", origGate="无", caveat="五段高位共 21 个月；2022–2026 无触发；20% 分位与 72 月窗口失去回撤改善",
    source=f"{DS}/results.json strategies.cycle.full")
add(id="L-004-H00300-L064", study="L-064（参照）", market="A 股", scope="single", kind="参照", name="全程「择时 + 只认金叉」交易沪深 300 全收益（L-064 口径）",
    window="2011-01～2026-11", ctrlName="持有沪深 300 全收益", cand=m(J(DS, "strategies", "timing", "full", "annual"), J(DS, "strategies", "timing", "full", "mdd"), J(DS, "strategies", "timing", "full", "sharpe")),
    ctrl=m(J(DS, "strategies", "hold", "full", "annual"), J(DS, "strategies", "hold", "full", "mdd"), J(DS, "strategies", "hold", "full", "sharpe")),
    avg=m(J(DS, "strategies", "timing", "full", "static", "annual"), J(DS, "strategies", "timing", "full", "static", "mdd")),
    orig="参照（L-004 规则）", origGate="无", caveat="与 L-004 同一规则、同一段数据；2017–2021 年化 1.52% 对持有 10.38%",
    source=f"{DS}/results.json strategies.timing.full")
add(id="L-067", study="L-067", market="A 股", scope="single", name="L-064 长历史扩展（2008 起）", window="2008-01～2026-11",
    ctrlName="持有沪深 300 全收益", cand=m(1.615, -65.773, 0.124, frac=False), ctrl=m(0.396, -71.372, 0.078, frac=False),
    avg=m(0.626, -68.93, frac=False), orig="历史不通过（G3）", origGate="G1–G7（2008 段回撤 ≤ 持有 70% 等）",
    caveat="2008 段回撤为持有的 92%", source=f"{DS}/LONG-RESULTS.md 主表与门槛表")
add(id="L-004-H00300-L067", study="L-067（参照）", market="A 股", scope="single", kind="参照", name="全程「择时 + 只认金叉」交易沪深 300 全收益（L-067 长窗口）",
    window="2008-01～2026-11", ctrlName="持有沪深 300 全收益", cand=m(3.51, -24.40, 0.233, frac=False), ctrl=m(0.396, -71.372, 0.078, frac=False),
    orig="参照（L-004 规则）", origGate="无", caveat="2008 段与 L-056 窗口重叠；平均仓位 27.9%；2017–2021 年化 1.52% 对持有 10.38%",
    source=f"{DS}/LONG-RESULTS.md 主表（全程择时 + 只认金叉）")
LD = "liquidity-defense-2026-11-28"
c47 = J(LD, "candidates", "C1")
add(id="L-047-C1", study="L-047", market="A 股", scope="single", name="C1 跌停潮（跌停占比 ≥ 5%）减到 50% 持续 20 日（原研究口径）", window="2006～2023-10",
    ctrlName="满仓", cand=m(None, c47["maxdd"], c47["sharpe"]), ctrl=m(None, c47["maxdd_B0"], c47["sharpe_B0"]),
    orig="部分成立", origGate="夏普、回撤、大跌段损失比、两半、时机安慰剂 p ≤ 0.10（Holm）",
    caveat="原研究没有报告年化；见下一行 L-075 的同规则重算", source=f"{LD}/results.json candidates.C1")
DC = "divergent-cn-timing-2026-11-30"
G75 = "夏普、回撤对同仓位、波动比、大跌段损失比 ≤ 0.90、平移安慰剂（Holm）、宽度"
for grp, k, nm, kind, orig, cav in [
    ("confirm", "C1", "C1 跌停潮 / 12 月动量 / 成交额翻倍任一报警即半仓", "确认候选", "不通过", "动量腿与成交额腿稀释了跌停潮"),
    ("confirm", "C2", "C2 三信号每响一个减 25%", "确认候选", "部分成立", "大跌段损失比 0.975"),
    ("refs", "R1", "R1 跌停潮单项（L-047 C1 规则，L-075 口径重算）", "参照", "L-047：部分成立", "时机安慰剂 p 0.071（Holm 0.141，L-047）；19 次首次触发；2023-11 后留出待锁箱解封"),
    ("refs", "R2", "R2 朋友择时（L-056 主口径，空仓计现金）", "参照", "L-056：部分确认", "平均仓位低，D3 对同平均仓位为正"),
    ("refs", "R3", "R3 12 个月动量单项", "参照", "对照，未判定", "大跌段损失比 1.078"),
    ("refs", "R4", "R4 成交额翻倍单项", "参照", "对照，未判定", "—"),
    ("explore", "E1", "E1 分工合成·朋友择时空仓半仓版", "探索", "探索，不能采用", "L-056 冷却期内的变体"),
    ("explore", "E3r", "E3r 震荡才择时", "探索", "探索，不能采用", "两半不稳"),
    ("explore", "E6", "E6 跌停潮 + 动量 + 高波动", "探索", "探索，不能采用", "平移 p 0.052；高波动腿是看过结果后加的"),
    ("explore", "X2", "X2 跌停潮 + 高波动（事后拆解）", "探索", "探索，不能采用", "SPEC 外、看过结果后拆出"),
]:
    s = J(DC, grp, k, "summary")
    add(id=f"L-075-{k}", study="L-075", market="A 股", scope="single", kind=kind, name=nm, window="2006-02～2023-10",
        ctrlName="持有沪深 300 全收益", cand=m(s["C"]["ann"], s["C"]["mdd"], s["C"]["sharpe"]), ctrl=m(s["B100"]["ann"], s["B100"]["mdd"], s["B100"]["sharpe"]),
        avg=m(s["Bavg"]["ann"], s["Bavg"]["mdd"]), orig=orig, origGate=G75 if kind == "确认候选" else "—", caveat=cav,
        source=f"{DC}/results.json {grp}.{k}.summary")
DS2 = "divergent-cn-select-2026-11-30"
for k, nm in [("C1", "C1 全市场董监高净买入广度三档仓位"), ("C2", "C2 董监高聚集买入事件月计数择时")]:
    add(id=f"L-076-{k}", study="L-076", market="A 股", scope="single", name=nm, window="2009-06～2023-10",
        ctrlName="持有沪深 300 全收益", cand=S(DS2, k, "S", a="ann"), ctrl=S(DS2, k, "Hold", a="ann"), avg=S(DS2, k, "X", a="ann"),
        orig="不通过", origGate="夏普对同平均仓位、回撤、损失比、两半、安慰剂、中证 500", caveat="董监高买入逆向但过早",
        source=f"{DS2}/results.json {k}")
add(id="L-076-E1", study="L-076", market="A 股", scope="single", kind="探索", name="E1 红利低波风格动量择时", window="2014～2023-10",
    ctrlName="持有沪深 300 全收益", cand=S(DS2, "explore", "lowvol", "E1_styleMom", "W1", a="ann"), ctrl=S(DS2, "explore", "lowvol", "hold300", "W1", a="ann"),
    orig="探索，不能采用", origGate="—", caveat="一直持有红利低波 12.25% / −42.57% / 0.597 几乎一样好；回填期（2006–2013）更差",
    source=f"{DS2}/results.json explore.lowvol.E1_styleMom.W1")
LC2 = "lowvol-core-cn-2026-11-28"
for k, nm in [("C1", "C1 股票部分 100% 换成红利低波全收益"), ("C2", "C2 70% 沪深 300 + 30% 红利低波")]:
    w = J(LC2, "W1", k)
    add(id=f"L-053-{k}", study="L-053", market="A 股", scope="single", name=nm, window="2014-01～2023-10",
        ctrlName="持有沪深 300 全收益", cand=m(w["ann"]["S"], w["mdd"]["S"], w["sharpe"]["S"], frac=False),
        ctrl=m(w["ann"]["B"], w["mdd"]["B"], w["sharpe"]["B"], frac=False), orig="不稳定（按用户要求归不通过）",
        origGate="同仓位降波动 σ 比 ≤ 0.85（C1）、回撤浅 ≥ 5、β 比、安慰剂、降级条款",
        caveat=("少亏的 97.7% 来自 2021-02 至 2023-10 一段；红利低波 2021–24 跑赢是常识；利率下行顺风" if k == "C1" else "几乎是 C1 那一段的稀释版"),
        source=f"{LC2}/results.json W1.{k}")
w = J(LC2, "explore", "E1", "C1")
add(id="L-053-C1-backfill", study="L-053", market="A 股", scope="single", kind="探索", name="C1 回填段（只描述）", window="2006-01～2013-12",
    ctrlName="持有沪深 300 全收益", cand=m(w["ann"]["S"], w["mdd"]["S"], w["sharpe"]["S"], frac=False), ctrl=m(w["ann"]["B"], w["mdd"]["B"], w["sharpe"]["B"], frac=False),
    orig="只描述", origGate="—", caveat="红利低波指数 2013-12 前是事后回填编制的", source=f"{LC2}/results.json explore.E1.C1")
ER = "erp-timing-cn-2026-11-28"
e = J(ER, "C1", "main")
add(id="L-057-C1", study="L-057", market="A 股", scope="single", name="C1 股债性价比（ERP）三档仓位", window="2010-04～2023-10",
    ctrlName="持有沪深 300 全收益", cand=m(e["C"]["ann_return"], e["C"]["mdd"], e["C"]["sharpe"]), ctrl=m(e["B0"]["ann_return"], e["B0"]["mdd"], e["B0"]["sharpe"]),
    avg=m(e["Bc"]["ann_return"], e["Bc"]["mdd"]), orig="不稳定（前推记录中）", origGate="σ 比 ≤ 0.95 对同平均仓位、回撤浅 ≥ 3、两半、安慰剂、损失比",
    caveat="平均仓位 0.79，回撤改善几乎全来自降仓（σ 比 0.992）；后半段回撤只浅 8.7；已在 B-3 前推记录（2026-12-31 起）",
    source=f"{ER}/results.json C1.main")
HK = "hk-short-south-2026-11-28"
for wk, wn in [("main", "2014-10～2023-10"), ("holdout", "2023-11～2026-11（留出，只读一次）")]:
    h = J(HK, "summaries", "C1", wk)
    add(id=f"L-058-C1-{wk}", study="L-058", market="港股", scope="single", kind="确认候选" if wk == "main" else "留出段",
        name="C1 卖空持仓急升 → 盈富基金降到 50% 持续 8 周", window=wn, ctrlName="持有盈富基金（含息）",
        cand=m(h["ann_ret_C"], h["mdd_C"], h["sharpe_C"]), ctrl=m(h["ann_ret_B100"], h["mdd_B100"], h["sharpe_B100"]),
        avg=m(h["ann_ret_Bavg"], h["mdd_Bavg"]), orig="不稳定（按用户要求归不通过）", origGate="σ 比 ≤ 0.97 且夏普不低于同平均仓位、两半、晚一周、口径变体、损失比",
        caveat="主窗口好处 60% 来自 2021-02 至 2022-03 一段；留出段反而更差" if wk == "main" else "留出段降仓 56% 的时间",
        source=f"{HK}/results.json summaries.C1.{wk}")
IB = "insider-buyback-cn-2026-11-28"
for k, nm, wn in [("E1", "E1 董监高聚集买入事件组合 S₂₀", "2010-01～2023-09"), ("E2", "E2 回购完成事件组合 S₂₀", "2019-01～2023-09")]:
    add(id=f"L-054-{k}", study="L-054", market="A 股", scope="single", name=nm, window=wn, ctrlName="全 A 市值加权",
        cand=S(IB, k, "portfolio", "S20", a="ann"), ctrl=S(IB, k, "portfolio", "M", a="ann"), orig="不通过",
        origGate="验证集配对超额显著（Holm）、扣费年化跑赢、回撤更小、去掉 2015H2 等",
        caveat=("验证集年化只有 4.76%，配对超额不显著" if k == "E1" else "验证集配对超额为负（−0.194% / 月）；年化优势更像中小盘暴露；只有 57 个月"),
        source=f"{IB}/results.json {k}.portfolio")
TP = "theme-pe-cn-2026-11-28"
hd = J(TP, "headline", "C1a")
add(id="L-052-C1a", study="L-052", market="A 股", scope="single", name="C1a 持续主线行业 + PE 分位过滤", window="2015～2023-10（验证段）",
    ctrlName="申万一级等权", cand=m(None, hd["maxdd"], hd["sharpe"]), ctrl=m(None, hd["maxddB1"], hd["sharpeB1"]), orig="不通过",
    origGate="波动、夏普、损失比、随机行业安慰剂", caveat="验证段夏普 0.108 对 0.236；原研究头条没有年化", source=f"{TP}/results.json headline.C1a")

# ---- 只有部分数字、按要求写「无」的
add(id="L-027-C2", study="L-027", market="美股", scope="single", name="C2 破位封顶 50%（底仓 85%）", window="1872-01～1934-12",
    ctrlName="同平均仓位恒定持有", cand=m(None, None, J("trend-1871-2026-11-26", "candidates", "C2", "main", "sharpe")),
    ctrl=m(None, None, J("trend-1871-2026-11-26", "candidates", "C2", "main", "sharpeM")), orig="部分成立（安慰剂不显著）",
    origGate="8 段大跌少跌、G1–G7、安慰剂 Holm", caveat="原研究只报告损失比与夏普，没有年化、最大回撤；已在影子记录", source="trend-1871-2026-11-26/results.json candidates.C2.main")

for r in ROWS:
    classify(r)

# 标出「同一模块的变体」，便于读者不把它们当独立证据
CLUSTER = {
    "管理期货补位": ["L-055-E1", "L-078-E1", "L-078-R2", "L-077-K2", "L-077-E3", "L-077-E4", "L-077-E5", "L-077-E9", "L-077-E11", "L-077-E14", "L-078-X5a", "L-078-X5b", "L-078-X9"],
    "板块轮动 S1": ["L-037-S1", "L-037-S2", "L-077-K1", "L-077-K2", "L-077-E1", "L-077-E9", "L-077-E10", "L-077-E11", "L-077-E14"],
    "跌停潮": ["L-047-C1", "L-075-R1", "L-075-E6", "L-075-X2"],
    "朋友择时": ["L-004-15", "L-056-15", "L-056-H00300", "L-063-ETF", "L-075-R2", "L-004-H00300-L064", "L-004-H00300-L067"],
}
for r in ROWS:
    r["clusters"] = [c for c, ids in CLUSTER.items() if r["id"] in ids]

# 每条「够格」线索的主要保留（人工按原研究记录标注）：事后 = 看过结果后换门槛（全部都是）；
# 窗口 = 好处只在部分时段 / 近年反向 / 窗口短；样本小 = 起作用的事件只有几次；回填 = 指数或信号有事后编制段
WINDOW = {"L-077-K1", "L-077-K2", "L-077-E1", "L-077-E3", "L-077-E4", "L-077-E5", "L-077-E9", "L-077-E10", "L-077-E11", "L-077-E14",
          "L-078-R2", "L-078-E1", "L-078-X2b", "L-078-X3a", "L-078-X5a", "L-078-X5b", "L-078-X6b", "L-078-X9", "L-055-E1",
          "L-037-S1", "L-037-S2", "L-037-S2-ETF", "L-073-C1", "L-073-X1_bearCash", "L-073-X8_dual", "L-073-X5_momLowVol",
          "L-036-T1", "L-036-T2", "L-042-R1-us", "L-053-C1", "L-054-E2", "L-058-C1-main", "L-062-ALL", "L-063-ETF", "L-076-E1", "L-057-C1",
          "L-004-15", "L-004-H00300-L064"}
SMALL = {"L-016-K3", "L-074-Db", "L-075-R1", "L-075-E6", "L-075-X2", "L-078-R2", "L-078-X9", "L-057-C1", "L-058-C1-main", "L-054-E2", "L-053-C1"}
BACKFILL = {"L-053-C1-backfill", "L-062-ALL", "L-004-H00300-L067", "L-076-E1"}
for r in ROWS:
    if r["cls"] in ("进攻型够格", "防守型够格", "攻守都够格") and not r["lev"]:
        fl = ["事后"]
        if r["id"] in WINDOW:
            fl.append("窗口")
        if r["id"] in SMALL:
            fl.append("样本小")
        if r["id"] in BACKFILL:
            fl.append("回填")
        if r["clusters"]:
            fl.append("同模块")
        if r["kind"] in ("探索", "参照", "描述"):
            fl.append("非确认候选")
        r["flags"] = fl
    else:
        r["flags"] = []

count = {}
for r in ROWS:
    key = r["cls"] + ("（借钱）" if r["lev"] else "")
    count[key] = count.get(key, 0) + 1

out = {
    "study": "L-084",
    "title": "攻守二选一口径下重排已算过的策略",
    "nature": "描述性，不判定，0 次新试验：看过结果后换门槛的描述，不是检验，不改任何原判定",
    "date": "2026-11-30",
    "rule": "docs/research/OFFENSE-OR-DEFENSE-2026-11-30.md",
    "thresholds": {
        "us": {"O1": "年化 ≥ 现行 + 1.0 个百分点", "O2": "最大回撤不比现行深超过 3 个百分点", "O3": "夏普 ≥ 现行",
               "D1": "最大回撤比现行浅 ≥ 3 个百分点", "D2": "年化 ≥ 现行 − 0.5 个百分点", "D3": "胜过同平均仓位恒定持有（多数研究没有这个对照，记「无数据」）"},
        "single": {"O1": "年化 ≥ 持有 + 2.0 个百分点", "O2": "最大回撤不比持有深超过 3 个百分点", "O3": "夏普 ≥ 持有",
                   "D1": "最大回撤比持有浅 ≥ 10 个百分点", "D2": "年化 ≥ 持有 − 1.0 个百分点", "D3": "年化不低于同平均仓位恒定持有；年化更低但回撤更浅记「待定」"},
    },
    "notIncluded": [
        {"study": "L-001 / L-002", "why": "2026-11-15 的旧报告是 Markdown 表，不在本次 results.json 范围；估值择时已判无预测力"},
        {"study": "L-012 / L-040", "why": "L-040 是 L-037 / L-026 的按日复核（同一批股票），不另列；L-012 无 results.json"},
        {"study": "L-017", "why": "results.json 只有年化与夏普、没有最大回撤（按日执行年化、夏普都低于按月）"},
        {"study": "L-020", "why": "确认检验比较的是同波动对照，9 个海外指数各自一组，没有统一的对照行"},
        {"study": "L-021 / L-030 / L-031", "why": "只有训练 / 验证段夏普或损失比 L，没有全期年化与最大回撤"},
        {"study": "L-048", "why": "results.json 没有收益数字，LEDGER 只有约数（约 5.1% 对 3.6%），按要求不估"},
        {"study": "L-051 / L-070 / L-066 / L-068 / L-069", "why": "事件研究或逐笔窗口收益，不是年化 / 最大回撤口径"},
        {"study": "L-061 / L-028 / L-010 / L-014 / L-015", "why": "诊断、审计或核对，没有候选"},
        {"study": "L-065", "why": "只对等权与 S1 比较，全期对等权年化 −0.32、夏普 −0.021，都不够；不另列"},
        {"study": "L-038 / L-043 / L-045", "why": "锁箱待解封，还没有数字"},
    ],
    "counts": count,
    "picks": [
        {"rank": 1, "ids": ["L-078-E1", "L-055-E1", "L-078-R2"], "type": "进攻型",
         "title": "现金部分放最多 15% 管理期货（不借钱）；R2 谷底回补作为并行一档",
         "why": "按本口径 O1 +1.21、O2 回撤只深 0.49、O3 夏普 +0.10；前后两半对现行都为正（L-055：+1.77 / +0.43；L-078 两半：+1.87 / +0.56），晚一个月、成本翻倍在原研究里也成立；本表 19 条美股「进攻型够格」里有 13 条含这个模块，是共同来源。时间序列动量有长期文献支持（Moskowitz、Ooi、Pedersen 2012；Hurst、Ooi、Pedersen 2017）。",
         "caveats": "2010 年以后增量只有约 0.34 个百分点、全期仍跑不赢持有标普；AQR 因子是模拟收益（扣 1.5%/年），实盘要用 DBMF / KMLM，历史短、费率与跟踪误差不同；R2 的「跌回均线就停」是事后加的。L-078 INTEGRATION 已提出影子记录草案，可直接合并为一份。"},
        {"rank": 2, "ids": ["L-075-R1", "L-047-C1"], "type": "防守型",
         "title": "A 股跌停潮半仓（跌停占比 ≥ 5% → 50% 持续 20 日）",
         "why": "L-075 口径（2006-02 至 2023-10，沪深 300 全收益）D1 回撤浅 13.80、D2 年化反而高 0.86、D3 胜过同平均仓位（10.60% 对 9.10%），夏普 +0.084；L-047 两半夏普差 +0.065 / +0.055，单独看时机安慰剂 p 0.071。机制清楚（流动性踩踏），与动量、成交额信号合成反而被稀释（L-075），说明单项本身是信息来源。",
         "caveats": "17 年只有 19 次首次触发，前推每年可能只有 0–2 次，判定要等很多年；L-047 两候选 Holm p 0.141 未过 0.10；首次触发后大盘 20 日平均反而 +3.4%（常是恐慌底部）；2023-11 以后留出段要等 factorlab cn 锁箱解封后读一次（L-047 原计划），前推应从 2026-12 起另记。"},
        {"rank": 3, "ids": ["L-053-C1"], "type": "进攻型",
         "title": "A 股股票部分换成红利低波全收益（H20269 / 512890）",
         "why": "2014-01 至 2023-10 对沪深 300 全收益 O1 +5.79、回撤还浅 3.54、夏普 +0.26；两半各自 +6.18 / +5.38，回填段 2006–2013 +11.01（只描述）。按原「降波动」口径不过，但按进攻口径是 A 股里幅度最大、两半都成立的一条。",
         "caveats": "回撤方面的好处 97.7% 来自 2021-02 至 2023-10 一段，2015 股灾比同 β 对照多跌；红利低波 2021–24 跑赢是常识，W1 处在利率下行顺风；银行权重高（回归斜率 0.32）；2023-11 以后（W2）未读；用户 2026-11-28 已决定该研究不建前推，是否重开由用户定。"},
    ],
    "runnersUp": [
        {"ids": ["L-073-X8_dual", "L-073-X1_bearCash"], "why": "攻守都够格，但都是探索格子，2011 年后板块 ETF 版跑输 SPY 1.4–1.7 个百分点，且与 L-037 同族（冷却期内）"},
        {"ids": ["L-004-15", "L-057-C1", "L-062-ALL", "L-037-S1", "L-026-P2", "L-027-C2", "L-042-R1-us"], "why": "已经在影子 / 前推记录里，不必另建"},
        {"ids": ["L-016-K3", "L-074-Db"], "why": "防守型够格，但几乎只靠 2020 年一次急跌；属按日执行，同数据冷却至 2027-02-23"},
        {"ids": ["L-036-T2"], "why": "防守型够格（回撤 −12.7% 对 −26.1%），但 2010 年后夏普差 −0.074，且不是现行组合的结构"},
        {"ids": ["L-077-K2", "L-077-E3", "L-077-E14"], "why": "进攻型够格，但都是管理期货 + 板块轮动的叠加；板块 ETF 版几乎没有增量，证据不比第 1 条多"},
    ],
    "rows": ROWS,
}
(HERE / "results.json").write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n")
print(len(ROWS), "rows")
for k, v in sorted(count.items()):
    print(k, v)
