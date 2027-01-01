"""输入锁、行情入口、直读检查。全部用临时目录，不碰真实快照与 factor-data。"""

from __future__ import annotations

import json
import os
import subprocess
import sys

import numpy as np
import pandas as pd
import pytest

from factorlab import guard, store
from factorlab.schema import Manifest
from labkit import inputs
from labkit.errors import HashMismatch, LabError

META = dict(source_url="https://example.com/a.csv", fetched_at="2026-12-29T10:00:00+08:00", license="CC0")


@pytest.fixture
def study(tmp_path):
    subprocess.run(["git", "init", "-q", str(tmp_path)], check=True)
    d = tmp_path / "docs/research/demo-2026-12-29"
    d.mkdir(parents=True)
    return d


@pytest.fixture
def src(tmp_path):
    p = tmp_path / "raw.csv"
    p.write_text("date,close\n2020-01-02,1\n2020-01-03,2\n", encoding="utf-8")
    return p


def test_public_small_file_goes_to_inputs(study, src):
    inputs.lock_file(study, "a.csv", src, redistributable=True, **META)
    entry = json.loads((study / "inputs.lock.json").read_text())["inputs"]["a.csv"]
    assert set(entry) >= {"sha256", "bytes", "rows", "date_range", "source_url", "fetched_at", "license", "redistributable"}
    assert entry["rows"] == 2 and entry["date_range"] == ["2020-01-02", "2020-01-03"]
    assert inputs.open_inputs(study) == {"a.csv": study / "inputs/a.csv"}


@pytest.mark.parametrize("flag", [False, "unknown"])
def test_private_file_only_in_snapshots(study, src, flag, tmp_path):
    inputs.lock_file(study, "a.csv", src, redistributable=flag, **{**META, "license": "unknown"})
    assert not (study / "inputs").exists()
    path = inputs.open_inputs(study)["a.csv"]
    assert path.is_relative_to(tmp_path / "research-py/.snapshots") and path.parent.name == path.name[:2]
    assert inputs.is_private(study)


def test_big_public_file_goes_to_snapshots(study, tmp_path):
    big = tmp_path / "big.bin"
    big.write_bytes(b"x" * (inputs.INLINE_MAX_BYTES + 1))
    inputs.lock_file(study, "big.bin", big, redistributable=True, **META)
    assert ".snapshots" in str(inputs.open_inputs(study)["big.bin"])
    assert not inputs.is_private(study)


def test_changed_or_missing_input_is_reported(study, src):
    inputs.lock_file(study, "a.csv", src, redistributable=True, **META)
    (study / "inputs/a.csv").write_text("date,close\n2020-01-02,9\n")
    with pytest.raises(HashMismatch, match="a.csv"):
        inputs.open_inputs(study)
    (study / "inputs/a.csv").unlink()
    with pytest.raises(LabError, match="a.csv.*重新"):
        inputs.open_inputs(study)


def test_existing_name_is_not_overwritten(study, src, tmp_path):
    inputs.lock_file(study, "a.csv", src, redistributable=True, **META)
    inputs.lock_file(study, "a.csv", src, redistributable=True, **META)      # 同内容重复锁定无妨
    other = tmp_path / "other.csv"
    other.write_text("date,close\n2021-01-04,3\n")
    with pytest.raises(LabError, match="换个名字"):
        inputs.lock_file(study, "a.csv", other, redistributable=True, **META)


@pytest.mark.parametrize("bad", [
    dict(name="../a.csv"), dict(name=".hidden"), dict(license=""), dict(fetched_at="2026-12-29"),
    dict(fetched_at="昨天"), dict(redistributable="yes"), dict(license="unknown", redistributable=True), dict(source_url=""),
])
def test_bad_metadata_is_rejected(study, src, bad):
    kw = {"name": "a.csv", "redistributable": True, **META, **bad}
    name = kw.pop("name")
    with pytest.raises(LabError):
        inputs.lock_file(study, name, src, **kw)
    assert not (study / "inputs.lock.json").exists()


