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


@pytest.fixture(scope="module")
def replay_snapshot(tmp_path_factory):
    path = write_study(tmp_path_factory.mktemp("replay-prefix"), "seeded_random")
    result = lookahead._replay(path, study_raw(), None, 1, lookahead.market_env())
    assert "crash" not in result
    return result


@pytest.mark.parametrize("name", ["fields", "features", "close_time", "raw_time", "expected", "lookahead_mode", "study_window"])
def test_replay_checks_declarations_and_timing_in_both_directions(replay_snapshot, name):
    base = replay_snapshot
    cut = pd.Timestamp("2020-03-31")
    # 即使目标仍相同，未来记录也不能改变策略读了哪些数据，或改变数据的可用时点。
    changes = {"fields": {**base["fields"], "other": base["fields"]["close"]},
               "features": {"news": base["terminations"]},
               "close_time": pd.Timedelta(15, unit="h"),
               "raw_time": {"px": KnownAt("date", "next_session")},
               "expected": "2020-04-30", "lookahead_mode": "full",
               "study_window": ("2020-04-01", "2021-06-29")}
    altered = {**base, name: changes[name]}
    for a, b in ((base, altered), (altered, base)):
        difference = lookahead._first_difference(a, b, cut)
        assert difference is not None and difference[1:] == ("input", name)
        assert difference[0] <= cut


def test_calendar_only_compares_history_and_equivalent_time_rules_match(replay_snapshot):
    base = replay_snapshot
    cut = pd.Timestamp("2020-03-31")
    days = base["calendar"]
    shorter = {**base, "calendar": days[days <= cut], "raw_time": {"px": KnownAt("date", "close")}}
    assert lookahead._first_difference(base, shorter, cut) is None
    changed = {**base, "calendar": days.delete(3)}
    assert lookahead._first_difference(base, changed, cut) == (days[3], "input", "calendar")


@pytest.mark.parametrize(("values", "replacement"), [
    (pd.Series([1e12, 0.03, np.nan]), 0.16),
    (pd.Series([0, 2**54, pd.NA], dtype="Int64"), 2**54 + 1),
])
def test_replay_does_not_hide_one_changed_observation(replay_snapshot, values, replacement):
    days = replay_snapshot["calendar"][:3]
    panel = values.set_axis(days).to_frame("A")
    altered = panel.copy()
    altered.iloc[1, 0] = replacement

    def snapshot(field):
        return {**replay_snapshot, "fields": {**replay_snapshot["fields"], "signal": field}}

    for first, second in ((panel, altered), (altered, panel)):
        assert lookahead._first_difference(snapshot(first), snapshot(second), days[0]) is None
        assert lookahead._first_difference(snapshot(first), snapshot(second), days[2]) == (days[1], "field", "signal")


def test_replay_tolerates_rounding_but_distinguishes_missing_and_zero():
    a = pd.Series([0.3, 1e12, np.nan, 0.0, np.nan])
    b = pd.Series([0.1 + 0.2, 1e12 + 0.01, np.nan, np.nan, 0.0])
    assert lookahead._differs(a, b).tolist() == [False, False, False, True, True]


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
    assert [f.name for f in fields(LookaheadReport)] == [
        "status", "first_bad_date", "what", "name", "cut", "cuts", "notes", "decision_dates"]
    assert lookahead.decision_dates({pd.Timestamp("2020-03-31"): {"SPY": 0.87}}) == {
        "first_call": "2020-03-31", "first_target": "2020-03-31"}
    assert LookaheadReport("lookahead").decision_dates is None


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


@pytest.mark.parametrize(("expression", "method"), [
    ("c.shift(periods=-1)", "shift"),
    ("c.diff(-1)", "diff"),
    ("c.pct_change(-1)", "pct_change"),
    ("c.bfill()", "bfill"),
    ('c.fillna(method="backfill")', "fillna"),
    ("c.shift([1, -2])", "shift"),
    ("c.rolling(3, center=True).mean()", "rolling"),
    ("c.interpolate()", "interpolate"),
    ('c.interpolate(method="time", limit_direction="forward")', "interpolate"),
    ('c.reindex(days, method="nearest")', "reindex"),
    ('c.reindex(index=days, method="bfill")', "reindex"),
    ('pd.merge_asof(c, data, on="date", direction="forward")', "merge_asof"),
    ('pd.merge_asof(c, data, direction="nearest")', "merge_asof"),
])
def test_parse_rejects_operations_that_read_later_rows(tmp_path, expression, method):
    source = PARSE.replace("(c - c.mean()) / c.rolling(9).std()", expression)
    assert any("parse" in issue and method in issue and "build_panel" in issue for issue in lint(tmp_path, source))


