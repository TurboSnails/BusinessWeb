"""登记簿：查重、冷却、名额、取号登记。

检索读 scripts/build-research-registry.mjs 的产物。登记在锁内直接核对各工作区的机读名额，
并在最后一条登记行之后插入（或改号）本研究自己的那一行。
"""

from __future__ import annotations

import fcntl
import hashlib
import json
import os
import re
import shutil
import subprocess
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field
from datetime import date
from pathlib import Path

from .errors import LabError, Refused
from .inputs import write_atomic

LEDGER = "docs/research/LEDGER.md"
MARKETS = {"CN": "A股", "US": "美股", "HK": "港股", "CROSS": "跨市场", "OTHER": "其他市场"}   # 右边是解析器用的叫法
COOLDOWN_DAYS = 90                 # LEDGER 规则 3
QUARTER_QUOTA = 4                  # LEDGER 规则 7：每个市场每季度最多 4 个确认候选
DEC_2026_QUOTA = 2                 # LEDGER 规则 7：2026-12 单月按 2 个计
MAX_CONFIRM = 2                    # LEDGER 规则 2：每份预注册最多 2 个
SIMILAR = 0.5                      # 题目二字词重合度到这个比例就算「可能冲突」
NEAREST = 5
RETRIES = 20
_ROW = re.compile(r"^\| L-(\d+)", re.M)
_READ_ONLY_GIT = {"rev-parse", "show", "ls-files", "diff", "status", "cat-file"}
# 规则 7 首批人工登记，成员取自 full-rebacktest-2026-12-22/audit/repro/holm_2026q4.py 的 DEC。
_LEGACY_CONFIRMATIONS = {"L-115": ("US", 1), "L-117": ("CROSS", 2), "L-118": ("US", 1),
                         "L-131": ("OTHER", 2), "L-135": ("CN", 2), "L-145": ("CN", 2),
                         "L-146": ("US", 2), "L-147": ("CN", 2), "L-150": ("CN", 1)}


@dataclass(frozen=True)
class Lab:
    """全部默认路径都从仓库根推出，测试传临时仓库即可。"""

    root: Path = field(default_factory=lambda: Path(__file__).resolve().parents[2])

    @property
    def research(self) -> Path:
        return self.root / "docs/research"

    @property
    def ledger(self) -> Path:
        return self.root / LEDGER

    @property
    def studies(self) -> Path:
        return self.root / "docs/research/short-term-studies.csv"

    @property
    def registry(self) -> Path:
        return self.root / "public/data/research-registry.json"

    @property
    def texts(self) -> Path:
        return self.root / "public/data/research-registry-text.json"


def git(root: Path, *args: str, check: bool = True) -> str | None:
    """只读 git。check=False 时失败返回 None。本流程从不替用户暂存、提交或推送。"""
    assert args[0] in _READ_ONLY_GIT or args == ("worktree", "list", "--porcelain", "-z"), f"不允许的 git 命令 {args[0]}"
    done = subprocess.run(["git", *args], cwd=root, capture_output=True, text=True,
                          env={**os.environ, "GIT_OPTIONAL_LOCKS": "0"})
    if done.returncode == 0:
        return done.stdout
    if check:
        raise LabError(f"git {args[0]} 失败：{done.stderr.strip()[:200]}")
    return None


def lock_path(lab: Lab, name: str) -> Path:
    """锁放 git 公共目录，同一仓库的所有 worktree 共用一把。"""
    common = git(lab.root, "rev-parse", "--path-format=absolute", "--git-common-dir").strip()
    return Path(common).resolve() / f"labkit-{name}.lock"


@contextmanager
def file_lock(path: Path, *, busy: str | None = None) -> Iterator[None]:
    """busy 给出时不等待，拿不到就以它报错。"""
    with open(path, "a", encoding="utf-8") as f:
        try:
            fcntl.flock(f, fcntl.LOCK_EX | (fcntl.LOCK_NB if busy else 0))
        except BlockingIOError as e:
            raise LabError(busy) from e
        yield


