"""前推：续写与一次跑完相同、只追加、补录标记、数据修订与规则改动分开报（design 第 2 节，B3、B4、C4、N3）。"""

from __future__ import annotations

import json
import subprocess
import sys
from dataclasses import dataclass, replace
from pathlib import Path
from types import SimpleNamespace

import pandas as pd
import pytest

from labkit_cases import Rule, make_cfg, make_panel, random_close, ts
from labkit.costs import FlatCost
from labkit.engine import run
from labkit.errors import EXIT_ERROR, EXIT_FROZEN, EXIT_OK, CalendarUnknown, FrozenViolation, LabError, MissingPrice, Refused
from labkit.forward import advance, prepare_panel, replay_check, session_inputs
from labkit.types import Decision, FillRule, KnownAt

CLOSE = random_close(90, 6, seed=9, start="2024-01-01")
START = CLOSE.index[25]


def panel_until(day, close: pd.DataFrame = CLOSE, calendar: pd.DatetimeIndex = CLOSE.index):
    """截至某天收盘时能拿到的面板：行情到当天，日历已知更远。"""
    return make_panel(close.loc[:day], calendar=calendar)


def evening(day) -> pd.Timestamp:
    return ts(str(day)) + pd.Timedelta(18, unit="h")


def rule(top: int = 2, bars: int = 6, version: int = 1, extra_state: int = 0) -> Rule:
    def decide(view, state):
        px = view.history("close", bars)
        gain = (px.iloc[-1] / px.iloc[0]).sort_values(ascending=False)
        n = state.get("n", 0) + 1 + extra_state
        return Decision({a: 0.9 / top for a in gain.index[:top]}, state={"n": n}, note=f"第 {n} 次")
    return Rule(decide, every="week_end", lookback=21, name="fwd", version=version)


def config(panel, **kw):
    return make_cfg(panel, costs=FlatCost(10), **kw)


def go(folder: Path, day, *, close=CLOSE, calendar=CLOSE.index, strategy=None, now=None, **cfg_kw):
    panel = panel_until(day, close, calendar)
    return advance(folder, strategy or rule(), panel, config(panel, **cfg_kw), start=START, now=now or evening(day))


def check(folder: Path, day, *, close=CLOSE, strategy=None):
    panel = panel_until(day, close)
    return replay_check(folder, strategy or rule(), panel, config(panel))


def daily(folder: Path) -> pd.DataFrame:
    return pd.read_csv(folder / "daily.csv", index_col="date", parse_dates=True, float_precision="round_trip",
                       keep_default_na=False)


def decisions(folder: Path) -> list[dict]:
    return [json.loads(x) for x in (folder / "decisions.jsonl").read_text(encoding="utf-8").splitlines()]


def build(folder: Path, last: int, first: int = 15) -> None:
    for day in CLOSE.index[first:last + 1]:
        go(folder, day)


# ================================================================ 与一次跑完相同
def test_daily_forward_equals_one_run(tmp_path):
    build(tmp_path, 70)
    panel = panel_until(CLOSE.index[70])
    whole = run(rule(), panel, config(panel), start=START, end=CLOSE.index[70])
    book = daily(tmp_path)
    assert book.index.equals(whole.nav.index.rename("date")) and book["nav"].tolist() == whole.nav.tolist()
    assert book["cost"].tolist() == whole.daily["cost"].tolist()
    assert [json.loads(w) for w in book["weights"]] == whole.daily["weights"].tolist()
    fills = [f for row in book["fills"] for f in json.loads(row)]
    assert [f["asset"] for f in fills] == whole.ledger["asset"].tolist()                    # 成交取自 DayRow（N3）
    assert [f["cost"] for f in fills] == whole.ledger["cost"].tolist()
    got = decisions(tmp_path)
    assert [ts(d["decided_on"]) for d in got] == whole.decisions["decided_on"].tolist()
    assert [d["target"] for d in got] == whole.decisions["target"].tolist()
    assert [d["view_hash"] for d in got] == whole.decisions["view_hash"].tolist()
    assert not any(d["late"] for d in got) and not book["late"].any()
    assert check(tmp_path, CLOSE.index[70]).exit_code == EXIT_OK
    assert sorted(p.name for p in tmp_path.iterdir()) == ["daily.csv", "decisions.jsonl", "state.json"]


