"""Regenerate the release date lists without accessing any price data."""

import json
import re
from pathlib import Path
from subprocess import check_output

ROOT = Path(__file__).resolve().parent
BASE = "https://alfred.stlouisfed.org/"
SOURCES = {
    "jobs": "release?rid=50",
    "cpi": "release?rid=10",
    **{k: "series/downloaddata?seid=" + k for k in ["PAYEMS", "UNRATE", "CPIAUCNS"]},
}


def extract(k, s):
    attr = "data-release-date" if k in ("jobs", "cpi") else "option value"
    days = sorted(
        {
            d
            for d in re.findall(attr + r'="(\d{4}-\d\d-\d\d)"', s)
            if "2003-01-01" <= d <= "2026-11-27"
        }
    )
    if len(days) < 280:
        raise ValueError(k)
    return days


def fetch():
    out = {}
    for k, u in SOURCES.items():
        s = check_output(
            ["curl", "-fsSL", "--retry", "2", "--max-time", "30", BASE + u]
        ).decode()
        out[k] = {"url": BASE + u, "days": extract(k, s)}
    return out


if __name__ == "__main__":
    (ROOT / "dates.json").write_text(json.dumps(fetch(), indent=2) + "\n")