def test_parse_asof_alias_in_helper_respects_local_shadowing(tmp_path):
    source = PARSE.replace("import pandas as pd", "from pandas import merge_asof as align")
    source = source.replace("(c - c.mean()) / c.rolling(9).std()", 'align(c, c, direction="forward")')
    issues = lint(tmp_path, source)
    assert len(issues) == 1 and "merge_asof" in issues[0]
    assert lint(tmp_path, source.replace("def _scale(c):", "def _scale(c, align=other):")) == []


@pytest.mark.parametrize("expression", [
    'pd.merge_asof(c, data, direction="backward")',
    'c.reindex(days, method="ffill")',
    'c.reindex(columns=fields, method="nearest")',
    'c.interpolate(axis="columns")',
    'c.interpolate(method="pad")',
])
def test_parse_allows_past_alignment_and_column_only_operations(tmp_path, expression):
    assert lint(tmp_path, PARSE.replace("(c - c.mean()) / c.rolling(9).std()", expression)) == []


def test_parse_reachability_includes_constructor_alias_and_positional_argument(tmp_path):
    source = PARSE.replace("import StudySpec", "import StudySpec as Spec").replace("StudySpec(parse=parse", "Spec(parse")
    assert lint(tmp_path, source) == []
    issues = lint(tmp_path, source.replace("_scale(c)}", "c.shift(-1)}"))
    assert len(issues) == 1 and "shift" in issues[0]


def test_parse_allows_past_lags_column_operations_and_unused_helpers(tmp_path):
    source = PARSE.replace(
        "    return (c - c.mean()) / c.rolling(9).std()",
        '    return c.shift(periods=1).shift(periods=-1, axis=1).diff(-1, axis=1).bfill(axis="columns")'
        "\n\ndef _unused(c):\n    return c.shift(-1)",
    )
    assert lint(tmp_path, source) == []


@pytest.mark.parametrize(("imports", "parse"), [
    ("from helper import enrich", "enrich"),
    ("from helper import enrich as read", "read"),
    ("import helper as parser", "parser.enrich"),
    ("import helper", "helper.enrich"),
    ("from pkg import helper", "helper.enrich"),
    ("import pkg.helper", "pkg.helper.enrich"),
    ("from pkg import read", "read"),
])
def test_parse_rejects_later_rows_in_local_imports_before_replay(tmp_path, imports, parse, monkeypatch):
    helper = 'def enrich(c):\n    return c.shift(-1)\n'
    (tmp_path / "helper.py").write_text(helper)
    package = tmp_path / "pkg"
    package.mkdir()
    (package / "__init__.py").write_text("from .helper import enrich as read\n")
    (package / "helper.py").write_text(helper)
    path = custom_study(tmp_path, imports + "\n" + PLAIN + SIGNAL, parse=parse)
    monkeypatch.setattr(lookahead, "_replay", lambda *args, **kwargs: pytest.fail("静态检查需要先于重放"))
    with pytest.raises(LabError, match=r"helper\.py 第 2 行.*parse.*shift.*build_panel"):
        check_study(path, study_raw())
    assert any("helper.py 第 2 行" in issue for issue in check_strategy_source(path))


@pytest.mark.parametrize("imported", [False, True])
def test_parse_checks_each_referenced_method_but_not_other_class_methods(tmp_path, imported):
    parser = ("class Parser:\n"
              "    @staticmethod\n"
              "    def clean(c): return c.shift(1)\n"
              "    @staticmethod\n"
              "    def lead(c): return c.shift(-1)\n")
    if imported:
        (tmp_path / "helper.py").write_text(parser)
        parser = "from helper import Parser\n"
    path = custom_study(tmp_path, parser + "def parse(c):\n    c = Parser.clean(c)\n    return c\n" + PLAIN + SIGNAL,
                        parse="parse")
    assert check_strategy_source(path) == []
    assert len(parse_notes(path)) == 1
    path.write_text(path.read_text().replace("c = Parser.clean(c)", "c = Parser.clean(c)\n    c = Parser.lead(c)"))
    assert len(problems := check_strategy_source(path)) == 1
    assert "shift" in problems[0] and ("helper.py" in problems[0]) == imported


