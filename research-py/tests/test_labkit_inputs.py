"""输入锁、行情入口、直读检查。全部用临时目录，不碰真实快照与 factor-data。"""

from __future__ import annotations

import json
import subprocess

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


def test_ref_market_detects_update(study, cn):
    inputs.ref_market(study, "cn")
    assert inputs.uses_factor_data(study) and inputs.is_private(study)
    inputs.open_inputs(study)
    manifest = store.market_dir("cn") / "MANIFEST.json"
    manifest.write_text(manifest.read_text().replace('"rows"', '"rows2"'))
    with pytest.raises(HashMismatch, match="factor-data"):
        inputs.open_inputs(study)


def test_direct_reads_only_scans_this_study(study):
    (study / "ok.py").write_text('"""不直读 factor-data"""\nfrom labkit.inputs import load_prices\n')
    (study.parent / "other.py").write_text('P = "factor-data/cn/prices.parquet"\n')
    assert inputs.direct_reads(study) == []
    (study / "a.py").write_text('import pandas as pd\nx = pd.read_parquet("research-py/factor-data/cn/prices.parquet")\n')
    (study / "b.py").write_text("from factorlab import store\nx = store.load_panel('cn', ['close'], raw=True)\n")
    found = inputs.direct_reads(study)
    assert any(p.startswith("a.py:2") for p in found) and any(p.startswith("b.py:1") for p in found)
    assert any("raw=True" in p for p in found) and all("load_prices" in p for p in found)
