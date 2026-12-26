"""Secondary ETF quotes for unit and open-price checks. Network only on explicit refresh."""

import gzip
import hashlib
import json
import sys
from pathlib import Path

import requests


def fetch(cache):
    out = {}
    cache.mkdir(exist_ok=True, parents=True)
    for code in ["511010", "511260"]:
        url = f"https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData?symbol=sh{code}&scale=240&ma=no&datalen=5000"
        p = cache / (code + ".json")
        if not p.exists():
            r = requests.get(
                url, headers={"Referer": "https://finance.sina.com.cn/"}, timeout=30
            )
            r.raise_for_status()
            assert len(r.json()) > 2000
            p.write_bytes(r.content)
        rows = json.loads(p.read_bytes())
        out[code] = {
            "url": url,
            "sha256": hashlib.sha256(p.read_bytes()).hexdigest(),
            "quotes": {
                a["day"]: [float(a[k]) for k in ["open", "close", "volume"]]
                for a in rows
                if "2017-08-24" <= a["day"] <= "2026-11-27"
            },
        }
        print(code, len(out[code]["quotes"]), out[code]["quotes"].get("2018-08-17"))
    Path(__file__).with_name("secondary.json.gz").write_bytes(
        gzip.compress(json.dumps(out, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    fetch(Path(sys.argv[1]))
