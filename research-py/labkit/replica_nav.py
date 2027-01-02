"""按同一组日期对比主实现与复算的净值，逐日差异只写入本机。"""

from pathlib import Path

import numpy as np
import pandas as pd

from .errors import LabError
from .inputs import write_atomic


def _validate_dates(table: pd.DataFrame, label: str) -> None:
    dates = table.index
    if not isinstance(dates, pd.DatetimeIndex) or dates.empty or dates.hasnans:
        raise LabError(f"{label}逐日净值须有有效日期")
    if not dates.is_unique or not dates.is_monotonic_increasing:
        raise LabError(f"{label}逐日净值的日期乱序或重复")


def _validated_values(table: pd.DataFrame, name: str, label: str) -> np.ndarray:
    columns = table.columns.get_indexer_for([name])
    if len(columns) != 1 or columns[0] == -1:
        raise LabError(f"{label}逐日净值须有一列 {name}")
    column = table[name]
    if pd.api.types.is_bool_dtype(column.dtype) or pd.api.types.is_complex_dtype(column.dtype):
        raise LabError(f"{label}逐日净值 {name} 须为正的有限数")
    values = pd.to_numeric(column, errors="coerce").to_numpy(dtype=float, na_value=np.nan)
    invalid = np.flatnonzero(~np.isfinite(values) | (values <= 0))
    if invalid.size:
        date = column.index[invalid[0]].date()
        raise LabError(f"{label}逐日净值 {name} 在 {date} 须为正的有限数")
    return values


def compare_nav(main: pd.DataFrame | None, second: pd.DataFrame | None, tol: float,
                diff_path: Path) -> tuple[dict | None, list[tuple[float, str]]]:
    """比较策略及复算提供的基准净值，保留旧差异文件的 date、diff 列。"""
    if second is None:
        return None, []
    if main is None:
        raise LabError("replicate.py 写了 nav.csv，但主结果没有逐日净值可比")
    _validate_dates(main, "主结果")
    _validate_dates(second, "复算")
    if not main.index.equals(second.index):
        return None, [(float("inf"), f"逐日净值的日期对不上：主 {len(main)} 天，复算 {len(second)} 天")]

    columns = ["nav", "bench_nav"] if "bench_nav" in second else ["nav"]
    gaps = pd.DataFrame(index=main.index.rename("date"))
    maxima = []
    bad = []
    for column in columns:
        original = _validated_values(main, column, "主结果")
        replica = _validated_values(second, column, "复算")
        diff = np.abs(original - replica)
        peak = int(diff.argmax())
        maximum = float(diff[peak])
        maxima.append(maximum)
        gaps["diff" if column == "nav" else "bench_diff"] = diff
        if maximum > tol:
            bad.append((maximum, f"逐日净值 {column} 差异超过容差，在 {gaps.index[peak].date()}"))

    write_atomic(diff_path, gaps.to_csv())
    return {"days": len(gaps), "max_diff": max(maxima), "columns": columns}, bad
