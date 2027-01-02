"""登记簿：查重、冷却、名额、登记。全部在临时 git 仓库里做，真实 LEDGER.md 一个字节都不能动。"""

from __future__ import annotations

import hashlib
import json
import multiprocessing
import shutil
import subprocess
from datetime import date
from pathlib import Path

import pytest

from labkit import registry as R
from labkit.errors import LabError, Refused

REAL = Path(R.__file__).resolve().parents[2]
HEAD = "# 研究登记簿\n\n| 编号 | 日期 | 候选 | 预注册 | 标的 / 数据 | 候选数 | 结论 |\n|---|---|---|---|---|---|---|\n"
TAIL = "\n合计：约 79 个。\n\n备注（2026-11-28）：L-999 不是登记行。\n"
TODAY = date(2027, 2, 1)


def git(repo, *args):
    return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@example.com", *args], cwd=repo, check=True,
                          capture_output=True, text=True).stdout


def old_row(n, title="旧研究"):
    return f"| L-{n:03d} | 2026-12-29 | [{title}](x/PLAN.md) | 待提交 | 美股 | 0 确认，1 项探索 | 待算 |\n"


@pytest.fixture
def repo(tmp_path):
    root = tmp_path / "repo"
    (root / "docs/research").mkdir(parents=True)
    git(tmp_path, "init", "-q", "-b", "main", str(root))
    (root / "docs/research/LEDGER.md").write_text(HEAD + old_row(405) + old_row(406) + TAIL, encoding="utf-8")
    git(root, "add", "."), git(root, "commit", "-qm", "init")
    return root


def entry(slug="demo", **kw):
    base = dict(folder=f"{slug}-2027-02-01", plan="PLAN.md", date="2027-02-01", title="年末消费", market="US", method="macro-timing",
                data="美股 1967 至 2025", confirm=0, explore=1)
    return R.Entry(**{**base, **kw})


def ledger(repo):
    return (repo / "docs/research/LEDGER.md").read_text(encoding="utf-8")


# ---------------------------------------------------------------- 登记
def test_register_inserts_after_last_row(repo):
    assert R.register(R.Lab(repo), entry()) == "L-407"
    lines = ledger(repo).splitlines()
    i = next(i for i, x in enumerate(lines) if x.startswith("| L-407"))
    assert lines[i - 1].startswith("| L-406") and lines[i + 1] == "" and lines[i + 2].startswith("合计")
    assert ledger(repo).endswith(TAIL)
    assert lines[i] == ("| L-407 | 2027-02-01 | [年末消费](demo-2027-02-01/PLAN.md) | 待提交 | 美股 1967 至 2025 "
                        "〔市场=US；方法=macro-timing；确认=0；探索=1〕 | 0 确认，1 项探索 | 待算 |")


def test_register_takes_max_of_origin_main(repo):
    text = ledger(repo)
    (repo / "docs/research/LEDGER.md").write_text(HEAD + old_row(405) + old_row(406) + old_row(412) + TAIL)
    git(repo, "commit", "-qam", "别人推的")
    git(repo, "update-ref", "refs/remotes/origin/main", "HEAD")
    (repo / "docs/research/LEDGER.md").write_text(text)
    assert R.register(R.Lab(repo), entry()) == "L-413"


def add_failure(root, *, method="MACRO_Timing", day="2026-12-29"):
    failure = entry("previous", method=method, date=day, title="旧标题").row("L-410").replace("| 待算 |", "| 不通过 |")
    R.Lab(root).ledger.write_text(ledger(root).replace(TAIL, failure + "\n" + TAIL))