def test_linked_inputs_have_names_and_disappear(study, src):
    inputs.lock_file(study, "pub.csv", src, redistributable=True, **META)
    inputs.lock_file(study, "priv.csv", src, redistributable=False, **META)
    with inputs.linked_inputs(study) as d:
        assert sorted(p.name for p in d.iterdir()) == ["priv.csv", "pub.csv"]
        assert (d / "priv.csv").read_bytes() == src.read_bytes()
        kept = d
    assert not kept.exists()


def test_script_cannot_damage_originals(study, src):
    inputs.lock_file(study, "pub.csv", src, redistributable=True, **META)
    inputs.lock_file(study, "priv.csv", src, redistributable=False, **META)
    with inputs.linked_inputs(study) as d:
        (d / "pub.csv").write_text("改了")
        with pytest.raises(PermissionError):
            (d / "priv.csv").write_text("改了")
    inputs.open_inputs(study)


# ---------------------------------------------------------------- 行情入口
@pytest.fixture
def cn(tmp_path, monkeypatch):
    monkeypatch.setenv("FACTORLAB_DATA", str(tmp_path / "fd"))
    dates = pd.bdate_range("2023-10-26", "2023-11-06")
    codes = [f"60{i:04d}" for i in range(40)]
    rows = [{"date": d, "code": c, "open": 1.0, "high": 1.0, "low": 1.0, "close": 1.0, "close_adj": 2.0} for d in dates for c in codes]
    store.write_prices("cn", pd.DataFrame(rows))
    store.write_securities("cn", pd.DataFrame({"code": codes, "delist_date": [pd.Timestamp("2024-01-05")] + [pd.NaT] * 39,
                                               "status": ["delisted"] + ["listed"] * 39}))
    store.write_manifest(Manifest(market="cn", source="t", survivorship="A", downloaded_at="2026-01-01T00:00:00+00:00",
                                  coverage=("2023-10-26", "2023-11-06"), rows=len(rows), securities=40, sha256={}))
    return codes


def test_load_prices_universe(cn):
    everything, meta = inputs.load_prices("cn", ["close_adj", "open_adj"], universe="all")
    assert set(everything) == {"close_adj", "open_adj"}
    assert everything["close_adj"].shape[1] == 40 and everything["close_adj"].index.max() < pd.Timestamp("2023-11-01")
    assert np.allclose(everything["open_adj"], 2.0)
    assert meta["explore_frac"] == 1.0 and meta["lockbox_cut"] == "2023-11-01" and meta["snapshot"]
    assert (meta["securities"]["status"] == "listed").all()          # 锁箱期退市不得泄露
    part, meta = inputs.load_prices("cn", ["close_adj"], universe="explore", end="2023-10-27")
    assert set(part["close_adj"].columns) == set(guard.split_codes(cn, "explore", 0.7))
    assert part["close_adj"].index.max() == pd.Timestamp("2023-10-27")
    assert meta["explore_frac"] == 0.7


def test_load_prices_needs_universe(cn):
    with pytest.raises(TypeError):
        inputs.load_prices("cn", ["close"])
    with pytest.raises(LabError, match="universe"):
        inputs.load_prices("cn", ["close"], universe="full")
    with pytest.raises(LabError, match="us_kf"):
        inputs.load_prices("us_kf", ["close"], universe="all")
    with pytest.raises(LabError, match="没有的字段"):
        inputs.load_prices("cn", ["pe"], universe="all")


