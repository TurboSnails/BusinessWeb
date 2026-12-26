"""Retain the requested execution days and request metadata, not unrelated bars."""

import gzip
import hashlib
import json
import subprocess
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent
OLD = ROOT.parent / "short-term-cny-spread-2026-12-26/results.json"
URL = "https://stock2.finance.sina.com.cn/futures/api/jsonp.php/var%20x=/InnerFuturesNewService.getFewMinLine?symbol={}&type={}"


def fetch(job):
    cache, code, scale, days = job
    url = URL.format(code, scale)
    dest = cache / f"{code}&type={scale}.raw"
    if not dest.exists():
        time.sleep(0.55)
        raw = subprocess.check_output(
            ["curl", "-fLsS", "--max-time", "25", "--retry", "2", url]
        )
        assert b"var x=(" in raw and raw.strip().endswith(b");")
        dest.write_bytes(raw)
    raw = dest.read_bytes()
    rows = json.loads(raw.split(b"var x=(")[1].strip()[:-2]) or []
    meta = {
        "url": url,
        "sha256": hashlib.sha256(raw).hexdigest(),
        "n": len(rows),
        "first": rows[0]["d"] if rows else None,
        "last": rows[-1]["d"] if rows else None,
    }
    kept = {d: [] for d in days}
    for row in rows:
        d = row["d"][:10].replace("-", "")
        if d in kept:
            kept[d].append([row[k] for k in ("d", "o", "h", "l", "c", "v")])
    print(code, scale, len(rows), sum(bool(v) for v in kept.values()), flush=True)
    return f"{code}-{scale}", meta, kept


def main(cache):
    cache.mkdir(parents=True, exist_ok=True)
    needed = {}
    for a in json.loads(OLD.read_text())["runs"]["open"]["rows"]:
        for w in a["windows"].values():
            for leg in w["legs"]:
                needed.setdefault(leg["contract"], set()).update(
                    [leg["start"], leg["end"]]
                )
    assert len(needed) == 66 and sum(map(len, needed.values())) == 220
    jobs = [
        (cache, k, scale, sorted(days))
        for k, days in sorted(needed.items())
        for scale in (15, 30)
        if scale == 15 or k.endswith("03")
    ]
    with ThreadPoolExecutor(max_workers=3) as executor:
        got = list(executor.map(fetch, jobs))
    (ROOT / "sources.json").write_text(
        json.dumps({k: m for k, m, _ in got}, indent=1) + "\n"
    )
    (ROOT / "bars.json.gz").write_bytes(
        gzip.compress(
            json.dumps({k: b for k, _, b in got}, separators=(",", ":")).encode(),
            mtime=0,
        )
    )


if __name__ == "__main__":
    main(Path(sys.argv[1]))