def test_parse_follows_nested_imports_and_cycles_without_importing_modules(tmp_path):
    (tmp_path / "helper.py").write_text(
        'raise RuntimeError("只读源码")\n'
        "def enrich(c):\n"
        "    from worker import finish as work\n"
        "    def apply():\n"
        "        return work(c)\n"
        "    return apply()\n"
    )
    (tmp_path / "worker.py").write_text(
        "def finish(c):\n"
        "    from helper import enrich\n"
        "    return enrich(c) if len(c) else c.bfill()\n"
    )
    body = "def parse(c):\n    from helper import enrich\n    return enrich(c)\n" + PLAIN + SIGNAL
    path = custom_study(tmp_path, body, parse="parse")
    with pytest.raises(LabError, match=r"worker\.py 第 3 行.*bfill"):
        check_study(path, study_raw())


def test_parse_checks_only_reachable_imports_and_keeps_helper_reminders(tmp_path):
    (tmp_path / "helper.py").write_text(
        "def enrich(c):\n"
        "    def unused_nested():\n"
        "        return c.bfill()\n"
        "    return c.shift(1)\n"
        "def unrelated(c):\n"
        "    return c.shift(-1)\n"
    )
    body = "from helper import enrich, unrelated\n" + PLAIN + SIGNAL
    path = custom_study(tmp_path, body, parse="lambda paths: enrich(paths)")
    assert check_strategy_source(path) == []
    assert len(notes := parse_notes(path)) == 1
    assert "helper.py 第 4 行" in notes[0] and "shift" in notes[0]
    report = check_study(path, study_raw(), cuts=0)
    assert report.status == "pass" and report.notes == tuple(notes)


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


# 首次决策与低频前视
def _set_spec(path, **options):
    text = path.read_text()
    args = ", ".join(f"{key}={value!r}" for key, value in options.items())
    path.write_text(text.replace("SPEC = StudySpec(", f"SPEC = StudySpec({args},"))
    return path


@pytest.mark.parametrize(("setting", "value"), [
    ("lookback", "21 if future else 10"),
    ("schedule", 'Schedule("month_end", months=(3, 4, 6) if future else (3, 4))'),
])
def test_first_decision_cannot_use_future_to_select_rules_even_with_the_same_target(tmp_path, setting, value):
    # 两个窗口的历史都够，两个日程也都含三月底。首次调用、空仓目标、成交完全相同。
    body = f"""
def build_panel(raw):
    future = raw["px"]["date"].max() >= pd.Timestamp("2020-04-01")
    Strategy.{setting} = {value}
    return make_panel(raw)


class Strategy(Base):
    def decide(self, view, state):
        return Decision({{}})
"""
    path = _set_spec(custom_study(tmp_path, body), expected_first_decision="2020-03-31")
    path.write_text(path.read_text().replace("2021-06-30", "2020-04-30"))
    report = check_study(path, study_raw(), cuts=0)
    assert (report.status, report.first_bad_date, report.what, report.name) == ("lookahead", "2020-03-31", "input", setting)


def test_replay_timing_is_checked_from_first_call_and_actual_differences_keep_priority(replay_snapshot):
    first = min(replay_snapshot["decisions"])
    changed = {**replay_snapshot, "lookback": replay_snapshot["lookback"] + 1}
    calendar = replay_snapshot["calendar"]
    before = calendar[calendar.get_loc(first) - 1]
    assert lookahead._first_difference(replay_snapshot, changed, before) is None
    assert lookahead._first_difference(replay_snapshot, changed, first) == (first, "input", "lookback")
    changed["decisions"] = {**changed["decisions"], first: {"OTHER": 1.0}}
    assert lookahead._first_difference(replay_snapshot, changed, first) == (first, "decision", "decide")


def test_first_decision_skipped_by_lookback_before_start(tmp_path):
    # start 是 4 月 1 日。3 月末本应先问一次，历史不够把它悄悄推到了 4 月末。
    path = custom_study(tmp_path, PLAIN + SIGNAL.replace('fields = ("s",)', 'fields = ("s",)\n    lookback = 75'))
    with pytest.raises(LabError, match=r"首次决策.*2020-03-31.*2020-04-30.*lookback"):
        check_study(path, study_raw(), cuts=0)
    _set_spec(path, expected_first_decision="2020-04-30")
    report = check_study(path, study_raw(), cuts=0)
    assert report.status == "pass" and "2020-03-31" in report.cuts
    assert report.decision_dates == {"first_call": "2020-04-30", "first_target": "2020-04-30"}