def test_market_snapshot_survives_live_update(study, cn, tmp_path):
    inputs.ref_market(study, "cn")
    assert inputs.uses_factor_data(study) and inputs.is_private(study)
    original, meta = inputs.load_prices("cn", ["close_adj"], universe="all")
    live = store.market_dir("cn") / "prices.parquet"
    pd.read_parquet(live).assign(close_adj=3.0).to_parquet(live, index=False)
    manifest = live.with_name("MANIFEST.json")
    manifest.write_text(manifest.read_text().replace('"rows"', '"rows2"'))
    with inputs.linked_inputs(study):
        restored, restored_meta = inputs.load_prices("cn", ["close_adj"], universe="all")
        replay_env = inputs.replay_market_env(inputs.market_env(), tmp_path / "replay")
        replay_root = replay_env[store.RESEARCH_ROOT_ENV]
        assert replay_root != str(store.root())
        child = subprocess.run(
            [sys.executable, "-c", 'from labkit.inputs import load_prices; '
             'print(load_prices("cn", ["close_adj"], universe="all")[1]["snapshot"])'],
            env={**os.environ, **replay_env}, check=True, capture_output=True, text=True,
        )
    pd.testing.assert_frame_equal(original["close_adj"], restored["close_adj"])
    assert meta["snapshot"] == restored_meta["snapshot"]
    assert child.stdout.strip() == meta["snapshot"]


def test_market_lock_refuses_prices_mismatching_market_manifest(study, cn):
    live = store.market_dir("cn") / "prices.parquet"
    pd.read_parquet(live).assign(close_adj=3.0).to_parquet(live, index=False)
    with pytest.raises(HashMismatch, match=r"prices\.parquet"):
        inputs.ref_market(study, "cn")
    assert not inputs.read_lock(study)


def test_market_input_check_verifies_locked_payload_bytes(study, cn):
    entry = inputs.ref_market(study, "cn")
    sha = entry["files"]["cn/prices.parquet"]
    blob = inputs.snapshots_dir(study) / sha[:2] / sha
    blob.chmod(0o644)
    blob.write_bytes(b"changed")
    with pytest.raises(HashMismatch, match=r"prices\.parquet"):
        inputs.open_inputs(study)


def test_market_access_requires_a_lock_during_research(study, cn):
    with inputs.linked_inputs(study):
        with pytest.raises(LabError, match="--factor-market cn"):
            inputs.load_prices("cn", ["close_adj"], universe="all")


def test_legacy_market_lock_also_checks_data_bytes(study, cn):
    inputs.ref_market(study, "cn")
    entries = inputs.read_lock(study)
    files = entries["market-cn.json"].pop("files")
    for sha in files.values():
        inputs.snapshot_path(inputs.snapshots_dir(study), sha).unlink()
    inputs.write_json(study / inputs.LOCK_NAME, {"schema": 1, "inputs": entries})
    inputs.open_inputs(study)
    live = store.market_dir("cn") / "prices.parquet"
    pd.read_parquet(live).assign(close_adj=3.0).to_parquet(live, index=False)
    with pytest.raises(HashMismatch, match=r"prices\.parquet"):
        inputs.open_inputs(study)


def test_market_lock_checks_separate_fundamentals_manifest(study, cn):
    root = store.market_dir("cn")
    fin = root / "fin_pit.parquet"
    pd.DataFrame({"value": [1]}).to_parquet(fin, index=False)
    (root / "fin_pit.meta.json").write_text(json.dumps({"sha256": inputs.sha256_file(fin)}))
    entry = inputs.ref_market(study, "cn")
    assert entry["files"]["cn/fin_pit.parquet"] == inputs.sha256_file(fin)
    pd.DataFrame({"value": [2]}).to_parquet(fin, index=False)
    with pytest.raises(HashMismatch, match=r"fin_pit\.parquet"):
        inputs.ref_market(study, "cn")
    assert inputs.read_lock(study)["market-cn.json"] == entry


def test_direct_reads_only_scans_this_study(study):
    (study / "ok.py").write_text('"""不直读 factor-data"""\nfrom labkit.inputs import load_prices\n')
    (study.parent / "other.py").write_text('P = "factor-data/cn/prices.parquet"\n')
    assert inputs.direct_reads(study) == []
    (study / "a.py").write_text('import pandas as pd\nx = pd.read_parquet("research-py/factor-data/cn/prices.parquet")\n')
    (study / "b.py").write_text("from factorlab import store\nx = store.load_panel('cn', ['close'], raw=True)\n")
    found = inputs.direct_reads(study)
    assert any(p.startswith("a.py:2") for p in found) and any(p.startswith("b.py:1") for p in found)
    assert any("raw=True" in p for p in found) and all("load_prices" in p for p in found)
