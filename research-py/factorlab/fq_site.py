"""Publish a point-in-time screen, ledger evidence, and frozen forward observations."""

from __future__ import annotations

import argparse
from collections import Counter
from dataclasses import replace
import hashlib
import inspect
import json
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow.compute as pc
import pyarrow.parquet as pq

from . import backtest, fundamentals_cn as fin, guard, store
from .calendar import month_end_dates
from .data import add_open_adj, repo_data
from .export_site import _envelope
from .factors.r15 import _fscore8
from .preprocess import standard_pipeline
from .registry import get
from .universe import AdvCache, UniverseSpec, _listing_start, bool_values, build_universe

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "public/data/fundamental-quant"
ROUNDS = "docs/research/factorlab/rounds"
PREREG = "docs/research/factorlab-confirm-2026Q4"
OFFICIAL = f"{PREREG}/forward.json"
FIRST_MONTH = pd.Period("2026-11", freq="M")
NEUTRAL_EP = "cn_ep_ttm_neutral"
NEUTRAL_EP_SINCE = "2026-12-31"
NEUTRAL_FAMILY = "R6-cn-value-indneutral"
BSE_CODE_SWITCH = pd.Timestamp("2025-10-09")
# The securities feed retains these BSE codes as listed after their transfers to SSE/SZSE.
BSE_TRANSFER_ENDS = {"832317": "2022-04-26", "833874": "2022-07-18", "833994": "2022-07-25"}
EVIDENCE_END = "2023-09-30"
SPEC = UniverseSpec().resolved("cn")
TOP_Q = 0.2
CNY_PER_YI = 1e8
FLAG = {
    "ST": 1, "FINANCIAL": 2, "NEW_LISTING": 4, "SUSPENDED": 8, "LOSS": 16,
    "NEG_EQUITY": 32, "STALE_REPORT": 64, "OUT_OF_UNIVERSE": 128, "ILLIQUID": 256,
    "SIZE_CUT": 512,
}

# Label, table heading, group, display unit, documented evidence family.
FACTORS = {
    "cn_ep_ttm": ("盈利收益率", "PE", "价值", "x", "R2-cn-value"),
    "cn_ep_ded_ttm": ("扣非盈利收益率", "扣非 PE", "价值", "x", "R2-cn-value"),
    "cn_bp": ("账面市值比", "PB", "价值", "x", "R2-cn-value"),
    "cn_sp_ttm": ("营收市值比", "PS", "价值", "x", "R2-cn-value"),
    "cn_cfp_ttm": ("经营现金流收益率", "现金流收益率", "价值", "pct", "R2-cn-value"),
    "cn_dy_ttm": ("股息率", "股息率", "股东回报", "pct", "R12-cn"),
    "cn_roe_ttm": ("净资产收益率", "ROE", "盈利", "pct", "R2-cn-profitability"),
    "cn_gpa_ttm": ("毛利 / 总资产", "毛利 / 资产", "盈利", "pct", "R2-cn-profitability"),
    "cn_accruals": ("应计 / 平均总资产", "应计 / 资产", "质量", "pct", "R2-cn-quality"),
    "cn_asset_growth": ("总资产同比增长", "资产同比", "投资", "pct", "R2-cn-investment"),
    "cn_np_growth_yoy": ("扣非单季净利润同比", "扣非利润同比", "成长", "pct", "R2-cn-growth"),
    "cn_sue": ("盈余惊喜", "盈余惊喜", "盈余惊喜", "sd", "R5-cn-surprise"),
    "cn_sur": ("营收惊喜", "营收惊喜", "盈余惊喜", "sd", "R5-cn-surprise"),
}
FIN_DISPLAY_EXCLUDED = {"cn_gpa_ttm", "cn_accruals"}

# Label, round, documented evidence family, components (registered directions), heading.
PRESETS = {
    "cn_multi4": ("惊喜 + 换手稳定 + 价值", "R8", "R8-cn-composite",
                  ("cn_sue", "cn_sur", "turnover_vol_20d", "cn_ep_ttm"), "惊喜换手价值"),
    "cn_vqs": ("价值 + 质量 + 惊喜", "R10", "R10-cn-composite",
               ("cn_ep_ttm", "cn_roe_ttm", "cn_sue"), "价值质量惊喜"),
    "cn_pead2": ("盈余 + 营收惊喜", "R8", "R8-cn-composite", ("cn_sue", "cn_sur"), "双惊喜"),
    "cn_quality": ("质量（简化）", "R3", "R3-cn-composite", ("cn_roe_ttm", "cn_gpa_ttm", "cn_accruals"), "质量"),
    "cn_value_rev_lowvol": ("价值 + 反转 + 低波 + 低换手", "R3 / R4", "R3-cn-composite",
                            ("cn_ep_ttm", "rev_1m", "vol_60d", "turnover_20d"), "价值反转低波"),
    "cn_fscore_cheap": ("便宜 + 基本面改善", "R15", "R15-cn-M", ("cn_bp", "f8"), "便宜改善"),
    "cn_dy_ttm": ("高股息", "R12", "R12-cn", ("cn_dy_ttm",), "高股息"),
    "cn_ep_ttm": ("盈利收益率（低 PE）", "R2", "R2-cn-value", ("cn_ep_ttm",), "低 PE"),
    NEUTRAL_EP: ("行业中性低 PE", "R6", NEUTRAL_FAMILY, ("cn_ep_ttm",), "中性低 PE"),
}
COMPONENT_LABELS = {
    "turnover_vol_20d": "换手波动", "rev_1m": "1 个月反转", "vol_60d": "60 日波动",
    "turnover_20d": "20 日平均换手", "f8": "基本面改善 F8 分",
}

