"""Draw a fixed disclosure sample for human verification. Run via uvx --from pypdf python."""

import csv
import gzip
import json
import logging
import re
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from io import BytesIO
from pathlib import Path

from pypdf import PdfReader

logging.getLogger("pypdf").setLevel(logging.ERROR)
HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/bw295/pdf")


def sample():
    with gzip.open(HERE / "events.csv.gz", "rt") as f:
        rows = list(csv.DictReader(f))
    out = {}
    for m in ["1", "4", "7", "10"]:
        group = [x for x in rows if x["month"] == m]
        chosen = sorted(group, key=lambda x: sha256(x["id"].encode()).hexdigest())[:10]
        for r in chosen:
            out[r["id"]] = r
        if m == "1":
            order = sorted(group, key=lambda x: float(x["net"]))
            for r in order[:3] + order[-3:]:
                out[r["id"]] = r
    return list(out.values())


def doc(r):
    i = r["id"]
    assert re.fullmatch("finalpage/[0-9-]+/[0-9]+[.]PDF", r["path"], re.IGNORECASE)
    path = CACHE / (i + ".pdf")
    url = "https://static.cninfo.com.cn/" + r["path"]
    info = {k: r[k] for k in ["id", "title", "code", "date", "path"]}
    try:
        if not path.exists():
            time.sleep(0.7)
            data = subprocess.check_output(
                [
                    "curl",
                    "-fsSL",
                    "--retry",
                    "2",
                    "--max-time",
                    "18",
                    "-A",
                    "Mozilla/5.0",
                    url,
                ]
            )
            assert data.startswith(b"%PDF")
            path.write_bytes(data)
        raw = path.read_bytes()
        info["sha256"] = sha256(raw).hexdigest()
        pdf = PdfReader(BytesIO(raw))
        text = re.sub(r"\s", "", "".join(page.extract_text() for page in pdf.pages[:4]))
        info["textLength"] = len(text)
        (CACHE / (i + ".txt")).write_text(text)
    except (ValueError, OSError, subprocess.CalledProcessError, AssertionError) as exc:
        info["error"] = type(exc).__name__
    return info


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True, parents=True)
    with ThreadPoolExecutor(4) as pool:
        docs = list(pool.map(doc, sample()))
    print(len(docs), sum(r.get("textLength", 0) > 80 for r in docs))
    (HERE / "pdf.json").write_text(
        json.dumps(docs, indent=2, ensure_ascii=False) + "\n"
    )
