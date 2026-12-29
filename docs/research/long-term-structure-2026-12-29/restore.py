"""从已锁定的两个来源恢复本地快照，拒绝写入任何版本差异。"""
import hashlib
import json
from pathlib import Path
import subprocess

HERE = Path(__file__).resolve().parent
CACHE = HERE.parents[2] / "research-py/.snapshots"


def checked(data, name, entry):
    if hashlib.sha256(data).hexdigest() != entry["sha256"]:
        raise ValueError(f"{name} 与锁定版本不同。请找回原快照，不要用修订数据替代。")
    return data


def fetch(name, entry):
    if name == "ff-factors.json":
        return (HERE.parent / "trend-1871-2026-11-26/inputs/ff-factors.json").read_bytes()
    if name == "oil.csv" and entry["source_url"].startswith("https://fred.stlouisfed.org/graph/fredgraph.csv?"):
        return subprocess.check_output(["curl", "--fail", "--silent", "--show-error", "--max-time",
                                        "60", entry["source_url"]])
    raise ValueError(f"来源无法识别 {name}")


def restore(cache=CACHE):
    for name, entry in json.loads((HERE / "inputs.lock.json").read_text())["inputs"].items():
        sha = entry["sha256"]
        target = cache / sha[:2] / sha
        if target.exists():
            checked(target.read_bytes(), name, entry)
        else:
            data = checked(fetch(name, entry), name, entry)
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as f:
                f.write(data)
            target.chmod(0o444)
        print(name, sha, "一致")


if __name__ == "__main__":
    restore()
