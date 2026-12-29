"""Extract odd-lot prints only from the checksummed L-398 inputs."""

import csv
import hashlib
import json
import re
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
SOURCE = HERE.parent / "short-term-brazil-2026-12-29" / "sources.json"
PAT = re.compile(rb"[A-Z0-9]{4}[3-8]F")


def parse(x):
    if (
        x[10:12] != b"96"
        or x[24:27] != b"020"
        or x[52:56].strip() != b"R$"
        or x[210:217] != b"0000001"
    ):
        return
    code = x[12:24].strip()
    kind = x[39:41]
    if kind not in (b"ON", b"PN") or not PAT.fullmatch(code):
        return
    isin = x[230:242].strip()
    count, qty, amount = int(x[147:152]), int(x[152:170]), int(x[170:188])
    if not isin or min(qty, amount) <= 0:
        return
    return (
        x[2:10].decode(),
        code[:-1].decode() + "." + isin.decode(),
        kind.decode(),
        count,
        qty,
        amount,
    )


def extract(work):
    with (work / "odd.csv").open("w", newline="") as f:
        out = csv.writer(f, lineterminator="\n")
        out.writerow(("day", "security", "kind", "orders", "volume", "amount"))
        for yr, src in json.loads(SOURCE.read_text()).items():
            path = work / (yr + ".zip")
            assert hashlib.sha256(path.read_bytes()).hexdigest() == src["sha256"]
            with zipfile.ZipFile(path) as z, z.open(z.namelist()[0]) as stream:
                assert next(stream)[:2] == b"00"
                n = 0
                for line in stream:
                    if line[:2] == b"99":
                        break
                    if line[2:10] > b"20231031":
                        continue
                    assert len(line.rstrip(b"\r\n")) == 245 and line[:2] == b"01"
                    r = parse(line)
                    if r:
                        out.writerow(r)
                        n += 1
                else:
                    raise ValueError("missing trailer")
                print(yr, n, flush=True)


if __name__ == "__main__":
    extract(Path(sys.argv[1]))
