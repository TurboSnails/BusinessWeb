"""输入锁与读行情的唯一通道。

每项研究一份 inputs.lock.json（进 git）：记哈希、出处、许可。可再分发且不大的原文件放研究目录 inputs/，
其余按内容命名放本机 research-py/.snapshots/，不进 git。行情按文件保存快照，同一内容只存一份。
"""

from __future__ import annotations

import ast
import hashlib
import json
import os
import re
import shutil
import tempfile
from collections.abc import Iterator, Mapping
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path
from typing import Any, Literal

import pandas as pd

from .errors import HashMismatch, LabError

LOCK_NAME = "inputs.lock.json"
INLINE_MAX_BYTES = 2 * 1024 * 1024        # design 第 6 节：可再分发且 ≤ 2 MB 才进 git
PRICE_MARKETS = ("cn", "hk", "us")
# load_prices 的 explore 模式还可读取这些基本面输入。
_MARKET_EXTRAS = {
    "cn": ("cn/fin_pit.parquet", "cn/fin_pit.meta.json"),
    "hk": ("hk/fin_pit.parquet", "hk/fin_pit.meta.json"),
    "us": ("us/actions.parquet", "us_sec/raw/company_tickers.json", "us_sec/derived/events.parquet",
           "us_sec/derived/MANIFEST.json", "us_sec/derived/surprise.parquet", "us_sec/derived/SURPRISE_MANIFEST.json"),
}
_EXTRA_MANIFESTS = {
    "cn": (("cn/fin_pit.meta.json", "cn/fin_pit.parquet"),),
    "hk": (("hk/fin_pit.meta.json", "hk/fin_pit.parquet"),),
    "us": (("us_sec/derived/MANIFEST.json", "us_sec/derived/events.parquet"),
           ("us_sec/derived/SURPRISE_MANIFEST.json", "us_sec/derived/surprise.parquet")),
}
_NAME = re.compile(r"[A-Za-z0-9_][A-Za-z0-9._-]*")
_DATE_COLUMNS = ("date", "Date", "DATE", "trade_date", "observation_date")


def sha256_file(path: Path) -> str:
    with open(path, "rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def write_atomic(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=path.parent, prefix=f".{path.name}.")
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.chmod(tmp, 0o644)
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def write_json(path: Path, data: Any) -> None:
    write_atomic(path, json.dumps(data, ensure_ascii=False, indent=2, sort_keys=True, allow_nan=False) + "\n")


def repo_root(path: Path) -> Path:
    here = Path(path).resolve()
    for d in (here, *here.parents):
        if (d / ".git").exists():
            return d
    raise LabError(f"{Path(path).name} 不在 git 仓库里；研究目录须放在仓库的 docs/research/ 下")


def snapshots_dir(study: Path) -> Path:
    return repo_root(study) / "research-py/.snapshots"


def snapshot_path(root: Path, sha: str) -> Path:
    if not re.fullmatch(r"[0-9a-f]{64}", sha):
        raise LabError(f"{LOCK_NAME} 中有无效的快照哈希")
    return root / sha[:2] / sha


def _require_hash(path: Path, sha: str, label: str) -> None:
    if not path.is_file():
        raise LabError(f"输入 {label} 在本机找不到；请从原数据包恢复相同哈希的文件")
    if sha256_file(path) != sha:
        raise HashMismatch(f"输入 {label} 与登记的哈希不符；请恢复原文件，或确认新版本后重新锁定")


def _manifest_json(raw: bytes, label: str) -> dict:
    try:
        value = json.loads(raw)
        if isinstance(value, dict):
            return value
    except (ValueError, UnicodeError):
        pass
    raise LabError(f"{label} 不是有效的行情清单")


def _save_file(src: Path, target: Path, sha: str, label: str, *, mode: int = 0o444) -> None:
    if target.exists():
        _require_hash(target, sha, label)
        return
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp = tempfile.mkstemp(dir=target.parent, prefix=".lock-")
    os.close(fd)
    try:
        shutil.copyfile(src, tmp)
        _require_hash(Path(tmp), sha, label)
        os.chmod(tmp, mode)
        os.replace(tmp, target)
    finally:
        Path(tmp).unlink(missing_ok=True)


def to_days(column: pd.Series, where: str) -> pd.Series:
    """日期列转时间类型。20261229 这样的整数按年月日读，不当成 1970 年的纳秒数。"""
    if not pd.api.types.is_datetime64_any_dtype(column):
        if pd.api.types.is_float_dtype(column) and (column.dropna() % 1 == 0).all():
            column = column.astype("Int64")
        try:
            text = column.astype(str).where(column.notna())
            whole = text.dropna().str.fullmatch(r"\d+").all()
            column = pd.to_datetime(text, format="%Y%m%d" if whole else "mixed")
        except (ValueError, OverflowError) as e:
            raise LabError(f"{where} 有认不出的日期（{str(e)[:80]}）；写成 2026-12-29 或 20261229") from e
    first = column.min()
    if pd.notna(first) and first.year < 1800:          # 能用的最早行情在 19 世纪初（席勒的标普从 1871 年起）
        raise LabError(f"{where} 最早一天是 {first.date()}，早于 1800 年，多半是格式认错了；写成 2026-12-29 或 20261229")
    return column


# ---------------------------------------------------------------- 输入锁
def read_lock(study: Path) -> dict[str, dict]:
    path = Path(study) / LOCK_NAME
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))["inputs"]
    except (json.JSONDecodeError, KeyError, TypeError) as e:
        raise LabError(f"{LOCK_NAME} 读不出来（{type(e).__name__}）；用 git 找回上一版，或删掉后重新锁定全部输入") from e