# ---------------------------------------------------------------- 读产物
def _sha(path: Path) -> str:
    return hashlib.sha256(path.read_bytes() if path.exists() else b"").hexdigest()


def _fresh(lab: Lab, *, just_built: bool = False) -> tuple[list[dict], dict[str, str]] | None:
    """（登记行，全文）；与登记簿或短线明细表对不上就是过期。

    明细表的哈希没写进产物时说不清新旧，按过期处理；刚生成完的那次除外，否则永远读不出来。
    """
    try:
        data, texts = (json.loads(p.read_text(encoding="utf-8")) for p in (lab.registry, lab.texts))
        rows, full = data["rows"], texts["data"]
    except (OSError, ValueError, KeyError, TypeError):
        return None
    studies = data.get("studiesSha256")
    known = studies == _sha(lab.studies) or studies is None and just_built
    return (rows, full) if known and data.get("ledgerSha256") == _sha(lab.ledger) else None


def load(lab: Lab) -> tuple[list[dict], dict[str, str]]:
    """（登记行，编号 → 全文）。产物与登记簿不符时先重新生成。"""
    if not lab.ledger.exists():
        raise LabError(f"找不到登记簿 {LEDGER}；确认在仓库里运行")
    data = _fresh(lab)
    for _ in range(3):                                # 别的会话可能正在写登记簿，生成完又变了就再来
        if data is not None:
            break
        node = shutil.which("node")
        if not node:
            raise LabError("登记数据比登记簿旧，要用 Node 重新生成，但本机没有 Node；装好 Node 后重试")
        done = subprocess.run([node, "scripts/build-research-registry.mjs"], cwd=lab.root, capture_output=True, text=True)
        if done.returncode:
            raise LabError("登记数据生成失败；在仓库根目录跑 node scripts/build-research-registry.mjs 看原因："
                           + (done.stderr.strip().splitlines() or ["没有输出"])[-1][:200])
        data = _fresh(lab, just_built=True)
    if data is None:
        raise LabError("登记簿一直在变，生成的数据总是对不上；等别的会话写完再试")
    return data


def search(rows: Sequence[Mapping], texts: Mapping[str, str], query: str) -> list[Mapping]:
    """每个词都要出现（题目、编号、市场、方法或全文）。题目命中的在前，同类里新的在前。"""
    words = query.lower().split()

    def hay(r):
        return " ".join(str(x) for x in (r["id"], r["title"], r["market"], r.get("method") or "", r["verdict"], r["conclusion"],
                                         texts.get(r["key"], ""))).lower()

    hits = [r for r in rows if all(w in hay(r) for w in words)]
    hits.sort(key=lambda r: (all(w in r["title"].lower() for w in words), r["date"], r["line"]), reverse=True)
    return hits


# ---------------------------------------------------------------- 冷却与名额
@dataclass(frozen=True)
class Screening:
    blocking: list[Mapping]            # 本流程写出的行：同市场同方法、冷却期内不通过
    possible: list[Mapping]            # 旧行：没有方法字段，只按题目像不像列出，由人判断
    nearest: list[Mapping]             # 不限日期与结论，最像的几条
    quota: int
    used: int                          # 结构化行占用的确认名额
    used_old: int                      # 旧行里读得出的确认数
    unclear: list[Mapping]             # 读不出确认数的旧行，需人工确认
    quota_full: bool


def quarter_quota(day: date) -> int:
    return DEC_2026_QUOTA if (day.year, day.month) == (2026, 12) else QUARTER_QUOTA


def _quarter(day: date) -> tuple[int, int]:
    return day.year, (day.month - 1) // 3


def _bigrams(text: str) -> set[str]:
    words = re.findall(r"[a-z0-9]+|[\u4e00-\u9fff]+", text.lower())
    return {w[i:i + 2] if "\u4e00" <= w[0] else w for w in words for i in range(max(len(w) - 1, 1) if "\u4e00" <= w[0] else 1)}