def test_resume_in_another_process_is_identical(tmp_path):
    a, b = tmp_path / "a", tmp_path / "b"
    go(a, CLOSE.index[60])
    go(b, CLOSE.index[40])
    code = ("import sys; sys.path[:0] = ['tests', '.']\nfrom pathlib import Path\nimport test_labkit_forward as t\n"
            f"t.go(Path({str(b)!r}), t.CLOSE.index[60])")
    subprocess.run([sys.executable, "-c", code], check=True, cwd=Path(__file__).resolve().parents[1])
    assert daily(a)["nav"].tolist() == daily(b)["nav"].tolist()
    assert [d["target"] for d in decisions(a)] == [d["target"] for d in decisions(b)]


def test_rerun_same_day_changes_nothing(tmp_path):
    go(tmp_path, CLOSE.index[40])
    before = {p.name: p.read_bytes() for p in tmp_path.iterdir()}
    report = go(tmp_path, CLOSE.index[40], now=evening(CLOSE.index[41]))
    assert report.new_days == () and report.new_decisions == ()
    assert {p.name: p.read_bytes() for p in tmp_path.iterdir()} == before


def test_unfinished_day_is_not_processed(tmp_path):
    """盘中运行：当天那根还没收盘，不能记账也不能决策。"""
    day = CLOSE.index[40]
    report = go(tmp_path, day, now=day + pd.Timedelta(11, unit="h"))
    assert report.last_date == str(CLOSE.index[39].date())


def test_missing_clock_does_not_book_future_or_mark_on_time(tmp_path):
    with pytest.raises(ValueError, match="now"):
        go(tmp_path, CLOSE.index[40], now=pd.NaT)
    assert not list(tmp_path.iterdir())


@pytest.mark.parametrize("offset", [pd.Timedelta(-1, "h"), pd.NaT, pd.Timedelta(1, "D")])
def test_invalid_market_close_does_not_book_future(tmp_path, offset):
    panel = panel_until(CLOSE.index[40])
    panel = replace(panel, meta=replace(panel.meta, close_time=offset))
    with pytest.raises(LabError, match="收盘"):
        advance(tmp_path, rule(), panel, config(panel), start=START, now=evening(START))
    assert not list(tmp_path.iterdir())


def test_short_input_cannot_silently_skip_first_scheduled_decision(tmp_path):
    # 价格从起始日才开始，周五的预备决策不能用后面几周的数据补足。
    with pytest.raises(Refused, match="首次决策.*2024-02-02"):
        go(tmp_path, CLOSE.index[60], close=CLOSE.loc[START:])
    assert not list(tmp_path.iterdir())


def test_first_explicit_no_op_is_a_valid_forward_call(tmp_path):
    skip = Rule(lambda v, s: None, every="week_end")
    go(tmp_path, START, strategy=skip)
    assert decisions(tmp_path)[0]["target"] is None


@pytest.mark.parametrize("latest, expected", [(40, 39), (38, 38)])
def test_forward_panel_drops_future_and_unreleased_inputs_before_features(latest, expected):
    cut = CLOSE.index[expected]
    raw = {"prices": CLOSE.iloc[:latest + 1].rename_axis("date").reset_index(),
           "news": pd.DataFrame({"time": [cut - pd.Timedelta(1, unit="D"), cut, cut + pd.Timedelta(15, unit="h"),
                                         cut + pd.Timedelta(16, unit="h"), CLOSE.index[41]], "value": [1, 2, 4, 8, 16]}),
           "calendar": pd.DataFrame({"date": CLOSE.index})}

    def build(tables):
        # 故意让特征依赖表尾，核对传给构造函数的原始输入边界。
        assert not (tables["news"]["time"] >= CLOSE.index[41]).any()
        close = tables["prices"].set_index("date")
        return make_panel(close, calendar=pd.DatetimeIndex(tables["calendar"]["date"]),
                          extra={"news": close * 0 + tables["news"]["value"].sum()})

    spec = SimpleNamespace(build_panel=build, raw_time={"prices": "date", "news": KnownAt("time", "next_session")})
    now = CLOSE.index[40].tz_localize("UTC") + pd.Timedelta(19, unit="h")  # 纽约收盘前
    clock = {"tz": "America/New_York", "close_time_ns": 57_600_000_000_000}
    panel, local = prepare_panel(spec, raw, now, clock)
    assert local == now.tz_convert("America/New_York").tz_localize(None)
    assert panel.calendar.equals(CLOSE.index) and panel.close.index[-1] == cut
    assert panel.extra["news"].iloc[-1, 0] == 5
    assert len(raw["news"]) == 5
    raw["news"].loc[0, "time"] = pd.NaT
    with pytest.raises(ValueError, match="news.*空值"):
        prepare_panel(spec, raw, now, clock)


