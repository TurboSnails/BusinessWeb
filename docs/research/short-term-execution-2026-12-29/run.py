"""Paired losses in the original account's underwater episodes, never a trading signal."""
import csv
import gzip
import sys
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path


def read_balances(inputs):
    balances = {name: {} for name in ("checked_hold", "checked_exit", "slip_hold", "slip_exit")}
    with gzip.open(inputs / "nav.csv.gz", "rt", encoding="utf-8") as fp:
        for row in csv.DictReader(fp):
            name = row["account"]
            if name not in balances:
                continue
            amount = int((100 * Decimal(row["equity"])).quantize(Decimal(1), rounding=ROUND_HALF_UP))
            if amount <= 0 or row["day"] in balances[name]:
                raise ValueError("Invalid or duplicate equity")
            balances[name][row["day"]] = amount
    dates = sorted(balances["checked_hold"])
    assert len(dates) == 1376 and dates[0] == "2018-02-01" and dates[-1] == "2023-10-09"
    assert all(sorted(values) == dates for values in balances.values())
    assert balances["checked_hold"] == balances["slip_hold"]
    values = [[100_000_000] + [balances[k][d] for d in dates]
              for k in ("checked_hold", "checked_exit", "slip_exit")]
    return ["2018-01-31", *dates], *values


def episodes(hold):
    peak = trough = 0
    for i in range(1, len(hold)):
        if hold[i] >= hold[peak]:
            if trough > peak:
                yield peak, trough, i
            peak = trough = i
        elif hold[i] < hold[trough]:
            trough = i
    if trough > peak:
        yield peak, trough, None


def rows(dates, hold, sold, pressure):
    for peak, bottom, recovery in episodes(hold):
        loss = hold[peak] - hold[bottom]
        saved = loss + sold[bottom] - sold[peak]
        stressed = loss + pressure[bottom] - pressure[peak]
        yield dict(entry_date=dates[peak], exit_date=dates[bottom], asset="CB",
                   net_ret=saved/hold[peak], recovered=dates[recovery] if recovery else "",
                   peak_cents=hold[peak], loss_cents=loss, saved_cents=saved,
                   stress_saved_cents=stressed, stress_ret=stressed/hold[peak])


def main(inputs: Path, out: Path):
    result = list(rows(*read_balances(inputs)))
    with (out / "trades.csv").open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=list(result[0]))
        writer.writeheader()
        writer.writerows(result)


if __name__ == "__main__":
    main(Path(sys.argv[1]), Path(sys.argv[2]))
