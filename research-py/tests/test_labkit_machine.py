"""换电脑：打包、解包、清单与一致性核对。数据全是合成的，金标准测试换成假命令。"""

from __future__ import annotations

import hashlib
import io
import json
import sys
import tarfile

import pytest

from labkit import cli
from labkit import inputs as I
from labkit import machine as M
from labkit import study as S
from labkit.errors import EXIT_ERROR, EXIT_MISMATCH, EXIT_OK, LabError
from labkit_flow import META, FakeKernel, git, make_repo

IGNORE = "docs/research/*/local/\nresearch-py/.snapshots/\nresearch-py/factor-data/\ndata-raw/*/raw/\npublic/data/\n__pycache__/\n*.log\n"
PASS = [sys.executable, "-c", "print('13 passed in 9s')"]
FAIL = [sys.executable, "-c", "print('1 failed, 12 passed'); raise SystemExit(1)"]
FILES = {
    "data-raw/hk-short/raw/甲.json": b"{}",
    "data-raw/hk-short/raw/__pycache__/x.pyc": b"no",
    "data-raw/hk-short/raw/fetch.log": b"no",
    "docs/research/old-2026-11-01/local/.pytest_cache/README.md": b"no",
    "docs/research/old-2026-11-01/local/nav.csv": b"date,nav\n",
    "research-py/factor-data/cn/prices.parquet": b"cn-prices",
    "research-py/factor-data/cn/raw/kline/1.json": b"cache",
    "research-py/factor-data/disk-guard.sh": b"helper",
}
PACKED = {"data-raw/hk-short/raw/甲.json", "docs/research/old-2026-11-01/local/nav.csv", "research-py/factor-data/cn/prices.parquet"}


def put(root, files):
    for name, body in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_bytes(body)


@pytest.fixture
def lab(tmp_path):
    """原来那台电脑：有不进 git 的数据，清单已提交。"""
    lab = make_repo(tmp_path)
    (lab.root / ".gitignore").write_text(IGNORE)
    put(lab.root, FILES)
    return lab


def clone(lab, tmp_path):
    """新电脑：只有 git 里的东西。"""
    git(lab.root, "add", "-A"), git(lab.root, "commit", "-qm", "x")
    root = tmp_path / "new"
    git(tmp_path, "clone", "-q", str(lab.root), str(root))
    return type(lab)(root)


def locked_study(lab, body=b"1,2\n"):
    folder = lab.research / "demo-2027-02-01"
    folder.mkdir()
    src = lab.root / "src.csv"
    src.write_bytes(body)
    I.lock_file(folder, "x.csv", src, **{**META, "redistributable": False})
    src.unlink()
    return folder


# ---------------------------------------------------------------- 选哪些文件
def test_picks_ignored_research_data_only(lab):
    put(lab.root, {"docs/research/new.md": "没提交".encode(), "research-py/.secrets/sec_user_agent": b"me", "valuation-reports/x.md": b"x"})
    assert set(M.local_files(lab)) == PACKED


def test_groups_are_readable():
    assert M.group_of("data-raw/hk-short/raw/a.json") == "data-raw/hk-short"
    assert M.group_of("docs/research/old/local/nav.csv") == "docs/research/old"
    assert M.group_of("research-py/factor-data/us_kf/raw/a.zip") == "research-py/factor-data/us_kf"


# ---------------------------------------------------------------- 打包与解包
def test_round_trip_to_a_new_computer(lab, tmp_path):
    folder = locked_study(lab)
    got = M.pack(lab, tmp_path / "out")
    assert got.path.parent == tmp_path / "out" and got.files == len(PACKED) + 1
    new = clone(lab, tmp_path)
    before = M.compare(new)
    assert {g.state for g in before} == {"缺"} and M.missing_inputs(new) == {folder.name: ["x.csv"]}
    M.unpack(new, got.path)
    assert {g.state for g in M.compare(new)} == {"一致"} and M.missing_inputs(new) == {}
    assert (new.root / "data-raw/hk-short/raw/甲.json").read_bytes() == b"{}"
    assert git(new.root, "status", "--porcelain") == ""                     # 没有往仓库里多放东西


