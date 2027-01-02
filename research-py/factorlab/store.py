"""本地数据仓库：读写 securities / prices / MANIFEST（布局见 schema.py）。

数据源模块只通过 write_* 写入，引擎只通过 read_* / load_panel 读取。
"""

from __future__ import annotations

import hashlib
import json
import os
from contextlib import contextmanager
from contextvars import ContextVar
from dataclasses import asdict
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from . import lockbox_config
from .schema import KF_COLUMNS, PRICES_COLUMNS, SECURITIES_COLUMNS, Manifest, validate_frame

DEFAULT_ROOT = Path(__file__).resolve().parents[1] / "factor-data"
RESEARCH_ROOT_ENV = "LABKIT_MARKET_SNAPSHOT_ROOT"
_research_root: ContextVar[Path | None] = ContextVar("research_market_root", default=None)


def research_root() -> Path | None:
    """Labkit 给这次研究单独准备的行情目录。"""
    inherited = os.environ.get(RESEARCH_ROOT_ENV)
    return _research_root.get() or (Path(inherited) if inherited else None)


@contextmanager
def use_research_root(path: Path):
    token = _research_root.set(path)
    try:
        yield
    finally:
        _research_root.reset(token)


def root() -> Path:
    return research_root() or Path(os.environ.get("FACTORLAB_DATA", DEFAULT_ROOT))


def market_dir(market: str) -> Path:
    lockbox_config.validate_market(market)
    d = root() / market
    d.mkdir(parents=True, exist_ok=True)
    return d


def _sha256(p: Path) -> str:
    h = hashlib.sha256()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def _coerce(df: pd.DataFrame, columns: dict[str, str]) -> pd.DataFrame:
    out = df.copy()
    for c, t in columns.items():
        if c not in out.columns:
            out[c] = pd.NA
        if t.startswith("datetime"):
            out[c] = pd.to_datetime(out[c])
        elif t == "boolean":
            out[c] = out[c].astype("boolean")
        elif t.startswith("float"):
            # 缺列或含 pd.NA 的 object 列不能直接 astype(float)（会报 NAType 错误）
            out[c] = pd.to_numeric(out[c]).astype(t)
        else:
            out[c] = out[c].astype(t)
    return out[list(columns) + [c for c in out.columns if c not in columns]]


def write_securities(market: str, df: pd.DataFrame) -> Path:
    df = _coerce(df, SECURITIES_COLUMNS)
    if df["code"].duplicated().any():
        raise ValueError("securities 有重复代码")
    p = market_dir(market) / "securities.parquet"
    df.to_parquet(p, index=False)
    return p


def write_prices(market: str, df: pd.DataFrame) -> Path:
    df = _coerce(df, PRICES_COLUMNS).sort_values(["code", "date"]).reset_index(drop=True)
    problems = validate_frame(df, PRICES_COLUMNS, "prices")
    if problems:
        raise ValueError("；".join(problems))
    p = market_dir(market) / "prices.parquet"
    df.to_parquet(p, index=False)
    return p


def write_kf(df: pd.DataFrame, market: str = "us_kf") -> Path:
    df = _coerce(df, KF_COLUMNS)
    p = market_dir(market) / "portfolios.parquet"
    df.to_parquet(p, index=False)
    return p


def write_manifest(m: Manifest) -> Path:
    d = market_dir(m.market)
    data = asdict(m)
    data["sha256"] = {name: _sha256(d / name) for name in m.sha256} if m.sha256 else {
        p.name: _sha256(p) for p in sorted(d.glob("*.parquet"))}
    p = d / "MANIFEST.json"
    p.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return p


def read_manifest(market: str) -> dict:
    return json.loads((market_dir(market) / "MANIFEST.json").read_text(encoding="utf-8"))


def read_securities(market: str) -> pd.DataFrame:
    lockbox_start(market)
    return pd.read_parquet(market_dir(market) / "securities.parquet")