def test_future_cannot_suppress_an_earlier_scheduled_call(tmp_path):
    # 完整数据会跳过三、四、五月。只有在四月末重放才知道五月行情改变了四月是否调用。
    body = PLAIN.replace('return make_panel', '''
    Strategy.lookback = 120 if close.index.max() >= pd.Timestamp("2020-05-01") else 75
    return make_panel''') + SIGNAL
    path = _set_spec(custom_study(tmp_path, body), expected_first_decision="2020-06-30", lookahead_mode="full")
    path.write_text(path.read_text().replace('end="2021-06-30"', 'end="2020-06-30"'))
    report = check_study(path, study_raw())
    assert (report.status, report.cut, report.name) == ("lookahead", "2020-04-30", "decide")


def test_skipped_scheduled_call_cannot_silently_fail_replay(tmp_path):
    body = PLAIN.replace('return make_panel', '''
    if close.index.max() < pd.Timestamp("2020-04-01"):
        raise RuntimeError()
    Strategy.lookback = 75
    return make_panel''') + SIGNAL
    path = _set_spec(custom_study(tmp_path, body), expected_first_decision="2020-04-30")
    with pytest.raises(ReplayCrashed, match="2020-03-31"):
        check_study(path, study_raw(), cuts=0)


def test_future_cost_on_fill_day_with_fixed_target(tmp_path):
    # 费用只在建仓当天偷看次日。到下次决策时，次日数据已经可见。
    body = PLAIN + SIGNAL.replace('if view.last("s")["A"] > 0 else {}', '')
    path = custom_study(tmp_path, body)
    path.write_text(path.read_text().replace('charge_initial=False', 'charge_initial=True')
                    .replace('FlatCost(10)', 'FlatCost(10 if panel.close.index.max() > pd.Timestamp("2020-04-01") else 100)')
                    .replace('end="2021-06-30"', 'end="2020-04-30"'))
    report = check_study(path, study_raw())
    assert (report.status, report.what, report.name, report.cut) == ("lookahead", "input", "fills", "2020-04-01")


@pytest.mark.parametrize("mode", ["full", "auto"])
def test_lookahead_during_holding_period_without_trade_or_halt(tmp_path, mode):
    # 月末给目标，4 月 1 日成交，4 月 2 日只有估值。4 月 3 日再查时泄露已不可见。
    body = BFILL.replace("close=close.bfill()", 'close=close.mask(close.index.to_series().eq("2020-04-02"), close.shift(-1), axis=0)')
    path = _set_spec(custom_study(tmp_path, body), lookahead_mode=mode)
    path.write_text(path.read_text().replace('end="2021-06-30"', 'end="2020-04-03"'))
    report = check_study(path, study_raw())
    assert (report.status, report.name, report.cut) == ("lookahead", "close", "2020-04-02")
    assert report.cuts == ("2020-03-31", "2020-04-01", "2020-04-02", "2020-04-03")


def test_future_changes_daily_holdings_without_an_order(tmp_path):
    body = PLAIN + SIGNAL.replace('{"A": 1.0} if view.last("s")["A"] > 0 else {}', '{"A": 0.5}')
    path = _set_spec(custom_study(tmp_path, body), lookahead_mode="full")
    path.write_text(path.read_text().replace('end="2021-06-30"', 'end="2020-04-03"')
                    .replace('hold="drift"', 'hold="constant" if panel.close.index.max() > pd.Timestamp("2020-04-02") else "drift"'))
    report = check_study(path, study_raw())
    assert (report.status, report.name, report.first_bad_date) == ("lookahead", "portfolio", "2020-04-02")


def test_warmup_alone_cannot_validate_an_empty_study_window(tmp_path):
    path = _set_spec(write_study(tmp_path, "seeded_random"), expected_first_decision="2020-03-31")
    path.write_text(path.read_text().replace('end="2021-06-30"', 'end="2020-03-31"'))
    with pytest.raises(ReplayCrashed, match="没有要处理的交易日"):
        check_study(path, study_raw(), cuts=0)


