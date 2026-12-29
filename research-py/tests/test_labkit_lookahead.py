"""前视检查：五种故意前视必须拦下，正常与带种子随机的策略不得误报（design 第 3 节，B5、C2）。"""

from __future__ import annotations

import sys
from dataclasses import fields
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

import labkit_cases
from labkit_cases import CLEAN, LEAKY, study_raw, write_study
from labkit import lookahead
from labkit.errors import EXIT_REFUSED, LabError, LookaheadError
from labkit.lookahead import (LookaheadReport, ReplayCrashed, _halt_days, check_strategy_source, check_study, parse_notes,
                              pick_cuts, poison, truncate)
from labkit.types import KnownAt

CLOSE = pd.Timedelta(16, unit="h")


@pytest.mark.parametrize("case", LEAKY)
def test_leaky_study_is_caught_B5(case, tmp_path):
    report = check_study(write_study(tmp_path, case), study_raw(), cuts=2)
    assert report.status == "lookahead", report
    assert pd.Timestamp("2020-01-01") <= pd.Timestamp(report.first_bad_date) <= pd.Timestamp("2021-06-30")
    expected = {"full_sample_zscore": ("field", "z"), "centered_window": ("field", "ma"), "bfill": ("field", "filled"),
                "shift_minus_one": ("field", "signal")}.get(case, ("decision", "decide"))
    assert (report.what, report.name) == expected


@pytest.mark.parametrize("case", CLEAN)
def test_honest_study_passes_C2(case, tmp_path):
    report = check_study(write_study(tmp_path, case), study_raw(), cuts=2)
    assert report.status == "pass" and report.first_bad_date is None and len(report.cuts) == 4


def test_big_tables_run_fewer_replays_at_once_with_the_same_answer(tmp_path, monkeypatch):
    raw = study_raw()
    size = sum(int(t.memory_usage().sum()) for t in raw.values())
    assert [lookahead._fit_in_memory(raw, 10 * size * k) for k in (0.1, 1, 2, 9)] == [1, 1, 2, 9]
    study = write_study(tmp_path, "momentum")
    usual = check_study(study, raw, cuts=1)
    monkeypatch.setattr(lookahead, "_fit_in_memory", lambda _: 1)
    assert check_study(study, raw, cuts=1) == usual


def test_global_random_is_nondeterministic_not_lookahead_C2(tmp_path):
    report = check_study(write_study(tmp_path, "global_random"), study_raw(), cuts=2)
    assert report.status == "nondeterministic" and report.first_bad_date is not None


def test_crash_is_reported_separately_without_leaking_numbers(tmp_path):
    with pytest.raises(ReplayCrashed, match="RuntimeError.*study_def.py") as e:
        check_study(write_study(tmp_path, "crash"), study_raw(), cuts=2)
    assert "12345" not in str(e.value) and "不是前视" in str(e.value)
    assert isinstance(e.value, LabError) and not isinstance(e.value, LookaheadError)


def test_asking_the_view_for_tomorrow_is_lookahead(tmp_path):
    path = write_study(tmp_path, "seeded_random")
    text = path.read_text(encoding="utf-8")
    path.write_text(text.replace('        return Decision({view.assets',
                                 '        view.history("close", 1, end=view.date + pd.offsets.BDay())\n        return Decision({view.assets'),
                    encoding="utf-8")
    report = check_study(path, study_raw(), cuts=1)
    assert (report.status, report.what, report.first_bad_date) == ("lookahead", "decision", "2020-03-31")


def test_midnight_feature_does_not_trip_the_check_N5(tmp_path):
    """只有日期的公告当天不可见：检查通过，且策略当天确实没读到。"""
    path = write_study(tmp_path, "momentum")
    text = path.read_text(encoding="utf-8")
    text = text.replace('''return make_panel(raw, extra={"vol"''', '''news = raw["news"].rename(columns={"date": "available_at"})
    return make_panel(raw, features={"news": Feature(news)}, extra={"vol"''')
    text = text.replace('''    fields = ("close", "vol")
''', '''    fields, features = ("close", "vol"), ("news",)
''').replace('''        px = view.history("close", 21)
''', '''        if (view.feature("news")["available_at"] >= view.date).any():
            raise RuntimeError("当天的公告提前可见")
        px = view.history("close", 21)
''').replace('raw_time={"px": "date"}', 'raw_time={"px": "date", "news": "date"}')
    path.write_text(text, encoding="utf-8")
    raw = study_raw()
    raw["news"] = pd.DataFrame({"date": raw["px"]["date"], "x": np.arange(len(raw["px"]), dtype=float)})
    assert check_study(path, raw, cuts=1).status == "pass"