# 与 guard.DEFAULT_LOCKBOX 是同一个文件：包内 lockbox.json，不受任何环境变量或测试钩子影响。
LOCKBOX_FILE = lockbox_config.LOCKBOX_FILE


def lockbox_start(market: str) -> pd.Timestamp | None:
    """锁箱起点（包内 lockbox.json）；无需锁箱且未配置的市场返回 None。"""
    lockbox_config.validate_market(market)
    interval = lockbox_config.interval(lockbox_config.read_config(LOCKBOX_FILE), market)
    return interval[0] if interval is not None else None


def _date_bounds(start, end) -> list[tuple]:
    out = []
    if start is not None:
        out.append(("date", ">=", pd.Timestamp(start)))
    if end is not None:
        out.append(("date", "<=", pd.Timestamp(end)))
    return out


def _date_filters(market: str, start, end, raw: bool) -> list[tuple]:
    """交给 parquet 读取器的日期条件：锁箱行在读文件时就被挡掉。"""
    cut = lockbox_start(market)
    out = _date_bounds(start, end)
    if not raw and cut is not None:
        out.append(("date", "<", cut))
    return out


def _row_positions(pf: pq.ParquetFile, filters: list[tuple]) -> np.ndarray:
    """过滤后各行在全文件里的行号（下推读取会丢掉它，而 read_prices 的索引就是行号）。只读 date 一列。"""
    keep = pq.filters_to_expression(filters)
    out, offset = [np.empty(0, dtype="int64")], 0
    for i in range(pf.num_row_groups):
        t = pf.read_row_group(i, columns=["date"])
        t = t.append_column("pos", pa.array(np.arange(offset, offset + len(t))))
        out.append(t.filter(keep).column("pos").to_numpy())
        offset += len(t)
    return np.concatenate(out)


def _pandas_types(schema: pa.Schema) -> dict[str, tuple[str, str]]:
    """写文件时记下的 {列: (pandas_type, numpy_type)}。"""
    meta = json.loads((schema.metadata or {}).get(b"pandas", b'{"columns": []}'))
    return {c["name"]: (c["pandas_type"], c["numpy_type"]) for c in meta["columns"]}


def _keep_dtypes(df: pd.DataFrame, pf: pq.ParquetFile) -> pd.DataFrame:
    """只读一部分行时 dtype 不能跟着内容变：保持整表读取的结果。"""
    types = _pandas_types(pf.schema_arrow)
    for c in df.columns:
        kind, numpy_type = types.get(c, ("", ""))
        if numpy_type == "object" and df[c].dtype != object:  # 例如子集里恰好没有空值的 True/False/None 列
            df[c] = df[c].astype(object)
        elif kind == "categorical" and df.empty:  # 所有行组都被跳过时类别表也丢了
            df[c] = df[c].astype(pf.read_row_group(0, columns=[c]).to_pandas()[c].dtype)
    return df


def read_prices(market: str, columns: list[str] | None = None, start=None, end=None, *, raw: bool = False) -> pd.DataFrame:
    """读日线长表。默认（raw=False）截掉锁箱起点及以后的数据——研究代码直接读 store 也看不到锁箱。
    只有数据源构建、数据审计和带护栏的 data.load_market（它按解封凭证自行截断）才传 raw=True。"""
    cols = None if columns is None else sorted(set(["date", "code", *columns]))
    filters = _date_filters(market, start, end, raw)
    path = market_dir(market) / "prices.parquet"
    if not filters:
        return pd.read_parquet(path, columns=cols)
    df = pd.read_parquet(path, columns=cols, filters=filters)
    pf = pq.ParquetFile(path)
    df = _keep_dtypes(df, pf)
    if len(df) < pf.metadata.num_rows:
        df.index = pd.Index(_row_positions(pf, filters))
    return df


