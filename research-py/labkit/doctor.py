"""数据体检九项。只报告，不改数：更正要写成研究里看得见的显式覆盖。

阈值出自 openspec/changes/archive/2026-12-29-add-research-kernel/research/B-data.md 第 2 节「体检清单与默认阈值」。
输出只有条数、资产与日期，不含任何收益数字——冻结之前也会运行它。
"""

from __future__ import annotations

import dataclasses
import re
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Literal

import pandas as pd

from .inputs import to_days

CHECKS = ("key_dup", "px_positive", "ohlc", "missing", "ret_extreme", "adj_jump", "survivorship", "return_basis", "last_bar")

MISSING_FAIL = 0.001                                  # B 报告：缺失 >0 提醒，>0.1% 不过
LIMIT_SLACK = 0.006                                   # B 报告：超出涨跌幅 0.6 个百分点（四舍五入到分的误差）
EXTREME_NO_LIMIT = 0.35                               # B 报告：没有涨跌停的市场用 35%
ADJ_DROP = 0.01                                       # B 报告：复权因子单日下降超过 1%
SPLITS = (2, 3 / 2, 1.3, 3, 5, 10)                     # 审查 R2 的 B4：常见送转比例；倒数一并算
SPLIT_TOL = 0.02
LAST_BAR_LAG = pd.Timedelta(30, unit="min")           # B 报告：收盘后 30 分钟内抓的末行可能还没定稿
GOOD_SURVIVORSHIP = ("A", "C", "不适用")               # 等级含义见 factorlab/schema.py 的 SURVIVORSHIP
MAX_SAMPLES = 5
MIN_WAIVER = 4                                        # 豁免理由最少字数，挡住「无」「略」

Level = Literal["ok", "warn", "fail", "skip"]


@dataclass(frozen=True)
class CheckSpec:
    survivorship: str                                 # A / B / C / 不适用
    strategy_basis: str                               # price / total
    benchmark_basis: str
    fetched_at: str | None = None                     # 带时区
    tz: str | None = None
    close_time: pd.Timedelta | None = None
    limit: float | None = None                        # 涨跌停比例（小数）；None = 没有涨跌停

    def replace(self, **kw) -> "CheckSpec":
        return dataclasses.replace(self, **kw)


@dataclass(frozen=True)
class Item:
    id: str
    level: Level
    n: int = 0
    samples: tuple[str, ...] = ()
    note: str = ""


@dataclass(frozen=True)
class Report:
    items: tuple[Item, ...]

    @property
    def passed(self) -> bool:
        return all(i.level != "fail" for i in self.items)

    def waive(self, reasons: Mapping[str, str]) -> "Report":
        """预注册里逐条写了理由的不过项降为提醒，理由随报告留下。"""
        def one(i: Item) -> Item:
            if i.level != "fail" or i.id not in reasons:
                return i
            if lack := _uncovered(i, reasons[i.id]):
                return dataclasses.replace(i, note=f"{i.note}；豁免没写全：{lack}")
            return dataclasses.replace(i, level="warn", note=f"{i.note}；预注册豁免：{reasons[i.id]}")
        return Report(tuple(map(one, self.items)))


def _uncovered(item: Item, reason: str) -> str:
    """大涨大跌要说清豁免的是哪几处，免得一句话把后来冒出来的断口也放行。返回还缺什么。"""
    if item.id != "ret_extreme":
        return ""
    if item.n > MAX_SAMPLES:
        return "" if re.search(rf"(?<!\d){item.n} ?处", reason) else f"处数多，写明「共 {item.n} 处」"
    left = [d for d in dict.fromkeys(s.split()[-1] for s in item.samples) if d not in reason]
    return f"还差 {'、'.join(left)}" if left else ""


