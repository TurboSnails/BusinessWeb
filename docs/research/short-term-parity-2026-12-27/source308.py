"""Select ATM contracts on the preceding day and retain corresponding CFFEX XML fields."""

import gzip
import hashlib
import json
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT.parent / "short-term-putwrite-2026-12-27"
sys.path.insert(0, str(SRC))
# isort: split
from extract285 import PAIR, read
from run285 import select


def save(name, obj):
    raw = (
        json.dumps(
            obj,
            allow_nan=False,
            ensure_ascii=False,
            indent=2 if name.endswith(".json") else None,
            separators=(",", ":"),
        )
        + "\n"
    ).encode()
    (ROOT / name).write_bytes(
        gzip.compress(raw, mtime=0) if name.endswith(".gz") else raw
    )


def load(name):
    p = ROOT / name
    return (
        json.load(gzip.open(p)) if name.endswith(".gz") else json.loads(p.read_bytes())
    )


def contracts(data):
    for ym, b in data.items():
        days = list(b)
        for kind, ft in PAIR.items():
            for ii, w in [(0, "W"), (4, "Z")]:
                s = days[ii]
                put = select(b[s], kind, ym)
                if put is None:
                    assert not any(k.startswith(kind) for k in b[days[-1]])
                    continue
                ids = [ft + ym, put.replace("-P-", "-C-"), put]
                yield kind + w, ym, days[ii:], ids


def fetch(pair):
    d, ids = pair
    path = Path("/tmp/bw285/daily") / (d + ".xml")
    day = d.replace("-", "")
    url = (
        "http://www.cffex.com.cn/sj/hqsj/rtj/" + day[:6] + "/" + day[6:] + "/index.xml"
    )
    if not path.exists():
        path = Path("/tmp/bw308") / (d + ".xml")
        path.parent.mkdir(exist_ok=True)
    for wait in (0.35, 2, 6):
        try:
            if not path.exists():
                time.sleep(wait)
                raw = subprocess.check_output(
                    ["curl", "-fsSL", "--compressed", "--max-time", "18", url]
                )
            else:
                raw = path.read_bytes()
            xml = ET.fromstring(raw)
            rows = {}
            for x in xml.findall("dailydata"):
                k = x.findtext("instrumentid").strip()
                if k in ids:
                    assert x.findtext("tradingday").strip() == day
                    rows[k] = [
                        float(x.findtext(j) or 0)
                        for j in (
                            "openprice",
                            "closeprice",
                            "settlementprice",
                            "volume",
                            "turnover",
                            "openinterest",
                        )
                    ]
            if rows:
                if not path.exists():
                    path.write_bytes(raw)
                return d, {
                    "sha256": hashlib.sha256(raw).hexdigest(),
                    "url": url,
                    "rows": rows,
                }
        except (ValueError, ET.ParseError, subprocess.CalledProcessError):
            continue
    return d, {"url": url, "rows": {}}


if __name__ == "__main__":
    todo = defaultdict(set)
    for key, ym, days, ids in contracts(read("chains.json.gz")):
        for d in days:
            todo[d].update(ids)
    print(len(todo), sum(map(len, todo.values())), flush=True)
    with ThreadPoolExecutor(4) as pool:
        out = dict(pool.map(fetch, sorted(todo.items())))
    print(len(out), sum(len(x["rows"]) for x in out.values()))
    save("daily.json.gz", out)