def test_future_news_cannot_fail_alignment_before_first_forward_cut():
    from labkit.align import next_session
    cal = CLOSE.index[:2]
    raw = {"prices": CLOSE.iloc[:2].rename_axis("date").reset_index(),
           "news": pd.DataFrame({"time": [cal[1] + pd.Timedelta(17, "h")]}),
           "calendar": pd.DataFrame({"date": cal})}

    def build(tables):
        news = tables["news"]["time"]
        if len(news):
            next_session(news, cal, close_time=pd.Timedelta(16, "h"))
        return make_panel(tables["prices"].set_index("date"), calendar=cal)

    spec = SimpleNamespace(build_panel=build, raw_time={"prices": "date", "news": KnownAt("time", "next_session")})
    now = evening(cal[0]).tz_localize("America/New_York")
    clock = {"tz": "America/New_York", "close_time_ns": 57_600_000_000_000}
    panel, _ = prepare_panel(spec, raw, now, clock)
    assert panel.close.index.tolist() == [cal[0]]
    with pytest.raises(Refused, match="收盘"):
        prepare_panel(spec, raw, now, {**clock, "close_time_ns": 54_000_000_000_000})


def test_reclip_uses_pristine_tables_if_builder_fills_in_place():
    cal = CLOSE.index[:3]
    raw = {"prices": CLOSE.iloc[:2].rename_axis("date").reset_index(),
           "news": pd.DataFrame({"date": cal, "value": [1.0, None, 9.0]}),
           "calendar": pd.DataFrame({"date": cal})}

    def build(tables):
        news = tables["news"]
        news.loc[:, "value"] = news["value"].bfill()
        close = tables["prices"].set_index("date")
        signal = news.set_index("date")["value"].reindex(close.index).fillna(0.0)
        return make_panel(close, calendar=cal, extra={"signal": close.mul(0).add(signal, axis=0)})

    spec = SimpleNamespace(build_panel=build, raw_time={"prices": "date", "news": "date"})
    clock = {"tz": "America/New_York", "close_time_ns": 57_600_000_000_000}
    panel, _ = prepare_panel(spec, raw, evening(cal[2]).tz_localize(clock["tz"]), clock)
    assert panel.close.index[-1] == cal[1]
    assert panel.extra["signal"].iloc[-1, 0] == 0.0
    assert pd.isna(raw["news"].loc[1, "value"])