def test_prestart_cash_target_counts_but_no_target_does_not(tmp_path):
    body = PLAIN + SIGNAL.replace('return Decision({"A": 1.0} if view.last("s")["A"] > 0 else {})',
                                  'return Decision(None) if view.date.month == 3 else Decision({})')
    path = _set_spec(custom_study(tmp_path, body), expected_first_decision="2020-03-31")
    with pytest.raises(LabError, match="首次决策.*2020-03-31.*2020-04-30"):
        check_study(path, study_raw(), cuts=0)
    path.write_text(path.read_text().replace("return Decision(None) if view.date.month == 3 else Decision({})",
                                             "return Decision({})"))
    assert check_study(path, study_raw(), cuts=0).status == "pass"
    path.write_text(path.read_text().replace("return Decision({})", "return None"))
    with pytest.raises(LabError, match="首次决策.*2020-03-31.*没有"):
        check_study(path, study_raw(), cuts=0)


def test_frozen_baseline_distinguishes_waiting_cash_and_no_target():
    first, second = pd.to_datetime(["2020-03-31", "2020-04-30"])
    assert lookahead.decision_dates({second: {}, first: None}) == {
        "first_call": "2020-03-31", "first_target": "2020-04-30"}
    assert lookahead.decision_dates({first: None}) == {"first_call": "2020-03-31", "first_target": None}


def test_cut_calendar_can_be_used_but_not_mutated_across_sessions():
    raw = study_raw()
    calendar = raw["calendar"].copy()
    cut = truncate(raw, {"px": "date"}, pd.Timestamp("2020-03-31"), CLOSE)
    cut["calendar"].iloc[0, 0] = pd.Timestamp("1980-01-02")
    pd.testing.assert_frame_equal(raw["calendar"], calendar)


def test_first_target_disappears_only_when_future_is_removed(tmp_path):
    body = '''
def build_panel(raw):
    global latest
    latest = raw["px"]["date"].max()
    return make_panel(raw)


class Strategy(Base):
    def decide(self, view, state):
        return Decision({}) if latest > view.date else None
'''
    path = _set_spec(custom_study(tmp_path, body), expected_first_decision="2020-03-31")
    report = check_study(path, study_raw(), cuts=0)
    assert (report.status, report.first_bad_date, report.what) == ("lookahead", "2020-03-31", "decision")


def test_explicit_sample_always_replays_first_real_target_after_none(tmp_path):
    # 3 月末只调用不给目标。4 月末首次给出空仓目标，却提前用了 5 月才出现的记录。
    body = '''
def build_panel(raw):
    global latest
    latest = raw["px"]["date"].max()
    return make_panel(raw)


class Strategy(Base):
    def decide(self, view, state):
        return Decision({}) if view.date == pd.Timestamp("2020-04-30") and latest > view.date else None
'''
    path = _set_spec(custom_study(tmp_path, body), expected_first_decision="2020-04-30")
    report = check_study(path, study_raw(), cuts=0)
    assert (report.status, report.first_bad_date, report.cut) == ("lookahead", "2020-04-30", "2020-04-30")


def test_replay_constructs_strategy_after_config_as_in_the_main_run(tmp_path):
    # 主计算先建配置。若重放反过来，工厂读的是默认值，首次目标会错记在 3 月。
    body = '''
wait = False
def build_panel(raw):
    return make_panel(raw)


def make_fill():
    global wait
    wait = True
    return FillRule()


class Strategy(Base):
    def __init__(self):
        self.wait = wait

    def decide(self, view, state):
        return None if self.wait and view.date.month == 3 else Decision({})
'''
    path = _set_spec(custom_study(tmp_path, body), expected_first_decision="2020-04-30")
    path.write_text(path.read_text().replace("fill=FillRule(),", "fill=make_fill(),"))
    report = check_study(path, study_raw(), cuts=0)
    assert report.decision_dates == {"first_call": "2020-03-31", "first_target": "2020-04-30"}


def test_future_postpones_first_target_by_one_call(tmp_path):
    # 完整数据首次给目标在 5 月。仅在 4 月末截断，才会发现它当时本应给出目标。
    body = '''
def build_panel(raw):
    global latest
    latest = raw["px"]["date"].max()
    return make_panel(raw)


class Strategy(Base):
    def decide(self, view, state):
        if view.date == pd.Timestamp("2020-04-30") and latest == view.date:
            return Decision({"A": 1.0})
        return Decision({}) if view.date >= pd.Timestamp("2020-05-29") else None
'''
    path = _set_spec(custom_study(tmp_path, body), expected_first_decision="2020-05-29")
    report = check_study(path, study_raw(), cuts=0)
    assert (report.status, report.first_bad_date, report.cut) == ("lookahead", "2020-04-30", "2020-04-30")


