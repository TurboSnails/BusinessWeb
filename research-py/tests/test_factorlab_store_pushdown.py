"""read_prices / load_panel 下推读取：与旧实现逐位一致，且锁箱行在读文件时就被挡掉。

_old_read_prices / _old_load_panel 是提交 45b1918d 里 factorlab/store.py 的原实现，只作对照。
"""

from __future__ import annotations

import numpy as np
import pandas as pd
import pyarrow.parquet as pq
import pytest

from factorlab import store


def _old_read_prices(market, columns=None, start=None, end=None, *, raw=False):
    cols = None if columns is None else sorted(set(["date", "code", *columns]))
    df = pd.read_parquet(store.market_dir(market) / "prices.parquet", columns=cols)
    if start is not None:
        df = df[df["date"] >= pd.Timestamp(start)]
    if end is not None:
        df = df[df["date"] <= pd.Timestamp(end)]
    if not raw:
        cut = store.lockbox_start(market)
        if cut is not None:
            df = df[df["date"] < cut]
    return df


def _old_load_panel(market, fields, start=None, end=None, *, raw=False):
    df = _old_read_prices(market, fields, start, end, raw=raw)
    return {f: df.pivot(index="date", columns="code", values=f).sort_index() for f in fields}


FIELDS = ["close_adj", "limit_up", "src", "n", "flag", "when", "obj_flag", "grade"]
# 交易日故意留出周末；2023-11-01 起是 cn 的锁箱
DAYS = pd.to_datetime(["2023-10-26", "2023-10-27", "2023-10-30", "2023-10-31", "2023-11-01", "2024-06-03"])