def test_report_has_no_numbers_about_performance_C5():
    assert [f.name for f in fields(LookaheadReport)] == ["status", "first_bad_date", "what", "name", "cut", "cuts", "notes"]


def test_parent_process_never_imports_the_study(tmp_path):
    path = write_study(tmp_path, "momentum")
    before = set(sys.modules)
    check_study(path, study_raw(), cuts=0)
    assert not any("study_def" in m for m in set(sys.modules) - before)
    assert [p.name for p in tmp_path.iterdir()] == ["study_def.py"]          # 不在研究目录里留缓存


def test_every_raw_table_needs_a_time_column(tmp_path):
    raw = study_raw()
    raw["extra_table"] = pd.DataFrame({"x": [1.0]})
    with pytest.raises(ValueError, match="extra_table"):
        check_study(write_study(tmp_path, "momentum"), raw, cuts=1)


# ---------------------------------------------------------------- 切点、截断、毒化
def test_cuts_are_decision_days_first_last_and_spread():
    days = list(pd.date_range("2000-01-31", periods=100, freq="ME"))
    cuts = pick_cuts(days, 8)
    assert len(cuts) == 10 and cuts[0] == days[0] and cuts[-1] == days[-1] and set(cuts) <= set(days)
    gaps = np.diff([days.index(c) for c in cuts])
    assert gaps.min() >= 10 and gaps.max() <= 12
    assert pick_cuts(days[:3], 8) == days[:3]


def test_truncate_keeps_calendar_and_rows_known_by_the_close():
    raw = {"px": pd.DataFrame({"date": pd.to_datetime(["2024-01-02", "2024-01-03"]), "A": [1.0, 2.0]}),
           "news": pd.DataFrame({"at": pd.to_datetime(["2024-01-02 15:00", "2024-01-02 18:00"]), "x": [1.0, 2.0]}),
           "calendar": pd.DataFrame({"date": pd.to_datetime(["2024-01-02", "2024-01-03"])})}
    got = truncate(raw, {"px": "date", "news": "at"}, pd.Timestamp("2024-01-02"), CLOSE)
    assert got["px"]["A"].tolist() == [1.0] and got["news"]["x"].tolist() == [1.0] and len(got["calendar"]) == 2


def long_table() -> pd.DataFrame:
    days = pd.bdate_range("2024-01-01", periods=30)
    rng = np.random.default_rng(0)
    t = pd.DataFrame([(d, a, i) for d in days for i, a in enumerate("XYZ")], columns=["date", "asset", "asset_id"])
    t["px"] = rng.uniform(10, 20, len(t))
    t["volume"] = rng.integers(1000, 9000, len(t))
    t["tier"] = np.where(rng.random(len(t)) > 0.5, "a", "b")
    t["halted"] = rng.random(len(t)) > 0.8
    t.loc[t["halted"], "px"] = np.nan
    return t


def test_poison_changes_only_the_future_and_keeps_shape():
    t = long_table()
    cut = pd.Timestamp("2024-01-19")
    got = poison({"t": t}, {"t": "date"}, cut, CLOSE, seed=1, factor=2.0)["t"]
    past, future = t["date"] <= cut, t["date"] > cut
    assert got[past].equals(t[past])
    assert (got.dtypes == t.dtypes).all() and got["px"].isna().equals(t["px"].isna())
    assert got[["date", "asset", "asset_id"]].equals(t[["date", "asset", "asset_id"]])       # 主键不动，透视不会撞重复
    assert sorted(got.loc[future, "px"].dropna()) == pytest.approx(sorted(t.loc[future, "px"].dropna() * 2))
    assert sorted(got.loc[future, "volume"]) == sorted(t.loc[future, "volume"])              # 整数、文字只换次序
    assert sorted(got.loc[future, "tier"]) == sorted(t.loc[future, "tier"])
    for c in ("px", "volume", "tier"):
        assert not got.loc[future, c].equals(t.loc[future, c])
    assert t.equals(long_table())                                                            # 不改传入的表


