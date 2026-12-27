"""Fetch the complete title query before filtering for observed resumptions."""

import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-annual-letter-2026-12-27"))
# isort: split
import fetch299 as api


def run():
    api.src.CACHE = Path("/tmp/bw303/复牌")
    api.src.CACHE.mkdir(exist_ok=True, parents=True)
    api.src.KEY = "复牌"
    with ThreadPoolExecutor(max_workers=5) as pool:
        pages = [
            p
            for group in pool.map(
                api.collect,
                [
                    2015,
                    2016,
                    2017,
                    2014,
                    2018,
                    2013,
                    2012,
                    2011,
                    2010,
                    2019,
                    2020,
                    2021,
                    2022,
                    2023,
                ],
            )
            for p in group
        ]
    import gzip
    import json

    (HERE / "pages.json.gz").write_bytes(
        gzip.compress(
            json.dumps(pages, ensure_ascii=False, separators=(",", ":")).encode(),
            mtime=0,
        )
    )


if __name__ == "__main__":
    run()
