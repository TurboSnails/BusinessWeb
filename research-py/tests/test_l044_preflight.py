"""L-044 只使用公开 R9 汇总与合成的本机文件。"""

import hashlib
import json
import shutil

import pytest
from scipy.stats import norm

from factorlab.guard import holm
from scripts import l044_preflight as prep


def test_public_report_uses_only_r9_summaries(tmp_path, monkeypatch, capsys):
    monkeypatch.setattr(prep, "ROOT", tmp_path)
    assert prep.main(["--public-only"]) == 0
    report = json.loads(capsys.readouterr().out)
    assert not list(tmp_path.iterdir())
    assert not report["unseal_authorized"] and not report["rolling_power_done"]
    assert "batch" not in report and "manifest_coverage" not in report
    cases = report["approximation"]
    assert tuple(cases["draft"]) == prep.NAMES
    assert tuple(cases["combo_post2000"]) == ("L044_COMBO4",)
    baseline = cases["draft"]["L044_COMBO4"]
    assert [row["months"] for row in baseline] == [35, 36, 37]
    assert baseline[0]["m_star"] == pytest.approx(0.01783635, abs=1e-8)
    assert baseline[0]["floor"] * 2 == baseline[0]["m_star"]
    assert baseline[0]["lower"] == pytest.approx(0.06485, abs=0.00001)
    assert baseline[2]["upper"] == pytest.approx(0.18451, abs=0.00001)
    assert cases["combo_post2000"]["L044_COMBO4"][0]["se"] == baseline[0]["se"]
    assert cases["half_full"]["L044_COMBO4"][0]["floor"] == pytest.approx(0.02357218 / 4)
    assert cases["draft"]["L044_EP"][0]["m_star"] == pytest.approx(0.02446482)
    assert cases["draft"]["L044_NI"][0]["m_star"] == pytest.approx(0.01155302)
    assert cases["singles_min"]["L044_NI"] == cases["draft"]["L044_NI"]
    for name in ("L044_RESVAR", "L044_EP"):
        tight = cases["singles_min"][name][0]
        assert tight["m_star"] == cases["half_full"][name][0]["m_star"]
        assert tight["se"] == cases["draft"][name][0]["se"]


@pytest.mark.parametrize("name", prep.R9)
def test_r9_change_refuses_report(name, tmp_path):
    for f in prep.R9:
        shutil.copyfile(prep.ROUNDS / f, tmp_path / f)
    with (tmp_path / name).open("ab") as out:
        out.write(b" ")
    with pytest.raises(ValueError, match=name):
        prep.scenarios(tmp_path)


def test_approximation_checks_both_gates_and_uses_all_four_slots():
    # 在同一行的其它三个 p 取极值时，Holm 允许的单项原始 p 覆盖两端。
    for p in (0.01249, 0.0125, 0.04999, 0.05):
        assert bool(holm([p, 1, 1, 1])[0][0] < 0.05) == (p < 0.0125)
        assert bool(holm([p, 0, 0, 0])[0][0] < 0.05) == (p < 0.05)
    anchor = {"alpha_ann": 0.02, "alpha_t": 2, "n": 140}
    plan = prep.power(anchor, 0.02, 35)
    assert plan["se"] == pytest.approx(0.02)
    assert plan["lower"] == pytest.approx(norm.sf(norm.isf(0.0125) - 1))
    assert plan["upper"] == pytest.approx(norm.sf(norm.isf(0.05) - 1))
    wide = prep.power(anchor, 0.1, 35)
    assert wide["lower"] == wide["upper"] == wide["magnitude_only"]
    with pytest.raises(ValueError):
        prep.power({**anchor, "alpha_t": float("nan")}, 0.02, 35)


