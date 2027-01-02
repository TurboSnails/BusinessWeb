"""登记簿：查重、冷却、名额、取号登记。

检索读 scripts/build-research-registry.mjs 的产物。登记在锁内直接核对各工作区的冷却记录和机读名额，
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
import unicodedata
from collections.abc import Iterable, Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field, replace
from datetime import date, datetime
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
OVER_QUOTA_NOTE = "（超预算 · 用户要求）"
_ROW = re.compile(r"^\| L-(\d+)", re.M)
_READ_ONLY_GIT = {"rev-parse", "show", "log", "ls-files", "ls-tree", "diff", "status", "cat-file"}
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


def committed_bytes(lab: Lab, revision: str, path: str) -> bytes | None:
    """读取同一次提交的原始字节。文本模式会转换换行，不能直接核对文件哈希。"""
    obj = f"{revision}:{path}"
    result = subprocess.run(["git", "cat-file", "blob", obj], cwd=lab.root, capture_output=True)
    if result.returncode == 0:
        return result.stdout
    if git(lab.root, "cat-file", "-e", obj, check=False) is None:
        return None
    raise LabError(f"无法读取提交中登记的文件 {path}")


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
_REGISTRY_VERSION = 3
_ROW_TEXT_FIELDS = {"key", "id", "date", "title", "market", "verdict", "conclusion"}


def _sha(path: Path) -> str | None:
    try:
        return hashlib.sha256(path.read_bytes()).hexdigest()
    except FileNotFoundError:
        return None


def _valid_row(row: object) -> bool:
    return (
        isinstance(row, dict)
        and all(isinstance(row.get(name), str) for name in _ROW_TEXT_FIELDS)
        and type(row.get("line")) is int
        and isinstance(row.get("structured"), bool)
        and isinstance(row.get("seenData", True), bool)
        and "method" in row and isinstance(row["method"], (str, type(None)))
        and all(name in row and (row[name] is None or type(row[name]) is int) for name in ("confirm", "explore"))
        and isinstance(row.get("links"), list)
        and all(isinstance(link, dict) and isinstance(link.get("path"), str)
                and isinstance(link.get("label"), str) for link in row["links"])
        and isinstance(row.get("warnings"), list)
        and all(isinstance(warning, str) for warning in row["warnings"])
    )


def _fresh(lab: Lab) -> tuple[list[dict], dict[str, str]] | None:
    """两份产物必须使用当前规则、匹配同一份输入，并按登记键一一对应。"""
    try:
        data, texts = (json.loads(p.read_text(encoding="utf-8")) for p in (lab.registry, lab.texts))
        ledger_sha = _sha(lab.ledger)
        studies_sha = _sha(lab.studies)
    except (OSError, ValueError):
        return None
    if ledger_sha is None:
        return None
    for product in (data, texts):
        if (not isinstance(product, dict) or type(product.get("registryVersion")) is not int
                or product["registryVersion"] != _REGISTRY_VERSION
                or product.get("ledgerSha256") != ledger_sha
                or "studiesSha256" not in product or product["studiesSha256"] != studies_sha):
            return None
    rows, full = data.get("rows"), texts.get("data")
    if not isinstance(rows, list) or not all(_valid_row(row) for row in rows):
        return None
    if not isinstance(full, dict) or not all(isinstance(value, str) for value in full.values()):
        return None
    keys = {row["key"] for row in rows}
    return (rows, full) if len(keys) == len(rows) and keys == full.keys() else None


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
            raise LabError("登记索引缺失、过期或不一致，要用 Node 重新生成，但本机没有 Node；装好 Node 后重试")
        done = subprocess.run([node, "scripts/build-research-registry.mjs"], cwd=lab.root, capture_output=True, text=True)
        if done.returncode:
            raise LabError("登记数据生成失败；在仓库根目录跑 node scripts/build-research-registry.mjs 看原因："
                           + (done.stderr.strip().splitlines() or ["没有输出"])[-1][:200])
        data = _fresh(lab)
    if data is None:
        raise LabError("重新生成的登记索引仍不一致；请核对生成脚本版本及登记簿、短线明细表是否正在更新")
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


@dataclass(frozen=True)
class ConflictReview:
    """立项参数和草稿中记录的复核理由，正式登记时再按同一规则核对。"""

    not_variant_of: Sequence[str] = ()
    exception: Sequence[str] = ()
    reason: str = ""

    def __post_init__(self) -> None:
        for name, ids in (("not_variant_of", self.not_variant_of), ("exception", self.exception)):
            if not isinstance(ids, (list, tuple)) or not all(isinstance(i, str) and i.strip() for i in ids):
                raise LabError(f"study.json 的 {name} 要用非空字符串组成的列表")
        if not isinstance(self.reason, str):
            raise LabError("study.json 的 reason 要用文字写明理由")
        if (self.not_variant_of or self.exception) and not self.reason.strip():
            raise Refused("用了 --not-variant-of 或 --exception 就要用 --reason 写明理由，会存进 study.json")

    def check(self, s: Screening) -> None:
        self.check_cooldown(s.blocking, s.possible)
        if s.quota_full and "quota" not in self.exception:
            raise Refused(f"这个市场本季度的确认名额已用 {s.used} 个，上限 {s.quota} 个；只能登记为探索：改成 --kind explore，"
                          "或加 --exception quota --reason \"破例理由\"")

    def check_cooldown(self, blocking: list[Mapping], possible: list[Mapping], *, registering: bool = False) -> None:
        def show(rows):
            return "\n".join(f"  {r['id']}  {r['date']}  {r['market']}  {r['verdict']}  {r['title'][:50]}" for r in rows)

        handled = {*self.not_variant_of, *self.exception}
        blocking = [r for r in blocking if r["id"] not in self.exception]
        possible = [r for r in possible if r["id"] not in handled]
        if blocking:
            ids = ",".join(r["id"] for r in blocking)
            hint = (f"确需破例时在 study.json 的 exception 列表中记录 {ids} 并填写 reason" if registering
                    else f'确实要破例就加 --exception {ids} --reason "破例理由"')
            raise Refused(f"同一市场、同一方法在 {COOLDOWN_DAYS} 天内刚判过不通过：\n{show(blocking)}\n"
                          f"换个想法，或等冷却期过。{hint}")
        if possible:
            ids = ",".join(r["id"] for r in possible)
            hint = (f"在 study.json 的 not_variant_of 列表中记录 {ids} 并填写 reason" if registering
                    else f'加 --not-variant-of {ids} --reason "区别在哪"')
            raise Refused(f"下面这些近期不通过的旧研究题目很像，可能冲突：\n{show(possible)}\n"
                          f"读过之后确认不是同一个想法，就{hint}")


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


def _method_key(method: str | None) -> str:
    name = unicodedata.normalize("NFKC", method or "").strip().casefold()
    return re.sub(r"[\s_-]+", "-", name)


def _day_of(row: Mapping) -> date | None:
    try:
        return date.fromisoformat(row["date"]) if row["date"] else None
    except ValueError as exc:
        raise LabError(f"{row['id']} 登记日期无效，请核对登记簿") from exc


def _cooldown(failures: Iterable[Mapping], title: str, market: str, method: str,
              today: date) -> tuple[list[Mapping], list[Mapping]]:
    label = MARKETS[market]

    def cooling(r):
        d = _day_of(r)
        return r["verdict"] == "不通过" and d is not None and 0 <= (today - d).days < COOLDOWN_DAYS

    # 同一登记会出现在本地索引、其他工作区和远端跟踪分支中。保留不同版本的冲突。
    recent = {(r["id"], r["date"], r["title"], r["market"], r["method"]): r for r in failures if cooling(r)}
    key = _method_key(method)
    possible = [(similarity(title, r["title"]), r) for r in recent.values()
                if not r["structured"] and r["market"] in (label, "跨市场", "未注明")]
    possible.sort(key=lambda p: (p[0], p[1]["date"]), reverse=True)
    blocking = [r for r in recent.values() if r["structured"] and r["market"] == label and _method_key(r["method"]) == key]
    return blocking, [r for score, r in possible if score >= SIMILAR]


def screen(rows: Sequence[Mapping], *, title: str, market: str, method: str, confirm: int, today: date,
           lab: Lab | None = None) -> Screening:
    label = MARKETS[market]
    quarter = _quarter(today)

    def in_quarter(r):
        d = _day_of(r)
        return d is not None and _quarter(d) == quarter and r["market"] == label

    scored = sorted(((similarity(title, r["title"]), r) for r in rows), key=lambda p: (p[0], p[1]["date"]), reverse=True)
    old = [r for r in rows if not r["structured"]]
    used = sum(r["confirm"] or 0 for r in rows if r["structured"] and r.get("seenData", True) and in_quarter(r))
    failures = [r for r in rows if r["verdict"] == "不通过"]
    if lab:
        with file_lock(lock_path(lab, "ledger")):
            sources = list(_ledgers(lab, lab.ledger.read_text(encoding="utf-8")))
            claims = _claims(sources)
            failures.extend(_rejections(sources))
        if any(not r.legacy and r.market == market for r in claims):
            used = _count_quota(claims, market, today, include_legacy=False)
    blocking, possible = _cooldown(failures, title, market, method, today)
    return Screening(
        blocking=blocking, possible=possible,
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
        note = OVER_QUOTA_NOTE if over_quota else ""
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


def own_row(lab: Lab, folder: str, *, committed: bool = False) -> dict[str, str] | None:
    """登记簿里链接指向这个研究目录的那一行：编号与机读标记的四项。没登记过返回 None。"""
    text = git(lab.root, "show", f"HEAD:{LEDGER}") if committed else lab.ledger.read_text(encoding="utf-8")
    for line in text.splitlines():
        if (m := _ROW.match(line)) and f"]({folder}/" in line:
            return {"编号": f"L-{m.group(1)}", **_marker(line)}
    return None


def _marker(line: str) -> dict[str, str]:
    mark = re.search(r"〔(市场=[^〕]*)〕", line)
    return dict(x.split("=", 1) for x in re.split("[；;]", mark.group(1)) if "=" in x) if mark else {}


_LedgerSource = tuple[Path, str, str]


def _ledgers(lab: Lab, text: str) -> Iterator[_LedgerSource]:
    yield lab.root, "HEAD", text
    yield lab.root, "origin/main", _origin_ledger(lab)
    for item in git(lab.root, "worktree", "list", "--porcelain", "-z").split("\0"):
        if not item.startswith("worktree "):
            continue
        root = Path(item.removeprefix("worktree ")).resolve()
        path = root / LEDGER
        if root != lab.root.resolve() and path.is_file():
            yield root, "HEAD", path.read_text(encoding="utf-8")


def _rejections(sources: Iterable[_LedgerSource]) -> list[dict]:
    """在锁内按各自的短线明细解读原文，不依赖可能过期的检索索引。"""
    snapshots = {}
    for root, ref, ledger in sources:
        if not ledger:
            continue
        path = Lab(root).studies
        if ref == "HEAD":
            studies = path.read_text(encoding="utf-8") if path.is_file() else ""
        else:
            studies = git(root, "show", f"{ref}:{path.relative_to(root).as_posix()}", check=False) or ""
        snapshots[ledger, studies] = {"ledger": ledger, "studies": studies}
    node = shutil.which("node")
    if not node:
        raise LabError("核对登记簿冷却记录需要 Node，请安装后重试")
    script = Lab().root / "scripts/read-research-rejections.mjs"
    done = subprocess.run([node, str(script)], input=json.dumps(list(snapshots.values()), ensure_ascii=False),
                          capture_output=True, encoding="utf-8")
    if done.returncode:
        raise LabError("无法核对登记簿冷却记录，请检查 Node 和登记簿解析脚本")
    try:
        failed = json.loads(done.stdout)
    except ValueError as exc:
        raise LabError("冷却记录解析器没有返回有效的 JSON，登记已停止") from exc
    if not isinstance(failed, list) or not all(
        isinstance(row, dict) and row.get("verdict") == "不通过" and isinstance(row.get("structured"), bool)
        and all(isinstance(row.get(field), str) for field in ("id", "title", "market", "date"))
        and "method" in row and isinstance(row["method"], (str, type(None))) for row in failed
    ):
        raise LabError("冷却记录格式不正确，登记已停止")
    return failed


@dataclass(frozen=True)
class Confirmation:
    id: str
    folder: str
    market: str
    registered_on: date
    count: int
    seen_data: bool
    legacy: bool = False
    submitted_at: datetime | None = None
    over_quota: bool = False

    @property
    def quota_day(self) -> date:
        return self.submitted_at.date() if self.submitted_at else self.registered_on

    @property
    def crossed_quarter(self) -> bool:
        return _quarter(self.registered_on) != _quarter(self.quota_day)

    @property
    def quarter(self) -> str:
        year, index = _quarter(self.quota_day)
        return f"{year}Q{index + 1}"

    @property
    def closes_on(self) -> date:
        year, index = _quarter(self.quota_day)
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
    return Confirmation(id, folder, code, date.fromisoformat(day), int(count), marker.get("已用数据") != "否",
                        over_quota=OVER_QUOTA_NOTE in line.rsplit("|", 3)[1])


def _submission_dates(root: Path, ref: str, ids: dict[str, str]) -> dict[str, datetime]:
    """以登记行、正式编号的计划和已登记的元数据三项首次齐备的时间归季。"""
    paths = [f"docs/research/{folder}/{name}" for folder in sorted(ids) for name in ("study.json", "PLAN.md", "PREREG.md")]
    pattern = r'登记编号：L-|"registered":[[:space:]]*true|\]\((' + "|".join(sorted(ids)) + ')/'
    history = git(root, "log", "--format=commit %cI %P", "--topo-order", "--no-color", "--no-renames",
                  "--no-prefix", "--unified=0", "-G" + pattern, ref, "--", LEDGER, *paths)
    registered, plans, listed = {}, {}, {}
    # Git 从新到旧，覆盖到第一次出现。%cI 的日期保留提交者时区。
    for line in history.splitlines():
        if line.startswith("commit "):
            if len(line.split()) == 2 and git(root, "rev-parse", "--is-shallow-repository").strip() == "true":
                raise Refused("浅克隆缺少首次预注册提交的历史，请先用 git fetch --unshallow 补全")
            stamp = datetime.fromisoformat(line.split()[1])
        elif line.startswith("+++ docs/research/"):
            path = line.removeprefix("+++ ")
            folder, name = path.split("/")[-2:]
        elif line.startswith("+") and not line.startswith("+++ "):
            if path == LEDGER:
                row = _confirmation(line[1:])
                if row and ids.get(row.folder) == row.id:
                    listed[row.folder] = stamp
            elif name == "study.json":
                if re.search(r'"registered":\s*true', line):
                    registered[folder] = stamp
            elif (match := re.search(r"登记编号：(L-\d+)", line)) and match[1] == ids[folder]:
                plans[folder] = stamp
    return {folder: max(registered[folder], plans[folder], listed[folder])
            for folder in registered.keys() & plans.keys() & listed.keys()}


def _confirmations(root: Path, ref: str, text: str) -> list[Confirmation]:
    rows = [row for line in text.splitlines() if (row := _confirmation(line))]
    if not any(r.seen_data and not r.legacy for r in rows):
        return rows
    # 只核对各自的登记行，不要求别的研究也把工作区提交干净。
    committed = git(root, "show", f"HEAD:{LEDGER}") if ref == "HEAD" else text
    saved = {r for line in committed.splitlines() if (r := _confirmation(line))}
    ids = {r.folder: r.id for r in rows if not r.legacy and r.seen_data and r in saved}
    dates = _submission_dates(root, ref, ids) if ids else {}
    return [replace(row, submitted_at=dates.get(row.folder)) for row in rows]


def _claims(sources: Iterable[_LedgerSource], *, new_folder: str | None = None) -> set[Confirmation]:
    """调用者持有登记锁。同一行在其他工作区尚未提交时，以已提交的副本为准。"""
    claims = set()
    for root, ref, ledger in sources:
        if new_folder and any(_ROW.match(line) and _research_folder(line) == new_folder for line in ledger.splitlines()):
            raise Refused(f"{new_folder} 已在另一份登记簿登记；先同步原登记行，再用原编号继续")
        claims.update(_confirmations(root, ref, ledger))
    superseded = {replace(row, submitted_at=None) for row in claims if row.submitted_at}
    # 超额授权补交后，尚未同步标记的同一登记也只能算一次。
    for row in claims:
        if row.submitted_at and row.over_quota:
            superseded.update((replace(row, over_quota=False), replace(row, submitted_at=None, over_quota=False)))
    return claims - superseded


def _excess(rows: Sequence[Confirmation]) -> set[Confirmation]:
    """同市场同季度，原有名额优先。跨季项按提交日、编号补位，未获授权的超额项不参加判定。"""
    used = sum(r.count for r in rows if not r.crossed_quarter and not r.over_quota)
    rejected = set()
    for row in sorted((r for r in rows if r.crossed_quarter and not r.over_quota), key=lambda r: (r.submitted_at, int(r.id[2:]))):
        if used + row.count > quarter_quota(row.quota_day):
            rejected.add(row)
        else:
            used += row.count
    return rejected


def _family(claims: set[Confirmation], own: Confirmation) -> list[Confirmation]:
    return [r for r in claims if r.seen_data and r.market == own.market and r.quarter == own.quarter]


def _require_synced(lab: Lab, revision: str, own: Confirmation, members: list[Confirmation]) -> None:
    """其他分支只用来发现漏项。证据仍只从当前提交读取，避免跨机器判级不同。"""
    worktrees = git(lab.root, "worktree", "list", "--porcelain", "-z")
    heads = {line[5:] for line in worktrees.split("\0") if line.startswith("HEAD ")}
    remote = git(lab.root, "rev-parse", "--verify", "origin/main", check=False)
    if remote:
        heads.add(remote.strip())
    for head in heads - {revision}:
        ledger = git(lab.root, "show", f"{head}:{LEDGER}", check=False)
        if not ledger:
            continue
        for row in _confirmations(lab.root, head, ledger):
            if (row.submitted_at and row.market == own.market and row.quarter == own.quarter
                    and row not in members and replace(row, over_quota=True) not in members):
                raise Refused(f"{own.market} {own.quarter} 的 {row.id} 已在其他工作区或远端提交，请先同步登记簿和预注册再判定")


def confirmation_family(lab: Lab, folder: str, *, revision: str | None = None) -> tuple[Confirmation, ...]:
    """名额核对合并各工作区的预占。正式判定只用指定提交中已预注册的成员。"""
    with file_lock(lock_path(lab, "ledger")):
        if revision is None:
            claims = _claims(_ledgers(lab, lab.ledger.read_text(encoding="utf-8")))
        else:
            text = git(lab.root, "show", f"{revision}:{LEDGER}")
            claims = {r for r in _confirmations(lab.root, revision, text) if r.legacy or r.submitted_at}
        own = next((r for r in claims if r.folder == folder), None)
        if own is None or (revision is None and own_row(lab, folder) is None):
            raise Refused(f"{folder} 缺少机读确认登记，请先核对登记簿")
        members = _family(claims, own)
        if revision is not None:
            _require_synced(lab, revision, own, members)
        for row in members:
            if sum(r.folder == row.folder for r in claims) != 1:
                raise Refused(f"{row.folder} 的季度登记在各工作区之间不一致，请先同步登记簿")
    if len({row.id for row in members}) != len(members):
        raise Refused(f"{own.market} {own.quarter} 季度确认登记有编号冲突，请先同步登记簿")
    return tuple(sorted(set(members) - _excess(members), key=lambda row: (row.id, row.folder)))


def check_rollover(lab: Lab, folder: str, *, allow_over_quota: bool) -> None:
    """预注册跨季提交时，在出数前再核对实际季度。"""
    with file_lock(lock_path(lab, "ledger")):
        text = lab.ledger.read_text(encoding="utf-8")
        own = next((r for r in _confirmations(lab.root, "HEAD", text) if r.folder == folder), None)
        if own is None or own.submitted_at is None:
            raise Refused("找不到已提交的预注册，请核对计划中的登记编号，并一并提交研究目录和登记簿")
        if own.crossed_quarter and own in _excess(_family(_claims(_ledgers(lab, text)), own)):
            hint = "重新运行 register 标明用户授权并提交登记簿" if allow_over_quota else "另立探索项，或记录用户授权的破例理由"
            raise Refused(f"预注册跨季提交，{own.market} {own.quarter} 确认名额不足，请{hint}")


def _count_quota(claims: set[Confirmation], market: str, day: date, *, include_legacy: bool) -> int:
    """筛查时旧项另列，正式登记在锁内连同已审计的旧项统一核对。"""
    counts: dict[str, int] = {}
    rows = [r for r in claims if r.seen_data and r.market == market and _quarter(r.quota_day) == _quarter(day)]
    for row in set(rows) - _excess(rows):
        if include_legacy or not row.legacy:
            counts[row.folder] = max(counts.get(row.folder, 0), row.count)
    return sum(counts.values())


def _plan_insert(lab: Lab, entry: Entry, text: str, frozen: bool, allow_over_quota: bool,
                 review: ConflictReview) -> tuple[str, str]:
    """（编号，新全文）。重复登记仅在撞号或补记跨季超额授权时改原行。"""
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
            if not frozen and allow_over_quota and entry.confirm and entry.seen_data:
                claims = _claims(_ledgers(lab, text))
                own = next((r for r in claims if r.folder == entry.folder), None)
                if own and own in _excess(_family(claims, own)):
                    cells = lines[mine[0]].rsplit("|", 3)
                    cells[1] = cells[1].rstrip() + OVER_QUOTA_NOTE + " "
                    lines[mine[0]] = "|".join(cells)
                    return f"L-{number}", "\n".join(lines)
            return f"L-{number}", text
        if frozen:
            raise LabError(f"L-{number} 与别的研究撞号，而本研究已冻结；请让没冻结的那一方改号")
        new = f"L-{next_number(lab, text):03d}"
        lines[mine[0]] = lines[mine[0]].replace(f"| L-{number} |", f"| {new} |", 1)
        return new, "\n".join(lines)
    day = date.fromisoformat(entry.date)
    sources = list(_ledgers(lab, text))
    # 首次写入才核对冷却。已有登记重试或改号不能被后来的判定挡住。
    conflicts = _cooldown(_rejections(sources), entry.title, entry.market, entry.method, day)
    review.check_cooldown(*conflicts, registering=True)
    over_quota = False
    if entry.confirm:
        used = _count_quota(_claims(sources, new_folder=entry.folder), entry.market, day, include_legacy=True)
        quota = quarter_quota(day)
        over_quota = entry.seen_data and used + entry.confirm > quota
        if over_quota and not allow_over_quota:
            raise Refused(f"这个市场本季度确认名额已用 {used} 个，上限 {quota} 个；改成探索，或记录用户授权的破例理由")
    new = f"L-{next_number(lab, text):03d}"
    eol = "\r" if lines[rows[-1]].endswith("\r") else ""
    lines.insert(rows[-1] + 1, entry.row(new, over_quota=over_quota) + eol)
    return new, "\n".join(lines)


def register(lab: Lab, entry: Entry, *, frozen: bool = False, allow_over_quota: bool = False,
             review: ConflictReview = ConflictReview()) -> str:
    """取号并写入登记簿，返回编号。重复调用返回原编号；撞号且未冻结时改自己的号。"""
    entry.check()
    allow_over_quota = allow_over_quota or "quota" in review.exception
    with file_lock(lock_path(lab, "ledger")):
        for _ in range(RETRIES):
            before = lab.ledger.read_bytes()
            id, after = _plan_insert(lab, entry, before.decode("utf-8"), frozen, allow_over_quota, review)
            if after.encode("utf-8") == before:
                return id
            if lab.ledger.read_bytes() != before:     # 别的会话不拿这把锁，写前再看一眼
                continue
            lock_path(lab, "ledger").write_text(str(max(_issued(lab), int(id[2:]))), encoding="utf-8")
            write_atomic(lab.ledger, after)
            return id
    raise LabError("登记簿一直在被别人改，没写进去；等别的会话写完再跑一次 register")