def test_catchup_and_replay_use_each_days_known_input(tmp_path):
    friday, monday, tuesday, wednesday = CLOSE.index[24:28]
    prices = CLOSE.copy()
    prices["signal"] = 0.0
    prices.loc[friday, "signal"] = float("nan")
    prices.loc[monday, "signal"] = 1.0
    raw = {"prices": prices.rename_axis("date").reset_index(), "calendar": pd.DataFrame({"date": prices.index})}

    def build(tables):
        data = tables["prices"].set_index("date")
        signal = data[["signal"]].rename(columns={"signal": "S000"}).bfill()
        close = data.drop(columns="signal")
        # 估值日也需要独立裁切。最新的面板会用周三价格填上周二缺价。
        close = close.mask(close.index.to_series().eq(tuesday), axis=0).bfill()
        return make_panel(close, calendar=prices.index, extra={"signal": signal})

    def strategy():
        def decide(view, state):
            return Decision({"S000": 1.0}) if view.last("signal")["S000"] > 0 else Decision({})
        return Rule(decide, fields=("signal",), every="week_end")

    spec = SimpleNamespace(build_panel=build, raw_time={"prices": "date"}, config=config, strategy=strategy)
    clock = {"tz": "America/New_York", "close_time_ns": 57_600_000_000_000}
    panel, now = prepare_panel(spec, raw, evening(wednesday).tz_localize(clock["tz"]), clock)
    cfg = config(panel)
    at = session_inputs(spec, raw, panel, cfg)
    path = tmp_path / "catchup"
    report = advance(path, strategy(), panel, cfg, start=START, now=now, at=at)
    assert report.late_decisions == (str(friday.date()),)
    assert decisions(path)[0]["target"] == {}
    assert daily(path)["nav"].tolist() == [1.0, 1.0, 1.0]
    before = {p.name: p.read_bytes() for p in path.iterdir()}
    audit = replay_check(path, strategy(), panel, cfg, at=at)
    assert audit.checked == 1 and not audit.revisions and not audit.rule_changes
    assert {p.name: p.read_bytes() for p in path.iterdir()} == before

    old_path = tmp_path / "old"
    advance(old_path, strategy(), panel, cfg, start=START, now=now)
    assert decisions(old_path)[0]["target"] == {"S000": 1.0}
    before = {p.name: p.read_bytes() for p in old_path.iterdir()}
    audit = replay_check(old_path, strategy(), panel, cfg, at=at)
    assert any(row["date"] == str(friday.date()) for row in audit.revisions)
    assert {p.name: p.read_bytes() for p in old_path.iterdir()} == before

    def hold():
        return Rule(lambda v, s: Decision({"S000": 1.0}), every="week_end")

    held_spec = SimpleNamespace(build_panel=build, raw_time=spec.raw_time, config=config, strategy=hold)
    held_at = session_inputs(held_spec, raw, panel, cfg)
    held_path = tmp_path / "held"
    advance(held_path, hold(), panel, cfg, start=START, now=now, at=held_at)
    book = daily(held_path)
    assert "missing_price:S000" in book.loc[tuesday, "flags"]
    assert book.loc[tuesday, "nav"] == book.loc[monday, "nav"]
    audit = replay_check(held_path, hold(), panel, cfg, at=held_at)
    assert audit.checked == 1 and not audit.revisions and not audit.rule_changes


def test_changed_trading_days_cannot_be_spliced_into_a_saved_log(tmp_path):
    go(tmp_path, CLOSE.index[40])
    before = {p.name: p.read_bytes() for p in tmp_path.iterdir()}
    # 星期二，既不是周五的决策日也不是周一的成交日。
    days = CLOSE.index.delete(31)
    with pytest.raises(FrozenViolation, match=f"日历.*{CLOSE.index[31].date()}"):
        go(tmp_path, CLOSE.index[50], calendar=days, close=CLOSE.loc[days])
    assert {p.name: p.read_bytes() for p in tmp_path.iterdir()} == before


def test_calendar_revision_cannot_move_pending_fill_before_recorded_at(tmp_path):
    # 旧日历把周三列为下一交易日，周二收盘后才写下上周五的目标。新日历补上周一、周二。
    friday = CLOSE.index[29]
    old = CLOSE.index.delete([30, 31])
    go(tmp_path, friday, calendar=old, now=evening(CLOSE.index[31]))
    assert decisions(tmp_path)[-1]["late"] is False
    before = {p.name: p.read_bytes() for p in tmp_path.iterdir()}
    with pytest.raises(FrozenViolation, match=f"{friday.date()}.*成交.*补录"):
        go(tmp_path, CLOSE.index[32])
    assert {p.name: p.read_bytes() for p in tmp_path.iterdir()} == before


def test_decision_before_start_is_recorded_in_time(tmp_path):
    """起始日之前的那次决策当晚就要写下，不能等到起始日之后才补（否则会被标成补录）。"""
    d0 = max(t for t in CLOSE.index[:25] if t.day_name() == "Friday")
    report = go(tmp_path, d0)
    assert report.new_decisions == (str(d0.date()),) and report.new_days == ()
    go(tmp_path, START)
    got = decisions(tmp_path)
    assert got[0]["decided_on"] == str(d0.date()) and got[0]["late"] is False
    assert daily(tmp_path)["nav"].tolist() == [1.0] and json.loads(daily(tmp_path)["weights"].iloc[0])