def _long(codes=("600002", "000001", "600000", "300001"), seed=0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    rows = [(d, c) for c in codes for d in DAYS if rng.random() > 0.2]
    rows.append((DAYS[-1], "688999"))  # 只在锁箱里出现的代码：默认读取时不能变成一列空列
    rows = [rows[i] for i in rng.permutation(len(rows))]
    n = len(rows)

    def holes(values):
        return [None if rng.random() < 0.3 else v for v in values]

    return pd.DataFrame({
        "date": pd.to_datetime([d for d, _ in rows]),
        "code": pd.array([c for _, c in rows], dtype="string"),
        "close_adj": np.where(rng.random(n) < 0.2, np.nan, rng.random(n)),
        "limit_up": pd.array(holes(rng.random(n) < 0.5), dtype="boolean"),
        "src": np.array(holes(["a"] * n), dtype=object),
        "n": rng.integers(0, 9, n),
        "flag": rng.random(n) < 0.5,
        "when": pd.to_datetime(holes(list(DAYS[rng.integers(0, len(DAYS), n)]))),
        # 全表有空值、但切出来的子集可能没有：dtype 不能因此从 object 变成 bool
        "obj_flag": np.array([None if d == DAYS[0] else True for d, _ in rows], dtype=object),
        "grade": pd.Categorical(holes(["x"] * n), categories=["y", "x", "unused"]),
    })


@pytest.fixture
def data_root(tmp_path, monkeypatch):
    monkeypatch.setenv("FACTORLAB_DATA", str(tmp_path / "data"))
    return tmp_path / "data"


def _put(df: pd.DataFrame, row_group_size=5) -> None:
    """直接写 parquet：重复键、分类列这些情形过不了 write_prices 的校验。"""
    df.to_parquet(store.market_dir("cn") / "prices.parquet", index=False, row_group_size=row_group_size)


RANGES = [
    (None, None),
    ("2023-10-27", None),
    (None, "2023-10-30"),
    ("2023-10-28", "2023-10-29"),   # 两端都在非交易日，结果为空
    ("2023-10-29", "2023-11-05"),   # 非交易日起止，跨锁箱
    ("2023-10-27", "2023-10-27"),
    ("2030-01-01", None),
    (None, "2000-01-01"),
]


def _same(new: pd.DataFrame, old: pd.DataFrame) -> None:
    pd.testing.assert_frame_equal(new, old, check_exact=True, check_index_type=True, check_column_type=True,
                                  check_categorical=True, check_freq=True)
    assert type(new.index) is type(old.index)
    assert type(new.columns) is type(old.columns)


def _same_panel(new: dict, old: dict) -> None:
    assert list(new) == list(old)
    for f in old:
        _same(new[f], old[f])
        if old[f].dtypes.map(lambda t: t == np.float64).all() and old[f].size:
            # 内存布局会影响沿轴求和的末位
            assert new[f].to_numpy().flags["C_CONTIGUOUS"] == old[f].to_numpy().flags["C_CONTIGUOUS"]


@pytest.mark.parametrize("raw", [False, True])
@pytest.mark.parametrize("start,end", RANGES)
def test_matches_old_implementation(data_root, start, end, raw):
    _put(_long())
    _same(store.read_prices("cn", start=start, end=end, raw=raw), _old_read_prices("cn", start=start, end=end, raw=raw))
    cols = ["src", "close_adj", "code"]
    _same(store.read_prices("cn", cols, start, end, raw=raw), _old_read_prices("cn", cols, start, end, raw=raw))
    _same_panel(store.load_panel("cn", FIELDS, start, end, raw=raw), _old_load_panel("cn", FIELDS, start, end, raw=raw))


@pytest.mark.parametrize("raw", [False, True])
def test_matches_old_without_categorical_column(data_root, raw):
    """真实数据没有分类列，走的是一次因子化那条路；整数、布尔列在无缺格与有缺格时 dtype 不同。"""
    fields = [f for f in FIELDS if f != "grade"]
    for codes in (("600000",), ("600002", "000001", "600000")):
        full = pd.DataFrame([(d, c) for c in codes for d in DAYS], columns=["date", "code"])
        df = _long(codes).iloc[: len(full)].reset_index(drop=True)
        full = full.iloc[: len(df)]
        dense = df.assign(date=full["date"].to_numpy(), code=pd.array(full["code"], dtype="string"))
        for frame in (_long(codes), dense):
            _put(frame.drop(columns="grade"))
            for start, end in RANGES:
                _same_panel(store.load_panel("cn", fields, start, end, raw=raw),
                            _old_load_panel("cn", fields, start, end, raw=raw))


def test_single_code_dense_grid_keeps_int_and_bool(data_root):
    df = pd.DataFrame({"date": DAYS[:4], "code": pd.array(["600000"] * 4, dtype="string"),
                       "n": [1, 2, 3, 4], "flag": [True, False, True, False]})
    _put(df)
    new = store.load_panel("cn", ["n", "flag"])
    _same_panel(new, _old_load_panel("cn", ["n", "flag"]))
    assert new["n"].dtypes.iloc[0] == np.int64 and new["flag"].dtypes.iloc[0] == bool


@pytest.mark.parametrize("raw", [False, True])
def test_categorical_code_keeps_unused_categories(data_root, raw):
    df = _long()
    df["code"] = pd.Categorical(df["code"], categories=["zzz", *sorted(df["code"].unique())])
    _put(df)
    for start, end in RANGES:
        _same(store.read_prices("cn", start=start, end=end, raw=raw),
              _old_read_prices("cn", start=start, end=end, raw=raw))
        _same_panel(store.load_panel("cn", ["close_adj", "limit_up"], start, end, raw=raw),
                    _old_load_panel("cn", ["close_adj", "limit_up"], start, end, raw=raw))


def test_duplicate_keys_raise_with_the_key(data_root):
    df = _long()
    dup = df[df["date"] == DAYS[1]].iloc[:1]
    _put(pd.concat([df, dup], ignore_index=True))
    code = dup["code"].iloc[0]
    with pytest.raises(ValueError):
        _old_load_panel("cn", ["close_adj"])
    with pytest.raises(ValueError, match=rf"2023-10-27.*{code}"):
        store.load_panel("cn", ["close_adj"])
    # 长表读取本来就原样返回重复行
    _same(store.read_prices("cn"), _old_read_prices("cn"))
    # 重复键在请求区间之外时不影响
    _same_panel(store.load_panel("cn", ["close_adj"], start="2023-10-30"),
                _old_load_panel("cn", ["close_adj"], start="2023-10-30"))


def test_empty_fields_and_unknown_field(data_root):
    _put(_long())
    assert store.load_panel("cn", []) == {}
    with pytest.raises(Exception) as old:
        _old_load_panel("cn", ["nope"])
    with pytest.raises(type(old.value)):
        store.load_panel("cn", ["nope"])


@pytest.mark.parametrize("call", [
    lambda: store.read_prices("cn", ["close_adj"]),
    lambda: store.load_panel("cn", ["close_adj", "limit_up"]),
])
def test_lockbox_rows_never_leave_the_reader(data_root, monkeypatch, call):
    """除了只取 date 一列的行号扫描，读出来的任何表都不含锁箱日期。"""
    _put(_long())
    cut = store.lockbox_start("cn")
    seen = []

    def spy(owner, name):
        real = getattr(owner, name)

        def wrapped(*a, **k):
            out = real(*a, **k)
            frame = out if isinstance(out, pd.DataFrame) else out.to_pandas()
            if set(frame.columns) != {"date"}:
                seen.append(frame["date"].max())
            return out

        monkeypatch.setattr(owner, name, wrapped)

    spy(pd, "read_parquet")
    spy(pq, "read_table")
    spy(pq.ParquetFile, "read_row_group")
    call()
    assert seen and all(d < cut for d in seen)


# ---------------------------------------------------------------- 真实数据子集（有 factor-data 才跑）
REAL_START, REAL_END = "2023-01-01", "2023-03-31"


@pytest.mark.parametrize("market,fields", [
    ("cn", ["close_adj", "amount", "limit_up", "is_suspended", "industry"]),
    ("hk", ["close_adj", "amount", "src"]),
    ("us", ["close_adj", "volume", "is_suspended"]),
])
def test_real_subset_matches_pivot(monkeypatch, market, fields):
    monkeypatch.setenv("FACTORLAB_DATA", str(store.DEFAULT_ROOT))
    path = store.DEFAULT_ROOT / market / "prices.parquet"
    if not path.exists():
        pytest.skip(f"没有 {market} 的 factor-data")
    cut = store.lockbox_start(market)
    assert cut is None or pd.Timestamp(REAL_END) < cut
    # 对照也只读这个窗口：旧实现整表读入会把锁箱行带进内存
    want = pd.read_parquet(path, columns=sorted(["date", "code", *fields]),
                           filters=[("date", ">=", pd.Timestamp(REAL_START)), ("date", "<=", pd.Timestamp(REAL_END))])
    got = store.read_prices(market, fields, REAL_START, REAL_END)
    pd.testing.assert_frame_equal(got.reset_index(drop=True), want, check_exact=True)
    panel = store.load_panel(market, fields, REAL_START, REAL_END)
    _same_panel(panel, {f: want.pivot(index="date", columns="code", values=f).sort_index() for f in fields})