# Editorial decisions in the specification §7, with the rounds or preregistration as sources.
R2_VERDICT = ("gate1_failed", "按市值加权，在探索期未达到筛选标准。", f"{ROUNDS}/R2-2026-11-27.md", "tmu_cap", False)
VERDICTS = {
    **{key: R2_VERDICT for key in (
        "cn_ep_ttm", "cn_ep_ded_ttm", "cn_bp", "cn_sp_ttm", "cn_cfp_ttm", "cn_roe_ttm",
        "cn_gpa_ttm", "cn_accruals", "cn_asset_growth", "cn_np_growth_yoy",
    )},
    "cn_sue": ("lockbox_weak", "2026-12-24 用从没看过的三年数据确认过一次：方向对，但不够稳，不能排除是运气。继续记账，2027 年底再判。",
               f"{PREREG}/RESULTS-cn.md", "tmu_cap", False),
    "cn_sur": ("lockbox_weak", "2026-12-24 用从没看过的三年数据确认过一次：方向对，但不够稳，不能排除是运气。继续记账，2027 年底再判。",
               f"{PREREG}/RESULTS-cn.md", "tmu_cap", False),
    "cn_multi4": ("lockbox_weak", "2026-12-24 用从没看过的三年数据、按等权口径确认过一次：方向对，但不够稳，不能排除是运气。成分是看过历史数据后挑选的。继续记账，2027 年底再判。",
                  f"{PREREG}/RESULTS-cn.md", "tmu_ew", True),
    "cn_vqs": ("reference", "这套 A 股组合用于和港股组合比较，锁箱数据尚未用于确认。",
               f"{ROUNDS}/R10-2026-11-28.md", "tmu_cap", True),
    "cn_pead2": ("gate2_failed", "按市值加权，在另一组股票上验证时未达标。",
                 f"{ROUNDS}/R8-2026-11-28.md", "tmu_cap", True),
    "cn_quality": ("gate1_failed", "市值加权和等权在探索期均未达到筛选标准。",
                   f"{ROUNDS}/R3-2026-11-27.md", "tmu_cap", False),
    "cn_value_rev_lowvol": ("gate2_failed", "等权口径在探索期达标，在另一组股票上验证时未达标。",
                            f"{ROUNDS}/R4-2026-11-27.md", "tmu_ew", True),
    "cn_fscore_cheap": ("not_incremental", "考虑估值等已有指标后，新增解释力未达标。",
                        f"{ROUNDS}/R15-2026-11-28.md", "tmu_cap", False),
    "cn_dy_ttm": ("gate1_failed", "市值加权和等权在探索期均未达到筛选标准。",
                  f"{ROUNDS}/R12-2026-11-28.md", "tmu_cap", False),
    NEUTRAL_EP: ("not_incremental", "同行业、同规模里比便宜：前两关通过"
                 "（市值加权超额 t {explore:.2f}，换另一批股票 {validate:.2f}），但扣掉量价因子后增量不显著。",
                 f"{ROUNDS}/R6-2026-11-27.md", "tmu_cap", False),
}
NEUTRAL_VERDICT = ("reference", "同时控制行业与规模后的对照。",
                   f"{ROUNDS}/R6-2026-11-27.md", "tmu_cap", False)

UNIVERSE_FIELDS = {"close_adj", "mcap_float", "volume", "amount", "is_suspended"}
FORWARD_FIELDS = UNIVERSE_FIELDS | {"open", "high", "low", "close", "limit_up", "limit_down"}
UNIVERSE_RULES = [
    "已上市满 120 个交易日、当日有报价、未退市、非停牌。",
    "此前 20 个交易日至少有 10 天成交额数据，中位数不低于 300 万元。",
    "入池后剔除流通市值最小 30%，保留符合条件的金融股。",
]
SELECTION_RULES = [
    "组合成分先在当日全部有报价的证券中去极值并标准化。",
    "组合分在剔除最小 30% 流通市值后的股票池内再去极值并标准化。",
    "前 20% 按有限且可用于市值加权的分数计名额，四舍五入，至少 1 只。",
    "并列按股票代码的固定哈希排序。排名与前 20% 名单使用同一顺序。",
    "行业内百分位只作展示。行业中性低 PE 在主口径股票池内控制行业和流通市值后再排序。",
]


def iso(date) -> str:
    return pd.Timestamp(date).date().isoformat()


def number(value):
    if pd.isna(value) or not np.isfinite(value):
        return None
    rounded = float(format(value, ".4g"))
    return int(rounded) if rounded.is_integer() else rounded


def numbers(values):
    return [number(value) for value in values]


def verdict_fields(row):
    verdict, note, source, metric, posthoc = row
    return dict(verdict=verdict, verdictNote=note, verdictSource=source,
                verdictMetric=metric, posthoc=posthoc)


