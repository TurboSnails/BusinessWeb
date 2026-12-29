"""Download B3 years outside the repository. Publish only checksums and statistics."""

import csv
import hashlib
import json
import re
import subprocess
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
URL = "https://bvmf.bmfbovespa.com.br/InstDados/SerHist/COTAHIST_A{}.ZIP"
TICKER = re.compile(rb"[A-Z0-9]{4}[3-8]")


def parse(x):
    assert len(x) == 245 and x[:2] == b"01"
    if (
        x[10:12] != b"02"
        or x[24:27] != b"010"
        or x[52:56].strip() != b"R$"
        or x[210:217] != b"0000001"
    ):
        return None
    code = x[12:24].strip()
    if not TICKER.fullmatch(code) or x[39:41] not in (b"ON", b"PN"):
        return None
    isin = x[230:242].strip()
    op, hi, lo, last, qty, amt = [
        int(x[i:j])
        for i, j in [(56, 69), (69, 82), (82, 95), (108, 121), (152, 170), (170, 188)]
    ]
    if (
        not isin
        or min(qty, amt, lo) <= 0
        or not lo <= min(op, last) <= max(op, last) <= hi
    ):
        return None
    return [
        x[2:10].decode(),
        code.decode() + "." + isin.decode(),
        x[39:41].decode(),
        op,
        hi,
        lo,
        last,
        qty,
        amt,
    ]


def build(root):
    root.mkdir(parents=True, exist_ok=True)
    fp = HERE / "sources.json"
    original = json.loads(fp.read_text()) if fp.exists() else {}
    all_days = set()
    manifest = {}
    with (root / "market.csv").open("w", newline="") as output:
        w = csv.writer(output, lineterminator="\n")
        w.writerow(["day", "security", "kind", "op", "hi", "lo", "last", "qty", "amt"])
        for yr in range(2016, 2024):
            path = root / f"{yr}.zip"
            if not path.exists():
                part = path.with_suffix(".part")
                subprocess.run(
                    [
                        "curl",
                        "--http1.1",
                        "-fLsS",
                        "--max-time",
                        "480",
                        "--retry",
                        "2",
                        URL.format(yr),
                        "-o",
                        str(part),
                    ],
                    check=True,
                )
                part.replace(path)
            digest = hashlib.sha256(path.read_bytes()).hexdigest()
            if original and original[str(yr)]["sha256"] != digest:
                raise ValueError(f"Source changed for {yr}")
            n = 0
            days = set()
            with zipfile.ZipFile(path) as z, z.open(f"COTAHIST_A{yr}.TXT") as f:
                assert next(f).startswith(f"00COTAHIST.{yr}".encode())
                for x in f:
                    if x.startswith(b"99"):
                        assert not f.read().strip()
                        break
                    if x[2:10] > b"20231031":
                        continue
                    days.add(x[2:10].decode())
                    row = parse(x.rstrip(b"\r\n"))
                    if row:
                        n += 1
                        w.writerow(row)
                else:
                    raise ValueError("missing trailer")
            all_days.update(days)
            manifest[str(yr)] = {
                "url": URL.format(yr),
                "sha256": digest,
                "records": n,
                "sessions": len(days),
                "first": min(days),
                "last": max(days),
            }
            print(yr, n, len(days), flush=True)
    (root / "calendar.txt").write_text("\n".join(sorted(all_days)) + "\n")
    if original:
        assert manifest == original
    else:
        fp.write_text(json.dumps(manifest, indent=2) + "\n")


if __name__ == "__main__":
    build(Path(sys.argv[1]))
