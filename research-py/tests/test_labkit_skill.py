"""strategy-mining skill：链接都打得开，全市场例子对得上现在的接口。行情是合成的。"""

from __future__ import annotations

import re
from pathlib import Path

import numpy as np
import pandas as pd
import pytest

from labkit import engine, inputs, lookahead
from labkit._replay import load_spec

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / ".agents/skills/strategy-mining"
PAGES = sorted(SKILL.rglob("*.md"))
CODES = [f"60{i:04d}" for i in range(40)] + ["688001"]
CUT = pd.Timestamp("2023-11-01")


@pytest.mark.parametrize("page", PAGES, ids=lambda p: p.name)
def test_links_open(page):
    links = re.findall(r"\]\((?!https?://)([^)#]+)", page.read_text(encoding="utf-8"))
    assert [x for x in links if not (page.parent / x).exists()] == []


def test_claude_finds_the_same_skill():
    assert (ROOT / ".claude/skills/strategy-mining/SKILL.md").samefile(SKILL / "SKILL.md")


def fake_prices(market, fields, *, universe, start):
    """40 只主板股票加 1 只科创板；600000 在 2006-08 退市，600001 停牌过一段。"""
    days = pd.bdate_range("2005-06-01", "2006-12-29").union(pd.bdate_range("2023-10-02", "2023-10-31"))
    names = pd.Index(CODES, name="code")                # 真实宽表的列索引带这个名字
    rng = np.random.default_rng(7)
    close = pd.DataFrame(10 * np.exp(np.cumsum(rng.normal(0, 0.01, (len(days), len(CODES))), axis=0)), index=days, columns=names)
    close.loc["2006-08-01":, "600000"] = np.nan
    close.loc["2006-05-20":"2006-06-10", "600001"] = np.nan
    flat = pd.DataFrame(0.0, index=days, columns=names)
    wide = {"close": close, "close_adj": close, "mcap_float": close * np.arange(1, len(CODES) + 1), "is_st": flat, "limit_up": flat}
    sec = pd.DataFrame({"code": CODES, "list_date": "2005-01-04", "delist_date": [pd.Timestamp("2006-08-15"), *[None] * (len(CODES) - 1)]})
    return {f: wide[f] for f in fields}, {"lockbox_cut": str(CUT.date()), "securities": sec}


def test_full_market_example_runs(tmp_path, monkeypatch):
    code, = re.findall(r"```python\n(.*?)```", (SKILL / "references/full-market.md").read_text(encoding="utf-8"), flags=re.S)
    entry = tmp_path / "study_def.py"
    entry.write_text(code, encoding="utf-8")
    monkeypatch.setattr(inputs, "load_prices", fake_prices)
    spec = load_spec(entry)
    raw = spec.parse({})
    panel = spec.build_panel(raw)
    assert "688001" not in panel.close and panel.calendar[-1] == CUT
    assert lookahead.check_strategy_source(entry) == []
    assert lookahead.check_study(entry, raw).status == "pass"

    cfg = spec.config(panel)
    held = engine.run(spec.strategy(), panel, cfg, start=spec.start, end="2006-12-29")
    base = engine.run_targets(spec.benchmark(panel), panel, cfg, start=spec.start, end="2006-12-29")
    assert np.isfinite(held.nav.to_numpy()).all() and np.isfinite(base.nav.to_numpy()).all()
    assert -0.04 < held.nav.pct_change().min() < -0.025                 # 600000 市值最小、一直在篮子里，退市按归零
