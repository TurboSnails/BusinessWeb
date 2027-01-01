"""换电脑：哪些研究数据不进 git、怎么带走、这台电脑算出来的和登记的一不一样。

清单 research-py/local-data.json 进 git，每组只记文件数、大小和一个合并哈希，不列文件名。
打包、解包用 factorlab.datapack 的安全读写：逐个核对 sha256，不覆盖内容不同的文件。
"""

from __future__ import annotations

import hashlib
import json
import re
import shutil
import subprocess
import sys
import tarfile
from collections.abc import Callable, Iterable, Sequence
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import date
from pathlib import Path

from . import inputs
from .errors import EXIT_ERROR, EXIT_MISMATCH, EXIT_OK, LabError
from .inputs import sha256_file, write_json
from .registry import Lab, git

INVENTORY = "research-py/local-data.json"
FORMAT = "labkit-machine/1"
FACTOR = "research-py/factor-data"
SNAPSHOTS = "research-py/.snapshots"
ROOTS = ("data-raw", "docs/research", "research-py/data", SNAPSHOTS)
DEEP = ("docs/research/", FACTOR + "/")                 # 这两处按第三层目录分组，其余按第二层
_JUNK = re.compile(r"(^|/)(__pycache__|\.(?!snapshots/)[^/]*)(/|$)|\.(log|part|tmp|pyc)$")       # 点开头的都是工具缓存
GOLDEN = [sys.executable, "-m", "pytest", "-q", "-p", "no:cacheprovider",
          "tests/test_labkit_parity.py", "tests/test_labkit_ledger.py"]
MARKET_NAMES = {"cn": "A 股", "hk": "港股", "us": "美股", "us_sec": "美股财报", "us_kf": "Ken French 组合"}
RECENT = 3                                             # 默认重算最近几份研究


@dataclass(frozen=True)
class Line:
    level: str                                         # 好 / 提醒 / 缺 / 不符
    text: str


@dataclass(frozen=True)
class Group:
    name: str
    state: str                                         # 一致 / 不同 / 不全 / 缺 / 没记过
    files: int                                         # 本机
    want: int                                          # 清单
    bytes: int


@dataclass(frozen=True)
class Packed:
    path: Path
    files: int
    bytes: int
    unsaved: tuple[str, ...]


@dataclass(frozen=True)
class Report:
    text: str
    exit_code: int


# ---------------------------------------------------------------- 清单
def local_files(lab: Lab) -> list[str]:
    """不进 git 的研究数据（相对仓库根）。缓存、日志、密钥不算；行情库不含可重下的 raw/ 缓存。"""
    from factorlab import datapack

    listed = git(lab.root, "ls-files", "-z", "-o", "-i", "--exclude-standard", "--", *ROOTS).split("\0")
    found = [x for x in listed if x and not _JUNK.search(x) and (lab.root / x).is_file() and not (lab.root / x).is_symlink()]
    factor = lab.root / FACTOR
    if factor.is_dir():                                # 顶层只有下载时用的脚本，不是数据
        found += [f"{FACTOR}/{x}" for x in datapack.select_files(factor) if "/" in x]
    return sorted(found)


def group_of(path: str) -> str:
    return "/".join(path.split("/")[:3 if path.startswith(DEEP) else 2])


def _survey(lab: Lab) -> list[dict]:
    names = local_files(lab)
    with ThreadPoolExecutor(8) as pool:
        shas = pool.map(lambda x: sha256_file(lab.root / x), names)
        return [{"path": x, "size": (lab.root / x).stat().st_size, "sha256": sha} for x, sha in zip(names, shas)]


def _groups(entries: Iterable[dict]) -> dict[str, dict]:
    """输入快照不在这里：它们由各研究的 inputs.lock.json 逐个核对。"""
    out: dict[str, dict] = {}
    for e in entries:
        if e["path"].startswith(SNAPSHOTS):
            continue
        g = out.setdefault(group_of(e["path"]), {"files": 0, "bytes": 0, "sha256": hashlib.sha256()})
        g["files"] += 1
        g["bytes"] += e["size"]
        g["sha256"].update(f"{e['path']}\0{e['sha256']}\n".encode())
    return {k: {**g, "sha256": g["sha256"].hexdigest()} for k, g in out.items()}


def read_inventory(lab: Lab) -> dict:
    path = lab.root / INVENTORY
    if not path.exists():
        return {"schema": 1, "updated": None, "groups": {}}
    try:
        got = json.loads(path.read_text(encoding="utf-8"))
        assert isinstance(got["groups"], dict)
        return got
    except (json.JSONDecodeError, KeyError, TypeError, AssertionError) as e:
        raise LabError(f"{INVENTORY} 读不出来；用 git 找回上一版") from e


