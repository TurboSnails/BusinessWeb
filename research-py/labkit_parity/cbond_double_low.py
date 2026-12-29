"""可转债双低 L-093 C1 的 labkit 写法：双低值最低的 20 只，等权，月末排序，次日收盘成交。

各版本只差「临近最后交易日不入选」这一条用什么信息，以及退出何时入账：
- hindsight：事后才知道的最后交易日，对照原 run.py；
- known：只用排序日已公开的到期日、强赎公告、已发生的摘牌（cbond-forward-2026-11-30/SPEC.md 第 2.2 节）；
- disguised / misreported：把事后信息伪装成普通特征，看前视检查能否发现。
"""

from __future__ import annotations

import importlib.util
import json
import re
from collections.abc import Mapping
from functools import partial
from pathlib import Path
from typing import Literal

import numpy as np
import pandas as pd

from labkit.costs import FlatCost, annual_rate_to_daily
from labkit.types import Basis, Decision, Feature, FillRule, Panel, PanelMeta, RunConfig, Schedule, StudySpec

REPO = Path(__file__).resolve().parents[2]
L093 = REPO / "docs/research/cbond-double-low-2026-11-30"
INPUTS = {"snapshot": L093 / "inputs.json.gz",
          "redemptions": REPO / "docs/research/full-rebacktest-2026-12-22/alt/inputs/cb-redemption-notices.json"}
FIRST_DAY, START, END = "2017-06-01", "2018-01-02", "2026-11-27"
NEXT_SESSION = "2026-11-30"          # 数据止于 11-27，补一天才判得出当天不是月末
N, COST_BPS = 20, 15.0
FINAL_BARS = 10                      # 事后版：最后 10 个交易日内不入选
KNOWN_WEEKDAYS = 13                  # 前推口径：已公告的结束日在 13 个工作日以内不入选
STALE_BARS = 6                       # 连续 6 个收盘相同视为停牌
ALIVE_BARS = 6                       # 最后一次价格变动落在数据末 6 个交易日内，视为仍在交易
RECOVERY_WEEKDAYS = 60               # 退市后最多等退债成交这么多个工作日
MAX_DEFER = 30                       # 退出未确认的仓位可能拖过一次调仓

Variant = Literal["hindsight", "known", "disguised", "misreported"]