def similarity(a: str, b: str) -> float:
    """题目二字词的重合数 ÷ 较短一方的词数。"""
    x, y = _bigrams(a), _bigrams(b)
    return len(x & y) / min(len(x), len(y)) if x and y else 0.0


def screen(rows: Sequence[Mapping], *, title: str, market: str, method: str, confirm: int, today: date) -> Screening:
    label = MARKETS[market]
    quarter = _quarter(today)

    def day_of(r):
        return date.fromisoformat(r["date"]) if r["date"] else None

    def cooling(r):
        d = day_of(r)
        return r["verdict"] == "不通过" and d is not None and 0 <= (today - d).days < COOLDOWN_DAYS

    def in_quarter(r):
        d = day_of(r)
        return d is not None and _quarter(d) == quarter and r["market"] == label

    scored = sorted(((similarity(title, r["title"]), r) for r in rows), key=lambda p: (p[0], p[1]["date"]), reverse=True)
    old = [r for r in rows if not r["structured"]]
    used = sum(r["confirm"] or 0 for r in rows if r["structured"] and r.get("seenData", True) and in_quarter(r))
    return Screening(
        blocking=[r for r in rows if r["structured"] and cooling(r) and r["market"] == label and r["method"] == method],
        possible=[r for s, r in scored if s >= SIMILAR and not r["structured"] and cooling(r)
                  and r["market"] in (label, "跨市场", "未注明")],
        nearest=[r for s, r in scored[:NEAREST] if s > 0],
        quota=quarter_quota(today), used=used,
        used_old=sum(r["confirm"] or 0 for r in old if in_quarter(r)),
        unclear=[r for r in old if in_quarter(r) and r["confirm"] is None],
        quota_full=confirm > 0 and used + confirm > quarter_quota(today))


# ---------------------------------------------------------------- 登记
@dataclass(frozen=True)
class Entry:
    folder: str                        # docs/research 下的目录名
    plan: str                          # PLAN.md 或 PREREG.md
    date: str
    title: str
    market: str
    method: str
    data: str                          # 标的 / 数据一格的文字
    confirm: int
    explore: int
    seen_data: bool = True

    def check(self) -> None:
        for label, text in (("题目", self.title), ("方法", self.method), ("数据说明", self.data)):
            if not text.strip() or re.search(r"[|\n\r〔〕]", text):
                raise LabError(f"{label} {text!r} 不能为空，也不能含竖线、换行或〔〕：会弄乱登记表")
        if re.search(r"[\[\]]", self.title):
            raise LabError(f"题目 {self.title!r} 不能含方括号：登记簿里题目是链接，会被截断；改用圆括号")
        if re.search(r"[；;=]", self.method):
            raise LabError(f"方法 {self.method!r} 不能含分号或等号；写成 macro-timing 这样的短名")
        if self.market not in MARKETS:
            raise LabError(f"市场只能是 {'、'.join(MARKETS)}，收到 {self.market!r}")

    def row(self, id: str, *, over_quota: bool = False) -> str:
        fresh = "" if self.seen_data else "；已用数据=否"
        mark = f"〔市场={self.market}；方法={self.method}；确认={self.confirm}；探索={self.explore}{fresh}〕"
        note = "（超预算 · 用户要求）" if over_quota else ""
        return (f"| {id} | {self.date} | [{self.title}]({self.folder}/{self.plan}) | 待提交 | {self.data} {mark} "
                f"| {self.confirm} 确认，{self.explore} 项探索{note} | 待算 |")


def _numbers(text: str) -> list[int]:
    return [int(n) for n in _ROW.findall(text)]


def _origin_ledger(lab: Lab) -> str:
    return git(lab.root, "show", f"origin/main:{LEDGER}", check=False) or ""


def _issued(lab: Lab) -> int:
    """本机发出过的最大编号，记在各 worktree 共用的锁文件里：别的 worktree 的登记簿这里看不到。"""
    path = lock_path(lab, "ledger")
    text = path.read_text(encoding="utf-8").strip() if path.exists() else ""
    return int(text) if text.isdigit() else 0


