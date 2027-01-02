"""labkit 稳健性：用一个最小的假引擎，不导入 labkit.engine。"""

import dataclasses

import numpy as np
import pandas as pd
import pytest

from labkit import metrics as M
from labkit import robust as R
from labkit import types as T
from labkit.errors import MissingPrice


class Cost:
    def __init__(self, bps):
        self.bps = bps

    def trade(self, date, asset, delta_w):
        return self.bps / 1e4 * abs(delta_w)

    def scaled(self, k):
        return Cost(self.bps * k)


def fake_run_targets(targets, panel, cfg, *, start, end):
    """单资产假引擎：决策日后第 lag_bars 天收盘换仓；start 前的决策照常挂单。"""
    days = panel.calendar
    due = {}
    for d, w in sorted(targets.items()):
        i = days.get_loc(d) + cfg.fill.lag_bars
        if i < len(days):
            due[days[i]] = w.get("A", 0.0)
    sel = days[(days >= start) & (days <= end)]
    w = next((v for d, v in reversed(list(due.items())) if d <= sel[0]), 0.0)
    ret = panel.close["A"].pct_change().to_dict()
    cash = cfg.cash.to_dict()
    nav, rows = 1.0, []
    for i, d in enumerate(sel):
        if i:
            r = w * ret[d] + (1 - w) * cash[d]
            nav *= 1 + r
            if cfg.hold == "drift":
                w = w * (1 + ret[d]) / (1 + r)
            if d in due:
                nav *= 1 - cfg.costs.trade(d, "A", due[d] - w)
                w = due[d]
        rows.append({"date": d, "nav": nav, "cash_weight": 1 - w})
    daily = pd.DataFrame(rows).set_index("date", drop=False)
    decisions = pd.DataFrame([{"decided_on": d.strftime("%Y-%m-%d"), "target": dict(t)}
                              for d, t in sorted(targets.items()) if d <= sel[-1]],
                             columns=["decided_on", "target"])
    return T.Result(daily["nav"].rename(None), daily, pd.DataFrame(columns=T.LEDGER_COLUMNS), decisions, None, ())


class Strategy:
    def __init__(self, targets):
        self.targets = targets


def fake_run(strategy, panel, cfg, *, start, end):
    return fake_run_targets(strategy.targets, panel, cfg, start=start, end=end)


def make(start="2006-01-02", end="2025-12-31", every="BME", gate="objective", seed=3, excess="zero"):
    days = pd.bdate_range(start, end)
    rng = np.random.default_rng(seed)
    close = pd.DataFrame({"A": 100 * np.cumprod(1 + rng.normal(3e-4, 0.01, len(days)))}, index=days)
    panel = T.Panel(days, close, T.PanelMeta("total", "USD", "America/New_York"))
    decide = pd.bdate_range(start, end, freq=every) if every != "B" else days
    targets = {d: {"A": float(rng.integers(0, 2))} for d in decide}
    cfg = T.RunConfig(fill=T.FillRule(lag_bars=1), costs=Cost(10), cash=pd.Series(1e-4, index=days),
                      hold="drift", charge_initial=True)
    s0, s1 = days[30], days[-1]
    spec = T.StudySpec(
        parse=dict, raw_time={}, build_panel=lambda raw: panel, strategy=lambda: Strategy(targets),
        config=lambda p: cfg, benchmark=lambda p: {days[0]: {"A": 1.0}}, late_fill=T.FillRule(lag_bars=5),
        start=str(s0.date()), end=str(s1.date()), basis=T.Basis("calendar", 252, excess), gate=gate,
        replicate_tol=1e-9)
    main = fake_run(spec.strategy(), panel, cfg, start=s0, end=s1)
    bench = fake_run_targets(spec.benchmark(panel), panel, cfg, start=s0, end=s1)
    return spec, panel, main, bench, cfg


def report(parts, run=fake_run, run_targets=fake_run_targets, seed=1):
    spec, panel, main, bench, cfg = parts
    return R.robust_report(spec, panel, main, bench, cfg, run=run, run_targets=run_targets, seed=seed)


@pytest.fixture(scope="module")
def full():
    parts = make()
    return parts, report(parts)