@pytest.mark.parametrize("source", ["current", "sibling", "origin", "all"])
def test_cooldown_rechecks_live_ledgers_without_building_an_index(repo, tmp_path, source):
    lab = R.Lab(repo)
    before = ledger(repo)
    if source in ("sibling", "all"):
        other = tmp_path / "other"
        git(repo, "worktree", "add", "-qb", "other", str(other))
        add_failure(other)
    if source in ("current", "origin", "all"):
        add_failure(repo)
    if source in ("origin", "all"):
        git(repo, "commit", "-qam", "rejected")
        git(repo, "update-ref", "refs/remotes/origin/main", "HEAD")
        if source == "origin":
            lab.ledger.write_text(before)
    before = lab.ledger.read_bytes()
    assert [r["id"] for r in screen([], lab=lab).blocking] == ["L-410"]
    for candidate in (entry(), entry(confirm=1, explore=0), entry(method=" Ｍacro timing ")):
        with pytest.raises(Refused, match="L-410"):
            R.register(lab, candidate, allow_over_quota=True)
    assert before == lab.ledger.read_bytes()
    assert not lab.registry.exists() and not lab.texts.exists()


def test_cooldown_requires_a_working_parser_before_issuing_a_number(repo, monkeypatch):
    lab = R.Lab(repo)
    before = lab.ledger.read_bytes()
    monkeypatch.setattr(shutil, "which", lambda _: None)
    with pytest.raises(LabError, match="Node"):
        R.register(lab, entry())
    assert lab.ledger.read_bytes() == before
    assert R.next_number(lab, ledger(repo)) == 407


def test_cooldown_rechecks_after_write_race(repo, monkeypatch):
    real = R.next_number

    def racing(lab, text):
        number = real(lab, text)
        if "L-410" not in text:
            add_failure(repo, method="macro-timing")
        return number

    monkeypatch.setattr(R, "next_number", racing)
    with pytest.raises(Refused, match="L-410"):
        R.register(R.Lab(repo), entry())
    assert "L-410" in ledger(repo) and "demo-" not in ledger(repo)


def test_cooldown_day_90_and_existing_registration(repo):
    lab = R.Lab(repo)
    original = R.register(lab, entry())
    add_failure(repo, method="macro-timing", day="2026-11-04")
    assert R.register(lab, entry()) == original
    with pytest.raises(Refused, match="L-410"):
        R.register(lab, entry("next"))
    assert R.register(lab, entry("next", date="2027-02-02")) == "L-411"


def test_register_twice_keeps_number(repo):
    lab = R.Lab(repo)
    assert R.register(lab, entry()) == R.register(lab, entry()) == "L-407"
    assert ledger(repo).count("| L-407 ") == 1


def test_register_renumbers_only_when_taken(repo):
    lab = R.Lab(repo)
    R.register(lab, entry())
    p = repo / "docs/research/LEDGER.md"
    p.write_text(ledger(repo).replace(TAIL, old_row(407, "别人的") + TAIL))
    with pytest.raises(LabError, match="已冻结"):
        R.register(lab, entry(), frozen=True)
    assert R.register(lab, entry()) == "L-408"
    assert "| L-408 | 2027-02-01 | [年末消费]" in ledger(repo) and "| L-407 | 2026-12-29 | [别人的]" in ledger(repo)


def test_register_retries_when_file_changes_underneath(repo, monkeypatch):
    lab, real, calls = R.Lab(repo), R.next_number, []

    def racing(lab_, text):
        n = real(lab_, text)
        if not calls:
            calls.append(1)
            p = repo / "docs/research/LEDGER.md"
            p.write_text(ledger(repo).replace(TAIL, old_row(407, "手工加的") + TAIL))
        return n

    monkeypatch.setattr(R, "next_number", racing)
    assert R.register(lab, entry()) == "L-408"
    assert "手工加的" in ledger(repo)


def _worker(repo, slug, barrier, out):
    barrier.wait()
    out.put(R.register(R.Lab(repo), entry(slug)))


def test_two_processes_never_share_a_number(repo):
    ctx = multiprocessing.get_context("spawn")
    n = 4
    barrier, out = ctx.Barrier(n), ctx.Queue()
    procs = [ctx.Process(target=_worker, args=(repo, f"s{i}", barrier, out)) for i in range(n)]
    [p.start() for p in procs]
    got = sorted(out.get(timeout=60) for _ in procs)
    [p.join() for p in procs]
    assert got == ["L-407", "L-408", "L-409", "L-410"]
    text = ledger(repo)
    assert text.endswith(TAIL) and all(text.count(f"| {i} |") == 1 for i in got)
    assert git(repo, "status", "--porcelain").split() == ["M", "docs/research/LEDGER.md"]      # 没有暂存、没有遗留文件