def factor_meta(key):
    label, short, group, unit, _ = FACTORS[key]
    spec = get(key)
    return dict(key=key, label=label, short=short, group=group, unit=unit, direction=spec.direction,
                doc=spec.doc, financialsApplicable=key not in FIN_DISPLAY_EXCLUDED)


def registered_factor(key):
    return "cn_ep_ttm" if key == NEUTRAL_EP else key


def preset_meta(key, neutral_ep_note):
    label, round_name, _, components, short = PRESETS[key]
    out = dict(key=key, label=label, short=short, round=round_name, **verdict_fields(VERDICTS[key]))
    out["components"] = [
        dict(factor=c, sign=1 if c == "f8" else get(c).direction,
             label=FACTORS[c][0] if c in FACTORS else COMPONENT_LABELS[c]) for c in components
    ]
    if key == "cn_fscore_cheap":
        out["selectionNote"] = "账面市值比前 40% 在全市场排名，探索区在其 70% 证券子集内排名。"
    if key == NEUTRAL_EP:
        out["verdictNote"] = neutral_ep_note
        out["components"][0]["label"] += "（行业与市值中性化）"
        out["since"] = NEUTRAL_EP_SINCE
        out["selectionNote"] = "没有点时行业的股票（主要是早年和退市股）在回测里不会入选；快照同理。"
    return out


def price_path():
    if guard.overridden() and repo_data():
        raise PermissionError("测试钩子启用时，不能读取仓库行情生成真实截面")
    return store.market_dir("cn") / "prices.parquet"


def price_bar_counts():
    # Read the date column only. Code-first parquet groups can span the entire history.
    counts = Counter()
    for batch in pq.ParquetFile(price_path()).iter_batches(columns=["date"]):
        counts.update({row["values"]: row["counts"] for row in pc.value_counts(batch.column(0)).to_pylist()})
    return pd.Series(counts, dtype="int64").sort_index()


def price_panel(fields, start, end):
    # Raw store parquet with date predicates pushed into the reader. store.load_panel
    # currently reads every historical row before slicing; no other price rows are needed here.
    prices = pd.read_parquet(price_path(), columns=["date", "code", *sorted(fields)],
                             filters=[("date", ">=", start), ("date", "<=", end)])
    return {name: prices.pivot(index="date", columns="code", values=name).sort_index() for name in fields}


def screen_securities(securities):
    ends = pd.to_datetime(securities["code"].map(BSE_TRANSFER_ENDS))
    if "exchange" in securities and "name" in securities:
        bse = securities["exchange"].eq("BSE").fillna(False)
        code = securities["code"].astype("string")
        # BSE switched incumbent listings to 920 on 2025-10-09. Pair unique names
        # among the successor codes that were listed by the switch.
        new = securities.loc[bse & code.str.startswith("920") & securities["list_date"].le(BSE_CODE_SWITCH)]
        new_names = new.dropna(subset=["name"]).drop_duplicates("name", keep=False)["name"]
        migrated = bse & ~code.str.startswith("920") & securities["name"].isin(new_names)
        ends = ends.mask(migrated & ends.isna(), BSE_CODE_SWITCH)
    return securities.assign(delist_date=securities["delist_date"].fillna(ends))


def screen_date(bar_counts, securities, now, cutoff=None):
    if cutoff is not None:
        bar_counts = bar_counts.loc[:cutoff]
    days = bar_counts.index
    complete = month_end_dates(days)
    eligible = complete[complete.to_period("M") >= FIRST_MONTH]
    if len(eligible):
        asof = eligible[-1]
    elif len(days) and days[-1].to_period("M") == FIRST_MONTH:
        asof = days[-1]
    else:
        raise ValueError("没有可用的首期行情")
    expected = pd.Timestamp(now).tz_convert("Asia/Shanghai").tz_localize(None).to_period("M") - 1
    notes = []
    if cutoff is not None:
        notes.append(f"本次以 {iso(cutoff)} 为截面截止日。")
    elif asof not in complete or asof.to_period("M") < expected:
        notes.append("行情尚未覆盖应更新的月末。")
    sec = screen_securities(securities).drop_duplicates("code")
    pos = days.get_loc(asof)
    skipped = []
    for i in range(pos, max(pos - 6, 0), -1):
        day = days[i]
        bars, previous = bar_counts.iloc[i], bar_counts.iloc[i - 1]
        listed = (sec["list_date"].le(day) & (sec["delist_date"].isna() | sec["delist_date"].gt(day))).sum()
        if bars * 100 >= previous * 98 and bars * 100 >= listed * 95:
            if skipped:
                notes.append(f"{'、'.join(skipped)} 行情未完整更新。")
            if day != cutoff and notes:
                notes.append(f"使用最近通过行情完整性检查的截面（{iso(day)}）。")
            return day, "".join(notes) or None
        skipped.append(iso(day))
    raise ValueError(f"截至 {iso(asof)} 向前最多检查 5 个交易日，行情完整性仍未达标。")


