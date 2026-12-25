"""Only the issued CB identifier, issue date and scheduled conversion date."""

import hashlib
import json
import subprocess
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
URL = "https://datacenter-web.eastmoney.com/api/data/v1/get?reportName=RPT_BOND_CB_LIST&columns=SECURITY_CODE,VALUE_DATE,TRANSFER_START_DATE&pageSize=500&pageNumber={}&sortColumns=SECURITY_CODE&sortTypes=1&source=WEB&client=WEB"


def get():
    rows = {}
    meta = []
    for page in range(1, 15):
        raw = subprocess.check_output(
            [
                "curl",
                "--compressed",
                "--retry",
                "2",
                "--max-time",
                "30",
                "-fsSL",
                URL.format(page),
            ]
        )
        data = json.loads(raw)
        assert data.get("result"), str(data)[:100]
        z = data["result"]
        meta.append(hashlib.sha256(raw).hexdigest())
        for r in z["data"]:
            k = r["SECURITY_CODE"]
            assert k not in rows
            rows[k] = [(r[j] or "")[:10] for j in ("VALUE_DATE", "TRANSFER_START_DATE")]
        if page == z["pages"]:
            break
        time.sleep(0.5)
    assert len(rows) == z["count"]
    (HERE / "terms.json").write_text(
        json.dumps({"url": URL, "hashes": meta, "rows": rows}, indent=2) + "\n"
    )
    print(len(rows))


if __name__ == "__main__":
    get()