def next_number(lab: Lab, text: str) -> int:
    """工作区、origin/main 两份登记簿与本机发出过的最大编号加一。不联网，origin/main 是上次 fetch 时的样子。"""
    numbers = _numbers(text) + _numbers(_origin_ledger(lab))
    if not numbers:
        raise LabError(f"{LEDGER} 里没有任何登记行，取不了编号；先用 git 找回它")
    return max(*numbers, _issued(lab)) + 1


def own_row(lab: Lab, folder: str) -> dict[str, str] | None:
    """登记簿里链接指向这个研究目录的那一行：编号与机读标记的四项。没登记过返回 None。"""
    for line in lab.ledger.read_text(encoding="utf-8").splitlines():
        if (m := _ROW.match(line)) and f"]({folder}/" in line:
            return {"编号": f"L-{m.group(1)}", **_marker(line)}
    return None


def _marker(line: str) -> dict[str, str]:
    mark = re.search(r"〔(市场=[^〕]*)〕", line)
    return dict(x.split("=", 1) for x in re.split("[；;]", mark.group(1)) if "=" in x) if mark else {}


def _other_ledgers(lab: Lab) -> Iterator[str]:
    yield _origin_ledger(lab)
    for item in git(lab.root, "worktree", "list", "--porcelain", "-z").split("\0"):
        if not item.startswith("worktree "):
            continue
        root = Path(item.removeprefix("worktree ")).resolve()
        path = root / LEDGER
        if root != lab.root.resolve() and path.is_file():
            yield path.read_text(encoding="utf-8")


@dataclass(frozen=True)
class Confirmation:
    id: str
    folder: str
    market: str
    day: date
    count: int
    seen_data: bool
    legacy: bool = False

    @property
    def quarter(self) -> str:
        year, index = _quarter(self.day)
        return f"{year}Q{index + 1}"

    @property
    def closes_on(self) -> date:
        year, index = _quarter(self.day)
        return date(year + (index == 3), (index + 1) * 3 % 12 + 1, 1)


def _research_folder(line: str) -> str | None:
    link = re.search(r"\]\(([a-z0-9][a-z0-9-]*)/[^)\s]+\)", line)
    return link[1] if link else None


def _confirmation(line: str) -> Confirmation | None:
    match = _ROW.match(line)
    if match is None:
        return None
    id = f"L-{match[1]}"
    folder, marker = _research_folder(line), _marker(line)
    market, count = marker.get("市场"), marker.get("确认", "")
    day = line.split("|", 3)[2].strip()
    if not marker and id in _LEGACY_CONFIRMATIONS and day.startswith("2026-12-"):
        code, slots = _LEGACY_CONFIRMATIONS[id]
        return Confirmation(id, id, code, date.fromisoformat(day), slots, True, legacy=True)
    if folder is None or not market or not count.isdecimal() or int(count) == 0:
        return None
    code = next((key for key, label in MARKETS.items() if market in (key, label)), market)
    return Confirmation(id, folder, code, date.fromisoformat(day), int(count), marker.get("已用数据") != "否")


def confirmation_family(lab: Lab, folder: str) -> tuple[Confirmation, ...]:
    """登记锁内读取当前市场与季度的确认家族，合并同一研究的工作区副本。"""
    with file_lock(lock_path(lab, "ledger")):
        text = lab.ledger.read_text(encoding="utf-8")
        own = next((row for line in text.splitlines()
                    if (row := _confirmation(line)) and row.folder == folder), None)
        if own is None:
            raise Refused(f"{folder} 缺少机读确认登记，请先核对登记簿")
        copies: dict[str, set[Confirmation]] = {}
        for ledger in (text, *_other_ledgers(lab)):
            for line in ledger.splitlines():
                if row := _confirmation(line):
                    copies.setdefault(row.folder, set()).add(row)
        members = []
        for versions in copies.values():
            for row in versions:
                if row.market == own.market and row.quarter == own.quarter:
                    if len(versions) != 1:
                        raise Refused(f"{row.folder} 的季度登记在各工作区之间不一致，请先同步登记簿")
                    members.append(row)
    eligible = sorted((row for row in members if row.seen_data), key=lambda row: (row.id, row.folder))
    if len({row.id for row in eligible}) != len(eligible):
        raise Refused(f"{own.market} {own.quarter} 季度确认登记有编号冲突，请先同步登记簿")
    return tuple(eligible)