def load_screen_panel(days, asof, securities):
    keys = FACTORS.keys() | {registered_factor(key) for key in PRESETS}
    needs = set().union(*(get(key).needs for key in keys))
    lookback = max(max(get(key).lookback for key in keys), SPEC.min_list_days + 1)
    start = days[days <= asof][-lookback:][0]
    fields = (needs - set(fin.PROVIDES)) | set(fin.NEEDS) | UNIVERSE_FIELDS | {"is_st"}
    panel = price_panel(fields, start, asof)
    securities = screen_securities(securities)
    active = securities.loc[securities["list_date"].le(asof)
                            & (securities["delist_date"].isna() | securities["delist_date"].gt(asof)), "code"]
    codes = panel["close_adj"].columns.union(pd.Index(active))
    panel = {name: values.reindex(columns=codes) for name, values in panel.items()}
    # F8 uses shift(12) on monthly fundamental rows. Surprise only needs the snapshot.
    months = fin.month_rows(panel["close"].index)[-13:]
    financials = fin.guard_fin(fin.read_fin(codes), asof + pd.Timedelta(days=1), None)
    core = fin.core_fields(financials, months, codes)
    panel.update(fin.compute_fields(core, needs, panel["close"], panel["close_adj"],
                                    panel["mcap_total"], panel["industry"]))
    panel.update(fin.surprise_fields(financials, [asof], codes))
    periods = (financials.loc[financials["value"].notna() & financials["report_period"].le(asof)]
               .groupby("code")["report_period"]
               .max().reindex(codes))
    return panel, periods


def percentiles(raw, direction, industry):
    signed = raw.replace([np.inf, -np.inf], np.nan) * direction
    groups = signed.groupby(industry)
    use_industry = groups.transform("count").ge(5)
    pct = groups.rank(pct=True).where(use_industry, signed.rank(pct=True))
    return pct * 100, (~use_industry).astype(int)


def universe_rows(panel, asof, securities):
    adv = AdvCache(panel["amount"], SPEC.amount_window)
    before = build_universe(panel, [asof], "cn", securities, replace(SPEC, drop_small_pct=0), adv=adv)
    after = build_universe(panel, [asof], "cn", securities, SPEC, adv=adv)
    return before, after, adv


def preset_selection(raw, main, cap, direction, *, log_size=None, industry=None):
    signal = standard_pipeline(raw, main, mad_n=5, log_size=log_size, industry=industry,
                               method="zscore").iloc[0] * direction
    values = signal.where(np.isfinite(cap) & (cap > 0)).to_numpy(float)
    keys = backtest.tie_keys(raw.columns)
    ordered = backtest.order_desc(values, keys)
    rank = np.full(len(values), np.nan)
    rank[ordered] = np.arange(1, len(ordered) + 1)
    return (pd.Series(values).rank(pct=True) * 100,
            rank, backtest.select_top(values, keys, top_q=TOP_Q))