def _write_lock(study: Path, entries: Mapping[str, dict]) -> None:
    write_json(Path(study) / LOCK_NAME, {"schema": 1, "inputs": dict(entries)})


def _check_metadata(name: str, source_url: str, fetched_at: str, license: str, redistributable: bool | str) -> None:
    if not _NAME.fullmatch(name):
        raise LabError(f"输入名 {name!r} 不合法：只用英文字母、数字、点、横线、下划线，不能带目录")
    if not source_url.strip():
        raise LabError(f"{name} 没写出处：source_url 填下载地址；自己整理的写「由哪些文件怎样得到」")
    if not license.strip():
        raise LabError(f"{name} 没写许可：不知道就写 unknown")
    if redistributable not in (True, False, "unknown") or not isinstance(redistributable, (bool, str)):
        raise LabError(f"{name} 的 redistributable 只能是 true、false 或 unknown")
    if redistributable is True and license.strip().lower() == "unknown":
        raise LabError(f"{name} 许可未知却标为可再分发：先查清许可，或把 redistributable 改成 unknown")
    try:
        has_tz = datetime.fromisoformat(fetched_at).tzinfo is not None
    except ValueError:
        has_tz = False
    if not has_tz:
        raise LabError(f"{name} 的 fetched_at {fetched_at!r} 须为带时区的时刻，例如 2026-12-29T18:30:00+08:00")


def _describe(name: str, path: Path) -> tuple[int | None, list[str] | None]:
    """行数与日期范围，读不出就留空：很多原始文件带说明行，不值得为此报错。"""
    try:
        if name.endswith(".parquet"):
            table = pd.read_parquet(path)
        elif name.endswith((".csv", ".csv.gz")):
            table = pd.read_csv(path, compression="gzip" if name.endswith(".gz") else None)
        else:
            return None, None
    except Exception:  # noqa: BLE001
        return None, None
    for col in _DATE_COLUMNS:
        if col in table.columns:
            days = pd.to_datetime(table[col].astype(str), errors="coerce").dropna()
            if len(days):
                return len(table), [str(days.min().date()), str(days.max().date())]
    return len(table), None


