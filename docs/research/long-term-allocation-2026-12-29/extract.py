"""Rebuild the month-end input from the Fed H.15 via FRED, using coincident dates."""
import csv
import io
import subprocess
from pathlib import Path

HERE = Path(__file__).resolve().parent
SERIES = ("DGS1", "DGS3", "DGS5")
URL = "https://fred.stlouisfed.org/graph/fredgraph.csv?id={}&cosd=1962-01-01&coed=2025-12-31"


def extract(folder=None):
    tables = []
    for name in SERIES:
        source = ((folder / (name+".csv")).read_text() if folder else
                  subprocess.check_output(["curl", "-fsSL", "--max-time", "45", "--retry", "2",
                                           URL.format(name)]).decode("utf-8-sig"))
        records = csv.DictReader(io.StringIO(source))
        tables.append({r["observation_date"]: r[name] for r in records if r[name] not in ("", ".")})
    days = sorted(set.intersection(*(set(t) for t in tables)))
    end_dates = {d[:7]: d for d in days if "1962-11" <= d[:7] <= "2025-12"}
    if len(end_dates) != 758:
        raise ValueError("Incomplete curve")
    text = io.StringIO()
    writer = csv.writer(text, lineterminator="\n")
    writer.writerow(("date", *SERIES))
    for d in end_dates.values():
        writer.writerow([d, *(t[d] for t in tables)])
    return text.getvalue()


if __name__ == "__main__":
    if extract() != (HERE / "curve.csv").read_text():
        raise ValueError("Curve vintage changed, compare against frozen curve.csv")
    print("758 month-end curves matched")