def test_worktrees_share_the_lock(repo, tmp_path):
    git(repo, "worktree", "add", "-q", str(tmp_path / "wt"), "-b", "b")
    assert R.lock_path(R.Lab(repo), "ledger") == R.lock_path(R.Lab(tmp_path / "wt"), "ledger")


def test_worktrees_count_committed_and_uncommitted_confirmations_once(repo, tmp_path):
    lab, other = R.Lab(repo), R.Lab(tmp_path / "work tree")
    R.register(lab, entry("shared", confirm=2))
    git(repo, "add", R.LEDGER)
    git(repo, "commit", "-qm", "shared")
    git(repo, "update-ref", "refs/remotes/origin/main", "HEAD")
    git(repo, "worktree", "add", "-q", str(other.root), "-b", "b")
    R.register(lab, entry("main-only", confirm=2))
    with pytest.raises(Refused, match="已在另一份"):
        R.register(other, entry("main-only", confirm=1, title="同目录的另一项研究"))
    pending = entry("other-only", confirm=1)
    with pytest.raises(Refused, match="已用 4"):
        R.register(other, pending)
    id = R.register(other, pending, allow_over_quota=True)
    assert "超预算 · 用户要求" in ledger(other.root)
    assert R.register(other, pending) == id


def test_first_use_confirms_after_historical_quota_is_full(repo):
    lab = R.Lab(repo)
    R.register(lab, entry("used-a", confirm=2))
    R.register(lab, entry("used-b", confirm=2))
    fresh = entry("fresh", confirm=2, seen_data=False)
    R.register(lab, fresh)
    assert R.own_row(lab, fresh.folder)["已用数据"] == "否"
    with pytest.raises(Refused, match="已用 4"):
        R.register(lab, entry("used-c", confirm=1))


def test_quota_uses_committed_prereg_across_worktrees_and_origin(repo, tmp_path, monkeypatch):
    lab, other = R.Lab(repo), R.Lab(tmp_path / "other")
    git(repo, "worktree", "add", "-q", str(other.root), "-b", "other")
    candidate = entry("split", confirm=2, date="2027-03-31", plan="PREREG.md")
    folder = other.research / candidate.folder
    folder.mkdir()
    (folder / "study.json").write_text('{"registered": false}')
    (folder / "PREREG.md").write_text("- 登记编号：L-001")
    monkeypatch.setenv("GIT_COMMITTER_DATE", "2027-03-30T09:00:00+04:00")
    git(other.root, "add", "."), git(other.root, "commit", "-qm", "draft")
    id = R.register(other, candidate)
    (folder / "study.json").write_text('{"registered": true}')
    monkeypatch.setenv("GIT_COMMITTER_DATE", "2027-03-31T09:00:00+04:00")
    git(other.root, "commit", "-qam", "register")
    git(other.root, "update-ref", "refs/remotes/origin/main", "HEAD")
    (folder / "PREREG.md").write_text(f"- 登记编号：{id}")
    monkeypatch.setenv("GIT_COMMITTER_DATE", "2027-04-01T09:00:00+04:00")
    git(other.root, "add", "."), git(other.root, "commit", "-qm", "plan")
    # 远端仍是预占，本地正式提交后不能冲突或重复占用上季名额。
    assert [r.quarter for r in R.confirmation_family(other, candidate.folder)] == ["2027Q2"]
    rows = [row(id, date=candidate.date, structured=True, confirm=2)]
    assert screen(rows, lab=other, today=TODAY).used == 0
    R.register(lab, entry("previous", confirm=2, date="2027-03-01"))
    R.register(lab, entry("previous-two", confirm=2, date="2027-03-02"))
    git(other.root, "update-ref", "refs/remotes/origin/main", "HEAD")
    assert screen(rows, lab=other, today=TODAY).used == 4
    assert screen(rows, lab=other, today=date(2027, 4, 2)).used == 2
    R.register(lab, entry("fill", confirm=2, date="2027-04-02"))
    with pytest.raises(Refused, match="已用 4"):
        R.register(lab, entry("overflow", confirm=1, date="2027-04-02"))
    git(repo, "worktree", "remove", str(other.root))
    with pytest.raises(Refused, match="已用 4"):
        R.register(lab, entry("overflow", confirm=1, date="2027-04-02"))