# ================================================================ 日历未知
def test_calendar_unknown_keeps_yesterday_then_catches_up_B4(tmp_path):
    friday = next(t for t in CLOSE.index[40:] if t.day_name() == "Friday")
    short = CLOSE.index[CLOSE.index <= friday]
    with pytest.raises(CalendarUnknown) as e:
        go(tmp_path, friday, calendar=short)
    assert e.value.exit_code == EXIT_ERROR
    assert daily(tmp_path).index[-1] == friday - pd.Timedelta(1, unit="D")                  # 停在前一天，之前的已存
    go(tmp_path, CLOSE.index[60])
    panel = panel_until(CLOSE.index[60])
    whole = run(rule(), panel, config(panel), start=START, end=CLOSE.index[60])
    assert daily(tmp_path)["nav"].tolist() == whole.nav.tolist()
    assert str(friday.date()) in [d["decided_on"] for d in decisions(tmp_path)]


def test_missing_price_saves_progress_then_raises(tmp_path):
    close = CLOSE.copy()
    close.iloc[45:, :] = float("nan")
    with pytest.raises(MissingPrice):
        go(tmp_path, CLOSE.index[60], close=close, fill=FillRule(max_defer=2))
    assert CLOSE.index[44] <= daily(tmp_path).index[-1] < CLOSE.index[60]


# ================================================================ 补录
def test_catching_up_marks_late_decisions_C4(tmp_path):
    """停跑三周后补跑：本该成交的时点已过的决策标 late，之后按时写的不标。"""
    build(tmp_path, 40)
    n = len(decisions(tmp_path))
    resume = CLOSE.index[56]
    report = go(tmp_path, resume)
    fresh = decisions(tmp_path)[n:]
    late = [d["decided_on"] for d in fresh if d["late"]]
    assert len(late) == len(fresh) == 3                                                     # 三个周五，成交日都已收盘
    assert report.late_decisions == tuple(late)
    assert all(d["recorded_at"] == str(evening(resume)) for d in fresh)
    build(tmp_path, 75, first=57)
    book = daily(tmp_path)
    assert not book["late"].loc[:late[0]].any()
    assert book["late"].loc[str(resume.date())]                                             # 持仓来自补录的决策
    assert not book["late"].iloc[-1] and not decisions(tmp_path)[-1]["late"]                # 按时决策成交后恢复正常


def test_same_bar_fill_is_always_late(tmp_path):
    """收盘后才算出的决策不可能在同一根收盘成交。"""
    go(tmp_path, CLOSE.index[40], fill=FillRule(lag_bars=0, same_bar_reason="对照"))
    assert all(d["late"] for d in decisions(tmp_path))


def test_deferred_exit_keeps_late_exposure_until_sold_across_resumes(tmp_path):
    # 2 月 5 日补录建仓。下一次按时决定清仓，但持仓停牌 2 天，复牌后才能真正退出。
    def switch():
        return Rule(lambda v, s: Decision({"S000": 1.0} if v.date < START else {}), every="week_end")

    close = CLOSE.copy()
    close.iloc[30:32, 0] = float("nan")
    go(tmp_path, START, close=close, strategy=switch())
    for t in close.index[26:34]:
        go(tmp_path, t, close=close, strategy=switch())
    assert [d["late"] for d in decisions(tmp_path)] == [True, False]
    assert daily(tmp_path)["late"].tolist() == [True] * 8 + [False]


# ================================================================ 数据修订与规则改动
def test_halved_history_is_a_revision_not_a_loss_B3(tmp_path):
    build(tmp_path, 50)
    before = daily(tmp_path)["nav"].tolist()
    half = CLOSE / 2
    go(tmp_path, CLOSE.index[60], close=half)
    panel = panel_until(CLOSE.index[60])
    whole = run(rule(), panel, config(panel), start=START, end=CLOSE.index[60])
    after = daily(tmp_path)["nav"].tolist()
    assert after[:len(before)] == before and after == whole.nav.tolist()
    report = check(tmp_path, CLOSE.index[60], close=half)
    assert report.exit_code == EXIT_OK and report.rule_changes == ()
    assert {r["what"] for r in report.revisions} == {"history:close:6:0"}
    assert report.revisions[0]["date"] == decisions(tmp_path)[0]["decided_on"]