def _compare(have: dict[str, dict], want: dict[str, dict]) -> list[Group]:
    def state(name):
        mine, theirs = have.get(name), want.get(name)
        if theirs is None:
            return "没记过"
        if mine is None:
            return "缺"
        if mine["sha256"] == theirs["sha256"]:
            return "一致"
        return "不全" if mine["files"] < theirs["files"] else "不同"

    none = {"files": 0, "bytes": 0}
    return [Group(n, state(n), have.get(n, none)["files"], want.get(n, none)["files"], (want.get(n) or have[n])["bytes"])
            for n in sorted(have.keys() | want.keys())]


def compare(lab: Lab) -> list[Group]:
    """本机数据逐组对清单。"""
    return _compare(_groups(_survey(lab)), read_inventory(lab)["groups"])


def missing_inputs(lab: Lab) -> dict[str, list[str]]:
    """研究目录名 → 本机没有的输入快照。"""
    out: dict[str, list[str]] = {}
    for path in sorted(lab.research.glob(f"*/{inputs.LOCK_NAME}")):
        for name, e in inputs.read_lock(path.parent).items():
            if e["stored"] != "snapshot" and "files" not in e:
                continue
            hashes = {e["sha256"], *e.get("files", {}).values()}
            if any(not inputs.snapshot_path(lab.root / SNAPSHOTS, sha).is_file() for sha in hashes):
                out.setdefault(path.parent.name, []).append(name)
    return out


# ---------------------------------------------------------------- 打包与解包
def _unsaved(lab: Lab) -> tuple[str, ...]:
    """研究相关但还没提交的文件：既不在 git 里，也不在数据包里。"""
    text = git(lab.root, "status", "--porcelain", "-z", "--", "docs/research", "research-py", "data-raw")
    return tuple(x[3:] for x in text.split("\0") if len(x) > 3 and x[2] == " " and x[3:] != INVENTORY)


def pack(lab: Lab, out: Path, *, force: bool = False) -> Packed:
    """打成一个 tar，并更新清单。本机没有的组在清单里原样保留；比清单少了文件就先停下。"""
    from factorlab import datapack

    out = Path(out).expanduser().resolve()
    if out.suffix != ".tar":
        out = out / f"research-data-{date.today():%Y-%m-%d}.tar"
    if out.is_relative_to(lab.root.resolve()):
        raise LabError("数据包不能放在仓库里：仓库是公开的，里面有不许转发的数据。换个仓库外面的目录")
    entries = _survey(lab)
    if not entries:
        raise LabError("这台电脑上没有要打包的研究数据")
    inventory, have = read_inventory(lab), _groups(entries)
    lost = [g for g in _compare(have, inventory["groups"]) if g.state == "不全"]
    if lost and not force:
        raise LabError("这几组比清单少了文件，先补齐再打包；确认不要了就加 --force：\n  " +
                       "\n  ".join(f"{g.name}：清单 {g.want} 个，本机 {g.files} 个" for g in lost))
    total = sum(e["size"] for e in entries)
    out.parent.mkdir(parents=True, exist_ok=True)
    if shutil.disk_usage(out.parent).free < total * 1.05:
        raise LabError(f"{out.parent} 放不下：要 {datapack.human(total)}")
    man = {"format": FORMAT, "created": f"{date.today()}", "git_commit": git(lab.root, "rev-parse", "HEAD").strip(), "files": entries}
    try:
        datapack.write_archive(out, lab.root, man)
    except RuntimeError as e:
        raise LabError(str(e)) from e
    write_json(lab.root / INVENTORY, {"schema": 1, "updated": f"{date.today()}", "groups": inventory["groups"] | have})
    return Packed(out, len(entries), out.stat().st_size, _unsaved(lab))


def _all_intact(archive: Path, man: dict) -> None:
    """动手写之前先把整包读一遍，免得拷坏的包只解开一半。"""
    want = {e["path"]: e["sha256"] for e in man["files"]}
    with tarfile.open(archive, "r:*") as tar:
        for m in tar:
            if m.isfile() and m.name in want and hashlib.file_digest(tar.extractfile(m), "sha256").hexdigest() != want[m.name]:
                raise LabError(f"{archive.name} 拷坏了：{m.name} 内容和打包时不同。什么都没写，从原来那台重新拷一份")