def make_screen(panel, securities, periods, asof, now, hashes, note=None, *, neutral_ep_note):
    close = panel["close_adj"]
    codes = close.columns
    securities = screen_securities(securities)
    sec = securities.drop_duplicates("code").set_index("code").reindex(codes)
    listed = ((sec["list_date"].le(asof) | (sec["list_date"].isna() & close.notna().any()))
              & (sec["delist_date"].isna() | sec["delist_date"].gt(asof)))
    # Include listed names even when no bar exists in the lookback. They can never enter the pool.
    ind = panel["industry"].astype("string").ffill().loc[asof]
    financials = ind.isin(fin.FIN_INDUSTRIES)
    industry = sorted(ind[listed].dropna().unique().tolist())
    before, after, adv = universe_rows(panel, asof, securities)
    before_row, after_row = before.iloc[0], after.iloc[0]
    cap = panel["mcap_float"].loc[asof]
    cap_rank = cap.where(before_row).rank(pct=True, method="first")
    size_cut = before_row & ~after_row & cap_rank.le(SPEC.drop_small_pct)
    tier = pd.Series(np.select([size_cut, cap_rank.gt(0.7)], [0, 2], default=1), index=codes)
    tier = tier.where(before_row & cap_rank.notna())
    amt = pd.Series(adv.row(asof), index=codes)
    starts = _listing_start(panel, codes, securities)
    start_pos = close.index.searchsorted(starts)
    new = (len(close.index) - 1 - start_pos < SPEC.min_list_days) & ~starts.lt(close.index[0])
    quotes = panel["close"].loc[:asof]
    inferred_suspension = listed & quotes.loc[asof].isna() & quotes.notna().any()
    suspended = (panel["volume"].loc[asof].le(0) | bool_values(panel["is_suspended"].loc[[asof]])[0]
                 | inferred_suspension)
    flags = np.zeros(len(codes), dtype=int)
    conditions = {
        "ST": bool_values(panel["is_st"].ffill().loc[[asof]])[0],
        "FINANCIAL": financials, "NEW_LISTING": new, "SUSPENDED": suspended,
        "LOSS": panel["fin_ni_ttm"].loc[asof].le(0), "NEG_EQUITY": panel["fin_be"].loc[asof].le(0),
        "STALE_REPORT": periods.lt(asof - pd.DateOffset(months=15)), "OUT_OF_UNIVERSE": ~before_row,
        "ILLIQUID": ~(amt >= SPEC.min_amount), "SIZE_CUT": size_cut,
    }
    for flag, condition in conditions.items():
        flags[np.asarray(condition, dtype=bool)] |= FLAG[flag]

    rows = {
        "code": codes[listed].tolist(), "name": sec["name"].fillna(pd.Series(codes, index=codes))[listed].tolist(),
        "ind": ind.map({name: i for i, name in enumerate(industry)}).fillna(-1).astype(int)[listed].tolist(),
        "mcap": numbers(panel["fin_mcap"].loc[asof][listed] / CNY_PER_YI),
        "mcapFloat": numbers(cap[listed] / CNY_PER_YI), "amt20": numbers(amt[listed] / CNY_PER_YI),
        "sizeTier": numbers(tier[listed]), "flags": flags[listed].tolist(),
        "reportPeriod": [None if pd.isna(d) else iso(d) for d in periods[listed]],
        "f8": numbers(_fscore8(panel).loc[asof][listed]),
        **{key: {} for key in ("display", "pct", "pctScope", "scores", "rank", "top")},
    }
    keys = FACTORS.keys() | {registered_factor(key) for key in PRESETS}
    raw = {key: get(key)(panel, [asof]).reindex(columns=codes) for key in keys}
    for key, (_, _, _, unit, _) in FACTORS.items():
        values = raw[key].iloc[0]
        if key in FIN_DISPLAY_EXCLUDED:
            values = values.where(~financials)
        pct, scope = percentiles(values.where(close.loc[asof].notna()), get(key).direction, ind)
        display = 1 / values.where(values > 0) if unit == "x" else values * (100 if unit == "pct" else 1)
        rows["display"][key] = numbers(display[listed])
        rows["pct"][key] = numbers(pct[listed])
        rows["pctScope"][key] = scope[listed].tolist()
    for key in PRESETS:
        factor = registered_factor(key)
        preprocess = {}
        if key == NEUTRAL_EP:
            # As in the repaired evaluation engine, use point-in-time industry as supplied.
            # The display column's forward-filled industry must not enter the regression.
            industry_asof = panel["industry"].loc[[asof]]
            if not industry_asof.notna().to_numpy().any():
                raise ValueError("行业中性低 PE 需要点时行业数据")
            float_cap = panel["mcap_float"].loc[[asof]]
            preprocess = dict(log_size=np.log(float_cap.where(float_cap > 0)), industry=industry_asof)
        pct, rank, top = preset_selection(raw[factor], after, cap, get(factor).direction, **preprocess)
        rows["scores"][key] = numbers(pct.to_numpy()[listed])
        rows["rank"][key] = [int(r) if np.isfinite(r) else None for r in rank[listed]]
        rows["top"][key] = top[listed].astype(int).tolist()

    if after.attrs["size_screen"]["amount"]:
        raise ValueError("流通市值覆盖率不足，不能按流通市值口径生成本期名单")
    if len(panel["amount"].index) <= SPEC.amount_window:
        note = f"{note or ''}成交额回看不足 20 个交易日。"
    max_period = periods[listed].max()
    out = dict(schema="fq-screen-cn/1", asof=iso(asof), generatedAt=now,
               dataSnapshot={**hashes, "latestReportPeriod": iso(max_period) if pd.notna(max_period) else ""},
               universe=dict(listed=int(listed.sum()), inUniverse=int(before_row.sum()),
                             afterSizeCut=int(after_row.sum()), rules=UNIVERSE_RULES),
               selectionRules=SELECTION_RULES, factors=[factor_meta(k) for k in FACTORS],
               presets=[preset_meta(k, neutral_ep_note) for k in PRESETS], industries=industry, rows=rows)
    if note:
        out["asofNote"] = note
    return out


def export_screen(bar_counts, now, ledger, cutoff=None):
    securities = store.read_securities("cn")
    asof, note = screen_date(bar_counts, securities, now, cutoff)
    panel, periods = load_screen_panel(bar_counts.index, asof, securities)
    hashes = {"prices": store._sha256(price_path()), "fin": store._sha256(fin.fin_path())}
    explore, validate = evidence_records(ledger.trials("cn"), get("cn_ep_ttm"), neutral=True)
    screen = make_screen(panel, securities, periods, asof, now, hashes, note,
                         neutral_ep_note=neutral_ep_verdict_note(explore, validate))
    payload_hash = hashlib.sha256(json.dumps({k: v for k, v in screen.items() if k != "generatedAt"},
                                             ensure_ascii=False, allow_nan=False).encode()).hexdigest()
    ledger.append("cn", dict(event="data_access", purpose="基本面量化单日截面与因子回看",
                             asof=iso(asof), files=["prices.parquet", "securities.parquet", "fin_pit.parquet"],
                             data_snapshot=hashes, snapshot_hash=payload_hash, returns_computed=False))
    return screen


SERIES_FIELDS = {
    "topCap": "top_cap", "univCap": "univ_cap", "topEw": "top_ew",
    "univEw": "univ_ew", "tmbEw": "tmb_ew", "rankIc": "rank_ic",
}
STAT_FIELDS = {
    "universeMean": "universe_size_mean", "coverageMean": "coverage_mean",
    "rankIcMean": "rank_ic_mean", "rankIcT": "rank_ic_t_nw",
    "rankIcPos": "rank_ic_pos", "rankIcIr": "rank_ic_ir",
    "tmuCapMean": "tmu_cap_mean", "tmuCapT": "tmu_cap_t_nw", "pTmu": "p_tmu",
    "tmuEwMean": "tmu_ew_mean", "tmuEwT": "tmu_ew_t_nw", "tmbEwMean": "tmb_ew_mean",
    "topTurnoverMean": "top_turnover_mean", "capacityMedianPosAdv": "capacity_median_pos_adv",
}
BT_FIELDS = {
    "topCagr": "top_cagr", "topSharpe": "top_sharpe", "topMaxdd": "top_maxdd",
    "excessCagr": "excess_cagr", "excessIr": "excess_ir", "turnover": "turnover",
}