def test_poison_keeps_ohlc_order_when_nothing_is_missing():
    days = pd.bdate_range("2024-01-01", periods=40)
    low = np.random.default_rng(0).uniform(5, 50, 40)
    t = pd.DataFrame({"date": days, "low": low, "high": low + 1.0})
    got = poison({"t": t}, {"t": "date"}, days[10], CLOSE, seed=1, factor=0.5)["t"]
    assert (got["high"] > got["low"]).all() and not got["low"].equals(t["low"])


# ---------------------------------------------------------------- 静态检查
def lint(tmp_path: Path, text: str) -> list[str]:
    p = tmp_path / "strategy.py"
    p.write_text(text, encoding="utf-8")
    return check_strategy_source(p)


@pytest.mark.parametrize("line, word", [
    ("import factorlab.store as st\nX = st.load_panel", "factorlab"),
    ("from labkit.inputs import load_prices\nX = load_prices", "labkit.inputs"),
    ("import akshare", "akshare"),
    ("import pandas as pd\ndef f(): return pd.read_csv('x')", "read_csv"),
    ("def f(): return open('x').read()", "open"),
    ("from pathlib import Path\ndef f(): return Path('x').read_text()", "read_text"),
    ("import numpy as np\ndef f(): return np.load('x')", "np.load"),
    ("import numpy as np\ndef f(): return np.random.random()", "np.random.random"),
    ("import numpy as np\ndef f(): return np.random.default_rng()", "default_rng"),
    ("import random\ndef f(): return random.random()", "random"),
    ("from numpy.random import rand", "numpy.random"),
    ("import pandas as pd\ndef f(): return pd.Timestamp.now()", "now"),
    ("import pyarrow.parquet as pq\ndef f(): return pq.read_table('x')", "pyarrow"),
    ("import duckdb\ndef f(): return duckdb.sql('x')", "duckdb"),
    ("import pickle\ndef f(): return pickle.loads(b'')", "pickle"),
    ("import polars as pl\ndef f(): return pl.scan_parquet('x')", "polars"),
    ("import subprocess\ndef f(): return subprocess.run('x')", "subprocess"),
    ("import pandas as pd\ndef f(): return pd.HDFStore('x')", "HDFStore"),
])
def test_static_check_flags(tmp_path, line, word):
    problems = lint(tmp_path, line)
    assert problems and word in problems[-1] and problems[-1].startswith("第 ")


def test_static_check_allows_parse_to_read_files(tmp_path):
    """study_def.py 的 parse 本来就要读文件，只豁免它和只被它用到的函数。"""
    text = '''
import json
import pandas as pd
from labkit.types import StudySpec

def _read(p):
    return json.loads(p.read_text())

def parse(paths):
    return {"px": pd.read_csv(paths["px"]), "x": _read(paths["x"])}

class S:
    def decide(self, view, state):
        return view.rng().random()

SPEC = StudySpec(parse=parse, strategy=S)
'''
    assert lint(tmp_path, text) == []
    leaked = text.replace("return view.rng().random()", "return _read(state)")
    assert any("read_text" in p for p in lint(tmp_path, leaked))


@pytest.mark.parametrize("case", ["momentum", "seeded_random"])
def test_static_check_passes_clean_studies(case, tmp_path):
    assert check_strategy_source(write_study(tmp_path, case)) == []


def test_static_check_flags_global_random_study(tmp_path):
    assert any("np.random.random" in p for p in check_strategy_source(write_study(tmp_path, "global_random")))


def test_lookahead_error_exit_code():
    assert LookaheadError.exit_code == EXIT_REFUSED


# ================================================================ 审查 R1
SIGNAL = '''

class Strategy(Base):
    fields = ("s",)

    def decide(self, view, state):
        return Decision({"A": 1.0} if view.last("s")["A"] > 0 else {})
'''
PLAIN = '''
def build_panel(raw):
    close = raw["px"].set_index("date")
    return make_panel(raw, extra={"s": close.pct_change()})
'''


