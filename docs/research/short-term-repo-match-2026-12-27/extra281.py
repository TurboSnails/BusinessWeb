"""Tencent minute archive for execution diagnostics."""

import hashlib
import json
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path

from source281 import CODES, END, save

folder = Path(sys.argv[1])
out = {}
for k, c in CODES.items():
    file = folder / (c + "_qq")
    url = f"https://ifzq.gtimg.cn/appstock/app/kline/mkline?param={c},m60,,5000"
    if not file.exists():
        time.sleep(0.9)
        raw = subprocess.check_output(
            [
                "curl",
                "--compressed",
                "-A",
                "Mozilla/5.0",
                "--max-time",
                "20",
                "--retry",
                "1",
                "-fsSL",
                url,
            ]
        )
        assert json.loads(raw)["data"][c]["m60"]
        file.write_bytes(raw)
    raw = file.read_bytes()
    rows = [
        [datetime.strptime(r[0], "%Y%m%d%H%M").strftime("%Y-%m-%d %H:%M:%S"), *r[1:6]]
        for r in json.loads(raw)["data"][c]["m60"]
        if r[0][:8] <= END.replace("-", "")
    ]
    print(k, len(rows), rows[0][0], rows[-1][0], flush=True)
    out[k] = {"url": url, "sha": hashlib.sha256(raw).hexdigest(), "rows": rows}
save("tencent.json.gz", out)