def lock_file(study: Path, name: str, src: Path, *, source_url: str, fetched_at: str, license: str,
              redistributable: bool | Literal["unknown"]) -> dict:
    """锁定一个输入文件，返回写进清单的条目。同名不同内容一律拒绝。"""
    study, src = Path(study), Path(src)
    _check_metadata(name, source_url, fetched_at, license, redistributable)
    if not src.is_file():
        raise LabError(f"找不到要锁定的文件 {src.name}")
    entries = read_lock(study)
    sha, size = sha256_file(src), src.stat().st_size
    if name in entries and entries[name]["sha256"] != sha:
        raise LabError(f"{name} 已锁定过不同内容；换个名字，或先从 {LOCK_NAME} 删掉这一项再锁")
    inline = redistributable is True and size <= INLINE_MAX_BYTES
    target = study / "inputs" / name if inline else snapshot_path(snapshots_dir(study), sha)
    _save_file(src, target, sha, name, mode=0o644 if inline else 0o444)
    rows, date_range = _describe(name, target)
    entries[name] = {"sha256": sha, "bytes": size, "rows": rows, "date_range": date_range, "source_url": source_url,
                     "fetched_at": fetched_at, "license": license, "redistributable": redistributable,
                     "stored": "inputs" if inline else "snapshot"}
    _write_lock(study, entries)
    return entries[name]


def ref_market(study: Path, market: str) -> dict:
    """校验行情清单，把当时的文件保存为可复用的只读快照。"""
    from factorlab import store

    if market not in PRICE_MARKETS:
        raise LabError(f"行情快照只支持 {PRICE_MARKETS}，收到 {market!r}")
    source = store.root()
    path = source / market / "MANIFEST.json"
    try:
        raw = path.read_bytes()
    except FileNotFoundError as e:
        raise LabError(f"本机没有 factor-data/{market} 的 MANIFEST.json；先在 research-py 里构建这份行情") from e
    manifest = _manifest_json(raw, f"{market}/MANIFEST.json")
    sha = hashlib.sha256(raw).hexdigest()
    root = snapshots_dir(study)
    files = _declared_market_files(market, manifest)
    for rel in _MARKET_EXTRAS[market]:
        if rel not in files and (source / rel).is_file():
            files[rel] = sha256_file(source / rel)
    for meta, payload in _EXTRA_MANIFESTS[market]:
        if meta not in files or payload not in files:
            continue
        raw_meta = (source / meta).read_bytes()
        if hashlib.sha256(raw_meta).hexdigest() != files[meta]:
            raise HashMismatch(f"{meta} 在锁定期间变了；等数据更新完成后重试")
        expected = _manifest_json(raw_meta, meta).get("sha256")
        if isinstance(expected, dict):
            expected = expected.get(Path(payload).name)
        if expected is not None and files[payload] != expected:
            raise HashMismatch(f"{payload} 与 {meta} 登记的哈希不符；请先核对原始数据")
    for rel, digest in files.items():
        live = source / rel
        if not live.is_file():
            raise LabError(f"行情清单中的 {rel} 在本机找不到；请先补全数据")
        target = snapshot_path(root, digest)
        if target.exists():                       # 重用旧快照时也要核对这次引用的源文件
            _require_hash(live, digest, rel)
        _save_file(live, target, digest, rel)
    _save_file(path, snapshot_path(root, sha), sha, f"{market}/MANIFEST.json")
    _require_hash(path, sha, f"{market}/MANIFEST.json")
    name = f"market-{market}.json"
    entries = read_lock(study)
    entries[name] = {"sha256": sha, "bytes": len(raw), "rows": manifest.get("rows"),
                     "date_range": list(manifest.get("coverage") or []) or None, "source_url": manifest.get("source", ""),
                     "fetched_at": manifest.get("downloaded_at", ""), "license": "unknown", "redistributable": "unknown",
                     "stored": "factor-data", "market": market, "survivorship": manifest.get("survivorship"), "files": files}
    _write_lock(study, entries)
    return entries[name]


def _declared_market_files(market: str, manifest: Mapping[str, Any]) -> dict[str, str]:
    files = manifest.get("sha256")
    if not isinstance(files, dict) or not {"prices.parquet", "securities.parquet"} <= files.keys():
        raise LabError(f"factor-data/{market} 的 MANIFEST.json 须登记行情与证券文件的哈希")
    if any(not _NAME.fullmatch(name) or name == "MANIFEST.json" for name in files):
        raise LabError(f"factor-data/{market} 的 MANIFEST.json 含无效文件名")
    return {f"{market}/{name}": sha for name, sha in files.items()}


def _path_of(study: Path, name: str, entry: Mapping[str, Any]) -> Path:
    if entry["stored"] == "inputs":
        return Path(study) / "inputs" / name
    snapshot = snapshot_path(snapshots_dir(study), entry["sha256"])
    if entry["stored"] == "snapshot" or "files" in entry or snapshot.is_file():
        return snapshot
    from factorlab import store

    return store.root() / entry["market"] / "MANIFEST.json"