def custom_study(folder: Path, body: str, **swaps: str) -> Path:
    """用样例的头尾拼一项研究；swaps 替换尾部 StudySpec 里的参数。"""
    original = {"raw_time": 'raw_time={"px": "date"}', "cash": "cash=zero_cash(panel.calendar)",
                "benchmark": "benchmark=lambda panel: {}", "parse": "parse=lambda paths: {}"}
    tail = labkit_cases._TAIL
    for name, value in swaps.items():
        assert original[name] in tail
        tail = tail.replace(original[name], f"{name}={value}")
    path = folder / "study_def.py"
    path.write_text(labkit_cases._HEAD + "from labkit.types import KnownAt\n" + body + tail, encoding="utf-8")
    return path


BFILL = '''
def build_panel(raw):
    close = raw["px"].set_index("date")
    return Panel(calendar=pd.DatetimeIndex(raw["calendar"]["date"]), close=close.bfill(),
                 meta=PanelMeta(basis="total", ccy="USD", tz="America/New_York"), extra={"s": close.ffill().pct_change()})
''' + SIGNAL


@pytest.mark.parametrize("long", [False, True], ids=["宽表", "长表"])
def test_backfilled_valuation_price_is_caught_even_if_undeclared_R1(tmp_path, long):
    """回填只在停牌当天切才露馅，而停牌日都不是决策日：检查要自己把切点放到停牌日上。"""
    raw, body = study_raw(), BFILL
    halted = raw["px"]["date"].isin(pd.to_datetime(["2020-07-15", "2020-07-16", "2021-02-10"]))
    raw["px"].loc[halted, "A"] = np.nan
    if long:                                                                    # 停牌的行整行没有，代码列不是数值
        raw["px"] = raw["px"].melt("date", var_name="asset", value_name="p").dropna()
        body = body.replace('raw["px"].set_index("date")', 'raw["px"].pivot(index="date", columns="asset", values="p")')
    report = check_study(custom_study(tmp_path, body), raw, cuts=0)
    assert (report.status, report.what, report.name, report.first_bad_date) == ("lookahead", "field", "close", "2020-07-15")
    honest = body.replace("close=close.bfill()", "close=close")
    report = check_study(custom_study(tmp_path, honest), raw, cuts=0)
    assert report.status == "pass" and report.cuts == ("2020-03-31", "2020-07-15", "2021-02-10", "2021-06-30")


def test_halt_days_in_long_tables_follow_the_asset_not_an_integer_column_R1():
    """成交量也是整数、同一天里也不重复，不能被当成资产代码；上市前与退市后不算停牌。"""
    days = pd.bdate_range("2024-01-01", periods=8)
    rows = [(d, 10_000 * i + k, a, 1.0) for i, d in enumerate(days) for k, a in enumerate("XYZ")
            if not (a == "X" and i in (3, 4)) and not (a == "Y" and i < 2) and not (a == "Z" and i > 5)]
    table = pd.DataFrame(rows, columns=["date", "volume", "asset", "px"])
    assert list(_halt_days(table, "date", days)) == [days[3]]
    table.loc[(table["asset"] == "Z") & (table["date"] == days[1]), "px"] = np.nan
    assert set(_halt_days(table, "date", days)) == {days[1], days[3]}


MONTHLY = pd.DataFrame({"month": pd.date_range("2020-01-31", periods=17, freq="ME"), "r": 0.02})


def test_a_monthly_table_does_not_take_the_place_of_real_halts(tmp_path):
    """复核 N2：月度表没有行的日子不是停牌，不能占掉补加的切点。"""
    raw = {**study_raw(), "rate": MONTHLY}
    raw["px"].loc[raw["px"]["date"].isin(pd.to_datetime(["2020-07-15", "2021-02-10"])), "A"] = np.nan
    assert list(_halt_days(MONTHLY, "month", pd.DatetimeIndex(raw["calendar"]["date"]))) == []
    report = check_study(custom_study(tmp_path, BFILL, raw_time='{"px": "date", "rate": "month"}'), raw, cuts=0)
    assert (report.status, report.name, report.first_bad_date) == ("lookahead", "close", "2020-07-15")