def _commit_candidate(lab, slug, monkeypatch, *, when, registered="2027-03-31", confirm=1):
    monkeypatch.setenv("GIT_COMMITTER_DATE", when)
    candidate = entry(slug, date=registered, confirm=confirm)
    folder = lab.research / candidate.folder
    folder.mkdir()
    number = R.register(lab, candidate)
    (folder / "study.json").write_text('{"registered":true}')
    (folder / candidate.plan).write_text(f"登记编号：{number}")
    git(lab.root, "add", "."), git(lab.root, "commit", "-qm", slug)
    return candidate


def test_unsynced_submissions_block_a_partial_quarterly_judgment(repo, tmp_path, monkeypatch):
    lab = R.Lab(repo)
    first = _commit_candidate(lab, "first", monkeypatch, when="2027-03-31T11:00:00+04:00")
    rev = git(repo, "rev-parse", "HEAD").strip()
    other = R.Lab(tmp_path / "other")
    git(repo, "worktree", "add", "-qb", "parallel", str(other.root))
    _commit_candidate(other, "parallel", monkeypatch, when="2027-03-31T11:15:00+04:00")
    with pytest.raises(Refused, match="先同步"):
        R.confirmation_family(lab, first.folder, revision=rev)
    git(other.root, "update-ref", "refs/remotes/origin/main", "HEAD")
    git(repo, "worktree", "remove", str(other.root))
    with pytest.raises(Refused, match="先同步"):
        R.confirmation_family(lab, first.folder, revision=rev)
    git(repo, "merge", "--ff-only", "origin/main")
    assert len(R.confirmation_family(lab, first.folder, revision=git(repo, "rev-parse", "HEAD").strip())) == 2


def test_cross_quarter_priority_uses_submission_time_before_id(repo, monkeypatch):
    lab = R.Lab(repo)
    # 低编号早登记，直到另一项已在 4 月 1 日确认后才提交计划。它不能夺走最后一个名额。
    low = entry("lower", date="2027-03-31", confirm=1)
    number = R.register(lab, low)
    _commit_candidate(lab, "used-two", monkeypatch, registered="2027-04-01", confirm=2, when="2027-04-01T08:00:00+04:00")
    _commit_candidate(lab, "used-one", monkeypatch, registered="2027-04-01", when="2027-04-01T08:05:00+04:00")
    earlier = _commit_candidate(lab, "earlier", monkeypatch, when="2027-04-01T09:00:00+04:00")
    R.check_rollover(lab, earlier.folder, allow_over_quota=False)
    folder = lab.research / low.folder
    folder.mkdir()
    (folder / "study.json").write_text('{"registered":true}')
    (folder / low.plan).write_text(f"登记编号：{number}")
    monkeypatch.setenv("GIT_COMMITTER_DATE", "2027-04-01T10:00:00+04:00")
    git(repo, "add", "."), git(repo, "commit", "-qm", "late")
    R.check_rollover(lab, earlier.folder, allow_over_quota=False)
    with pytest.raises(Refused, match="名额不足"):
        R.check_rollover(lab, low.folder, allow_over_quota=False)


def test_legacy_holm_family_preserves_audited_2026q4_members(repo):
    lab = R.Lab(repo)
    lab.ledger.write_bytes((REAL / R.LEDGER).read_bytes())
    candidate = entry("batch", confirm=1, date="2026-12-30", market="CN")
    new_id = R.register(lab, candidate, allow_over_quota=True)
    members = R.confirmation_family(lab, candidate.folder)
    assert [(row.id, row.count) for row in members if row.legacy] == [
        ("L-135", 2), ("L-145", 2), ("L-147", 2), ("L-150", 1),
    ]
    assert [(row.id, row.count) for row in members if not row.legacy] == [(new_id, 1)]