def unpack(lab: Lab, archive: Path, *, force: bool = False) -> dict:
    """放回原位。只接受数据目录里的文件；有一个对不上就什么都不写。"""
    from factorlab import datapack

    archive = Path(archive).expanduser()
    if not archive.is_file():
        raise LabError(f"找不到数据包 {archive}")
    try:
        with tarfile.open(archive, "r:*") as tar:
            man = datapack.read_pack_manifest(tar, FORMAT)
        outside = [e["path"] for e in man["files"] if ".." in e["path"].split("/") or not e["path"].startswith(tuple(f"{r}/" for r in (*ROOTS, FACTOR)))]
        if outside:
            raise LabError(f"数据包里有不该出现的路径 {outside[0]!r}，没有解开；重新打一份")
        _all_intact(archive, man)
        commit = str(man.get("git_commit"))
        if git(lab.root, "cat-file", "-e", f"{commit}^{{commit}}", check=False) is None:
            print(f"提醒：打包时的代码版本 {commit[:9]} 这里没有，先 git pull", file=sys.stderr)
        result = datapack.extract_archive(archive, lab.root, force, fmt=FORMAT)
        for entry in man["files"]:
            if entry["path"].startswith(f"{SNAPSHOTS}/"):
                (lab.root / entry["path"]).chmod(0o444)
        return result
    except FileExistsError as e:
        raise LabError(str(e)) from e
    except (ValueError, KeyError, TypeError, tarfile.TarError) as e:
        raise LabError(f"{archive.name} 不是完整的研究数据包：{e}") from e


# ---------------------------------------------------------------- 核对
def _output(*argv: str, cwd: Path) -> tuple[int, str]:
    try:
        done = subprocess.run(argv, cwd=cwd, capture_output=True, text=True, timeout=120)
        return done.returncode, (done.stdout + done.stderr).strip()
    except (OSError, subprocess.TimeoutExpired) as e:
        return 127, type(e).__name__


def environment(lab: Lab) -> list[Line]:
    home, out = lab.root / "research-py", []
    want, mine = (home / ".python-version").read_text().strip(), sys.version.split()[0]
    ok = f"{mine}.".startswith(f"{want}.")
    out.append(Line("好" if ok else "缺", f"Python {mine}（要 {want}）" + ("" if ok else "；用 research-py/.venv/bin/python 跑")))
    code, _ = _output("uv", "sync", "--frozen", "--check", "--inexact", cwd=home)
    out.append(Line("好", "依赖与 uv.lock 一致") if code == 0 else
               Line("缺", "没有装 uv：https://docs.astral.sh/uv/" if code == 127 else "依赖与 uv.lock 不一致；在 research-py/ 下跑 uv sync --frozen"))
    node = (lab.root / ".nvmrc").read_text().strip()
    code, got = _output("node", "--version", cwd=lab.root)
    ok = code == 0 and got.lstrip("v").split(".")[0] == node.split(".")[0]
    out.append(Line("好" if ok else "缺", f"Node {got if code == 0 else '没有装'}（要 {node}；search、new、register 靠它读登记簿）"))
    status = git(lab.root, "status", "--porcelain", "--branch").splitlines()
    behind = re.search(r"behind (\d+)", status[0])
    if behind:
        out.append(Line("提醒", f"比 GitHub 少 {behind[1]} 个提交，先 git pull；登记簿旧了会查漏、撞号"))
    changed = [x[3:] for x in status[1:] if x[3:].startswith(("research-py/labkit", "research-py/factorlab", "research-py/uv.lock"))]
    if changed:
        out.append(Line("提醒", f"计算代码有没提交的改动：{'、'.join(changed[:4])}"))
    return out


def _finished(lab: Lab) -> list[Path]:
    """判定过的研究，新的在前。"""
    return sorted((p.parent for p in lab.research.glob("*/verdict.json") if (p.parent / "study.json").exists()),
                  key=lambda p: (p.name[-10:], p.name), reverse=True)


def _recompute(lab: Lab, kernel, refs: Sequence[str], missing: dict[str, list[str]]) -> list[Line]:
    from . import study as S

    out, done = [], 0
    for ref in refs or [p.name for p in _finished(lab)]:
        if not refs and done == RECENT:
            break
        try:
            folder = lab.research / ref
            if folder.name in missing:
                if refs:
                    out.append(Line("缺", f"{ref}：没有输入 {'、'.join(missing[folder.name])}，没法重算"))
                continue
            study = S.open_study(lab, ref)
            n, bad = S.recompute(study, kernel)
        except LabError as e:
            out.append(Line("缺", f"{ref}：没能重算。{e}"))
            continue
        done += 1
        title = study.meta["title"]
        name = f"{study.id}「{title if len(title) <= 24 else title[:23] + '…'}」"
        out.append(Line("不符", f"{name}：{len(bad)} 个指标对不上，例如 {'、'.join(bad[:4])}") if bad else Line("好", f"{name}：{n} 个指标与登记的一致"))
    return out