@pytest.mark.parametrize("size,limit", [(1024, 32), (64 * 1024**2, 16)])
def test_auto_sample_checks_both_sides_of_first_target(size, limit):
    days = list(pd.bdate_range("2010-01-01", periods=500))
    for i in (0, 75, 326, 499):
        decisions = {d: None if j < i else {} for j, d in enumerate(days)}
        cuts = lookahead._decision_cuts(decisions, "auto", size)
        assert len(cuts) <= limit and set(pick_cuts(days, 8)) <= set(cuts)
        assert set(days[max(i - 1, 0):i + 1]) <= set(cuts)


def test_auto_replay_catches_sparse_one_day_leak_between_old_cuts(tmp_path):
    raw = study_raw()
    # 16 个月末中只在第二个用下一天的行情，旧的首尾加 8 个切点漏掉它。
    body = PLAIN.replace('return make_panel(raw, extra={"s": close.pct_change()})', '''
    s = close.pct_change()
    mask = s.index == pd.Timestamp("2020-04-30")
    s.loc[mask] = close.shift(-1).loc[mask]
    return make_panel(raw, extra={"s": s})''') + SIGNAL
    path = custom_study(tmp_path, body)
    assert check_study(path, raw, cuts=8).status == "pass"
    report = check_study(path, raw)
    assert (report.status, report.first_bad_date, report.name) == ("lookahead", "2020-04-30", "s")


def test_auto_replay_budget_and_forced_full():
    days = list(pd.bdate_range("2010-01-01", periods=116))
    targets = dict.fromkeys(days)
    for i in (3, 39, 99):
        targets[days[i]] = {}
    assert lookahead._decision_cuts(targets, "auto", 1024) == days
    heavy = lookahead._decision_cuts(targets, "auto", 1024**3)
    assert len(heavy) <= 16 and set(pick_cuts(days, 8)) <= set(heavy) and days[3] in heavy
    assert lookahead._decision_cuts(targets, "full", 1024**3) == days
    long = dict.fromkeys(pd.bdate_range("2000-01-01", periods=5000))
    chosen = lookahead._decision_cuts(long, "auto", 1024)
    assert len(chosen) <= 32 and set(pick_cuts(list(long), 8)) <= set(chosen)
    assert chosen == sorted(set(chosen)) == lookahead._decision_cuts(long, "auto", 1024)


def test_extra_probes_are_bounded_and_only_cover_new_dates():
    days = list(pd.bdate_range("2000-01-01", periods=5000))
    run = {"decisions": {days[100]: {}}, "skipped": days[:100], "fills": dict.fromkeys(days[100:]),
           "lookahead_mode": "auto"}
    sampled = lookahead._additional_cuts(run, 1024, None)
    assert len(sampled) == 6 and {days[0], days[99], days[101], days[-1]} <= sampled
    assert lookahead._additional_cuts(run, 1024, 0) == {days[0], days[99]}
    run["lookahead_mode"] = "full"
    assert lookahead._additional_cuts(run, 1024**3, None) == set(days) - {days[100]}


def test_valuation_cuts_are_bounded_in_auto_and_cover_all_days_in_full():
    days = list(pd.bdate_range("2020-01-01", periods=250))
    run = {"decisions": {days[0]: {}}, "fills": {days[1]: []}, "skipped": [],
           "portfolio": dict.fromkeys(days), "lookahead_mode": "auto"}
    sample = lookahead._valuation_cuts(run, 1024)
    assert len(sample) == 4 and {days[2], days[-1]} <= sample
    run["lookahead_mode"] = "full"
    assert lookahead._valuation_cuts(run, 1024**3) == set(days)


def test_future_written_to_state_even_if_target_unchanged(tmp_path):
    body = '''
def build_panel(raw):
    global latest
    latest = raw["px"]["date"].max()
    return make_panel(raw)


class Strategy(Base):
    def decide(self, view, state):
        return Decision({}, state={"next": bool(latest > view.date)})
'''
    report = check_study(custom_study(tmp_path, body), study_raw(), cuts=0)
    assert (report.status, report.name, report.first_bad_date) == ("lookahead", "state", "2020-03-31")