@pytest.mark.parametrize("bad", [dict(title="a|b"), dict(title="a\nb"), dict(method="x；y"), dict(data="〔市场=CN〕"), dict(market="MARS")])
def test_bad_fields_rejected(repo, bad):
    before = ledger(repo)
    with pytest.raises(LabError):
        R.register(R.Lab(repo), entry(**bad))
    assert ledger(repo) == before


def test_ledger_without_rows_is_rejected(repo):
    (repo / "docs/research/LEDGER.md").write_text("# 空\n")
    with pytest.raises(LabError, match="登记行"):
        R.register(R.Lab(repo), entry())


def test_default_paths_follow_injected_root_and_git_is_read_only(repo):
    lab = R.Lab(repo)
    assert all(p.is_relative_to(repo) for p in (lab.ledger, lab.registry, lab.texts, lab.research))
    assert R.Lab().root == REAL
    for verb in ("add", "commit", "push", "stash", "checkout", "restore", "fetch"):
        with pytest.raises(AssertionError):
            R.git(repo, verb)


# ---------------------------------------------------------------- 读产物
def write_registry(lab, rows, texts=None):
    lab.registry.parent.mkdir(parents=True, exist_ok=True)
    metadata = {
        "registryVersion": 3,
        "ledgerSha256": hashlib.sha256(lab.ledger.read_bytes()).hexdigest(),
        "studiesSha256": hashlib.sha256(lab.studies.read_bytes()).hexdigest() if lab.studies.exists() else None,
    }
    lab.registry.write_text(json.dumps({**metadata, "rows": rows}))
    lab.texts.write_text(json.dumps({**metadata, "data": texts if texts is not None else {r["key"]: "" for r in rows}}))


def row(key, **kw):
    base = dict(key=key, id=key, line=1, date="2027-01-15", title="宏观消费择时", market="美股", method=None, confirm=0, explore=1,
                verdict="不通过", conclusion="落后", links=[], structured=False, warnings=[])
    return {**base, **kw}


def test_matching_products_load_without_node_or_studies_file(repo, monkeypatch):
    lab = R.Lab(repo)
    rows = [row("L-406"), row("L-406#2", id="L-406")]
    full = {"L-406": "全文", "L-406#2": ""}
    write_registry(lab, rows, full)
    monkeypatch.setattr(shutil, "which", lambda _: None)
    assert R.load(lab) == (rows, full)


@pytest.mark.parametrize(("product", "replacements", "remove"), [
    ("registry", {"registryVersion": 2}, ()),
    ("texts", {"registryVersion": 2}, ()),
    ("texts", {"registryVersion": 3.0}, ()),
    ("texts", {}, ("registryVersion",)),
    ("registry", {"ledgerSha256": "0" * 64}, ()),
    ("texts", {"ledgerSha256": "0" * 64}, ()),
    ("texts", {}, ("ledgerSha256",)),
    ("registry", {}, ("studiesSha256",)),
    ("texts", {}, ("studiesSha256",)),
    ("texts", {"studiesSha256": hashlib.sha256(b"").hexdigest()}, ()),
    ("registry", {"rows": {}}, ()),
    ("registry", {"rows": [None]}, ()),
    ("registry", {"rows": [row("L-406", confirm=True)]}, ()),
    ("registry", {"rows": [row("L-406", links=[{}])]}, ()),
    ("registry", {"rows": [row("L-406"), row("L-406")]}, ()),
    ("texts", {"data": []}, ()),
    ("texts", {"data": {}}, ()),
    ("texts", {"data": {"L-406": None}}, ()),
    ("texts", {"data": {"L-406": "", "L-405": ""}}, ()),
])
def test_invalid_products_need_node(repo, monkeypatch, product, replacements, remove):
    lab = R.Lab(repo)
    write_registry(lab, [row("L-406")])
    path = getattr(lab, product)
    envelope = json.loads(path.read_text()) | replacements
    for name in remove:
        del envelope[name]
    path.write_text(json.dumps(envelope))
    monkeypatch.setattr(shutil, "which", lambda _: None)
    with pytest.raises(LabError, match="本机没有 Node"):
        R.load(lab)


