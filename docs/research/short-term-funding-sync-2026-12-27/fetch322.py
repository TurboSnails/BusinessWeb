"""Download only the two dates of each existing ten-day pair, verify public SHA256."""

import csv
import gzip
import hashlib
import json
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = "https://data.binance.vision/data/"


def orders():
    for name in ("funding", "funding-risk"):
        with gzip.open(
            HERE.parent / ("short-term-" + name + "-2026-12-27") / "orders.csv.gz", "rt"
        ) as f:
            for r in csv.DictReader(f):
                if (
                    r["mode"] != "normal"
                    or r["date"] < "2023"
                    or r.get("rule", "").endswith("5")
                ):
                    continue
                assert (
                    r["delayed"] == "False"
                    and (
                        date.fromisoformat(r["exit"]) - date.fromisoformat(r["date"])
                    ).days
                    == 10
                )
                yield r.get("coin") or r["rule"][:3], r


def tasks():
    for c, r in orders():
        for action in ("date", "exit"):
            d = r[action]
            for market, exchange in [("s", "spot"), ("p", "futures/um")]:
                url = f"{ROOT}{exchange}/daily/aggTrades/{c}USDT/{c}USDT-aggTrades-{d}.zip"
                yield (f"{c}-{d}-{market}", url, action)


def download(cache, task):
    key, url, action = task
    target = cache / (key + ".zip")
    cmd = ["curl", "-fLsS", "--max-time", "220", "--retry", "3", "--retry-all-errors"]
    digest = subprocess.check_output([*cmd, url + ".CHECKSUM"], text=True).split()[0]
    for _ in range(2):
        if target.exists():
            with target.open("rb") as f:
                if hashlib.file_digest(f, "sha256").hexdigest() == digest:
                    print(key, flush=True)
                    return key, {
                        "url": url,
                        "sha256": digest,
                        "bytes": target.stat().st_size,
                        "action": action,
                    }
        tmp = target.with_suffix(".part")
        subprocess.run([*cmd, url, "-o", str(tmp)], check=True)
        tmp.replace(target)
    raise ValueError(key)


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    items = list(tasks())
    assert len({t[0] for t in items}) == len(items) == 248
    with ThreadPoolExecutor(5) as exe:
        index = dict(exe.map(lambda t: download(cache, t), items))
    (HERE / "sources.json").write_text(json.dumps(index, indent=2) + "\n")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
