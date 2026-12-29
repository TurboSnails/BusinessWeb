"""Extract the BIS monthly narrow real effective exchange rate subset from a local ZIP."""
import csv
import io
import sys
import zipfile
from hashlib import sha256
from pathlib import Path

CODES = ("AU", "BE", "CA", "FR", "DE", "IT", "JP", "NL", "NO", "ES", "SE", "CH", "GB", "US")
ARCHIVE = "0500941b59a69b2c54ac19ba8bc3569b5effe483adb01dbdc32c1e411b8540b5"


def extract(path):
    if sha256(path.read_bytes()).hexdigest() != ARCHIVE:
        raise ValueError("BIS archive vintage changed. Keep the frozen CSV for L-392.")
    values = {}
    with zipfile.ZipFile(path) as z, z.open("WS_EER_csv_flat.csv") as raw:
        for row in csv.reader(io.TextIOWrapper(raw, encoding="utf-8")):
            if not (row[3].startswith("M:") and row[4].startswith("R:")
                    and row[5].startswith("N:")):
                continue
            code, month = row[6].split(":")[0], row[7]
            if code not in CODES or not "1979-10" <= month <= "2025-04":
                continue
            if (month, code) in values or not float(row[8]) > 0:
                raise ValueError((code, month))
            values[month, code] = row[8]
    months = sorted({m for m, _ in values})
    if len(months) != 547 or len(values) != 547 * len(CODES):
        raise ValueError("Incomplete BIS panel")
    with Path(__file__).with_name("bis-reer.csv").open("w", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(("month", *CODES))
        for month in months:
            writer.writerow([month, *(values[month, code] for code in CODES)])


if __name__ == "__main__":
    extract(Path(sys.argv[1]))