@pytest.fixture
def local(tmp_path, monkeypatch):
    # 假文件没有任何有效的数据格式，成功验证只应需要字节流。
    def sha(path):
        return hashlib.sha256(path.read_bytes()).hexdigest()

    monkeypatch.setattr(prep, "ROOT", tmp_path)
    folder = tmp_path / "factor-data/us_kf"
    (folder / "raw").mkdir(parents=True)
    parquet = folder / "portfolios.parquet"
    parquet.write_bytes(b"fake")
    monkeypatch.setattr(prep, "PARQUET", sha(parquet))
    zips, datasets, hashes = {}, {}, {parquet.name: sha(parquet)}
    for name in prep.ZIPS:
        path = folder / f"raw/{name}_CSV.zip"
        path.write_bytes(name.encode())
        zips[name] = hashes[str(path.relative_to(folder))] = sha(path)
        datasets[name] = {"start": "1963-07-31", "end": "2026-09-30", "weightings": ["vw"],
                          "missing_cells": 0, "sha256": zips[name], "portfolios": 1, "rows": 759,
                          "created_from": "This file was created using the 202609 CRSP database."}
    monkeypatch.setattr(prep, "ZIPS", zips)
    manifest = {"market": "us_kf", "coverage": ["1926-02-28", "2026-09-30"], "datasets": datasets, "sha256": hashes}
    (folder / "MANIFEST.json").write_text(json.dumps(manifest))
    config = {"markets": {"us_kf": prep.WINDOW}, "budget_candidates": 24, "embargo_months": 1}
    history = [{"market": "us_kf", "batch_id": "L042-2026Q4", "quarter": "2026Q4",
                "interval": list(prep.WINDOW.values()), "test_override": False,
                "candidates": [{"factor": "L042_R1"}, {"factor": "L042_R2"}]}]
    for f, data in [("factorlab/lockbox.json", config), ("factor-ledger/unseals.json", history)]:
        (tmp_path / f).parent.mkdir()
        (tmp_path / f).write_text(json.dumps(data))
    return folder, manifest


def test_read_only_check_and_missing_input(local, capsys):
    folder, _ = local
    files = {f: f.read_bytes() for f in prep.ROOT.rglob("*") if f.is_file()}
    assert prep.main([]) == 0
    report = json.loads(capsys.readouterr().out)
    assert report["manifest_coverage"] == {"verified_files": 6, "from": "2023-11", "through": "2026-09", "nominal_months": 35}
    assert report["batch"] == {"quarter": "2027Q1", "used": 2, "proposed": 4, "budget": 24}
    assert files == {f: f.read_bytes() for f in prep.ROOT.rglob("*") if f.is_file()}
    (folder / "portfolios.parquet").unlink()
    assert prep.main([]) == 3
    out, err = capsys.readouterr()
    assert not out and "portfolios.parquet" in err


@pytest.mark.parametrize("field,value", [("start", "1963-08-31"), ("end", "2026-08-31"),
                                         ("end", "2026-11-30"), ("created_from", "202610 CRSP"),
                                         ("weightings", ["ew"]), ("missing_cells", 1), ("sha256", "x"), ("rows", 758)])
def test_one_leg_invalidates_vintage(local, field, value):
    folder, manifest = local
    manifest["datasets"]["Portfolios_Formed_on_AC"][field] = value
    (folder / "MANIFEST.json").write_text(json.dumps(manifest))
    with pytest.raises(ValueError, match="Formed_on_AC"):
        prep.check_kf(folder)


@pytest.mark.parametrize("file", ["portfolios.parquet", "raw/Portfolios_Formed_on_AC_CSV.zip"])
def test_even_replacing_manifest_and_file_together_cannot_swap_vintage(local, file):
    folder, manifest = local
    (folder / file).write_bytes(b"different")
    manifest["sha256"][file] = hashlib.sha256(b"different").hexdigest()
    (folder / "MANIFEST.json").write_text(json.dumps(manifest))
    with pytest.raises(ValueError, match=file):
        prep.check_kf(folder)


def test_same_quarter_budget_and_missing_history(local):
    config = json.loads((prep.ROOT / "factorlab/lockbox.json").read_text())
    rows = json.loads((prep.ROOT / "factor-ledger/unseals.json").read_text())
    next_batch = {"market": "us", "quarter": "2027Q1", "batch_id": "other"}
    assert prep.check_batch(config, rows + [next_batch])["used"] == 2
    with pytest.raises(ValueError, match="同季"):
        prep.check_batch(config, rows + [{**next_batch, "market": "us_kf"}])
    with pytest.raises(ValueError, match="预算|名额"):
        prep.check_batch({**config, "budget_candidates": 5}, rows)
    with pytest.raises(ValueError, match="历史批次"):
        prep.check_batch(config, [])
    config["markets"]["us_kf"]["start"] = "2023-12-01"
    with pytest.raises(ValueError, match="窗口"):
        prep.check_batch(config, rows)
