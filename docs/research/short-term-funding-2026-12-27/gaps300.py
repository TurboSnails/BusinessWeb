"""Check missing execution slots against public daily data."""

import csv
import hashlib
import io
import json
import zipfile

import requests

from fetch300 import COINS, HERE, ROOT, TYPES


def check():
    gaps = []
    for c in COINS:
        for k, d in [("spot", "2020-12-21"), ("perp", "2022-05-28")]:
            sym = c + "USDT"
            url = (
                ROOT
                + TYPES[k].replace("monthly", "daily")
                + f"/{sym}/5m/{sym}-5m-{d}.zip"
            )
            r = requests.get(url, timeout=20)
            r.raise_for_status()
            sha = hashlib.sha256(r.content).hexdigest()
            assert sha == requests.get(url + ".CHECKSUM", timeout=20).text.split()[0]
            with zipfile.ZipFile(io.BytesIO(r.content)) as z:
                lines = csv.reader(io.TextIOWrapper(z.open(z.namelist()[0])))
                valid = [
                    (int(l[0]) % 86400000 // 60000, l[5])
                    for l in lines
                    if l[0].isdigit() and float(l[5]) > 0
                ]
            assert not any(t == 1020 for t, v in valid)
            gaps.append(
                {
                    "url": url,
                    "sha": sha,
                    "lastMinute": max(t for t, v in valid if t < 1020),
                    "nextMinute": min(t for t, v in valid if t > 1020),
                }
            )
    print(gaps)
    (HERE / "gaps.json").write_text(json.dumps(gaps, indent=2) + "\n")


if __name__ == "__main__":
    check()