def read_kf(dataset: str | None = None, *, start=None, end=None) -> pd.DataFrame:
    """读取 Ken French 探索数据。起止日含当天，锁箱起点及以后始终排除。"""
    cut = lockbox_start("us_kf")
    filters = [("date", "<", cut), *_date_bounds(start, end)]
    if dataset is not None:
        filters.append(("dataset", "==", dataset))
    return pd.read_parquet(root() / "us_kf" / "portfolios.parquet", engine="pyarrow", filters=filters)


def load_panel(market: str, fields: list[str], start=None, end=None, *, raw: bool = False) -> dict[str, pd.DataFrame]:
    """长表 → {字段: 宽表（行 = 交易日，列 = 代码）}。raw 的含义同 read_prices。
    日期与代码只因子化一次，逐字段转换，结果与逐字段 df.pivot 一致。"""
    filters = _date_filters(market, start, end, raw)
    path = market_dir(market) / "prices.parquet"
    cols = sorted({"date", "code", *fields})
    t = pq.read_table(path, columns=cols, filters=filters or None, read_dictionary=["code"])
    types = _pandas_types(t.schema)
    # 分类列、空结果、空代码的行列标签规则特殊，且实际数据里不会大量出现：交给 pivot
    if (not len(t) or not pa.types.is_dictionary(t.schema.field("code").type) or t.column("code").null_count
            or {"date", "code"} & set(fields) or any(types.get(c, ("",))[0] == "categorical" for c in cols)):
        df = read_prices(market, fields, start, end, raw=raw)
        return {f: df.pivot(index="date", columns="code", values=f).sort_index() for f in fields}
    if not fields:
        return {}

    row, dates = pd.factorize(t.select(["date"]).to_pandas()["date"], sort=True)
    code = t.column("code").unify_dictionaries().combine_chunks()
    # 字典里可能留着过滤后已没有行的代码：只保留用到的，按代码排序
    used, col = np.unique(code.indices.to_numpy(), return_inverse=True)
    names = np.asarray(code.dictionary.take(pa.array(used)).to_pylist(), dtype=object)
    order = np.argsort(names)
    col = np.argsort(order)[col]
    index = pd.DatetimeIndex(dates, name="date")
    columns = pd.Index(names[order], dtype="string", name="code")
    shape = (len(index), len(columns))

    cell = row * shape[1] + col
    source = np.full(shape[0] * shape[1], -1, dtype="int64")  # 每个格子取长表第几行，-1 = 没有
    source[cell] = np.arange(len(cell))
    if np.count_nonzero(source >= 0) < len(cell):
        dup = np.flatnonzero(np.bincount(cell) > 1)
        keys = "、".join(f"({index[i // shape[1]]:%Y-%m-%d}, {columns[i % shape[1]]})" for i in dup[:5])
        raise ValueError(f"Index contains duplicate entries, cannot reshape：{market} 日线有 {len(dup)} 组重复的 "
                         f"(date, code)，例如 {keys}；请先在数据源里去重后重写 prices.parquet")
    source = source.reshape(shape)

    out = {}
    for f in fields:
        values = t.select([f]).to_pandas()[f]
        if types.get(f, ("", ""))[1] == "object":
            values = values.astype(object)
        if isinstance(values.dtype, np.dtype):
            # 按代码连续存放（与 pivot 后 sort_index 的布局相同）：布局会影响沿轴求和的末位
            wide = pd.api.extensions.take(values.to_numpy(), source.T.ravel(), allow_fill=True).reshape(shape[::-1]).T
            out[f] = pd.DataFrame(wide, index=index.copy(), columns=columns.copy(), dtype=wide.dtype, copy=False)
        else:  # 可空布尔、字符串：和 pivot 一样每个代码一列扩展数组
            array = values.array
            wide = pd.DataFrame({j: array.take(source[:, j], allow_fill=True) for j in range(shape[1])},
                                index=index.copy(), copy=False)
            wide.columns = columns.copy()
            out[f] = wide
    return out