@pytest.mark.skipif(not shutil.which("node"), reason="没有 Node")
@pytest.mark.parametrize("stale_version", [False, True])
def test_stale_product_is_regenerated_by_the_real_parser(repo, monkeypatch, stale_version):
    if not (REAL / "scripts/build-research-registry.mjs").exists():
        pytest.skip("解析器还没合入")
    shutil.copytree(REAL / "scripts", repo / "scripts", ignore=shutil.ignore_patterns("node_modules", "*.test.mjs"))
    lab = R.Lab(repo)
    R.register(lab, entry())
    write_registry(lab, [row("L-405")])
    if stale_version:
        for path in (lab.registry, lab.texts):
            path.write_text(json.dumps({**json.loads(path.read_text()), "registryVersion": 2}))
    else:
        lab.texts.write_text(json.dumps({**json.loads(lab.texts.read_text()), "ledgerSha256": "0" * 64}))
    rows, texts = R.load(lab)
    mine = rows[-1]
    assert (mine["id"], mine["market"], mine["method"], mine["confirm"], mine["explore"], mine["structured"]) == \
        ("L-407", "美股", "macro-timing", 0, 1, True)
    assert texts["L-407"] == "待算"
    monkeypatch.setattr(shutil, "which", lambda _: None)
    assert R.load(lab) == (rows, texts)


def test_search_matches_all_words_in_full_text():
    rows = [row("L-001", title="可转债双低", date="2026-01-01"), row("L-002", title="可转债打新"), row("L-003", title="黄金")]
    texts = {"L-001": "年化更高", "L-002": "年化更低", "L-003": "提到可转债"}
    assert [r["id"] for r in R.search(rows, texts, "可转债")] == ["L-002", "L-001", "L-003"]       # 题目命中在前，新的在前
    assert [r["id"] for r in R.search(rows, texts, "可转债 双低")] == ["L-001"]
    assert R.search(rows, texts, "不存在") == []


# ---------------------------------------------------------------- 冷却与名额
def screen(rows, **kw):
    base = dict(title="消费增速择时", market="US", method="macro-timing", confirm=0, today=TODAY)
    return R.screen(rows, **{**base, **kw})


def test_cooldown_blocks_structured_same_method():
    hit = row("L-401", structured=True, method="macro-timing", title="别的写法")
    assert [r["id"] for r in screen([hit]).blocking] == ["L-401"]
    for miss in (dict(method="momentum"), dict(market="A股"), dict(verdict="线索"), dict(date="2026-10-01")):
        assert not screen([{**hit, **miss}]).blocking


def test_old_rows_only_warn_as_possible():
    got = screen([row("L-300", title="美国消费增速择时"), row("L-301", title="黄金季节性")])
    assert not got.blocking and [r["id"] for r in got.possible] == ["L-300"]
    assert not screen([row("L-300", title="美国消费增速择时", date="2026-10-01")]).possible        # 过了冷却期
    assert [r["id"] for r in screen([row("L-300", title="美国消费增速择时", date="2026-10-01")]).nearest] == ["L-300"]


def test_quota():
    used = [row(f"L-{i}", structured=True, confirm=2, verdict="进行中", title="无关") for i in (500, 501)]
    assert screen(used, confirm=1).quota_full
    assert not screen(used, confirm=0).quota_full                       # 探索不占名额
    assert not screen(used, confirm=1, market="CN").quota_full
    assert not screen([{**r, "date": "2026-11-15"} for r in used], confirm=1).quota_full
    assert R.quarter_quota(date(2026, 12, 31)) == 2 and R.quarter_quota(TODAY) == 4


def test_unreadable_counts_are_listed_not_treated_as_zero():
    got = screen([row("L-600", confirm=None, title="无关"), row("L-601", confirm=4, title="无关")], confirm=1)
    assert not got.quota_full                                           # 旧行不自动拒绝
    assert [r["id"] for r in got.unclear] == ["L-600"] and got.used_old == 4