def test_revised_price_that_flips_a_decision_is_still_a_revision_B3(tmp_path):
    build(tmp_path, 60)
    revised = CLOSE.copy()
    loser = CLOSE.columns[-1]
    at = CLOSE.index.get_loc(ts(decisions(tmp_path)[3]["decided_on"]))
    revised.iloc[at, revised.columns.get_loc(loser)] *= 3
    report = check(tmp_path, CLOSE.index[60], close=revised)
    assert report.exit_code == EXIT_OK and report.rule_changes == ()
    assert decisions(tmp_path)[3]["decided_on"] in {r["date"] for r in report.revisions}
    assert "nav" in {r["what"] for r in report.revisions}


@pytest.mark.parametrize("changed", [dict(top=3), dict(bars=11), dict(extra_state=1)], ids=["target", "reads", "state"])
def test_changed_rule_is_exit_2_with_date(tmp_path, changed):
    """读到的数据没变而决策（或策略状态）变了。包括改了回看天数：读的东西变了，但不是数据变了。"""
    build(tmp_path, 60)
    report = check(tmp_path, CLOSE.index[60], strategy=rule(**changed))
    assert report.exit_code == EXIT_FROZEN and report.revisions == ()
    first = [d["decided_on"] for d in decisions(tmp_path)]
    assert report.rule_changes[0]["date"] in first
    if "bars" not in changed:
        assert report.rule_changes[0]["date"] == first[0]


def test_strategy_reading_only_held_is_not_misreported(tmp_path):
    """10.8 第四段 2.5：只读 held() 的策略，价格回改后持仓权重变了、决策也变，仍是数据修订。"""
    def by_weight():
        def decide(view, state):
            held = view.held()
            first = max(held, key=held.get) if held else "S000"
            return Decision({first: 0.5, "S001" if first != "S001" else "S002": 0.4})
        return Rule(decide, every="week_end", lookback=1, name="held")
    day = CLOSE.index[60]
    go(tmp_path, day, strategy=by_weight())
    revised = CLOSE.copy()
    revised.iloc[30:, 1] *= 2.5
    report = check(tmp_path, day, close=revised, strategy=by_weight())
    assert report.exit_code == EXIT_OK and report.rule_changes == ()
    assert "held" in {r["what"] for r in report.revisions}


# ================================================================ 只追加
def edit(path: Path, line: int, old: str, new: str) -> None:
    lines = path.read_text(encoding="utf-8").splitlines(keepends=True)
    assert old in lines[line]
    lines[line] = lines[line].replace(old, new, 1)
    path.write_text("".join(lines), encoding="utf-8")


@pytest.mark.parametrize("name", ["daily.csv", "decisions.jsonl"])
def test_edited_history_is_refused_with_date(tmp_path, name):
    build(tmp_path, 50)
    date = str(daily(tmp_path).index[2].date()) if name == "daily.csv" else decisions(tmp_path)[2]["decided_on"]
    edit(tmp_path / name, 3 if name == "daily.csv" else 2, "0.", "0.1")
    frozen = {p.name: p.read_bytes() for p in tmp_path.iterdir()}
    for act in (lambda: go(tmp_path, CLOSE.index[55]), lambda: check(tmp_path, CLOSE.index[50])):
        with pytest.raises(FrozenViolation, match=f"{name}.*{date}") as e:
            act()
        assert e.value.exit_code == EXIT_FROZEN
    assert {p.name: p.read_bytes() for p in tmp_path.iterdir()} == frozen                   # 不覆盖原记录