def latest_record(records, key, mode, source_hash, neutral=False):
    def eligible(rec):
        config = rec.get("config", {})
        neutralize = config.get("preprocess", {}).get("neutralize")
        family = rec.get("family")
        neutral_match = (family == NEUTRAL_FAMILY and neutralize == "size+industry"
                         if neutral else neutralize is None and family not in ("R2-cn-listed-only", NEUTRAL_FAMILY))
        end = rec.get("sample", {}).get("last_period_end")
        return (rec.get("event", "evaluate") == "evaluate" and rec.get("status") == "ok"
                and rec.get("factor") == key and rec.get("mode") == mode
                and rec.get("source_hash") == source_hash and config.get("rebalance", "M") == "M"
                and neutral_match and bool(end) and end <= EVIDENCE_END)

    return max((r for r in records if eligible(r)),
               key=lambda r: (pd.Timestamp(r["ts"]), r["trial_id"]), default=None)


def evidence_records(records, spec, neutral):
    source_hash = guard.stable_hash(inspect.getsource(spec.func))
    explore = latest_record(records, spec.name, "explore", source_hash, neutral)
    if explore is None:
        raise ValueError(f"找不到 {spec.name} 与现行源码一致的月度探索记录（中性化：{neutral}）")
    validate = latest_record(records, spec.name, "validate", source_hash, neutral)
    return explore, validate


def neutral_ep_verdict_note(explore, validate):
    if validate is None:
        raise ValueError("找不到行业中性低 PE 的截面验证记录")
    return VERDICTS[NEUTRAL_EP][1].format(explore=explore["stats"]["tmu_cap_t_nw"],
                                        validate=validate["stats"]["tmu_cap_t_nw"])


def evidence_stats(rec):
    st = rec["stats"]
    sample = rec["sample"]
    out = dict(trialId=rec["trial_id"], mode=rec["mode"], sourceHash=rec["source_hash"],
               paramsHash=rec["params_hash"], configHash=rec["config_hash"], dataSnapshot=rec["data_snapshot"],
               firstPeriod=sample["first_period"], lastPeriodEnd=sample["last_period_end"],
               nPeriods=sample["n_periods"])
    out.update({key: number(st.get(src)) for key, src in STAT_FIELDS.items()})
    if st.get("tmu_ew_t_nw") == 0:
        out["tmuEwT"] = None
    out["bt"] = {w: {key: number(st.get(f"bt_{w}_{src}")) for key, src in BT_FIELDS.items()}
                 for w in ("cap", "equal")}
    return out


def evidence_series(ledger, rec):
    frame = ledger.load_series(rec["series_path"]).sort_index().loc[:rec["sample"]["last_period_end"]]
    return dict(date=[iso(d) for d in frame.index],
                **{key: numbers(frame[src]) for key, src in SERIES_FIELDS.items()})


def export_evidence(now, ledger):
    records = ledger.trials("cn")
    items = []
    groups = [("factor", FACTORS), ("preset", PRESETS),
              ("neutral_ref", {"cn_bp": FACTORS["cn_bp"]})]
    for kind, definitions in groups:
        for key, definition in definitions.items():
            factor = registered_factor(key)
            spec = get(factor)
            neutral = kind == "neutral_ref" or key == NEUTRAL_EP
            explore, validate = evidence_records(records, spec, neutral)
            item = dict(key=key, kind=kind, label=definition[0], direction=spec.direction,
                        **verdict_fields(NEUTRAL_VERDICT if kind == "neutral_ref" else VERDICTS[key]),
                        explore=evidence_stats(explore), series=evidence_series(ledger, explore))
            if kind != "preset":
                item["group"] = definition[2]
            if kind == "neutral_ref":
                item["label"] += "（行业与规模中性对照）"
            if key == NEUTRAL_EP:
                item["verdictNote"] = neutral_ep_verdict_note(explore, validate)
            if validate is not None:
                item["validate"] = evidence_stats(validate)
            items.append(item)
    return dict(
        schema="fq-evidence-cn/1", generatedAt=now,
        zone=dict(explore="2005-01 至 2023-09，70% 证券",
                  validate="同期另 30% 证券，仅展示已有截面验证记录",
                  lockbox="2023-11 至 2026-11 为锁箱期，证据仅含探索与截面验证区。"),
        method=[
            "先按股票池规则筛选，再剔除流通市值最小 30%；前 20% 对同池基准，同时报告市值加权与等权。",
            "月度序列为分组统计，扣成本回测另用次日开盘、一字板及停牌约束，并计入佣金、印花税和滑点。",
            "个别月份缺少秩相关数据，月度收益仍按原记录展示。",
        ], items=items,
    )


def target_weights(codes, base):
    weights = base.reindex(codes)
    if not np.isfinite(weights).all() or (weights <= 0).any():
        raise ValueError("冻结名单有证券缺少流通市值")
    return dict(code=list(codes), wCap=(weights / weights.sum()).tolist())