def _confirmation_used(lab: Lab, entry: Entry, text: str) -> int:
    """同一研究在多个工作区或远端出现时，只取一次。调用者持有登记锁。"""
    quarter = _quarter(date.fromisoformat(entry.date))
    counts: dict[str, int] = {}
    for ledger in (text, *_other_ledgers(lab)):
        for line in ledger.splitlines():
            if not _ROW.match(line):
                continue
            if _research_folder(line) == entry.folder:
                raise Refused(f"{entry.folder} 已在另一份登记簿登记；先同步原登记行，再用原编号继续")
            row = _confirmation(line)
            if row and row.seen_data and row.market == entry.market and _quarter(row.day) == quarter:
                counts[row.folder] = max(counts.get(row.folder, 0), row.count)
    return sum(counts.values())


def _plan_insert(lab: Lab, entry: Entry, text: str, frozen: bool, allow_over_quota: bool) -> tuple[str, str]:
    """（编号，新全文）。已登记过且没撞号时全文不变。"""
    lines = text.split("\n")
    rows = [i for i, line in enumerate(lines) if _ROW.match(line)]
    if not rows:
        raise LabError(f"{LEDGER} 里没有任何登记行（以「| L-」开头），不敢往里写；先用 git 找回它")
    link = f"]({entry.folder}/"
    mine = [i for i in rows if link in lines[i]]
    if mine:
        number = _ROW.match(lines[mine[0]]).group(1)
        theirs = [x for x in (*(lines[i] for i in rows), *_origin_ledger(lab).split("\n"))
                  if (m := _ROW.match(x)) and int(m.group(1)) == int(number) and link not in x]
        if not theirs:
            return f"L-{number}", text
        if frozen:
            raise LabError(f"L-{number} 与别的研究撞号，而本研究已冻结；请让没冻结的那一方改号")
        new = f"L-{next_number(lab, text):03d}"
        lines[mine[0]] = lines[mine[0]].replace(f"| L-{number} |", f"| {new} |", 1)
        return new, "\n".join(lines)
    over_quota = False
    if entry.confirm:
        used = _confirmation_used(lab, entry, text)
        quota = quarter_quota(date.fromisoformat(entry.date))
        over_quota = entry.seen_data and used + entry.confirm > quota
        if over_quota and not allow_over_quota:
            raise Refused(f"这个市场本季度确认名额已用 {used} 个，上限 {quota} 个；改成探索，或记录用户授权的破例理由")
    new = f"L-{next_number(lab, text):03d}"
    eol = "\r" if lines[rows[-1]].endswith("\r") else ""
    lines.insert(rows[-1] + 1, entry.row(new, over_quota=over_quota) + eol)
    return new, "\n".join(lines)


def register(lab: Lab, entry: Entry, *, frozen: bool = False, allow_over_quota: bool = False) -> str:
    """取号并写入登记簿，返回编号。重复调用返回原编号；撞号且未冻结时改自己的号。"""
    entry.check()
    with file_lock(lock_path(lab, "ledger")):
        for _ in range(RETRIES):
            before = lab.ledger.read_bytes()
            id, after = _plan_insert(lab, entry, before.decode("utf-8"), frozen, allow_over_quota)
            if after.encode("utf-8") == before:
                return id
            if lab.ledger.read_bytes() != before:     # 别的会话不拿这把锁，写前再看一眼
                continue
            lock_path(lab, "ledger").write_text(str(max(_issued(lab), int(id[2:]))), encoding="utf-8")
            write_atomic(lab.ledger, after)
            return id
    raise LabError("登记簿一直在被别人改，没写进去；等别的会话写完再跑一次 register")
