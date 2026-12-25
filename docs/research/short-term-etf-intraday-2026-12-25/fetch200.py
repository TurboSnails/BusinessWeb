"""Capture public Sina bars for five ETFs only, clipped to the daily archive."""

import gzip
import json
import subprocess
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
QUOTES = HERE.parent / "etf-adjust-audit-2026-11-30/inputs-raw.json.gz"
CODES = ["510300", "510500", "512100", "159915", "159901"]
CUT = "2026-11-27"
START = {60: "2022-09-05", 30: "2024-06-03"}
URL = "https://money.finance.sina.com.cn/quotes_service/api/json_v2.php/CN_MarketData.getKLineData"
CACHE = Path("/tmp/etf200")


def read(p):
    return json.loads(
        gzip.decompress(p.read_bytes()) if p.suffix == ".gz" else p.read_bytes()
    )


def write(p, v):
    raw = (
        json.dumps(
            v,
            ensure_ascii=False,
            allow_nan=False,
            indent=None if p.suffix == ".gz" else 2,
        )
        + "\n"
    ).encode()
    p.write_bytes(gzip.compress(raw, mtime=0) if p.suffix == ".gz" else raw)


def main():
    CACHE.mkdir(exist_ok=True)
    out = {}
    for m, start in START.items():
        out[str(m)] = {}
        for code in CODES:
            sym = ("sh" if code.startswith("5") else "sz") + code
            path = CACHE / f"{sym}_{m}.json"
            if not path.exists():
                time.sleep(1)
                path.write_bytes(
                    subprocess.check_output(
                        [
                            "curl",
                            "-fsSL",
                            "--compressed",
                            "--max-time",
                            "30",
                            f"{URL}?symbol={sym}&scale={m}&ma=no&datalen=5001",
                        ]
                    )
                )
            rows = [
                [
                    r["day"][:16],
                    *[float(r[k]) for k in ["open", "high", "low", "close", "volume"]],
                ]
                for r in read(path)
                if start <= r["day"][:10] <= CUT
            ]
            assert rows and rows[0][0][:10] == start and rows[-1][0][:10] == CUT
            out[str(m)][code] = rows
    write(HERE / "bars.json.gz", out)


if __name__ == "__main__":
    main()
