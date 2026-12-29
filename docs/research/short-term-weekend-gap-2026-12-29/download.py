"""Read one XBT file only. Reuse the public archive byte-range reader of L-410."""

import hashlib
import json
import sys
import tempfile
import zipfile
from pathlib import Path

sys.path.insert(
    0, str(Path(__file__).resolve().parent.parent / "short-term-stablecoin-2026-12-29")
)
from source410 import SIZE, fetch


def download(work):
    work.mkdir(parents=True, exist_ok=True)
    name = "XBTUSD_5.csv"
    end = 1100000
    with tempfile.TemporaryFile() as f:
        f.seek(SIZE - end)
        f.write(fetch(work, SIZE - end, end))
        with zipfile.ZipFile(f) as z:
            item = z.getinfo(name)
            f.seek(item.header_offset)
            f.write(fetch(work, item.header_offset, item.compress_size + 256))
            data = z.read(name)
            lock = json.loads(Path(__file__).with_name("inputs.lock.json").read_text())
            if hashlib.sha256(data).hexdigest() != lock["inputs"][name]["sha256"]:
                raise ValueError("归档已变更，需使用与 inputs.lock.json 一致的快照")
            (work / name).write_bytes(data)
            print("bytes", len(data), "zip offset", item.header_offset, flush=True)


if __name__ == "__main__":
    download(Path(sys.argv[1]))