def test_unpack_refuses_to_overwrite_different_file(lab, tmp_path):
    got = M.pack(lab, tmp_path)
    new = clone(lab, tmp_path)
    put(new.root, {"data-raw/hk-short/raw/甲.json": b"mine"})
    with pytest.raises(LabError, match="--force"):
        M.unpack(new, got.path)
    assert (new.root / "data-raw/hk-short/raw/甲.json").read_bytes() == b"mine"
    assert not (new.root / "docs/research/old-2026-11-01").exists()          # 一个都没写
    M.unpack(new, got.path, force=True)
    assert (new.root / "data-raw/hk-short/raw/甲.json").read_bytes() == b"{}"


@pytest.mark.parametrize("name", ["research-py/labkit/engine.py", ".git/hooks/pre-commit", "../x", "data-raw/../AGENTS.md"])
def test_unpack_refuses_paths_outside_data_folders(lab, tmp_path, name):
    from factorlab import datapack

    body = b"x"
    bad = tmp_path / "bad.tar"
    man = {"format": M.FORMAT, "files": [{"path": name, "size": 1, "sha256": hashlib.sha256(body).hexdigest()}]}
    with tarfile.open(bad, "w") as tar:
        text = json.dumps(man).encode()
        tar.addfile(datapack._tarinfo(datapack.MANIFEST_NAME, len(text), 0), io.BytesIO(text))
        tar.addfile(datapack._tarinfo(name, 1, 0), io.BytesIO(body))
    with pytest.raises(LabError):
        M.unpack(lab, bad)


def test_damaged_pack_writes_nothing(lab, tmp_path):
    """拷贝时坏了一个字节：大小没变，只有哈希看得出来。"""
    got = M.pack(lab, tmp_path)
    raw = got.path.read_bytes()
    assert raw.count(b"cn-prices") == 1
    got.path.write_bytes(raw.replace(b"cn-prices", b"cn-pricez"))
    new = clone(lab, tmp_path)
    with pytest.raises(LabError, match="重新拷"):
        M.unpack(new, got.path)
    assert not any((new.root / name).exists() for name in PACKED)


def test_unpack_explains_a_file_that_is_not_a_pack(lab, tmp_path):
    (tmp_path / "x.tar").write_bytes(b"hello")
    with pytest.raises(LabError, match="不是"):
        M.unpack(lab, tmp_path / "x.tar")


def test_pack_keeps_groups_this_computer_lacks(lab, tmp_path):
    M.pack(lab, tmp_path / "a")
    new = clone(lab, tmp_path)
    put(new.root, {"docs/research/new-2027-02-01/local/nav.csv": b"n"})
    M.pack(new, tmp_path / "b")
    assert set(M.read_inventory(new)["groups"]) == {"data-raw/hk-short", "docs/research/old-2026-11-01", "docs/research/new-2027-02-01",
                                                  "research-py/factor-data/cn"}


def test_pack_refuses_to_shrink_a_recorded_group(lab, tmp_path):
    put(lab.root, {"data-raw/hk-short/raw/b.json": b"b"})
    M.pack(lab, tmp_path / "a")
    (lab.root / "data-raw/hk-short/raw/b.json").unlink()
    with pytest.raises(LabError, match="data-raw/hk-short"):
        M.pack(lab, tmp_path / "b")
    assert M.read_inventory(lab)["groups"]["data-raw/hk-short"]["files"] == 2
    M.pack(lab, tmp_path / "b", force=True)
    assert M.read_inventory(lab)["groups"]["data-raw/hk-short"]["files"] == 1


def test_pack_names_what_git_does_not_have_yet(lab, tmp_path):
    put(lab.root, {"docs/research/draft-2027-02-01/PLAN.md": b"x"})
    assert "docs/research/draft-2027-02-01/" in M.pack(lab, tmp_path / "out").unsaved


def test_inventory_has_no_personal_paths(lab, tmp_path):
    M.pack(lab, tmp_path / "out")
    text = (lab.root / M.INVENTORY).read_text()
    assert str(tmp_path) not in text and "nav.csv" not in text


# ---------------------------------------------------------------- 核对
def test_changed_data_is_reported(lab, tmp_path):
    M.pack(lab, tmp_path / "out")
    put(lab.root, {"data-raw/hk-short/raw/甲.json": b"[]", "data-raw/new/raw/a": b"a"})
    states = {g.name: g.state for g in M.compare(lab)}
    assert states["data-raw/hk-short"] == "不同" and states["data-raw/new"] == "没记过"
    assert states["docs/research/old-2026-11-01"] == "一致"