# ---------------------------------------------------------------- 原始表
def _l093():
    spec = importlib.util.spec_from_file_location("l093_common_data", L093 / "common_data.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _coupons(row: Mapping, rates: list[float]) -> list[tuple]:
    """票息周年日；最后一年含在到期价里。2 月 29 日起息的按 28 日，正是 DateOffset 的规则。"""
    return [(row["SECURITY_CODE"], pd.Timestamp(row["VALUE_DATE"][:10]) + pd.DateOffset(years=k), rate)
            for k, rate in enumerate(rates[:-1], start=1)]


def _maturity(row: Mapping) -> pd.Timestamp:
    """发行时约定的到期日 = 起息日 + 票面利率的年数。

    不能用清单里的 EXPIRE_DATE：提前强赎后它被改写成赎回日，等于提前知道哪天强赎。
    """
    years = len(re.findall(r"\d+(?:\.\d+)?\s*%", row.get("INTEREST_RATE_EXPLAIN") or ""))
    return pd.Timestamp(row["VALUE_DATE"][:10]) + pd.DateOffset(years=years) if years and row.get("VALUE_DATE") else pd.NaT


def parse(paths: Mapping[str, Path]) -> dict[str, pd.DataFrame]:
    """L-093 快照与强赎公告 → 原始表。快照解码与票面利率解析沿用 L-093 自己的函数。"""
    old = _l093()
    snap = old.load_snapshot()
    listed = {r["SECURITY_CODE"]: r for r in snap["cb_list"] if r.get("LISTING_DATE")}
    quotes = pd.DataFrame([(c, r[0], r[1], r[4]) for c, rows in snap["cb_daily"].items() if c in listed for r in rows
                           if r[1] is not None and r[0] >= listed[c]["LISTING_DATE"][:10]],
                          columns=["code", "date", "close", "premium"])
    quotes = quotes.assign(date=pd.to_datetime(quotes["date"])).astype({"close": float, "premium": float})
    quotes = quotes.sort_values(["code", "date"], ignore_index=True)
    is_404 = quotes["code"].str.startswith("404")
    recovery = quotes[is_404].groupby("code", as_index=False).first()
    recovery["code"] = recovery["code"].map({new: code for code, new in old.SUCCESSOR.items()})
    recovery = recovery.dropna(subset="code")[["code", "date", "close"]]

    rows = [r for c, r in listed.items() if not c.startswith("404")]
    dates = {k: pd.to_datetime([r[k][:10] if r.get(k) else None for r in rows]) for k in ("LISTING_DATE", "DELIST_DATE")}
    bonds = pd.DataFrame({"code": [r["SECURITY_CODE"] for r in rows], "listed": dates["LISTING_DATE"],
                          "matures": pd.to_datetime([_maturity(r) for r in rows])})
    # 上市公告书早于上市日发布，约定到期日在上市首日收盘前已知
    bonds["known"] = bonds["listed"] - pd.Timedelta(1, unit="D")
    delistings = pd.DataFrame({"code": bonds["code"], "ends": dates["DELIST_DATE"]}).dropna(ignore_index=True)
    coupons = pd.DataFrame([x for r in rows for x in _coupons(r, old.coupon_schedule(r))], columns=["code", "date", "amount"])

    notices = json.loads(Path(paths["redemptions"]).read_text(encoding="utf-8"))["data"]
    redemptions = pd.DataFrame([(c, record, notice) for c, (notice, record, _) in notices.items() if notice and record],
                               columns=["code", "ends", "known"])
    # 前推口径是「公告日 ≤ 排序日」即可用，所以记成公告日 09:00
    redemptions = redemptions.assign(ends=pd.to_datetime(redemptions["ends"]),
                                     known=pd.to_datetime(redemptions["known"]) + pd.Timedelta(9, unit="h"))

    index_days = {d for name in ("cs_000832", "em_000832") for d, _ in snap[name]}
    days = pd.DatetimeIndex(sorted(index_days & set(snap["dates"])))
    days = days[(days >= FIRST_DAY) & (days <= END)].append(pd.DatetimeIndex([NEXT_SESSION]))
    shibor = pd.DataFrame(snap["shibor_3m"], columns=["date", "rate"])
    return {"calendar": pd.DataFrame({"date": days}), "quotes": quotes[~is_404].reset_index(drop=True), "bonds": bonds,
            "coupons": coupons, "delistings": delistings, "redemptions": redemptions, "recovery": recovery,
            "shibor": shibor.assign(date=pd.to_datetime(shibor["date"]), rate=shibor["rate"] / 100)}


# last_bars 只有 misreported 用到：事后算好的表，可知日期谎报成上市前一天
RAW_TIME = {"quotes": "date", "bonds": "known", "coupons": "date", "delistings": "ends", "redemptions": "known",
            "recovery": "date", "shibor": "date", "last_bars": "known"}


# ---------------------------------------------------------------- 面板
def last_bars(quotes: pd.DataFrame) -> pd.Series:
    """每只最后一次收盘变化的日期；之后的行是停牌或摘牌后的沿用值。只有事后才知道。"""
    moved = quotes["close"] != quotes.groupby("code")["close"].shift()
    return quotes[moved].groupby("code")["date"].max()


def _row(calendar: pd.DatetimeIndex, dates) -> np.ndarray:
    """不晚于该日期的最后一个交易日的位置。"""
    return calendar.searchsorted(pd.DatetimeIndex(dates), side="right") - 1


def last_entry_table(raw: Mapping[str, pd.DataFrame]) -> pd.DataFrame:
    """事后版资格：每只最晚哪天还能入选。数据末仍在交易的不设限。"""
    calendar = pd.DatetimeIndex(raw["calendar"]["date"])
    last = last_bars(raw["quotes"])
    row, end = _row(calendar, last), _row(calendar, [raw["quotes"]["date"].max()])[0]
    ended = (row >= 0) & (row <= end - ALIVE_BARS)
    entry = np.where(row >= FINAL_BARS, calendar[np.maximum(row - FINAL_BARS, 0)], np.datetime64("1900-01-01"))
    table = pd.DataFrame({"code": last.index, "last_entry": entry})[ended]
    return table.merge(raw["bonds"][["code", "known"]], on="code")


def _wealth(raw: Mapping[str, pd.DataFrame], price: pd.DataFrame) -> pd.DataFrame:
    """单只含票息的财富指数，止于最后交易日。票息记在周年日当天或之后的第一个交易日。"""
    calendar, coupons = price.index, raw["coupons"]
    listed = coupons["code"].map(raw["bonds"].set_index("code")["listed"])
    row = calendar.searchsorted(pd.DatetimeIndex(coupons["date"]))
    paid = coupons.assign(row=row)[(row > calendar.searchsorted(pd.DatetimeIndex(listed))) & (row < len(calendar))]
    paid = paid.pivot_table(index="row", columns="code", values="amount", aggfunc="sum")
    paid = paid.reindex(index=range(len(calendar)), columns=price.columns).fillna(0.0).set_axis(calendar)
    before = price.shift()
    return ((price + paid) / before).where(before.notna(), 1.0).cumprod().where(price.notna())


def _terminations(raw: Mapping[str, pd.DataFrame], last: pd.Series, price: pd.DataFrame, cash: pd.Series, *,
                  hindsight: bool) -> pd.DataFrame:
    """退出：信用事件按退债首笔成交价，其余按最后收盘。"""
    recovery = raw["recovery"].set_index("code").reindex(last.index)
    ratio = (recovery["close"] / price[last.index].ffill().iloc[-1]).fillna(1.0)
    if hindsight:
        # 原脚本从最后交易日次日起计息；引擎当天先计息、后转现金，这一天的利息并进比例
        ratio *= 1 + cash.to_numpy()[_row(price.index, last) + 1]
        known = last
    else:
        # 前推口径：有退债的等首笔成交，其余等摘牌；两者都没有的最多冻结 60 个工作日
        delisted = raw["delistings"].set_index("code")["ends"].reindex(last.index)
        known = recovery["date"].fillna(delisted).fillna(last + pd.offsets.BDay(RECOVERY_WEEKDAYS))
    return pd.DataFrame({"asset": last.index, "last_bar": last.to_numpy(), "ratio": ratio.to_numpy(),
                         "available_at": known.to_numpy()})


def build_panel(raw: Mapping[str, pd.DataFrame], *, variant: Variant) -> Panel:
    calendar, quotes = pd.DatetimeIndex(raw["calendar"]["date"]), raw["quotes"]
    until = quotes["date"].max()
    quote = quotes.pivot(index="date", columns="code", values="close").reindex(calendar).ffill()    # 个别日期接口缺行
    premium = quotes.pivot(index="date", columns="code", values="premium").reindex(calendar)
    last = last_bars(quotes).loc[lambda x: x >= calendar[0]]
    price = quote.where(np.arange(len(calendar))[:, None] <= _row(calendar, last_bars(quotes).reindex(quote.columns)))
    cash = annual_rate_to_daily(raw["shibor"].set_index("date")["rate"], calendar, 252)

    seen = {"ends": "ends", "matures": "ends", "known": "available_at"}
    if variant == "known":
        features = {"expiry": Feature(raw["bonds"][["code", "matures", "known"]].rename(columns=seen)),
                    "redemption": Feature(raw["redemptions"].rename(columns=seen)),
                    "delisting": Feature(raw["delistings"].assign(available_at=raw["delistings"]["ends"]))}
    else:
        table = raw["last_bars"] if variant == "misreported" else last_entry_table(raw)
        features = {"last_entry": Feature(table.rename(columns=seen), hindsight=variant == "hindsight")}
    return Panel(calendar=calendar, close=_wealth(raw, price).loc[:until],
                 meta=PanelMeta(basis="total", ccy="CNY", tz="Asia/Shanghai", close_time=pd.Timedelta(15, unit="h"),
                                sources=tuple(INPUTS)),
                 extra={"quote": quote.loc[:until], "premium": premium.loc[:until], "cash": cash.to_frame("cash")},
                 features=features,
                 terminations=_terminations(raw, last[last < min(until, calendar[-1])], price, cash,
                                            hindsight=variant != "known"))


# ---------------------------------------------------------------- 策略
class DoubleLow:
    name, version = "cbond-double-low", 1
    fields, lookback = ("quote", "premium"), STALE_BARS
    schedule = Schedule("month_end")

    def __init__(self, variant: Variant) -> None:
        self.features = ("expiry", "redemption", "delisting") if variant == "known" else ("last_entry",)

    def _too_late(self, view) -> set[str]:
        """临近最后交易日、不再入选的转债。"""
        tomorrow = np.datetime64((view.date + pd.Timedelta(1, unit="D")).date())
        out: set[str] = set()
        for name in self.features:
            table = view.feature(name)
            if name == "last_entry":
                out |= set(table["code"][table["last_entry"] < view.date])
            else:
                table = table.dropna(subset="ends")
                after = (table["ends"].clip(lower=view.date) + pd.Timedelta(1, unit="D")).to_numpy().astype("datetime64[D]")
                out |= set(table["code"][np.busday_count(tomorrow, after) <= KNOWN_WEEKDAYS])
        return out

    def decide(self, view, state):
        window = view.history("quote", STALE_BARS)
        price, premium = window.iloc[-1], view.last("premium").reindex(window.columns)
        ok = price.notna() & premium.notna() & ~(window == price).all() & ~price.index.isin(self._too_late(view))
        picks = (price + premium)[ok].sort_index().sort_values(kind="stable").index[:N]      # 同值按代码
        return Decision({code: 1 / len(picks) for code in picks})


def config(panel: Panel, *, bps: float = COST_BPS, fill: FillRule = FillRule(max_defer=MAX_DEFER)) -> RunConfig:
    # 原净值在扣完首次买入成本后归一，等于首次建仓不计费
    return RunConfig(fill=fill, costs=FlatCost(bps), cash=panel.extra["cash"]["cash"], hold="drift", charge_initial=False)


LATE = FillRule(lag_bars=None, month_day=1, month_offset=2, max_defer=MAX_DEFER)


def make_spec(variant: Variant) -> StudySpec:
    return StudySpec(
        parse=parse, raw_time=RAW_TIME, build_panel=partial(build_panel, variant=variant),
        strategy=partial(DoubleLow, variant), config=config, benchmark=lambda panel: {}, late_fill=LATE, start=START, end=END,
        basis=Basis(years="calendar", periods_per_year=252, excess_over="cash"), gate="none", replicate_tol=1e-9)
