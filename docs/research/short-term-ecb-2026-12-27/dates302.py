"""Extract the two quote windows, preserving only relevant fields."""

import hashlib
import io
import json
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

import openpyxl
import requests

HERE = Path(__file__).resolve().parent
FILE = Path("/tmp/bw302/ecb.xlsx")
URL = "https://www.ecb.europa.eu/pub/pdf/annex/Dataset_EA-MPD.xlsx"
SHA = "f417fb861a305e3cbb871a7571c4899ba6bca003d9e087024d2f3f0744426cef"
STAGES = {"open": "Press Release Window", "close": "Monetary Event Window"}


def read_day(v):
    if isinstance(v, str):
        v = datetime.strptime(v, "%d/%m/%Y")
    return v.date().isoformat()


def clock(day, stage):
    late = day >= "2022-07-01"
    hm = (
        ("14:40" if late else "14:10")
        if stage == "open"
        else ("16:05" if late else "15:50")
    )
    local = datetime.fromisoformat(day + "T" + hm).replace(
        tzinfo=ZoneInfo("Europe/Berlin")
    )
    ny = local.astimezone(ZoneInfo("America/New_York"))
    assert ny.date() == local.date()
    slack = (570 if stage == "open" else 780) - ny.hour * 60 - ny.minute
    return {
        "berlin": hm,
        "newYork": ny.strftime("%H:%M"),
        "minutes": slack,
        "ready": slack >= (15 if stage == "open" else 30),
    }


def extract():
    if not FILE.exists():
        FILE.parent.mkdir(exist_ok=True, parents=True)
        response = requests.get(URL, timeout=40)
        response.raise_for_status()
        FILE.write_bytes(response.content)
    raw = FILE.read_bytes()
    assert hashlib.sha256(raw).hexdigest() == SHA
    wb = openpyxl.load_workbook(io.BytesIO(raw), data_only=True, read_only=True)
    data = {}
    for stage, tab in STAGES.items():
        a = wb[tab].iter_rows(values_only=True, max_col=42)
        title = next(a)
        assert (title[0], title[5], title[41]) == ("date", "OIS_1Y", "STOXX50")
        out = {}
        for row in a:
            if row[0] is None:
                continue
            d = read_day(row[0])
            if d < "2003-01-01":
                continue
            assert d not in out and d <= "2025-10-30"
            out[d] = {"rate": row[5], "stock": row[41], **clock(d, stage)}
        assert list(out) == sorted(out)
        data[stage] = out
    assert list(data["open"]) == list(data["close"])
    return data


if __name__ == "__main__":
    data = extract()
    (HERE / "events.json").write_text(
        json.dumps(data, indent=2, allow_nan=False) + "\n"
    )
    for k, v in data.items():
        print(k, len(v), [d for d, x in v.items() if not x["ready"]])