def test_each_table_gets_its_own_halt_cuts(tmp_path):
    raw = study_raw()
    raw["other"] = raw["px"].copy()
    raw["px"].loc[raw["px"]["date"] == "2020-07-15", "A"] = np.nan
    raw["other"].loc[raw["other"]["date"].isin(pd.to_datetime(["2020-04-15", "2021-05-12"])), "A"] = np.nan
    report = check_study(custom_study(tmp_path, BFILL, raw_time='{"px": "date", "other": "date"}'), raw, cuts=0)
    assert (report.status, report.name, report.first_bad_date) == ("lookahead", "close", "2020-07-15")


def test_days_missing_for_the_whole_table(tmp_path):
    """复核 N4：整张行情表都缺的日子，没有前视的研究不能报错；用了回填的照样要抓到。"""
    raw = study_raw()
    raw["px"] = raw["px"][~raw["px"]["date"].isin(pd.to_datetime(["2020-07-15", "2021-02-10"]))]
    fill = 'close = raw["px"].set_index("date").reindex(pd.DatetimeIndex(raw["calendar"]["date"]))'
    honest = BFILL.replace('close = raw["px"].set_index("date")', fill).replace("close=close.bfill()", "close=close")
    assert check_study(custom_study(tmp_path, honest), raw, cuts=0).status == "pass"
    strict = honest.replace("    return Panel(", '    assert raw["px"]["date"].max() != pd.Timestamp("2020-07-14"), "行情没到"\n    return Panel(')
    report = check_study(custom_study(tmp_path, strict), raw, cuts=0)
    assert report.status == "pass" and any("2020-07-15" in n and "跳过" in n for n in report.notes)
    leaky = honest.replace("close=close,", "close=close.bfill(limit=1),")
    report = check_study(custom_study(tmp_path, leaky), raw, cuts=0)
    assert (report.status, report.name, report.first_bad_date) == ("lookahead", "close", "2020-07-15")


def test_halts_outside_the_decisions_do_not_hide_the_ones_inside(tmp_path):
    """第三轮复核 M1：首个决策日之前的单只停牌，不能让区间内整天断数的日子被丢掉。"""
    raw = study_raw()
    raw["px"].loc[raw["px"]["date"] == "2020-02-12", "A"] = np.nan
    raw["px"] = raw["px"][~raw["px"]["date"].isin(pd.to_datetime(["2020-07-15", "2021-02-10"]))]
    leaky = BFILL.replace('close = raw["px"].set_index("date")', 'close = raw["px"].set_index("date").reindex(pd.DatetimeIndex(raw["calendar"]["date"]))')
    report = check_study(custom_study(tmp_path, leaky), raw, cuts=0)
    assert report.status == "lookahead" and "2020-07-15" in report.cuts


def test_monthly_series_inside_a_daily_long_table_is_not_a_halt():
    """第三轮复核 M2：同一张长表里的月频序列，每次更新都不是停牌。"""
    days = pd.bdate_range("2024-01-01", periods=80)
    rows = [(d, "PX", 1.0) for i, d in enumerate(days) if i not in (30, 31)] + [(d, "RATE", 2.0) for d in days[::20]]
    table = pd.DataFrame(rows, columns=["date", "asset", "value"])
    assert list(_halt_days(table, "date", days)) == [days[30]]


def test_no_extra_cut_when_one_already_falls_on_a_halt_R1(tmp_path):
    raw = study_raw()
    raw["px"].loc[raw["px"]["date"].isin(pd.to_datetime(["2020-07-15", "2021-06-30"])), "A"] = np.nan
    report = check_study(custom_study(tmp_path, BFILL.replace("close.bfill()", "close")), raw, cuts=0)
    assert report.status == "pass" and report.cuts == ("2020-03-31", "2021-06-30")


@pytest.mark.parametrize("name, swap", [
    ("cash", {"cash": 'zero_cash(panel.calendar) + float(panel.close["A"].pct_change().mean())'}),
    ("benchmark", {"benchmark": "lambda panel: {panel.calendar[0]: "
                                "{(panel.close.iloc[-1] / panel.close.iloc[0]).idxmin(): 1.0}}"}),
])
def test_future_in_cash_or_benchmark_is_caught_and_named_R1(name, swap, tmp_path):
    report = check_study(custom_study(tmp_path, PLAIN + SIGNAL, **swap), study_raw(), cuts=2)
    assert (report.status, report.what, report.name) == ("lookahead", "input", name)
    assert report.first_bad_date == "2020-01-01"


