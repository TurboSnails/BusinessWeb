"""Validate the samples reported by custom-engine runs."""

from collections import Counter
from collections.abc import Iterator

import numpy as np
import pandas as pd

from .errors import LabError
from .inputs import to_days


def _dates(column: pd.Series, label: str) -> pd.DatetimeIndex:
    try:
        dates = pd.DatetimeIndex(to_days(column, label))
    except (TypeError, ValueError, OverflowError) as err:
        raise LabError(f"{label} 有无效日期；请使用不带时区的日期") from err
    if dates.hasnans or dates.tz is not None:
        raise LabError(f"{label} 有空日期或时区；请使用不带时区的日期")
    return dates


def _validate_values(table: pd.DataFrame, name: str, columns: tuple[str, ...], *, positive: tuple[str, ...] = ()) -> None:
    for column in columns:
        values = pd.to_numeric(table[column], errors="coerce")
        if values.dtype.kind in "bc" or not np.isfinite(values.to_numpy(dtype=float, na_value=np.nan)).all():
            raise LabError(f"{name} 的 {column} 必须是有限数值")
        if column in positive and (values <= 0).any():
            raise LabError(f"{name} 的 {column} 必须是正数")


def _require_columns(table: pd.DataFrame, name: str, columns: tuple[str, ...]) -> None:
    if table.empty or any(column not in table for column in columns):
        raise LabError(f"{name} 是空表或缺少必填列；需提供 {'、'.join(columns)}")


def _nav_dates(table: pd.DataFrame, name: str) -> pd.DatetimeIndex:
    nav_columns = ("nav", "bench_nav")
    _require_columns(table, name, ("date", *nav_columns))
    dates = _dates(table["date"], f"{name} 的 date")
    if len(dates) < 3 or not dates.is_monotonic_increasing or dates.has_duplicates:
        raise LabError(f"{name} 至少要有 3 个净值日期，且须递增、无重复")
    values = (*nav_columns, "cash") if "cash" in table else nav_columns
    _validate_values(table, name, values, positive=nav_columns)
    return dates


def _trade_keys(table: pd.DataFrame, name: str) -> Iterator[tuple[str, pd.Timestamp, pd.Timestamp]]:
    _require_columns(table, name, ("entry_date", "exit_date", "asset", "net_ret"))
    entry = _dates(table["entry_date"], f"{name} 的 entry_date")
    exit_ = _dates(table["exit_date"], f"{name} 的 exit_date")
    if (exit_ < entry).any():
        raise LabError(f"{name} 有出场早于进场的交易；请核对日期")
    assets = table["asset"].astype("string").str.strip()
    if assets.isna().any() or assets.eq("").any():
        raise LabError(f"{name} 有空的 asset；请填写标的")
    _validate_values(table, name, ("net_ret",))
    return zip(assets, entry, exit_)


def validate_variant_window(kind: str, variant: str, main: pd.DataFrame, candidate: pd.DataFrame) -> None:
    """Validate a main table or compare a variant with the main table.

    A delayed trade can move within a day, or disappear when the delayed order
    cannot execute. Date-only trade output cannot establish signal-level pairing.
    """
    if kind not in ("nav", "trades") or variant not in ("main", "cost2x", "late"):
        raise LabError(f"无法校验自带脚本输出 {kind!r} 的 {variant!r} 版本")
    name = f"{kind}.csv" if variant == "main" else f"{kind}-{variant}.csv"
    if kind == "nav":
        dates = _nav_dates(candidate, name)
        if variant == "main":
            return
        main_dates = _nav_dates(main, "nav.csv")
        if len(dates) != len(main_dates) or not (dates == main_dates).all():
            raise LabError(f"{name} 的日期必须与 nav.csv 逐个一致")
        return

    keys = _trade_keys(candidate, name)
    if variant == "main":
        return
    main_keys = _trade_keys(main, "trades.csv")
    if variant == "cost2x":
        reference, sample = Counter(main_keys), Counter(keys)
        missing = sum((reference - sample).values())
        extra = sum((sample - reference).values())
        if missing or extra:
            raise LabError(f"{name} 的标的、进场和出场日期须与 trades.csv 逐笔一致（少 {missing} 笔，多 {extra} 笔）")
