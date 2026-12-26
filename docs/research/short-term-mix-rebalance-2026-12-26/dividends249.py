"""Extract only SPY cash amounts from the State Street distribution file."""

import hashlib
import json
import sys
from datetime import datetime
from pathlib import Path

from openpyxl import load_workbook

HERE = Path(__file__).resolve().parent
SOURCE = "https://www.ssga.com/library-content/products/fund-data/etfs/us/spdr-etf-historical-distributions.xlsx"


def main(path):
    file = Path(path)
    x = load_workbook(file, read_only=True, data_only=True)
    cash = {}
    for r in x["dividend"].iter_rows(values_only=True):
        if r[1] != "SPY":
            continue
        d = datetime.strptime(r[3].strip(), "%m/%d/%Y").date().isoformat()
        if not "2002-01-01" <= d <= "2026-11-27":
            continue
        assert d not in cash
        cash[d] = sum(float(str(v or "0").strip() or 0) for v in r[6:9])
    print(len(cash), min(cash), max(cash), sorted(cash.items())[:4])
    data = {
        "url": SOURCE,
        "sha256": hashlib.sha256(file.read_bytes()).hexdigest(),
        "cash": dict(sorted(cash.items())),
    }
    (HERE / "spy.json").write_text(json.dumps(data, indent=2) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