def parse_waivers(plan: str) -> dict[str, str]:
    """预注册里的「- 豁免 <体检项>：<理由>」。"""
    out = {}
    for name, reason in re.findall(r"^[ \t]*[-*]?[ \t]*豁免[ \t]+(\w+)[ \t]*[:：][ \t]*(.*)$", plan, flags=re.M):
        if name not in CHECKS:
            raise ValueError(f"未知体检项 {name!r}，只能是 {'、'.join(CHECKS)}")
        if len(reason.strip()) >= MIN_WAIVER:
            out[name] = reason.strip()
    return out


def long_prices(close: pd.DataFrame) -> pd.DataFrame:
    """宽表收盘价 → 长表。首个有效价之前、最后有效价之后不算缺失，中段缺口单独标出。"""
    inside = close.ffill().notna() & close.bfill().notna()
    out = close.rename_axis(index="date", columns="code").stack(future_stack=True).rename("close").reset_index()
    keep = inside.rename_axis(index="date", columns="code").stack(future_stack=True).to_numpy()
    out = out[keep].reset_index(drop=True)
    out.attrs["gaps_only_warn"] = True                # 宽表里分不清停牌与漏数，只提醒
    return out


def _samples(rows: pd.DataFrame) -> tuple[str, ...]:
    return tuple(f"{r.code} {pd.Timestamp(r.date).date()}" for r in rows.head(MAX_SAMPLES).itertuples())


def _flag(id: str, bad: pd.DataFrame, level: Level, note: str) -> Item:
    return Item(id, level, len(bad), _samples(bad), note) if len(bad) else Item(id, "ok")


def _missing(df: pd.DataFrame, columns: list[str]) -> Item:
    holes = df[columns].isna()
    rows = df[holes.any(axis=1)]
    share = holes.to_numpy().mean() if len(df) else 0.0
    level = "fail" if share > MISSING_FAIL and not df.attrs.get("gaps_only_warn") else "warn"
    return _flag("missing", rows, level, f"空值占 {share:.2%}；补齐来源，或确认是停牌")


def _survivorship(grade: str) -> Item:
    if grade in GOOD_SURVIVORSHIP:
        return Item("survivorship", "ok", note=f"等级 {grade}")
    note = "没填幸存者偏差等级；在 study.json 的 data.survivorship 写 A、B、C 或「不适用」" if not grade else \
        f"等级 {grade}：样本缺已退市证券，结论会偏好；换数据，或在预注册写「豁免 survivorship：理由」"
    return Item("survivorship", "fail", 1, note=note)


def _extreme(ordered: pd.DataFrame, move: pd.Series, limit: float | None) -> Item:
    """大涨大跌。幅度正好像送转比例的，多半是没复权，单列为不过；其余只提醒。"""
    bound = EXTREME_NO_LIMIT if limit is None else limit + LIMIT_SLACK
    big, ratio = move.abs() > bound, 1 + move
    split = big & pd.concat([(ratio / r - 1).abs() <= SPLIT_TOL for s in SPLITS for r in (s, 1 / s)], axis=1).any(axis=1)
    rest = ordered[big & ~split]
    if not split.any():
        return _flag("ret_extreme", rest, "warn", f"单日变动超过 {bound:.1%}；逐条核对是否真实")
    more = f"。另有 {len(rest)} 处超过 {bound:.1%} 的变动也要核对，例如 {'、'.join(_samples(rest))}" if len(rest) else ""
    return _flag("ret_extreme", ordered[split], "fail", "单日变动接近送转比例（一拆二、十送三等），像是没复权；换成复权价，"
                 f"确实是真实涨跌就在预注册写「豁免 ret_extreme：逐个日期（超过 {MAX_SAMPLES} 处写总处数），理由」{more}")


