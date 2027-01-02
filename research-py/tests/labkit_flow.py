"""流程测试的公共件：临时 git 仓库、合成数据、可注入的假引擎。"""

from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
from datetime import date
from types import SimpleNamespace

import numpy as np
import pandas as pd

from labkit import gates
from labkit import inputs as I
from labkit import metrics as M
from labkit import registry as R
from labkit import study as S
from labkit.types import DECISION_COLUMNS, LEDGER_COLUMNS, EngineState, Result

DAY = date(2027, 2, 1)
META = dict(source_url="https://example.com/x", fetched_at="2027-01-20T10:00:00+08:00", license="CC0", redistributable=True)
HEAD = ("# 研究登记簿\n\n| 编号 | 日期 | 候选 | 预注册 | 标的 / 数据 | 候选数 | 结论 |\n|---|---|---|---|---|---|---|\n"
        "| L-406 | 2026-12-29 | [黄金](x/PLAN.md) | `abc` | 黄金 | 0 确认，1 项探索 | 不通过 |\n\n合计：1 个。\n")


def git(repo, *args):
    return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args], cwd=repo, check=True,
                          capture_output=True, text=True).stdout


def commit(study, message="x"):
    git(study.lab.root, "add", "-A"), git(study.lab.root, "commit", "-qm", message)


def make_repo(tmp_path) -> R.Lab:
    root = tmp_path / "repo"
    (root / "docs/research").mkdir(parents=True)
    git(tmp_path, "init", "-q", "-b", "main", str(root))
    (root / "docs/research/LEDGER.md").write_text(HEAD, encoding="utf-8")
    (root / ".gitignore").write_text("docs/research/*/local/\nresearch-py/.snapshots/\npublic/data/\n__pycache__/\n")
    lab = R.Lab(root)
    sync_registry(lab)
    git(root, "add", "-A"), git(root, "commit", "-qm", "init")
    return lab


def sync_registry(lab, rows=()):
    lab.registry.parent.mkdir(parents=True, exist_ok=True)
    rows = list(rows)
    metadata = {
        "registryVersion": 3,
        "ledgerSha256": hashlib.sha256(lab.ledger.read_bytes()).hexdigest(),
        "studiesSha256": hashlib.sha256(lab.studies.read_bytes()).hexdigest() if lab.studies.exists() else None,
    }
    lab.registry.write_text(json.dumps({**metadata, "rows": rows}))
    lab.texts.write_text(json.dumps({**metadata, "data": {r["key"]: r["conclusion"] for r in rows}}))


def prices() -> pd.DataFrame:
    days = pd.bdate_range("2005-01-03", "2024-12-31")
    rng = np.random.default_rng(7)
    return pd.DataFrame({"date": days, "code": "SPY", "close": 100 * np.exp(np.cumsum(rng.normal(3e-4, 0.01, len(days))))})


STUDY_DEF = '''"""测试策略：收盘在长均线之上持有，否则现金。"""
import numpy as np
import pandas as pd

import helper
from labkit.costs import FlatCost, zero_cash
from labkit.types import Basis, Check, Decision, FillRule, Panel, PanelMeta, RunConfig, Schedule, StudySpec


def parse(paths):
    return {"prices": pd.read_csv(paths["prices.csv"], parse_dates=["date"]),
            "calendar": pd.read_csv(paths["calendar.csv"], parse_dates=["date"])}


def build_panel(raw):
    close = raw["prices"].pivot(index="date", columns="code", values="close").sort_index()
    return Panel(calendar=pd.DatetimeIndex(raw["calendar"]["date"]), close=close,
                 meta=PanelMeta(basis="total", ccy="USD", tz="America/New_York", sources=("prices.csv",)))


class Rule:
    name = "ma"
    version = 1
    fields = ("close",)
    features = ()
    lookback = helper.WINDOW
    schedule = Schedule("month_end")

    def decide(self, view, state):
        close = view.history("close", helper.WINDOW)["SPY"]
        return Decision(target={"SPY": 1.0} if close.iloc[-1] > close.mean() else {})


def config(panel):
    return RunConfig(fill=FillRule(lag_bars=1), costs=FlatCost(10), cash=zero_cash(panel.calendar), hold="drift",
                     charge_initial=False)


def benchmark(panel):
    return {panel.close.index[0]: {"SPY": 1.0}}


SPEC = StudySpec(parse=parse, raw_time={"prices": "date"}, build_panel=build_panel, strategy=Rule, config=config,
                 benchmark=benchmark, late_fill=FillRule(lag_bars=2), start="2006-01-03", end="2024-12-30",
                 basis=Basis(years="calendar", periods_per_year=252, excess_over="zero"), gate="objective",
                 replicate_tol=1e-9, extra=lambda ctx: {"e.trades": float(len(ctx.main.ledger))})
'''


