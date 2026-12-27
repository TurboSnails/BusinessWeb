"""Optional independent review of release headers. Does not feed the trading rule."""

import hashlib
import json
import re
import sys
import time
from pathlib import Path
from urllib.request import urlopen

here = Path(__file__).resolve().parent


def headers(cache=None):
    pages = json.loads((here / "fed.json").read_text())
    dates = sorted(d for page in pages for d in page["sep"] if d <= "2026-11-27")
    for d in dates:
        url = (
            "https://www.federalreserve.gov/newsevents/pressreleases/monetary"
            + d.replace("-", "")
            + "a.htm"
        )
        if cache:
            raw = (Path(cache) / d).read_bytes()
        else:
            time.sleep(0.5)
            with urlopen(url, timeout=30) as response:
                raw = response.read()
        (label,) = re.findall(r'<p class="releaseTime">([^<]+)', raw.decode("utf8"))
        yield {
            "date": d,
            "url": url,
            "header": label.strip(),
            "sha256": hashlib.sha256(raw).hexdigest(),
        }


if __name__ == "__main__":
    (here / "times.json").write_text(
        json.dumps(list(headers(*sys.argv[1:])), indent=2) + "\n"
    )