def test_base_metrics_and_all_variants_present(full):
    (spec, panel, main, bench, cfg), rep = full
    base = M.compare(main.nav, bench.nav, spec.basis)
    assert {k: rep.metrics[k] for k in base} == base
    for v in ("cost2x", "late", "half1", "half2", "drop_best_year", "from2015", "from2020", "from2023", "gfc"):
        assert rep.metrics[f"x.cagr_pp@{v}"] is not None, v
        assert rep.metrics[f"s.maxdd@{v}"] <= 0
    assert 0 < rep.metrics["p.shift"] <= 1
    assert not rep.missing


def test_cost2x_and_late_rerun_the_strategy(full):
    (spec, panel, main, bench, cfg), rep = full
    start, end = pd.Timestamp(spec.start), pd.Timestamp(spec.end)
    for name, c in (("cost2x", dataclasses.replace(cfg, costs=cfg.costs.scaled(2))),
                    ("late", dataclasses.replace(cfg, fill=spec.late_fill))):
        nav = fake_run(spec.strategy(), panel, c, start=start, end=end).nav
        assert rep.metrics[f"s.cagr@{name}"] == M.annual_return(nav, spec.basis)
    assert rep.metrics["s.cagr@cost2x"] < rep.metrics["s.cagr"]
    assert rep.metrics["b.cagr@late"] == rep.metrics["b.cagr"]   # 晚一期只晚策略信号


def test_halves_and_segments_keep_the_base_point(full):
    (spec, panel, main, bench, cfg), rep = full
    mid = len(main.nav) // 2
    assert rep.metrics["s.cagr@half1"] == M.annual_return(main.nav.iloc[:mid + 1], spec.basis)
    assert rep.metrics["s.cagr@half2"] == M.annual_return(main.nav.iloc[mid:], spec.basis)
    base = main.nav.index[main.nav.index < "2020-01-01"][-1]
    assert rep.metrics["s.cagr@from2020"] == M.annual_return(main.nav[base:], spec.basis)
    a = main.nav.index[main.nav.index < "2007-10-01"][-1]
    assert rep.metrics["s.maxdd@gfc"] == M.max_drawdown(main.nav[a:"2009-03-31"]).depth


def test_drop_best_year_stitches_returns_and_removes_its_time(full):
    (spec, panel, main, bench, cfg), rep = full
    s, b = main.nav, bench.nav
    year = pd.Series(s.index.year, index=s.index)
    inc = {}
    for y in year.unique():
        idx = s.index[year == y]
        prev = s.index[s.index < idx[0]]
        a = prev[-1] if len(prev) else idx[0]
        inc[y] = (s[idx[-1]] / s[a]) - (b[idx[-1]] / b[a])
    best = max(inc, key=inc.get)
    idx = s.index[year == best]
    prev = s.index[s.index < idx[0]]
    a = prev[-1] if len(prev) else idx[0]
    days = (s.index[-1] - s.index[0]).days - (idx[-1] - a).days
    r = s.pct_change().fillna(0)
    want = float((1 + r[year != best]).prod()) ** (365.25 / days) - 1
    assert rep.metrics["s.cagr@drop_best_year"] == pytest.approx(want, abs=1e-12)
    assert rep.metrics["drop_best_year.year"] == best


def test_drop_best_year_with_cash_basis():
    rep = report(make(excess="cash"))
    assert rep.metrics["s.sharpe@drop_best_year"] is not None


def test_constant_hold_uses_average_exposure(full):
    (spec, panel, main, bench, cfg), rep = full
    w = float((1 - main.daily["cash_weight"]).mean())
    targets = {panel.calendar[0]: {"A": w}}
    k = fake_run_targets(targets, panel, dataclasses.replace(cfg, hold="constant"),
                         start=pd.Timestamp(spec.start), end=pd.Timestamp(spec.end))
    assert rep.metrics["k.cagr"] == M.annual_return(k.nav, spec.basis)
    assert rep.metrics["k.maxdd"] == M.max_drawdown(k.nav).depth