def test_many_missing_groups_take_one_line(lab, tmp_path):
    put(lab.root, {f"data-raw/s{i}/raw/a.csv": b"x" * i for i in range(1, 30)})
    M.pack(lab, tmp_path / "out")
    new = clone(lab, tmp_path)
    lines = [x.text for x in M._data_lines(new, M.compare(new), {})]
    assert len(lines) == 2 and "31 组" in "".join(lines) and "行情库 A 股" in "".join(lines)


def verify(lab, golden=PASS, **kw):
    return M.verify(lab, FakeKernel(), golden=golden, env=lambda _: [M.Line("好", "环境")], **kw)


def test_verify_exit_codes(lab, tmp_path):
    M.pack(lab, tmp_path / "out")
    assert verify(lab).exit_code == EXIT_OK
    assert verify(lab, FAIL).exit_code == EXIT_MISMATCH
    new = clone(lab, tmp_path)
    got = verify(new)
    assert got.exit_code == EXIT_ERROR and "缺" in got.text


def test_verify_does_not_call_changed_data_consistent(lab, tmp_path):
    M.pack(lab, tmp_path)
    assert "结论：这台电脑和登记的一致" in verify(lab).text
    put(lab.root, {"data-raw/hk-short/raw/甲.json": b"[]"})
    r = verify(lab)
    assert r.exit_code == EXIT_OK and "结论：算法一致，有 1 组数据和清单不是同一份" in r.text


def test_verify_without_inventory_says_so(lab):
    got = verify(lab)
    assert got.exit_code == EXIT_ERROR and M.INVENTORY in got.text


def test_verify_recomputes_a_finished_study(lab, tmp_path, monkeypatch):
    seen = []
    monkeypatch.setattr(S, "recompute", lambda study, kernel: seen.append(study.dir.name) or (134, []))
    folder = locked_study(lab)
    (folder / "study.json").write_text(json.dumps({"schema": 1, "id": "L-500", "slug": "demo", "title": "演示", "engine": "labkit", "kind": "explore",
                                                   "market": "US", "confirm": 0, "explore": 1, "method": "x", "plan": "PLAN.md", "data": {}, "registered": {}}))
    (folder / "verdict.json").write_text("{}")
    M.pack(lab, tmp_path / "out")
    got = verify(lab)
    assert seen == [folder.name] and "L-500" in got.text and got.exit_code == EXIT_OK
    monkeypatch.setattr(S, "recompute", lambda study, kernel: (134, ["cagr"]))
    got = verify(lab)
    assert got.exit_code == EXIT_MISMATCH and "cagr" in got.text


def test_verify_skips_study_whose_input_is_missing(lab, tmp_path, monkeypatch):
    monkeypatch.setattr(S, "recompute", lambda *a: pytest.fail("缺输入不该重算"))
    folder = locked_study(lab)
    (folder / "study.json").write_text("{}"), (folder / "verdict.json").write_text("{}")
    M.pack(lab, tmp_path / "out")
    new = clone(lab, tmp_path)
    text = verify(new).text
    assert text.count(folder.name) == 1                                      # 只在数据那一块说一次
    assert "x.csv" in verify(new, refs=[folder.name]).text                   # 点名要它重算时，说清缺哪个文件


# ---------------------------------------------------------------- 命令
def test_commands(lab, tmp_path, capsys, monkeypatch):
    def call(at, *argv):
        code = cli.main([str(a) for a in argv], lab=at, kernel=FakeKernel())
        got = capsys.readouterr()
        return code, got.out + got.err

    code, out = call(lab, "pack", "--out", tmp_path / "out")
    assert code == EXIT_OK and M.INVENTORY in out and "公开" in out
    pack = next((tmp_path / "out").glob("*.tar"))
    new = clone(lab, tmp_path)
    code, out = call(new, "unpack", pack)
    assert code == EXIT_OK and "verify" in out
    monkeypatch.setattr(M, "GOLDEN", PASS)
    monkeypatch.setattr(M, "environment", lambda lab: [M.Line("好", "环境")])
    code, out = call(new, "verify")
    assert code == EXIT_OK and "一致" in out


def test_real_environment_check_reads_this_repo():
    lines = M.environment(cli.Lab())
    assert any("Python" in x.text for x in lines) and any("uv.lock" in x.text for x in lines)