# 第二实现：直接照规则重写一遍（只算 replicate 要求的几个数）
REPLICATE = '''"""第二份计算。"""
import json
import sys
from pathlib import Path

import pandas as pd


def stats(nav):
    years = (nav.index[-1] - nav.index[0]).days / 365.25
    return (nav.iloc[-1] / nav.iloc[0]) ** (1 / years) - 1, float((nav / nav.cummax() - 1).min())


def main(inputs, out):
    px = pd.read_csv(inputs / "prices.csv", parse_dates=["date"]).set_index("date")["close"]
    ma = px.rolling(100).mean()
    last = px.index.to_series().groupby([px.index.year, px.index.month]).max()
    last = [d for d in last if d in px.index[:-1] and (d.year, d.month) != (px.index[-1].year, px.index[-1].month)]
    held, nav, cur, pending, rows = 0.0, 1.0, 1.0, None, {}
    start = pd.Timestamp("2006-01-03")
    first = max(d for d in last if px.index[px.index.get_loc(d) + 1] <= start)
    prev = None
    for d, p in px.items():
        if d >= start and prev is not None:
            if d > start and held:
                nav *= p / prev
            if pending is not None:
                if d > start and pending != held:
                    nav *= 1 - 0.001
                held, pending = pending, None
            if d <= pd.Timestamp("2024-12-30"):
                rows[d] = nav
        if d in last and d >= first:
            pending = 1.0 if p > ma[d] else 0.0
        prev = p
    s = pd.Series(rows)
    b = px[s.index[0]:s.index[-1]]
    b = b / b.iloc[0]
    out.write_text(json.dumps(dict(zip(["s.cagr", "s.maxdd", "b.cagr", "b.maxdd"], [float(x) for x in (*stats(s), *stats(b))]))))
    s.rename_axis("date").rename("nav").to_csv(out.parent / "nav.csv")


main(Path(sys.argv[1]), Path(sys.argv[2]))
'''


class FakeKernel(S.Kernel):
    """不依赖引擎：净值由价格直接给出，判定、指标用真模块。"""

    def __init__(self, edge=0.0002, lookahead="pass", vol=1.0):
        self.edge, self.status, self.vol, self.calls = edge, lookahead, vol, []

    def _result(self, panel, start, end, drift, vol=1.0):
        px = panel.close["SPY"][start:end]
        ret = (px.pct_change().fillna(0) * vol + drift).to_numpy().copy()
        ret[0] = 0.0
        nav = pd.Series(np.cumprod(1 + ret), index=px.index)
        decided = pd.DataFrame([["2006-01-31", {"SPY": 1.0}, "", "h", None, False]], columns=list(DECISION_COLUMNS))
        return Result(nav=nav, daily=pd.DataFrame({"cash_weight": 0.0}, index=nav.index),
                      ledger=pd.DataFrame(columns=list(LEDGER_COLUMNS)), decisions=decided,
                      state=EngineState(None, 1.0, {}, {}, {}, (), {}, True), flags=("t",))

    def run(self, strategy, panel, cfg, *, start, end, state=None):
        self.calls.append("run")
        return self._result(panel, start, end, self.edge, self.vol)

    def run_targets(self, targets, panel, cfg, *, start, end):
        return self._result(panel, start, end, 0.0)

    def robust_report(self, spec, panel, main, bench, cfg, *, run, run_targets, seed):
        got = M.compare(main.nav, bench.nav, spec.basis)
        metrics = dict(got)
        for v in ("cost2x", "late", "drop_best_year", "half1", "half2", "from2015", "from2020", "from2023", "gfc"):
            metrics |= {f"{k}@{v}": x for k, x in got.items()}
        return SimpleNamespace(metrics=metrics, missing={}, series={"s@late": main.nav}, notes=[])

    def check_study(self, study_def, raw, *, parse_paths=None):
        return SimpleNamespace(status=self.status, first_bad_date="2010-06-30" if self.status != "pass" else None, what="decision", name="decide")

    def check_strategy_source(self, path):
        return []

    def judge(self, *a, **k):
        return gates.judge(*a, **k)


def fill_plan(study):
    p = study.plan
    p.write_text(S.PLACEHOLDER.sub("已写明。", p.read_text(encoding="utf-8")), encoding="utf-8")


def set_meta(study, **changes):
    meta = json.loads((study.dir / "study.json").read_text(encoding="utf-8"))
    for key, value in changes.items():
        meta[key] = {**meta[key], **value} if isinstance(value, dict) and isinstance(meta.get(key), dict) else value
    I.write_json(study.dir / "study.json", meta)
    return S.open_study(study.lab, study.dir)


def make_study(lab, tmp_path, *, engine="labkit", kind="explore", private=False, **kw):
    study, _ = S.new(lab, "ma-demo", title="均线持有", market="US", kind=kind, engine=engine, method="ma", data="美股 2005 至 2024",
                     today=DAY, **kw)
    px = prices()
    src = tmp_path / "prices.csv"
    px.to_csv(src, index=False)
    meta = {**META, **({"redistributable": False, "license": "禁止转发"} if private else {})}
    I.lock_file(study.dir, "prices.csv", src, **meta)
    cal = tmp_path / "calendar.csv"
    pd.DataFrame({"date": pd.bdate_range("2005-01-03", "2025-01-10")}).to_csv(cal, index=False)
    I.lock_file(study.dir, "calendar.csv", cal, **META)
    study = set_meta(study, data={"survivorship": "不适用", "strategy_basis": "total", "benchmark_basis": "total"})
    fill_plan(study)
    if engine == "labkit":
        (study.dir / "study_def.py").write_text(STUDY_DEF, encoding="utf-8")
        (study.dir / "helper.py").write_text("WINDOW = 100\n", encoding="utf-8")
    (study.dir / "replicate.py").write_text(REPLICATE, encoding="utf-8")
    return study


def clone(study, tmp_path):
    """把建好的仓库整份复制给一个测试用，省得每个测试从头走一遍 git。"""
    shutil.copytree(study.lab.root, tmp_path / "repo", symlinks=True)
    return S.open_study(R.Lab(tmp_path / "repo"), study.dir.name)


def freeze_all(study, kernel):
    """登记 → 提交 → 冻结 → 提交。"""
    S.register(study)
    sync_registry(study.lab)
    study = S.open_study(study.lab, study.dir)
    commit(study, "预登记")
    S.freeze(study, kernel)
    commit(study, "冻结")
    return study