def snapshot_holdings(screen, cap):
    rows = screen["rows"]
    month = pd.Period(screen["asof"], freq="M")
    holdings = {}
    for key in PRESETS:
        if key == NEUTRAL_EP and month < pd.Period(NEUTRAL_EP_SINCE, freq="M"):
            continue
        selected = sorted((rank, code) for rank, code, top in zip(rows["rank"][key], rows["code"], rows["top"][key])
                          if top)
        holdings[key] = target_weights([code for _, code in selected], cap)
    return holdings


def ensure_frozen(previous, snapshots):
    # Compare unconditionally, including published realized values recomputed from frozen orders.
    by_month = {pd.Period(s["asof"], freq="M"): s for s in snapshots}
    for old in previous:
        new = by_month.get(pd.Period(old["asof"], freq="M"), {})
        if any(new.get(key) != value for key, value in old.items()):
            raise ValueError(f"已冻结月份 {old['asof']} 的名单或收益发生变化")


def calendar_entries(days, snapshots, lockbox_end):
    """Opening orders begin strictly after both the signal day and the lockbox."""
    entries = {}
    for snapshot in snapshots:
        first = days[days > max(pd.Timestamp(snapshot["asof"]), lockbox_end)]
        if len(first):
            if first[0] in entries:
                raise ValueError("多个冻结名单落在同一成交日")
            entries[first[0]] = snapshot
    return entries


def simulate_portfolios(panel, securities, entries):
    """Replay frozen weights from cash with the engine's allocation and cost models.

    Tracks units of portfolio weights across months, including locked holdings and
    pending sells. Each daily observation is net of any trades on that day.
    """
    close = panel["close_adj"]
    dates = close.index[close.index >= min(entries)]
    codes = close.columns
    px = close.ffill()
    open_ = add_open_adj(panel)["open_adj"].where(close.notna(), px).fillna(px)
    dl = securities.drop_duplicates("code").set_index("code")["delist_date"].reindex(codes)
    adv = AdvCache(panel["amount"], SPEC.amount_window)
    costs, slippage = backtest.cost_model("cn"), backtest.slippage_model("cn")
    portfolios = list(dict.fromkeys(key for target in entries.values() for key in target))
    weights = np.zeros((len(portfolios) * 2, len(codes)))
    pending = np.zeros_like(weights, dtype=bool)
    net = []
    for day in dates:
        j = close.index.get_loc(day)
        overnight = (open_.loc[day] / px.iloc[j - 1] - 1).to_numpy() if j else np.zeros(len(codes))
        intraday = (px.loc[day] / open_.loc[day] - 1).to_numpy()
        overnight = np.where(np.isfinite(overnight), overnight, 0.0)
        intraday = np.where(np.isfinite(intraday), intraday, 0.0)
        growth = 1 + weights @ overnight
        weights *= 1 + overnight
        weights /= np.where(growth > 0, growth, 1)[:, None]
        delisted = dl.le(day).to_numpy()
        loss = 1 - weights[:, delisted].sum(axis=1)
        growth *= loss
        weights[:, delisted] = 0
        weights /= np.where(loss > 0, loss, 1)[:, None]
        pending[:, delisted] = False

        traded = close.loc[day].notna().to_numpy() & ~delisted
        traded &= ~bool_values(panel["is_suspended"].loc[[day]])[0]
        traded &= ~panel["volume"].loc[day].le(0).fillna(False).to_numpy()
        o = panel["open"].loc[day].to_numpy(float)
        flat = np.logical_and.reduce([np.isclose(o, panel[k].loc[day].to_numpy(float))
                                      for k in ("high", "low", "close")])
        can_buy = traded & ~(flat & bool_values(panel["limit_up"].loc[[day]])[0])
        can_sell = traded & ~(flat & bool_values(panel["limit_down"].loc[[day]])[0])
        target = entries.get(day)
        exit_now = pending & can_sell
        pending &= ~exit_now
        before = weights.copy()
        weights[exit_now] = 0
        sold = before - weights
        previous = weights.copy()
        if target is not None:
            for i, key in enumerate(portfolios):
                if key not in target:
                    continue
                holding = target[key]
                cap = pd.Series(holding["wCap"], index=holding["code"], dtype=float).reindex(codes, fill_value=0)
                selected = cap.to_numpy() > 0
                if not selected.any():
                    continue
                for offset, base in enumerate((cap.to_numpy(), np.ones(len(codes)))):
                    row = 2 * i + offset
                    locked = (weights[row] > 0) & ~can_sell
                    weights[row] = backtest.allocate(selected, base, weights[row], locked, can_buy)
                    pending[row] = locked & ~selected
        change = weights - previous
        buy = change.clip(min=0)
        sell = (-change).clip(min=0) + sold
        buy_rate, sell_rate = costs.rates(day)
        slip = slippage.rate(adv.row(day))
        fees = buy @ (buy_rate + slip) + sell @ (sell_rate + slip)
        day_growth = 1 + weights @ intraday
        weights *= 1 + intraday
        weights /= np.where(day_growth > 0, day_growth, 1)[:, None]
        net.append(growth * day_growth * (1 - fees))
    return pd.DataFrame(net, index=dates, columns=pd.MultiIndex.from_product([portfolios, ["Cap", "Ew"]]))


