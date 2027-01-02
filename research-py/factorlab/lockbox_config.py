"""行情仓库与研究护栏共用的锁箱配置校验。"""

import json
import re
from datetime import date
from pathlib import Path

import pandas as pd


LOCKBOX_FILE = Path(__file__).resolve().parent / "lockbox.json"
PROTECTED_MARKETS = frozenset({"cn", "hk", "us", "us_kf"})


def validate_market(market: str) -> None:
    """市场代码同时用作目录名和登记键，须有唯一的路径拼写。"""
    if not isinstance(market, str) or not re.fullmatch(r"[a-z0-9_]+", market):
        raise ValueError("市场代码须由小写字母、数字或下划线组成")


def read_config(path: Path) -> dict:
    try:
        config = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        return {}
    except (OSError, ValueError) as exc:
        raise PermissionError(f"无法读取锁箱配置 {path.name}") from exc
    if not isinstance(config, dict):
        raise PermissionError("锁箱配置须为对象")
    return config


def _date(value) -> pd.Timestamp:
    if not isinstance(value, str):
        raise ValueError("日期须为字符串")
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value:
        raise ValueError("日期须为 YYYY-MM-DD")
    return pd.Timestamp(parsed).as_unit("ns")


def interval(config: dict, market: str) -> tuple[pd.Timestamp, pd.Timestamp] | None:
    validate_market(market)
    markets = config.get("markets", {})
    if not isinstance(markets, dict):
        raise PermissionError(f"{market} 的锁箱配置 markets 须为对象")
    if market not in markets and market not in PROTECTED_MARKETS:
        return None
    bounds = markets.get(market)
    if not isinstance(bounds, dict):
        raise PermissionError(f"{market} 缺少有效的锁箱区间")
    try:
        start = _date(bounds["start"])
        end = _date(bounds["end"])
        # 确认区间包含结束日，转换为不含上界时还要加一天。
        if end < start or end.date() >= pd.Timestamp.max.date():
            raise ValueError("锁箱结束日无效")
    except (KeyError, ValueError, OverflowError) as exc:
        raise PermissionError(f"{market} 的锁箱区间无效，须使用 YYYY-MM-DD 且起始日不晚于结束日") from exc
    return start, end