@pytest.mark.parametrize("name", ["daily.csv", "decisions.jsonl"])
def test_added_or_removed_lines_are_refused(tmp_path, name):
    build(tmp_path, 50)
    path, text = tmp_path / name, (tmp_path / name).read_text(encoding="utf-8")
    lines = text.splitlines(keepends=True)
    for bad in (text + lines[-1], "".join(lines[:-3]), "".join(lines[:2] + lines[3:])):
        path.write_text(bad, encoding="utf-8")
        with pytest.raises(FrozenViolation, match=name):
            go(tmp_path, CLOSE.index[55])
    path.unlink()
    with pytest.raises(FrozenViolation, match=name):
        go(tmp_path, CLOSE.index[55])


def test_lost_state_file_is_refused(tmp_path):
    build(tmp_path, 40)
    (tmp_path / "state.json").unlink()
    with pytest.raises(FrozenViolation, match="state.json"):
        go(tmp_path, CLOSE.index[41])


def test_interrupted_write_is_completed_from_state(tmp_path):
    """state.json 先落盘、数据文件没来得及改名就断电：下次按 state.json 补齐，不算改写历史。"""
    build(tmp_path, 40)
    old = {n: (tmp_path / n).read_bytes() for n in ("daily.csv", "decisions.jsonl")}
    go(tmp_path, CLOSE.index[50])
    new = {n: (tmp_path / n).read_bytes() for n in old}
    for n, content in old.items():
        (tmp_path / n).write_bytes(content)
    go(tmp_path, CLOSE.index[50])
    assert {n: (tmp_path / n).read_bytes() for n in old} == new


@pytest.mark.parametrize("kw, word", [(dict(strategy=rule(version=2)), "version"), (dict(hold="constant"), "hold"),
                                      (dict(fill=FillRule(lag_bars=2)), "fill")])
def test_changed_setup_is_refused(tmp_path, kw, word):
    build(tmp_path, 40)
    with pytest.raises(FrozenViolation, match=word):
        go(tmp_path, CLOSE.index[41], **kw)


def test_changed_costs_or_start_are_refused(tmp_path):
    build(tmp_path, 40)
    panel = panel_until(CLOSE.index[41])
    kw = dict(now=evening(CLOSE.index[41]))
    with pytest.raises(FrozenViolation, match="costs"):
        advance(tmp_path, rule(), panel, replace(config(panel), costs=FlatCost(5)), start=START, **kw)
    with pytest.raises(FrozenViolation, match="start"):
        advance(tmp_path, rule(), panel, config(panel), start=CLOSE.index[26], **kw)


def test_now_accepts_timezone_and_cannot_go_back(tmp_path):
    day = CLOSE.index[40]
    go(tmp_path, day, now=evening(day).tz_localize("America/New_York").tz_convert("UTC"))
    assert decisions(tmp_path)[-1]["recorded_at"] == str(evening(day))
    with pytest.raises(ValueError, match="早于"):
        go(tmp_path, day, now=evening(CLOSE.index[39]))


# ================================================================ 审查 R1
def daily_rule(every: str = "day") -> Rule:
    return Rule(lambda v, s: Decision({"S000": 1.0}), every=every, lookback=1, name="daily")


@pytest.mark.parametrize("every, fill, known", [("day", FillRule(), 0), ("month_end", FillRule(lag_bars=None, month_day=3), 1)],
                         ids=["每日决策次日成交", "月末决策下月第三日成交"])
def test_unknown_fill_day_after_the_calendar_ended_asks_for_a_longer_one_R1(tmp_path, every, fill, known):
    """行情和日历一起断更几周后再跑：成交日算不出来，不能当作没迟到。日历只到决策日之后 known 天。"""
    at = CLOSE.index.get_loc(ts("2024-02-29"))
    due, short, now = CLOSE.index[at], CLOSE.index[:at + known + 1], evening(CLOSE.index[70])
    with pytest.raises(CalendarUnknown, match=f"{due.date()}.*日历.*{short[-1].date()}"):
        go(tmp_path, due, calendar=short, now=now, strategy=daily_rule(every), fill=fill)
    assert str(due.date()) not in [d["decided_on"] for d in decisions(tmp_path)]
    assert daily(tmp_path).index[-1] == CLOSE.index[at - 1]                                 # 停在前一天，之前的已存
    go(tmp_path, due, now=now, strategy=daily_rule(every), fill=fill)                       # 日历补长后如实标补录
    assert {d["decided_on"]: d["late"] for d in decisions(tmp_path)}[str(due.date())] is True


