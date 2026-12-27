"""Public EIA archive, one balance sheet per issue. No prices."""

import hashlib
import re
import sys
import time
from pathlib import Path

import requests

URL = "https://www.eia.gov/petroleum/supply/weekly/archive/"
ROOT = Path(__file__).resolve().parent


def issues(text):
    pairs = re.findall(
        r'/archive/(\d{4})/(\d{4}_\d\d_\d\d(?:_data)?)/wpsr_[^"]+">\s*(\d+)\s*</a>',
        text,
    )
    dates = {}
    for y, folder, d in pairs:
        if not "2012_01_01" <= folder <= "2026_11_25":
            continue
        key = folder[:8] + d.zfill(2)
        if folder.endswith("_data"):
            continue
        assert key == folder and y == key[:4] and folder not in dates, (y, folder, d)
        dates[folder] = (
            URL
            + y
            + "/"
            + folder
            + ("/download/table1.csv" if folder >= "2026_10_21" else "/csv/table1.csv")
        )
    return dict(sorted(dates.items()))


def fetch(cache):
    cache.mkdir(exist_ok=True, parents=True)
    with requests.Session() as s:
        if not (cache / "archive").exists():
            r = s.get(URL, timeout=25)
            r.raise_for_status()
            (cache / "archive").write_bytes(r.content)
        files = issues((cache / "archive").read_text(errors="replace"))
        print(len(files), flush=True)
        for i, (d, url) in enumerate(files.items()):
            path = cache / ("tab" + d)
            if path.exists():
                continue
            time.sleep(0.28)
            try:
                r = s.get(url, timeout=12)
                if r.status_code == 429:
                    raise SystemExit("rate limit")
                r.raise_for_status()
                assert b"Gasoline" in r.content[:1200]
                path.write_bytes(r.content)
            except (requests.RequestException, AssertionError) as e:
                print("check", d, e, flush=True)
            if i % 50 == 0:
                print(i, d, flush=True)


def archive(cache):
    import csv
    import gzip
    import json

    listing = (cache / "archive").read_bytes()
    files = issues(listing.decode(errors="replace"))
    snapshots = {}
    for day in files:
        p = cache / ("tab" + day)
        if not p.exists():
            print("missing", day)
            continue
        data = p.read_bytes()
        table = list(csv.reader(data.decode("latin-1").splitlines()))
        for i, field in [
            (2, "Commercial (Excluding SPR)"),
            (4, "Total Motor Gasoline"),
            (10, "Distillate Fuel Oil"),
        ]:
            assert table[i][0].strip() == field, (day, table[i])
        snapshots[day.replace("_", "-")] = [
            hashlib.sha256(data).hexdigest(),
            [table[i][:4] for i in (0, 2, 4, 10)],
        ]
    out = {
        "listing": hashlib.sha256(listing).hexdigest(),
        "expected": len(files),
        "reports": snapshots,
    }
    # Manually transcribed Table 1 PDF. The CSV is a stale duplicate.
    assert snapshots["2019-07-03"][1] == snapshots["2019-06-26"][1]
    out["pdf"] = {
        "2019-07-03": [
            "846fa7d664d78f508dbafae16ef3ce513e5ed987e8b8af22fc8ac7a78b4bc774",
            [
                ["STUB_1", "6/28/19", "6/21/19", "Difference"],
                ["Commercial (Excluding SPR)", "468.5", "469.6", "-1.1"],
                ["Total Motor Gasoline", "230.6", "232.2", "-1.6"],
                ["Distillate Fuel Oil", "126.8", "125.4", "1.4"],
            ],
        ]
    }
    (ROOT / "table1.json.gz").write_bytes(
        gzip.compress(json.dumps(out, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    cache = Path(sys.argv[1])
    fetch(cache)
    archive(cache)