def _return_basis(spec: CheckSpec) -> Item:
    pair = (spec.strategy_basis, spec.benchmark_basis)
    if pair == ("不适用", "不适用"):
        return Item("return_basis", "skip", note="申报为不适用（没有与基准比收益）")
    if any(b not in ("price", "total") for b in pair):
        return Item("return_basis", "fail", 1, note="没写清策略与基准各用价格口径还是含息口径；填 study.json 的 data 两项（price / total / 都写不适用）")
    if pair[0] != pair[1]:
        return Item("return_basis", "fail", 1, note=f"策略用 {pair[0]}、基准用 {pair[1]}，不能直接比；换成同一口径")
    return Item("return_basis", "ok", note=f"都用 {pair[0]}")


def _last_bar(last: pd.Timestamp, spec: CheckSpec) -> Item:
    if spec.fetched_at is None or spec.tz is None or spec.close_time is None:
        return Item("last_bar", "skip", note="缺抓取时间、时区或收盘时间，没法判断末行是不是盘中价")
    fetched = pd.Timestamp(spec.fetched_at).tz_convert(spec.tz).tz_localize(None)
    if last.normalize() > fetched.normalize():
        return Item("last_bar", "fail", 1, (str(last.date()),),
                    f"末行日期晚于抓取日 {fetched.date()}；日期列认错了，或输入锁的 fetched_at 写错了")
    if last.normalize() + spec.close_time + LAST_BAR_LAG > fetched:
        return Item("last_bar", "fail", 1, (str(last.date()),), "末行在收盘定稿之前抓取；收盘半小时后重抓，或去掉这一天")
    return Item("last_bar", "ok")


def diagnose(table: pd.DataFrame | None, spec: CheckSpec) -> Report:
    """长表体检。至少要有 date 与 close；缺 code 视为单一资产，缺其他列的项目标 skip。

    table=None 表示没有可认的价格表，只查申报的两项。
    """
    if table is None:
        declared = {"survivorship": _survivorship(spec.survivorship), "return_basis": _return_basis(spec)}
        return Report(tuple(declared.get(c) or Item(c, "skip", note="输入里没有含 date、close 两列的价格表") for c in CHECKS))
    if table.empty or not {"date", "close"} <= set(table.columns):
        raise ValueError("体检需要非空、含 date 与 close 列的价格表")
    df = table.copy()
    df["date"] = to_days(df["date"], "价格表的 date 列")
    if "code" not in df:
        df["code"] = "单一资产"
    price_cols = [c for c in ("open", "high", "low", "close", "close_adj") if c in df]
    paid = "close_adj" if "close_adj" in df else "close"

    items = [_flag("key_dup", df[df.duplicated(["date", "code"])], "fail", "同一天同一资产有多行；去重并查清哪行是对的")]
    positive = [c for c in ("close", "close_adj") if c in df]
    items.append(_flag("px_positive", df[(df[positive] <= 0).any(axis=1)], "fail", "价格不大于 0；核对来源"))
    if {"open", "high", "low"} <= set(df):
        body = df[["open", "close"]]
        bad = (df["low"] > body.min(axis=1)) | (df["high"] < body.max(axis=1))
        items.append(_flag("ohlc", df[bad], "fail", "开高低收互相矛盾；核对来源"))
    else:
        items.append(Item("ohlc", "skip", note="没有开高低收四列"))
    items.append(_missing(df, price_cols))

    ordered = df.dropna(subset=[paid]).drop_duplicates(["date", "code"]).sort_values(["code", "date"])
    move = ordered.groupby("code")[paid].pct_change(fill_method=None)
    items.append(_extreme(ordered, move, spec.limit))
    if "close_adj" in df:
        both = ordered.dropna(subset=["close"])
        factor = (both["close_adj"] / both["close"]).groupby(both["code"]).pct_change(fill_method=None)
        items.append(_flag("adj_jump", both[factor < -ADJ_DROP], "warn", "复权因子变小；核对除权记录"))
    else:
        items.append(Item("adj_jump", "skip", note="没有同时给不复权价与复权价"))
    items += [_survivorship(spec.survivorship), _return_basis(spec), _last_bar(df["date"].max(), spec)]
    return Report(tuple(items))
