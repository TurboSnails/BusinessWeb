"""Archive CNINFO suspension-title responses with original page digests."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
J = HERE.parent / "short-term-cb-decisions-2026-12-25"
sys.path.insert(0, str(J))
from fetch209 import query, write

if __name__ == "__main__":
    parts = []
    for key in ("暂停转股", "停止转股"):
        parts += query("2017-11-01", "2023-10-31", key)
    write(HERE / "suspensions.json.gz", parts)