def test_future_in_terminations_is_caught_and_named_R1(tmp_path):
    """转现金比例由全样本价格算出：终止当天之后的数据改了，之前的终止表跟着变。"""
    body = '''
def build_panel(raw):
    close = raw["px"].set_index("date")
    ends = pd.DataFrame({"asset": ["B"], "last_bar": pd.to_datetime(["2020-05-01"]), "ratio": [close["A"].iloc[-1] / 100],
                         "available_at": pd.to_datetime(["2020-05-01 15:00"])})
    return make_panel(raw, terminations=ends, extra={"s": close.pct_change()})
''' + SIGNAL
    report = check_study(custom_study(tmp_path, body), study_raw(), cuts=2)
    assert (report.status, report.what, report.name) == ("lookahead", "input", "terminations")
    assert report.first_bad_date == "2020-05-01"


def test_terminations_are_matched_by_asset_not_by_row_R1(tmp_path):
    """多出来的一条排在最前面：报它自己的日期，不能因为后面的行错位就报成别人的。"""
    body = '''
def build_panel(raw):
    close = raw["px"].set_index("date")
    rows = [("B", "2020-05-01", 1.0, "2020-05-01 15:00")]
    if len(close) >= 400:
        rows.insert(0, ("A", "2021-02-01", 1.0, "2021-02-02 15:00"))
    ends = pd.DataFrame(rows, columns=["asset", "last_bar", "ratio", "available_at"])
    ends[["last_bar", "available_at"]] = ends[["last_bar", "available_at"]].apply(pd.to_datetime)
    return make_panel(raw, terminations=ends, extra={"s": close.pct_change()})
''' + SIGNAL
    report = check_study(custom_study(tmp_path, body), study_raw(), cuts=0)
    assert (report.what, report.name, report.first_bad_date) == ("input", "terminations", "2021-02-02")


def test_terminations_not_yet_known_are_not_compared_R1(tmp_path):
    body = '''
def build_panel(raw):
    close = raw["px"].set_index("date")
    last = close.index[-1]
    ends = pd.DataFrame({"asset": ["B"], "last_bar": [last], "ratio": [1.0], "available_at": [last + pd.Timedelta(days=1)]})
    return make_panel(raw, terminations=ends, extra={"s": close.pct_change()})
''' + SIGNAL
    assert check_study(custom_study(tmp_path, body), study_raw(), cuts=1).status == "pass"


@pytest.mark.parametrize("calendar", [
    lambda c: c.assign(ret_next=1.0), lambda c: c.set_index("date"), lambda c: c.assign(date=np.arange(float(len(c)))),
], ids=["多一列", "日期在索引里", "不是日期"])
def test_calendar_table_holds_dates_only_R1(calendar, tmp_path):
    raw = study_raw()
    raw["calendar"] = calendar(raw["calendar"])
    with pytest.raises(ValueError, match="calendar.*一列日期.*另"):
        check_study(write_study(tmp_path, "momentum"), raw, cuts=1)


NEWS = '''
def build_panel(raw):
    close = raw["px"].set_index("date")
    s = raw["ann"].set_index("ann_date")["x"].reindex(close.index).ffill()
    return make_panel(raw, extra={"s": pd.DataFrame({"A": s, "B": s})})
''' + SIGNAL


def with_news(shift_days: int = 0) -> dict[str, pd.DataFrame]:
    raw = study_raw()
    days = raw["px"]["date"].iloc[20:]
    x = np.random.default_rng(1).normal(size=len(days))
    return {**raw, "ann": pd.DataFrame({"ann_date": days.to_numpy() + pd.Timedelta(shift_days, unit="D"), "x": x})}


def test_date_only_announcements_used_the_same_day_are_caught_R1(tmp_path):
    rule = '{"px": KnownAt("date", "close"), "ann": KnownAt("ann_date", "next_session")}'
    report = check_study(custom_study(tmp_path, NEWS, raw_time=rule), with_news(), cuts=2)
    assert (report.status, report.what, report.name) == ("lookahead", "field", "s")
    honest = NEWS.replace("ffill()", "ffill().shift(1)")
    report = check_study(custom_study(tmp_path, honest, raw_time=rule), with_news(), cuts=2)
    assert report.status == "pass" and report.notes == ()