def test_shift_placebo_runs_every_nonzero_shift_and_statistic_follows_gate():
    for gate in ("objective", "offense", "defense", "none"):
        parts = make("2015-01-01", "2019-12-31", gate=gate)
        spec, panel, main, bench, cfg = parts
        calls = []

        def spy(targets, panel, cfg, *, start, end):
            calls.append(targets)
            return fake_run_targets(targets, panel, cfg, start=start, end=end)

        rep = report(parts, run_targets=spy)
        n = len(main.decisions)
        assert rep.metrics["p.shift.n"] == rep.metrics["p.shift.total"] == n - 1
        dates = [pd.Timestamp(d) for d in main.decisions["decided_on"]]
        values = list(main.decisions["target"])
        stats = []
        for k in range(1, n):
            want = {d: values[(i - k) % n] for i, d in enumerate(dates)}
            assert want in calls
            nav = fake_run_targets(want, panel, cfg, start=pd.Timestamp(spec.start), end=pd.Timestamp(spec.end)).nav
            c = M.compare(nav, bench.nav, spec.basis)
            stats.append({"offense": c["s.cagr"], "defense": c["s.maxdd"]}.get(gate, c["x.cagr_pp"] - c["x.dd_worse_pp"]))
        b = M.compare(main.nav, bench.nav, spec.basis)
        actual = {"offense": b["s.cagr"], "defense": b["s.maxdd"]}.get(gate, b["x.cagr_pp"] - b["x.dd_worse_pp"])
        assert rep.metrics["p.shift"] == (1 + sum(v >= actual for v in stats)) / n


def test_shift_placebo_samples_when_too_many(monkeypatch):
    monkeypatch.setattr(R, "MAX_SHIFTS", 20)
    parts = make("2019-01-01", "2019-12-31", every="B")
    a, b = report(parts, seed=5), report(parts, seed=5)
    assert a.metrics["p.shift.n"] == 20 and a.metrics["p.shift.total"] == len(parts[2].decisions) - 1
    assert a.metrics["p.shift"] == b.metrics["p.shift"]
    assert any("抽样" in n for n in a.notes)


def test_missing_variants_are_explained():
    rep = report(make("2019-01-01", "2021-12-31"))
    for v in ("gfc", "from2015"):
        assert rep.metrics[f"x.cagr_pp@{v}"] is None
        assert "2019-02" in rep.missing[f"x.cagr_pp@{v}"]
    assert rep.metrics["x.cagr_pp@from2020"] is not None
    assert rep.metrics["x.cagr_pp@from2023"] is None and "2021-12-31" in rep.missing["x.cagr_pp@from2023"]
    assert set(rep.missing) == {k for k, v in rep.metrics.items() if v is None}


def test_variant_run_failure_is_recorded_not_swallowed():
    parts = make("2019-01-01", "2021-12-31")

    def late_fails(strategy, panel, cfg, *, start, end):
        if cfg.fill.lag_bars == 5:
            raise MissingPrice("A 在 2019-03-01 无价")
        return fake_run(strategy, panel, cfg, start=start, end=end)

    rep = report(parts, run=late_fails)
    assert rep.metrics["x.cagr_pp@late"] is None and "无价" in rep.missing["x.cagr_pp@late"]


def test_no_decisions_means_no_placebo():
    spec, panel, main, bench, cfg = make("2019-01-01", "2020-12-31")
    main = dataclasses.replace(main, decisions=main.decisions.iloc[:1])
    rep = report((spec, panel, main, bench, cfg))
    assert rep.metrics["p.shift"] is None and "决策" in rep.missing["p.shift"]


def test_series_are_kept_for_local_only(full):
    _, rep = full
    assert {"s@cost2x", "b@cost2x", "s@late", "k"} <= set(rep.series)
    assert all(isinstance(v, pd.Series) for v in rep.series.values())


# ---------------------------------------------------------------- 审查 R1
def without_repeats(parts):
    """同一策略的另一种写法：目标没变就返回「不动」。"""
    spec, panel, main, bench, cfg = parts
    rows, last = [], None
    for t in main.decisions["target"]:
        rows.append(None if t == last else t)
        last = t
    quiet = main.decisions.assign(target=pd.Series(rows, index=main.decisions.index, dtype=object))
    assert 5 < sum(t is None for t in rows) < len(rows) - 5
    return spec, panel, dataclasses.replace(main, decisions=quiet), bench, cfg


