#!/usr/bin/env python3
"""Create and verify manager-owned, immutable context snapshots (no Orca mutations)."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import shutil
import sys
import tempfile


CONTEXT_FILES = ("BRIEF.md", "DECISIONS.md", "CONTRACTS.md")
ID_RE = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}\Z")
SNAP_RE = re.compile(r"v([0-9]{4,})\Z")


def run_path(project, run_id):
    if not ID_RE.fullmatch(run_id):
        raise ValueError("run id must be 1–64 lowercase letters, digits, hyphens or underscores; start with a letter/digit")
    project = Path(project).expanduser().resolve(strict=True)
    if not project.is_dir():
        raise ValueError("project must be an existing directory")
    path = project / ".dev-swarm" / "runs" / run_id
    # Do not traverse a project-controlled symlink to a different directory.
    if path.resolve() != path:
        raise ValueError("run path contains a symlink")
    return path


def digest(data):
    return hashlib.sha256(data).hexdigest()


def context_id(hashes):
    return digest(json.dumps(hashes, sort_keys=True, separators=(",", ":")).encode("utf-8"))


def init(args):
    path = run_path(args.project, args.id)
    goal = args.goal if args.goal is not None else Path(args.goal_file).read_text(encoding="utf-8")
    if not goal.strip():
        raise ValueError("goal must not be empty")
    path.parent.mkdir(parents=True, exist_ok=True)
    # Atomic directory claim; never overwrite existing state.
    path.mkdir(exist_ok=False)
    (path / "BRIEF.md").write_text(
        "# Brief\n\n## 原始用户要求（保留原文）\n\n" + goal +
        "\n\n## 范围与非目标\n\n待 manager 明确\n\n## 约束\n\n待 manager 明确\n\n## 验收证据\n\n待 manager 明确\n",
        encoding="utf-8",
    )
    (path / "DECISIONS.md").write_text("# Decisions\n\n仅 manager 记录已确认的决策、依据与负责人。\n", encoding="utf-8")
    (path / "CONTRACTS.md").write_text("# Contracts\n\n由 manager 记录接口契约、任务边界与共享文件 owner。\n", encoding="utf-8")
    (path / "WORKERS.md").write_text("# Workers\n\nRun ID、Task/Dispatch、范围、peer 授权、context 版本与回执；以 Orca 原生状态为准。\n", encoding="utf-8")
    (path / "context").mkdir()
    (path / "reports").mkdir()
    return {"run_path": str(path), "next": "complete BRIEF/DECISIONS/CONTRACTS before taking a snapshot"}


def read_context_sources(path):
    if not path.is_dir():
        raise ValueError("context path must be a directory")
    contents = {}
    for name in CONTEXT_FILES:
        file = path / name
        if file.is_symlink() or not file.is_file():
            raise ValueError(f"expected regular context file: {file}")
        contents[name] = file.read_bytes()
    return contents


def verify_snapshot(path):
    path = Path(path).expanduser().resolve(strict=True)
    hashes = {name: digest(data) for name, data in read_context_sources(path).items()}
    manifest_path = path / "manifest.json"
    if manifest_path.is_symlink() or not manifest_path.is_file():
        raise ValueError("missing regular manifest.json")
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    if not isinstance(manifest, dict) or manifest.get("files") != hashes or manifest.get("context_id") != context_id(hashes):
        raise ValueError("snapshot contents do not match manifest")
    if manifest.get("schema") != 1 or not SNAP_RE.fullmatch(str(manifest.get("version", ""))):
        raise ValueError("unsupported or invalid snapshot manifest")
    return manifest


def snapshot(args):
    path = run_path(args.project, args.id)
    contents = read_context_sources(path)
    hashes = {name: digest(data) for name, data in contents.items()}
    root = path / "context"
    if root.is_symlink() or not root.is_dir():
        raise ValueError("missing regular context directory; run init first")
    versions = []
    for entry in root.iterdir():
        match = SNAP_RE.fullmatch(entry.name)
        if match:
            if not entry.is_dir() or entry.is_symlink():
                raise ValueError(f"invalid snapshot directory: {entry}")
            versions.append((int(match.group(1)), entry))
    number = 1
    if versions:
        latest_number, latest = max(versions)
        previous = verify_snapshot(latest)
        if previous["version"] != latest.name:
            raise ValueError("version directory and manifest differ")
        if previous["context_id"] == context_id(hashes):
            return {"snapshot_path": str(latest), **previous, "reused": True}
        number = latest_number + 1
    version = f"v{number:04d}"
    final = root / version
    manifest = {"schema": 1, "version": version, "context_id": context_id(hashes), "files": hashes}
    # A manager is the single writer. Write a complete snapshot before publishing it.
    stage = Path(tempfile.mkdtemp(prefix=".staging-", dir=root))
    try:
        for name, data in contents.items():
            (stage / name).write_bytes(data)
        (stage / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        verify_snapshot(stage)
        if final.exists():
            raise ValueError(f"snapshot version already exists: {final}; only manager may create snapshots")
        stage.rename(final)
    finally:
        if stage.exists():
            shutil.rmtree(stage)
    return {"snapshot_path": str(final), **manifest, "reused": False}


def verify(args):
    path = Path(args.snapshot_dir).expanduser().resolve(strict=True)
    manifest = verify_snapshot(path)
    if args.context_id is not None and manifest["context_id"] != args.context_id:
        raise ValueError("snapshot context ID does not match authorized context")
    return {"snapshot_path": str(path), **manifest, "verified": True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="command", required=True)
    create = subs.add_parser("init", help="initialize a new manager-owned run directory")
    create.add_argument("--project", required=True)
    create.add_argument("--id", required=True)
    goal = create.add_mutually_exclusive_group(required=True)
    goal.add_argument("--goal")
    goal.add_argument("--goal-file")
    create.set_defaults(handler=init)
    take = subs.add_parser("snapshot", help="make a versioned, content-addressed context copy")
    take.add_argument("--project", required=True)
    take.add_argument("--id", required=True)
    take.set_defaults(handler=snapshot)
    check = subs.add_parser("verify", help="verify snapshot bytes and optional authorized context ID")
    check.add_argument("--snapshot-dir", required=True)
    check.add_argument("--context-id")
    check.set_defaults(handler=verify)
    args = parser.parse_args()
    try:
        print(json.dumps(args.handler(args), ensure_ascii=False, indent=2))
        return 0
    except (OSError, ValueError, TypeError) as error:
        print(f"dev-swarm: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main())
