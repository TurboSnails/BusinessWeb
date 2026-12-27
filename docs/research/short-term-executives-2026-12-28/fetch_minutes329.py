"""Only the two known FV contributors, bounded by the original buy and exit dates."""

import csv
import gzip
import json
import signal
from pathlib import Path

import baostock as bs

P = Path(__file__).resolve().parent


def main():
    with gzip.open(P / "orders.csv.gz", "rt") as f:
        orders = sorted(
            (r for r in csv.DictReader(f) if r["rule"] == "FV"),
            key=lambda r: -float(r["pnl"]),
        )[:2]
    assert [r["code"] for r in orders] == ["300343", "300102"]
    signal.alarm(60)
    assert bs.login().error_code == "0"
    data = {}
    try:
        for order in orders:
            c = order["code"]
            a, b = order["buy"], order["sell"]
            assert "2020-01-01" <= a < b < "2023-11-01"
            q = bs.query_history_k_data_plus(
                "sz." + c,
                "date,time,open,high,low,close,volume,amount",
                start_date=a,
                end_date=b,
                frequency="5",
                adjustflag="3",
            )
            assert q.error_code == "0", q.error_msg
            rows = []
            while q.next():
                row = q.get_row_data()
                assert len(row) == 8 and a <= row[0] <= b
                rows.append(row)
            assert rows and q.error_code == "0"
            print(c, len(rows), flush=True)
            data[c] = rows
    finally:
        bs.logout()
        signal.alarm(0)
    (P / "minutes.json.gz").write_bytes(
        gzip.compress(json.dumps(data, separators=(",", ":")).encode(), mtime=0)
    )


if __name__ == "__main__":
    main()
