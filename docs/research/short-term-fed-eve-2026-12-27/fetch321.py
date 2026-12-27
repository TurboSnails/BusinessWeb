"""Refresh date evidence from the Federal Reserve, or parse cached HTML."""

import hashlib
import json
import re
import sys
from datetime import datetime
from pathlib import Path
from urllib.request import urlopen

BASE = "https://www.federalreserve.gov/monetarypolicy/"


def extract(raw, pat):
    return sorted(
        {
            datetime.strptime(x, "%Y%m%d").date().isoformat()
            for x in re.findall(pat, raw.decode("utf8"), re.IGNORECASE)
        }
    )


def fetch(cache=None):
    out = []
    for key in [*map(str, range(2013, 2021)), "now"]:
        url = BASE + (
            "fomccalendars.htm" if key == "now" else "fomchistorical" + key + ".htm"
        )
        raw = (
            (Path(cache) / key).read_bytes()
            if cache
            else urlopen(url, timeout=30).read()
        )
        out.append(
            {
                "url": url,
                "sha256": hashlib.sha256(raw).hexdigest(),
                "statements": extract(raw, r"/pressreleases/monetary(\d{8})a\.htm"),
                "sep": extract(
                    raw,
                    r"fomcprojtabl(\d{8})\.pdf"
                    if key == "now"
                    else r"FOMC(\d{8})SEPcompilation",
                ),
            }
        )
    return out


if __name__ == "__main__":
    Path(__file__).with_name("fed.json").write_text(
        json.dumps(fetch(*sys.argv[1:]), indent=2) + "\n"
    )