def test_unknown_fill_day_is_fine_while_the_calendar_reaches_now_R1(tmp_path):
    """当天运行、日历只到当天：成交日还没到，不算迟到，也不报错。"""
    day = CLOSE.index[40]
    go(tmp_path, day, calendar=CLOSE.index[:41], strategy=daily_rule())
    assert decisions(tmp_path)[-1]["decided_on"] == str(day.date()) and decisions(tmp_path)[-1]["late"] is False


class PlainCost:
    def __init__(self, bps):
        self.bps = bps

    def trade(self, date, asset, delta_w):
        return self.bps / 1e4 * abs(delta_w)

    def scaled(self, k):
        return PlainCost(self.bps * k)


@dataclass(frozen=True)
class MyCost(PlainCost):
    bps: float


def test_cost_model_must_be_a_dataclass_R1(tmp_path):
    """普通类只记得下类名，中途改费率查不出来，所以不让建档。"""
    day = CLOSE.index[40]
    panel = panel_until(day)

    def start(costs):
        return advance(tmp_path, rule(), panel, make_cfg(panel, costs=costs), start=START, now=evening(day))
    with pytest.raises(ValueError, match="PlainCost.*dataclass"):
        start(PlainCost(10))
    assert not any(tmp_path.iterdir())
    start(MyCost(10))
    with pytest.raises(FrozenViolation, match="costs"):
        start(MyCost(200))


def set_key(section: str | None, key: str, value):
    def change(text: str) -> str:
        whole = json.loads(text)
        part = whole if section is None else whole[section]
        if value is None:
            del part[key]
        else:
            part[key] = value
        return json.dumps(whole, ensure_ascii=False)
    return change


@pytest.mark.parametrize("damage", [
    lambda text: text[:200], lambda text: "", lambda text: "[]", set_key(None, "lines", None), set_key("engine", "cash", None),
    set_key("engine", "cash", 1.5), set_key(None, "late_position", False), set_key("last_write", "daily.csv", ["x"]),
], ids=["截断", "空文件", "不是对象", "缺键", "缺现金", "改现金", "改补录标记", "改待写行"])
def test_damaged_state_file_is_refused_R1(tmp_path, damage):
    go(tmp_path, CLOSE.index[40])
    path = tmp_path / "state.json"
    path.write_text(damage(path.read_text(encoding="utf-8")), encoding="utf-8")
    before = {p.name: p.read_bytes() for p in tmp_path.iterdir()}
    for act in (lambda: go(tmp_path, CLOSE.index[41]), lambda: check(tmp_path, CLOSE.index[41])):
        with pytest.raises(FrozenViolation, match="state.json.*版本库恢复") as e:
            act()
        assert e.value.exit_code == EXIT_FROZEN
    assert {p.name: p.read_bytes() for p in tmp_path.iterdir()} == before


def test_report_counts_decisions_whose_rule_could_not_be_checked_R1(tmp_path):
    """历史价整体变动后，每次决策读到的内容都变了：规则改没改都看不出来，报告要写明有多少次。"""
    build(tmp_path, 50)
    n = len(decisions(tmp_path))
    clean = check(tmp_path, CLOSE.index[50])
    assert (clean.checked, clean.unchecked) == (n, 0)
    scaled = check(tmp_path, CLOSE.index[50], close=CLOSE * 0.99, strategy=rule(top=3))
    assert scaled.exit_code == EXIT_OK and (scaled.checked, scaled.unchecked) == (0, n)


def test_reading_more_without_changing_the_answer_is_not_a_rule_change_R1(tmp_path):
    def also_reads_more():
        base = rule()

        def decide(view, state):
            answer = base._decide(view, state)
            view.history("close", 3)
            return answer
        return Rule(decide, every="week_end", lookback=21, name="fwd")
    build(tmp_path, 50)
    report = check(tmp_path, CLOSE.index[50], strategy=also_reads_more())
    assert report.exit_code == EXIT_OK and report.revisions == () and report.unchecked == 0