def test_shift_placebo_is_the_same_when_unchanged_targets_are_left_out_R1():
    parts = make("2015-01-01", "2019-12-31")
    full_, quiet = report(parts), report(without_repeats(parts))
    assert {k: quiet.metrics[k] for k in R.SHIFT_KEYS} == {k: full_.metrics[k] for k in R.SHIFT_KEYS}


def test_shift_placebo_starts_at_the_first_target_R1():
    """第一次给目标之前的「不动」不参与平移。"""
    spec, panel, main, bench, cfg = make("2015-01-01", "2019-12-31")
    targets = [None, None, *main.decisions["target"].iloc[2:]]
    quiet = dataclasses.replace(main, decisions=main.decisions.assign(target=pd.Series(targets, dtype=object)))
    calls = []

    def spy(targets, *a, **k):
        calls.append(targets)
        return fake_run_targets(targets, *a, **k)
    rep = report((spec, panel, quiet, bench, cfg), run_targets=spy)
    assert rep.metrics["p.shift.total"] == len(targets) - 3
    first = pd.Timestamp(main.decisions["decided_on"].iloc[2])
    placebo = calls[-rep.metrics["p.shift.n"]:]
    assert all(min(c) == first and None not in c.values() for c in placebo)


def test_failed_shift_says_what_to_use_instead_R1():
    parts = make("2015-01-01", "2019-12-31")
    normal = 2                                                     # 恒定持有、2 倍成本的基准

    def fails(targets, panel, cfg, *, start, end):
        nonlocal normal
        normal -= 1
        if normal < 0:
            raise MissingPrice("A 在 2016-01-04 无价")
        return fake_run_targets(targets, panel, cfg, start=start, end=end)
    rep = report(parts, run_targets=fails)
    assert rep.metrics["p.shift"] is None
    assert "无价" in rep.missing["p.shift"] and "上市" in rep.missing["p.shift"] and "同池随机" in rep.missing["p.shift"]


@pytest.mark.parametrize("late", [
    T.FillRule(lag_bars=1),
    T.FillRule(lag_bars=0, same_bar_reason="合成测试"),
    T.FillRule(lag_bars=None, month_day=1),  # 月末决策时，下月首日恰好就是下一交易日
])
def test_late_fill_must_really_delay_the_order(late):
    spec, panel, main, bench, cfg = make("2019-01-01", "2020-12-31")
    spec = dataclasses.replace(spec, late_fill=late)
    rep = report((spec, panel, main, bench, cfg))
    assert rep.metrics["x.cagr_pp@late"] is None
    assert "未推迟" in rep.missing["x.cagr_pp@late"]
    assert "s@late" not in rep.series and "s@cost2x" in rep.series


def test_late_stress_requires_an_observable_delayed_date():
    spec, panel, main, bench, cfg = make("2019-01-01", "2020-12-31")
    spec = dataclasses.replace(spec, late_fill=T.FillRule(lag_bars=5000))
    rep = report((spec, panel, main, bench, cfg))
    assert rep.metrics["x.cagr_pp@late"] is None
    assert "窗口" in rep.missing["x.cagr_pp@late"]


def test_delay_is_checked_for_each_target_including_cash_but_not_skipped_decisions():
    spec, panel, main, _, cfg = make("2019-01-01", "2020-12-31")
    spec = dataclasses.replace(spec, late_fill=T.FillRule(lag_bars=None, month_day=1))
    # 首个目标推迟至下月。第二个日程恰逢月末，若给出清仓目标，两套规则就会同日成交。
    signals = pd.DataFrame({"decided_on": ["2019-02-11", "2019-02-28"], "target": [{"A": 1.0}, None]})
    main = dataclasses.replace(main, decisions=signals)
    assert R._late_issue(spec, panel, main, cfg) is None
    signals.at[1, "target"] = {}
    assert "2019-02-28" in R._late_issue(spec, panel, main, cfg)
    valid = dataclasses.replace(spec, late_fill=T.FillRule(lag_bars=None, month_day=2))
    assert R._late_issue(valid, panel, main, cfg) is None