def fill_realized(days, snapshots, securities):
    complete = {date.to_period("M"): date for date in month_end_dates(days)}
    pending = {s["asof"]: complete.get(pd.Period(s["asof"], freq="M") + 1) for s in snapshots}
    ends = [end for end in pending.values() if end is not None]
    if not ends:
        return
    _, lockbox_end = guard.Lockbox().interval("cn")
    start = pd.Timestamp(snapshots[0]["asof"])
    first = days[days <= start][-(SPEC.min_list_days + 1):][0]
    panel = price_panel(FORWARD_FIELDS, first, max(ends))
    pool_securities = screen_securities(securities)
    entries = {}
    for date, snapshot in calendar_entries(panel["close_adj"].index, snapshots, lockbox_end).items():
        asof = pd.Timestamp(snapshot["asof"])
        _, mask, _ = universe_rows(panel, asof, pool_securities)
        cap = panel["mcap_float"].loc[asof].where(mask.iloc[0])
        positive = cap.notna() & np.isfinite(cap) & (cap > 0)
        entries[date] = {**snapshot["holdings"], "universe": target_weights(cap.index[positive], cap)}
    if not entries:
        return
    daily = simulate_portfolios(panel, securities, entries)
    for snapshot in snapshots:
        end = pending[snapshot["asof"]]
        if end is None:
            continue
        block = daily.loc[daily.index.to_period("M") == end.to_period("M")]
        if block.empty:
            continue
        gain = block.prod() - 1
        snapshot["realized"] = dict(
            periodEnd=iso(end), netOfCost=True,
            byPreset={key: dict(topCap=number(gain[key, "Cap"]), topEw=number(gain[key, "Ew"]))
                      for key in snapshot["holdings"]},
            univCap=number(gain["universe", "Cap"]), univEw=number(gain["universe", "Ew"]),
        )


def official_forward():
    candidate = json.loads((ROOT / OFFICIAL).read_text())["candidates"]["cn_multi4"]
    return [dict(preset="cn_multi4", label="预注册候选", source=OFFICIAL, metric=candidate["metric"],
                 months=[dict(period=row["month"], value=row["ret"]) for row in candidate["rows"]])]


def export_forward(screen, days, now, previous):
    old = previous.get("snapshots", [])
    month = pd.Period(screen["asof"], freq="M")
    by_month = {pd.Period(s["asof"], freq="M"): {k: v for k, v in s.items() if k != "realized"} for s in old}
    if by_month and month < max(by_month):
        raise ValueError("本次截面早于已冻结月份")
    if by_month and month > max(by_month) + 1:
        raise ValueError("缺少前一期冻结名单，请先检查月度更新记录")
    date = pd.Timestamp(screen["asof"])
    cap = price_panel({"mcap_float"}, date, date)["mcap_float"].loc[date]
    by_month[month] = dict(asof=screen["asof"], frozenAt=by_month.get(month, {}).get("frozenAt", now),
                           holdings=snapshot_holdings(screen, cap))
    snapshots = [by_month[m] for m in sorted(by_month)]
    fill_realized(days, snapshots, store.read_securities("cn"))
    ensure_frozen(old, snapshots)
    return dict(schema="fq-forward-cn/1", generatedAt=now, snapshots=snapshots, official=official_forward(),
                note="页面按月冻结名单，仅用于观察。正式预注册前推另行列出。"
                     "满一个月后按开盘成交和默认成本补记，按月末收盘计收益。")


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=("screen", "evidence", "forward", "all"))
    parser.add_argument("--asof", type=pd.Timestamp, help="截面使用不晚于该日期的行情")
    args = parser.parse_args(argv)
    if args.asof is not None and args.command not in ("screen", "all"):
        parser.error("--asof 只适用于 screen 和 all")
    envelope = _envelope()
    now = envelope.now_iso()
    ledger = guard.TrialLedger()
    screen_file = OUT / "screen-cn.json"
    forward_file = OUT / "forward-cn.json"
    outputs = []
    if args.command != "evidence":
        price_version = price_path().stat().st_mtime_ns
        bar_counts = price_bar_counts()
    if args.command in ("screen", "all"):
        screen = export_screen(bar_counts, now, ledger, args.asof)
        outputs.append((screen_file, screen))
    if args.command in ("evidence", "all"):
        outputs.append((OUT / "evidence-cn.json", export_evidence(now, ledger)))
    if args.command in ("forward", "all"):
        if args.command == "forward":
            screen = envelope.read_payload(screen_file)
        prev = envelope.read_payload(forward_file) if forward_file.exists() else {}
        outputs.append((forward_file, export_forward(screen, bar_counts.index, now, prev)))
    with ledger.locked():
        if args.command != "evidence" and price_path().stat().st_mtime_ns != price_version:
            raise RuntimeError("写入前发现行情版本变动，请等行情更新结束后重跑")
        if args.command in ("forward", "all") and forward_file.exists():
            # Another process may have published between the first read and this write.
            ensure_frozen(envelope.read_payload(forward_file)["snapshots"], outputs[-1][1]["snapshots"])
        for path, doc in outputs:
            envelope.write_enveloped(path, doc, compact=True)
            print(f"{path.name} {path.stat().st_size:,} B")


if __name__ == "__main__":
    main()