def _data_lines(lab: Lab, groups: Sequence[Group], missing: dict[str, list[str]]) -> list[Line]:
    from factorlab.datapack import human

    if not read_inventory(lab)["groups"]:
        return [Line("缺", f"还没有清单 {INVENTORY}；在数据齐全的那台电脑上跑一次 pack")]
    out, by = [], {k: [g for g in groups if g.state == k] for k in ("一致", "缺", "不全", "不同", "没记过")}

    def market(state):
        gs = [g for g in by[state] if g.name.startswith(FACTOR)]
        names = [MARKET_NAMES.get(k, k) for k in (g.name.split("/")[-1] for g in gs)]
        return gs and f"行情库 {'、'.join(names)}（{human(sum(g.bytes for g in gs))}）"

    def rest(state):
        """旧研究的原始数据组数很多，合成一句，只点最大的几组。"""
        gs = sorted((g for g in by[state] if not g.name.startswith(FACTOR)), key=lambda g: -g.bytes)
        return gs and f"旧研究的原始数据 {len(gs)} 组，共 {human(sum(g.bytes for g in gs))}（{'、'.join(g.name for g in gs[:3])}{' 等' if len(gs) > 3 else ''}）"

    if by["一致"]:
        out.append(Line("好", f"{len(by['一致'])} 组与清单一致"))
    if market("缺"):
        out.append(Line("缺", f"{market('缺')}：没有它做不了全市场选股研究"))
    if rest("缺"):
        out.append(Line("缺", f"{rest('缺')}：做新研究用不到，重算旧研究要用"))
    out += [Line("缺", f"{g.name}：清单 {g.want} 个文件，本机只有 {g.files} 个") for g in by["不全"]]
    if market("不同"):
        out.append(Line("提醒", f"{market('不同')}和清单不是同一份，重新下载或更新过：可以探索，不能做锁箱确认"))
    if rest("不同"):
        out.append(Line("提醒", f"和清单不是同一份：{rest('不同')}"))
    if by["没记过"]:
        out.append(Line("提醒", f"{len(by['没记过'])} 组还没记进清单：换电脑前先 pack"))
    if missing:
        out.append(Line("缺", f"{len(missing)} 份研究的输入不在本机，没法重算：{'、'.join(list(missing)[:4])}{' 等' if len(missing) > 4 else ''}"))
    return out


def verify(lab: Lab, kernel, *, refs: Sequence[str] = (), golden: Sequence[str] | None = None,
           env: Callable[[Lab], list[Line]] | None = None) -> Report:
    """环境、算法、数据三块。算法不符最严重（退出码 4），缺东西其次（1）。"""
    home = lab.root / "research-py"
    home.mkdir(exist_ok=True)
    tests = subprocess.Popen(golden or GOLDEN, cwd=home, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    try:
        with ThreadPoolExecutor(1) as beside:
            surroundings, missing = (env or environment)(lab), missing_inputs(lab)
            pending = beside.submit(compare, lab)
            results = _recompute(lab, kernel, refs, missing)
            groups = pending.result()
            data = _data_lines(lab, groups, missing)
    finally:
        said = tests.communicate()[0].strip().splitlines()
    last = said[-1] if said else "没有输出"
    results.insert(0, Line("好", f"标准算例一致：两份旧研究逐日重算、独立账本随机对账（{last}）") if tests.returncode == 0 else
                   Line("不符", f"标准算例没通过：{last}。在 research-py/ 下跑 {' '.join(GOLDEN[1:])} 看细节"))
    lines = [*surroundings, *results, *data]
    wrong, lack = (any(x.level == k for x in lines) for k in ("不符", "缺"))
    changed = sum(g.state == "不同" for g in groups)
    end = ("算出来的数不一样，先别做研究。先看环境那几行，再看哪个指标不对" if wrong else
           "算法一致，但这台电脑还缺东西；补齐后再跑一次 verify" if lack else
           f"算法一致，有 {changed} 组数据和清单不是同一份（见上），其余可以接着做" if changed else "这台电脑和登记的一致，可以接着做研究")
    text = "\n".join([*(f"{title}\n" + "\n".join(f"  {x.level}  {x.text}" for x in part)
                        for title, part in (("环境", surroundings), ("算得一不一样", results), ("不进 git 的数据", data))), f"结论：{end}"])
    return Report(text, EXIT_MISMATCH if wrong else EXIT_ERROR if lack else EXIT_OK)