def open_inputs(study: Path) -> dict[str, Path]:
    """名字 → 路径。逐个核对哈希，缺失或不符就报错。"""
    return _verified_inputs(study, read_lock(study))[0]


def _verified_inputs(study: Path, entries: Mapping[str, dict]) -> tuple[dict[str, Path], dict[str, tuple[Path, str]]]:
    from factorlab import store

    paths, market_paths = {}, {}
    for name, entry in entries.items():
        path = _path_of(study, name, entry)
        if entry["stored"] != "factor-data" and not path.is_file():
            raise LabError(f"输入 {name} 在本机找不到；请从数据包恢复，或从 {entry['source_url'] or '原出处'} 重新取得相同哈希的文件")
        _require_hash(path, entry["sha256"], name)
        paths[name] = path
        if entry["stored"] != "factor-data":
            continue
        market = entry["market"]
        declared = _declared_market_files(market, _manifest_json(path.read_bytes(), name))
        files = entry.get("files", declared)
        if any(files.get(rel) != sha for rel, sha in declared.items()) or files.keys() - declared.keys() - set(_MARKET_EXTRAS[market]):
            raise LabError(f"{name} 的快照清单与行情清单不一致")
        for rel, sha in files.items():
            source = snapshot_path(snapshots_dir(study), sha)
            if "files" not in entry and not source.is_file():
                source = store.root() / rel      # 旧锁可核对哈希一致的活动文件
            _require_hash(source, sha, rel)
            market_paths[rel] = (source, sha)
        market_paths[f"{market}/MANIFEST.json"] = (path, entry["sha256"])
    return paths, market_paths


@contextmanager
def linked_inputs(study: Path) -> Iterator[Path]:
    """临时目录，按输入锁里的名字放好全部输入，用完即删。

    快照是只读文件，用链接；研究目录里的小文件可写，给副本，免得脚本误改原件。
    """
    from factorlab import store

    entries = read_lock(study)
    paths, market_paths = _verified_inputs(study, entries)
    with tempfile.TemporaryDirectory(prefix="labkit-inputs-") as tmp:
        folder = Path(tmp) / "inputs"
        folder.mkdir()
        for name, path in paths.items():
            if entries[name]["stored"] == "snapshot":
                (folder / name).symlink_to(path.resolve())
            else:
                shutil.copyfile(path, folder / name)
        market_root = Path(tmp) / ".market-data"
        for rel, (source, sha) in market_paths.items():
            link = market_root / rel
            link.parent.mkdir(parents=True, exist_ok=True)
            if source.is_relative_to(snapshots_dir(study)):
                link.symlink_to(source)
            else:                             # 旧锁的活动文件可能在研究过程中被更新
                _save_file(source, link, sha, rel)
        with store.use_research_root(market_root):
            yield folder


def market_env() -> dict[str, str]:
    """让独立复算与重放子进程使用父进程的行情快照。"""
    from factorlab import store

    root = store.research_root()
    return {store.RESEARCH_ROOT_ENV: str(root)} if root is not None else {}


def replay_market_env(env: Mapping[str, str], folder: Path) -> dict[str, str]:
    """重放只链接原快照文件，每个进程在自己的目录生成派生缓存。"""
    from factorlab.store import RESEARCH_ROOT_ENV

    root = env.get(RESEARCH_ROOT_ENV)
    if root is None:
        return {}
    source, target = Path(root), folder / ".market-data"
    for path in source.rglob("*"):
        rel = path.relative_to(source)
        if path.is_file() and (path.is_symlink() or "derived" not in rel.parts):
            link = target / rel
            link.parent.mkdir(parents=True, exist_ok=True)
            link.symlink_to(path.resolve())
    return {RESEARCH_ROOT_ENV: str(target)}


def is_private(study: Path) -> bool:
    """有任一输入不可再分发或许可未知：序列只能留在本机。"""
    return any(entry["redistributable"] is not True for entry in read_lock(study).values())


def uses_factor_data(study: Path) -> bool:
    return any(entry["stored"] == "factor-data" for entry in read_lock(study).values())


