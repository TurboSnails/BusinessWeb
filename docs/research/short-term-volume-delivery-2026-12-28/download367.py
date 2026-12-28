"""Fetch only pre-November 2023 cash reports from the pinned public archive."""

import hashlib
import json
import os
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import requests

ROOT = Path(os.getenv("NSE367", "/tmp/bw367"))
REPO = "chartiny/nse-sec-bhavdata-full"
REF = "c0951d5a8816a0cd6046885b03b95f493bd1dee7"


def index():
    ROOT.mkdir(parents=True, exist_ok=True)
    p = ROOT / "tree"
    if not p.exists():
        p.write_bytes(
            subprocess.check_output(
                [
                    "curl",
                    "-fsSL",
                    f"https://api.github.com/repos/{REPO}/git/trees/{REF}?recursive=1",
                ]
            )
        )
    data = json.loads(p.read_text())
    assert not data["truncated"] and data["sha"] == REF
    result = {}
    for row in data["tree"]:
        path = row["path"]
        if path.endswith(".csv") and "2020-01-01" <= path[-14:-4] < "2023-11-01":
            result.setdefault(row["sha"], row)
    return list(result.values())


def fetch(r):
    p = ROOT / "raw" / Path(r["path"]).name
    for k in range(4):
        try:
            if p.exists():
                b = p.read_bytes()
            else:
                time.sleep(0.34)
                res = requests.get(
                    f"https://raw.githubusercontent.com/{REPO}/{REF}/{r['path']}",
                    timeout=25,
                )
                res.raise_for_status()
                b = res.content
            assert len(b) == r["size"]
            assert (
                hashlib.sha1(b"blob " + str(len(b)).encode() + b"\0" + b).hexdigest()
                == r["sha"]
            )
            if not p.exists():
                p.write_bytes(b)
            return True
        except (AssertionError, requests.RequestException) as exc:
            if k == 3:
                print(p.name, str(exc)[:130], flush=True)
            else:
                time.sleep(1 + k * 2)
    return False


if __name__ == "__main__":
    (ROOT / "raw").mkdir(parents=True, exist_ok=True)
    todo = index()
    with ThreadPoolExecutor(5) as tasks:
        count = 0
        for i, ok in enumerate(tasks.map(fetch, todo), 1):
            count += ok
            if i % 50 == 0:
                print(i, count, flush=True)
        print(count, len(todo))
        assert count == len(todo)
