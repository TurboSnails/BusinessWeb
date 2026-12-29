"""Private read of the French country market data. No redistribution of source returns."""
import csv
import io
import json
import math
import subprocess
import zipfile
from hashlib import sha256
from pathlib import Path

HERE = Path(__file__).resolve().parent
CODES = ("AT", "DK", "FI", "HK", "IE", "NZ", "SG")
COUNTRIES = ("Austria", "Denmark", "Finland", "HongKong", "Ireland", "NewZealand", "Singapore")
MEMBERS = ("Austria", "Denmark", "Finland", "HongKong", "Ireland", "NewZland", "Singapor")
KF_URL = "https://mba.tuck.dartmouth.edu/pages/faculty/ken.french/ftp/F-F_International_Countries.zip"
KF_SHA = "6041ff104726d6aadfea76c4ef25af35594e799b90064b76b6bb83bd4acb0091"
BIS_SHA = "0500941b59a69b2c54ac19ba8bc3569b5effe483adb01dbdc32c1e411b8540b5"
MONTHS = [f"{y}-{m:02d}" for y in range(1989, 2026) for m in range(1, 13)]
HOLD = MONTHS[MONTHS.index("1991-01"):]
REER = [m for m in MONTHS if "1989-10" <= m <= "2025-04"]


def extract_bis(zip_path):
    if sha256(zip_path.read_bytes()).hexdigest() != BIS_SHA:
        raise ValueError("BIS vintage changed. Keep the frozen subset.")
    values = {}
    with zipfile.ZipFile(zip_path) as z, z.open("WS_EER_csv_flat.csv") as raw:
        for row in csv.reader(io.TextIOWrapper(raw)):
            if not (row[3].startswith("M:") and row[4].startswith("R:")
                    and row[5].startswith("N:")):
                continue
            code, month = row[6].split(":")[0], row[7]
            if code not in CODES or not REER[0] <= month <= REER[-1]:
                continue
            if (month, code) in values or not float(row[8]) > 0:
                raise ValueError((code, month))
            values[month, code] = row[8]
    with (HERE / "bis-reer.csv").open("w", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(("month", *CODES))
        for month in REER:
            writer.writerow([month, *(values[month, code] for code in CODES)])


def market_only(lines):
    result = []
    for line in lines:
        if "Returns" in line:
            if len(result) == 2:
                break
            if ("Dollar", "Local")[len(result)] not in line or "Not Reqd" not in line:
                raise ValueError("Unexpected country panel")
            result.append({})
            continue
        if not result:
            continue
        fields = line.split(maxsplit=2)
        if not fields or not fields[0].isdigit() or len(fields[0]) != 6:
            continue
        month = fields[0][:4] + "-" + fields[0][4:]
        if not HOLD[0] <= month <= HOLD[-1]:
            continue
        value = float(fields[1])
        if month in result[-1] or not math.isfinite(value) or value <= -99.99:
            raise ValueError(f"Missing or duplicate Mkt {month}")
        result[-1][month] = value / 100
    if len(result) != 2 or any(sorted(series) != HOLD for series in result):
        raise ValueError("Incomplete market series")
    return result


def read_panel(archive=None):
    raw = (archive.read_bytes() if archive else subprocess.check_output(
        ["curl", "--fail", "--silent", "--show-error", "--location", "--max-time", "60",
         "--retry", "2", KF_URL]))
    if sha256(raw).hexdigest() != KF_SHA:
        raise ValueError("Different French vintage. Use --kf with the registered research archive.")
    with zipfile.ZipFile(io.BytesIO(raw)) as z:
        markets = [market_only(z.read(c + ".Dat").decode("latin1").splitlines())
                   for c in MEMBERS]
    usd, local = [{m: tuple(series[j][m] for series in markets) for m in HOLD}
                  for j in (0, 1)]
    rf_path = HERE.parent / "trend-1871-2026-11-26/inputs/ff-factors.json"
    rf = {m: r/100 for m, _, r in json.loads(rf_path.read_text())["rows"] if m in HOLD}
    if sorted(rf) != HOLD:
        raise ValueError("Missing RF")
    path = HERE / "bis-reer.csv"
    with path.open() as f:
        rows = list(csv.DictReader(f))
    if [r["month"] for r in rows] != REER:
        raise ValueError("Missing effective exchange rate")
    index = {r["month"]: tuple(float(r[c]) for c in CODES) for r in rows}
    if any(not math.isfinite(v) or v <= 0 for row in index.values() for v in row):
        raise ValueError("Invalid effective exchange rate")
    hashes = {"F-F_International_Countries.zip": KF_SHA, "WS_EER_csv_flat.zip": BIS_SHA,
              path.name: sha256(path.read_bytes()).hexdigest(),
              rf_path.name: sha256(rf_path.read_bytes()).hexdigest()}
    return usd, local, rf, index, hashes
