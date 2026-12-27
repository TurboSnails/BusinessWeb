"""Only verify the two days in the observed concentration diagnostic."""

import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "short-term-cb-fill-2026-12-25"))
from fetch199 import CACHE, fetch, write

if __name__ == "__main__":
    CACHE.mkdir(parents=True, exist_ok=True)
    write(
        HERE / "bars.json",
        {str(s): fetch((s, "113589", ["2024-08-19", "2024-08-26"])) for s in (60, 30)},
    )