# ---------------------------------------------------------------- 行情
def load_prices(market: str, fields: list[str], *, universe: Literal["all", "explore"], start=None,
                end=None) -> tuple[dict[str, pd.DataFrame], dict[str, Any]]:
    """读 factor-data 日线宽表，锁箱起点及以后的数据一律读不到。

    universe="all" 是全部股票；"explore" 只有按代码抽出的约 70%，要留另一半做验证时用。
    返回（字段 → 宽表，说明）。说明里的 securities 是同样截断过的证券表。
    """
    import pyarrow.parquet as pq

    from factorlab import data, store
    from factorlab.guard import Lockbox

    if universe not in ("all", "explore"):
        raise LabError(f"universe 只能是 all 或 explore，收到 {universe!r}")
    cut = store.lockbox_start(market) if market in PRICE_MARKETS else None
    if cut is None:
        raise LabError(f"load_prices 只支持 {PRICE_MARKETS}，{market!r} 没有日线或没有锁箱配置")
    if store.research_root() is not None and not (store.root() / market / "MANIFEST.json").is_file():
        raise LabError(f"这项研究还没锁定 {market} 行情；先跑 lock <研究> --factor-market {market}")
    if universe == "explore":
        got = data.load_market(market, fields, "explore", start=start)
        panel, securities, frac = got.panel, got.securities, Lockbox().explore_frac
        panel = {f: df.loc[:pd.Timestamp(end)] if end is not None else df for f, df in panel.items()}
    else:
        needed = {raw for f in fields for raw in data.DERIVED.get(f, (f,))}
        have = set(pq.read_schema(store.market_dir(market) / "prices.parquet").names)
        if needed - have:
            raise LabError(f"日线里没有的字段 {sorted(needed - have)}；财报类字段第一版只能用 universe=\"explore\"")
        panel = data.add_open_adj(store.load_panel(market, sorted(needed), start, end, raw=False))
        # mode="confirm" 在这里只表示「不抽样」；可见上界仍是锁箱起点
        securities, frac = data.guard_securities(store.read_securities(market), "confirm", cut, None, 1.0), 1.0
    meta = {"market": market, "universe": universe, "explore_frac": frac, "lockbox_cut": str(cut.date()),
            "snapshot": data.snapshot_hash(market), "securities": securities}
    return {f: panel[f] for f in fields}, meta


_DATA_FILES = ("factor-data", "prices.parquet", "securities.parquet")
_GUARDED_MODULES = ("factorlab.store", "factorlab.data", "factorlab.guard")


def direct_reads(study: Path) -> list[str]:
    """本研究目录里绕开 load_prices 直读行情的写法。只查这一个目录：别的研究不归这项研究负责。"""
    found = []
    for path in sorted(Path(study).rglob("*.py")):
        where = path.relative_to(study).as_posix()
        if where.startswith("local/"):
            continue
        try:
            tree = ast.parse(path.read_text(encoding="utf-8"), filename=where)
        except SyntaxError as e:
            raise LabError(f"{where} 第 {e.lineno} 行有语法错误：{e.msg}；改好再跑") from e
        docs = {id(n.value) for n in ast.walk(tree) if isinstance(n, ast.Expr) and isinstance(n.value, ast.Constant)}
        for node in ast.walk(tree):
            what = None
            if isinstance(node, ast.Constant) and isinstance(node.value, str) and id(node) not in docs:
                what = next((f"直接写了 {w}" for w in _DATA_FILES if w in node.value), None)
            elif isinstance(node, ast.Import):
                what = next((f"导入了 {a.name}" for a in node.names if a.name in _GUARDED_MODULES), None)
            elif isinstance(node, ast.ImportFrom) and node.level == 0 and node.module:
                names = {node.module, *(f"{node.module}.{a.name}" for a in node.names)}
                what = next((f"导入了 {m}" for m in _GUARDED_MODULES if m in names), None)
            elif isinstance(node, ast.keyword) and node.arg == "raw" and getattr(node.value, "value", None) is True:
                what = "用了 raw=True"
            if what:
                found.append(f"{where}:{node.lineno} {what}；"
                             "改用 labkit.inputs.load_prices")
    return found
