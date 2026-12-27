"""Re-use the L-300 checksummed public monthly and daily data readers."""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent
PRIOR = ROOT.with_name("short-term-funding-2026-12-27")
COINS = ("BCH", "XRP")
sys.path.insert(0, str(PRIOR))
import fetch300
import repair300

if __name__ == "__main__":
    for m in (fetch300, repair300):
        m.CACHE = Path(sys.argv[1])
        m.COINS = COINS
        m.HERE = ROOT
    fetch300.main()
    repair300.main()