@pytest.mark.parametrize("where", ["note", "reads", "neither"])
def test_future_changes_decision_log_without_changing_target(tmp_path, where):
    body = '''
def build_panel(raw):
    global latest
    latest = raw["px"]["date"].max()
    return make_panel(raw)


class Strategy(Base):
    def decide(self, view, state):
        future = latest > view.date
        view.history("close", 2 if future and WHERE == "reads" else 1)
        return Decision({}, note="sensitive" if future and WHERE == "note" else "cash")
'''.replace("WHERE", repr(where))
    path = _set_spec(custom_study(tmp_path, body), expected_first_decision="2020-03-31")
    report = check_study(path, study_raw(), cuts=0)
    if where == "neither":
        assert report.status == "pass"
    else:
        assert (report.status, report.what, report.name) == ("lookahead", "decision", where)
        assert report.first_bad_date == report.cut == "2020-03-31"
    assert "sensitive" not in repr(report) and "history:close" not in repr(report)


def test_second_baseline_has_an_extra_last_decision(tmp_path):
    body = PLAIN + '''
import os

class Strategy(Base):
    schedule = Schedule("month_end", months=(3,) if os.environ["PYTHONHASHSEED"] == "1" else (3, 6))

    def decide(self, view, state):
        return Decision({})
'''
    path = custom_study(tmp_path, body)
    path.write_text(path.read_text().replace("2021-06-30", "2020-06-30"))
    report = check_study(path, study_raw(), cuts=0)
    assert (report.status, report.first_bad_date) == ("nondeterministic", "2020-06-30")


def test_state_comparison_keeps_order_and_tolerates_float_roundoff():
    same = lookahead._same_state
    assert same({"a": [0.3, {}]}, {"a": [0.1 + 0.2, {}]})
    assert not same({"a": [True]}, {"a": [1]})
    assert not same({"a": [0.3]}, {"a": [0.31]})
    assert not same({"a": {"A": 1, "B": 1}}, {"a": {"B": 1, "A": 1}})


def test_auto_replay_keeps_halt_probes_and_previous_poison_seeds(tmp_path, monkeypatch):
    raw = study_raw()
    raw["px"].loc[raw["px"]["date"] == "2020-04-15", "A"] = np.nan
    raw["px"].loc[raw["px"]["date"] == "2020-04-30", "B"] = np.nan
    body = BFILL.replace("close=close.bfill()", 'close=close.assign(A=close["A"].bfill())')
    path = custom_study(tmp_path, body)
    seeds = {}
    original = lookahead.poison

    def record(*args, seed, factor):
        seeds[args[2]] = (seed, factor)
        return original(*args, seed=seed, factor=factor)

    monkeypatch.setattr(lookahead, "poison", record)
    report = check_study(path, raw)
    assert (report.status, report.first_bad_date) == ("lookahead", "2020-04-15")
    days = list(pd.bdate_range("2020-03-31", "2021-06-30", freq="BME"))
    old = sorted(set(pick_cuts(days, 8)) | {pd.Timestamp("2020-04-15"), pd.Timestamp("2020-04-30")})
    assert all(seeds[d] == (i, 2.0 if i % 2 else 0.5) for i, d in enumerate(old))


@pytest.mark.parametrize("options", [{"lookahead_mode": "fast"}, {"expected_first_decision": "2023-02-29"},
                                     {"expected_first_decision": "20231231"}])
def test_invalid_replay_options_are_rejected(tmp_path, options):
    from labkit._replay import load_spec
    with pytest.raises(ValueError, match=next(iter(options))):
        load_spec(_set_spec(custom_study(tmp_path, PLAIN + SIGNAL), **options))


def test_announcements_at_exact_close_are_invisible_until_next_session():
    cut = pd.Timestamp("2024-01-02")
    at = pd.Series([cut + CLOSE - pd.Timedelta(1, unit="s"), cut + CLOSE, cut + CLOSE + pd.Timedelta(1, unit="s")])
    raw = {"ann": pd.DataFrame({"at": at, "x": [1.0, 2.0, 3.0]})}
    time = {"ann": KnownAt("at", "next_session")}
    assert truncate(raw, time, cut, CLOSE)["ann"]["x"].tolist() == [1.0]
    altered = poison(raw, time, cut, CLOSE, seed=1, factor=2.0)["ann"]["x"]
    assert altered.iloc[0] == 1.0 and sorted(altered.iloc[1:]) == [4.0, 6.0]
    assert truncate(raw, {"ann": KnownAt("at", "close")}, cut, CLOSE)["ann"]["x"].tolist() == [1.0, 2.0]


