"""Retrieve the newer register for an independent check against CNINFO."""

import gzip
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-allot-2026-12-25"))
import fetch189

if __name__ == "__main__":
    fetch189.FROM = "2022-08-01"
    fetch189.END = "2026-11-30"
    data = fetch189.issue()
    print(len(data["rows"]))
    (HERE / "register.json.gz").write_bytes(
        gzip.compress(json.dumps(data, ensure_ascii=False).encode(), mtime=0)
    )