def test_plain_column_name_with_dates_off_the_calendar_gets_a_note_R1(tmp_path):
    """只写列名等于「收盘即知」。周末也有日期的，多半是公告日期：照常检查，另给提醒。"""
    body = NEWS.replace('set_index("ann_date")["x"]', 'groupby("ann_date")["x"].last()')
    both = '{"px": "date", "ann": "ann_date"}'
    report = check_study(custom_study(tmp_path, body, raw_time=both), with_news(shift_days=1), cuts=1)
    assert len(report.notes) == 1 and "ann" in report.notes[0] and 'KnownAt("ann_date", "next_session")' in report.notes[0]
    assert check_study(custom_study(tmp_path, body, raw_time=both), with_news(), cuts=1).notes == ()


def test_unknown_rule_in_raw_time_is_refused_R1(tmp_path):
    with pytest.raises(ValueError, match="px.*next_day"):
        check_study(custom_study(tmp_path, PLAIN + SIGNAL, raw_time='{"px": KnownAt("date", "next_day")}'), study_raw(), cuts=1)


def test_next_session_hides_the_midnight_row_of_the_cut_day_R1():
    at = pd.to_datetime(["2024-01-01", "2024-01-02", "2024-01-02 15:00", "2024-01-02 18:00", "2024-01-03"], format="mixed")
    raw = {"t": pd.DataFrame({"at": at, "x": [1.0, 2.0, 3.0, 4.0, 5.0]})}
    cut = pd.Timestamp("2024-01-02")

    def kept(known):
        return truncate(raw, {"t": known}, cut, CLOSE)["t"]["x"].tolist()
    assert kept(KnownAt("at", "next_session")) == [1.0, 3.0]                   # 带时刻的按时刻算，与 rule 无关
    assert kept(KnownAt("at", "close")) == kept("at") == [1.0, 2.0, 3.0]
    got = poison(raw, {"t": KnownAt("at", "next_session")}, cut, CLOSE, seed=1, factor=2.0)["t"]["x"]
    assert got.iloc[[0, 2]].tolist() == [1.0, 3.0] and sorted(got.iloc[[1, 3, 4]]) == [4.0, 8.0, 10.0]


PARSE = '''
import pandas as pd
from labkit.types import StudySpec

def _scale(c):
    return (c - c.mean()) / c.rolling(9).std()

def parse(paths):
    c = pd.read_csv(paths["px"])
    return {"z": _scale(c)}

class S:
    def decide(self, view, state):
        return view.history("close", 5).pct_change().mean()

SPEC = StudySpec(parse=parse, strategy=S)
'''


def test_cross_row_work_in_parse_is_a_note_not_a_problem_R1(tmp_path):
    assert lint(tmp_path, PARSE) == []
    notes = parse_notes(tmp_path / "strategy.py")
    assert [n.split("：")[0] for n in notes] == ["第 6 行"]
    assert all(w in notes[0] for w in ("mean", "rolling", "std", "build_panel"))
    inline = PARSE.replace("StudySpec(parse=parse", "StudySpec(parse=lambda p: _scale(p).ffill()")
    lint(tmp_path, inline)
    assert [n.split("：")[0] for n in parse_notes(tmp_path / "strategy.py")] == ["第 6 行", "第 16 行"]
    lint(tmp_path, PARSE.replace("_scale(c)}", "c}"))
    assert parse_notes(tmp_path / "strategy.py") == []


def test_check_study_carries_parse_notes_R1(tmp_path):
    path = custom_study(tmp_path, PLAIN + SIGNAL, parse="lambda paths: {k: v.shift(1) for k, v in paths.items()}")
    report = check_study(path, study_raw(), cuts=0)
    assert report.status == "pass" and len(report.notes) == 1 and "shift" in report.notes[0]


def test_swallowed_lookahead_error_is_still_reported_R1(tmp_path):
    body = '''
def build_panel(raw):
    return make_panel(raw)


class Strategy(Base):
    def decide(self, view, state):
        try:
            view.history("close", 1, end=view.date + pd.offsets.BDay())
        except Exception:
            return Decision({"B": 1.0})
        return Decision({"A": 1.0})
'''
    report = check_study(custom_study(tmp_path, body), study_raw(), cuts=0)
    assert (report.status, report.what, report.first_bad_date) == ("lookahead", "decision", "2020-03-31")
