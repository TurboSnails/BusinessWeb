"""Retry only PDFs that are still absent after fetch376 has exited."""

import hashlib
import subprocess
from concurrent.futures import ThreadPoolExecutor

from fetch376 import CACHE, notices


def recover(row):
    pdf = CACHE / (row["ann_id"] + ".pdf")
    if pdf.exists():
        return True
    item = subprocess.run(
        [
            "curl",
            "--silent",
            "--show-error",
            "--fail",
            "--max-time",
            "35",
            "--retry",
            "2",
            "--retry-delay",
            "2",
            row["pdf_url"],
        ],
        check=False,
        capture_output=True,
    )
    raw = item.stdout
    if item.returncode or not raw.startswith(b"%PDF") or b"%%EOF" not in raw[-2048:]:
        print(row["ann_id"], item.stderr[:128], flush=True)
        return False
    pdf.write_bytes(raw)
    print(row["ann_id"], hashlib.sha256(raw).hexdigest(), flush=True)
    return True


if __name__ == "__main__":
    with ThreadPoolExecutor(2) as pool:
        print(sum(pool.map(recover, notices())))