def test_unknown_availability_cannot_survive_every_cut():
    raw = {"ann": pd.DataFrame({"at": [pd.NaT], "x": [5.0]})}
    with pytest.raises(ValueError, match="ann.*空"):
        lookahead._check_tables(raw, {"ann": KnownAt("at", "next_session")}, pd.date_range("2024-01-01", periods=2))


def test_using_exact_close_news_in_a_same_day_field_is_detected_in_replay(tmp_path):
    raw = with_news()
    raw["ann"]["published"] = raw["ann"]["ann_date"] + CLOSE
    rule = '{"px": "date", "ann": KnownAt("published", "next_session")}'
    report = check_study(custom_study(tmp_path, NEWS, raw_time=rule), raw, cuts=1)
    assert (report.status, report.what, report.name) == ("lookahead", "field", "s")


def test_tomorrows_close_cannot_choose_when_todays_order_fills(tmp_path):
    # 3 月末发单，4 月 1 日收盘才决定是不是在该收盘成交。两天的实际成交和目标都可能完全一致。
    path = _set_spec(custom_study(tmp_path, PLAIN + SIGNAL.replace('if view.last("s")["A"] > 0 else {}', '')),
                     lookahead_mode="full", expected_first_decision="2020-03-31")
    path.write_text(path.read_text().replace('fill=FillRule(),',
                    'fill=FillRule(lag_bars=1 if panel.close["A"].get(pd.Timestamp("2020-04-01"), 0) > 0 else 2),')
                    .replace('start="2020-04-01"', 'start="2020-03-31"')
                    .replace('end="2021-06-30"', 'end="2020-04-02"'))
    raw = {name: df.loc[df.date >= "2020-03-02"] for name, df in study_raw().items()}
    report = check_study(path, raw)
    assert (report.status, report.what, report.name, report.cut) == ("lookahead", "input", "fill", "2020-03-31")


@pytest.mark.parametrize("cache_future", [False, True])
def test_parse_side_effects_cannot_change_target_on_same_first_date(tmp_path, cache_future):
    parser = '''
cached = None
def parse(paths):
    global cached
    raw = {name: pd.read_csv(path, parse_dates=["date"]) for name, path in paths.items()}
    if CACHE:
        cached = raw["px"]["A"].iloc[-1]
    return raw
'''.replace('CACHE', str(cache_future))
    body = parser + PLAIN + SIGNAL.replace('if view.last("s")["A"] > 0 else {}', 'if cached is None else {"B": 1.0}')
    path = _set_spec(custom_study(tmp_path, body, parse="parse"), expected_first_decision="2020-03-31")
    path.write_text(path.read_text().replace('end="2021-06-30"', 'end="2020-04-02"'))
    raw = study_raw()
    paths = {name: tmp_path / (name + ".csv") for name in raw}
    for name, table in raw.items():
        table.to_csv(paths[name], index=False)
    if cache_future:
        with pytest.raises(LabError, match="parse.*2020-03-31.*decide"):
            check_study(path, raw, cuts=0, parse_paths=paths)
    else:
        assert check_study(path, raw, cuts=0, parse_paths=paths).status == "pass"


def test_replay_rejects_future_signal_embedded_in_parsed_history(tmp_path):
    parser = '''
def parse(paths):
    raw = {name: pd.read_csv(path, parse_dates=["date"]) for name, path in paths.items()}
    raw["px"]["signal"] = raw["px"]["A"].shift(-1) - raw["px"]["A"]
    return raw

def build_panel(raw):
    signal = raw["px"].set_index("date")[["signal"]].rename(columns={"signal": "A"})
    return make_panel({**raw, "px": raw["px"][["date", "A", "B"]]}, extra={"s": signal})
'''
    path = _set_spec(custom_study(tmp_path, parser + SIGNAL, parse="parse"),
                     lookahead_mode="full", expected_first_decision="2020-03-31")
    path.write_text(path.read_text().replace('end="2021-06-30"', 'end="2020-04-02"'))
    source = study_raw()
    paths = {name: tmp_path / (name + ".csv") for name in source}
    for name, table in source.items():
        table.to_csv(paths[name], index=False)
    parsed = {name: pd.read_csv(csv, parse_dates=["date"]) for name, csv in paths.items()}
    prices = parsed["px"]["A"]
    parsed["px"]["signal"] = prices.shift(-1) - prices

    with pytest.raises(LabError, match="parse.*shift.*build_panel"):
        check_study(path, parsed, parse_paths=paths)
