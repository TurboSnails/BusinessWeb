"""前视检查：五种故意前视必须拦下，正常与带种子随机的策略不得误报（design 第 3 节，B5、C2）。"""

from __future__ import annotations

import sys
from dataclasses import fields
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from labkit_cases import CLEAN, LEAKY, study_raw, write_study
from labkit.errors import EXIT_REFUSED, LabError, LookaheadError
from labkit.lookahead import (LookaheadReport, ReplayCrashed, check_strategy_source, check_study, pick_cuts, poison,
                              truncate)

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
    assert [f.name for f in fields(LookaheadReport)] == ["status", "first_bad_date", "what", "name", "cut", "cuts"]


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
