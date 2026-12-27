"""Store the exact individual-trade second panel as integer deltas from the aggregate panel."""

import gzip
import hashlib
import io
import sys
from itertools import groupby
from pathlib import Path

from fetch322 import HERE
from run322 import main as replay

DELTA = HERE / "deltas.csv.gz"


def decode(s):
    _, t, b, v, a, w = s.strip().split(",")
    return int(t), (int(b), int(v.replace(".", "")), int(a), int(w.replace(".", "")))


def records(f):
    for key, lines in groupby(f, key=lambda s: s.split(",", 1)[0]):
        yield key, dict(map(decode, lines))


def text(n):
    return f"{n // 10**12}.{n % 10**12:012d}"


def build(cache):
    sha = hashlib.sha256()
    with (
        gzip.open(HERE / "seconds.csv.gz", "rt") as src,
        gzip.GzipFile(filename=str(DELTA), mode="wb", mtime=0) as dest,
    ):
        sha.update(next(src).encode())
        for key, old in records(src):
            raw = (cache / (key + ".seconds")).read_bytes()
            sha.update(raw)
            current = dict(map(decode, raw.decode().splitlines()))
            for i in sorted(old.keys() | current.keys()):
                diff = [
                    a - b
                    for a, b in zip(
                        current.get(i, (0,) * 4), old.get(i, (0,) * 4), strict=True
                    )
                ]
                if any(diff):
                    dest.write(
                        (",".join([key, str(i), *map(str, diff)]) + "\n").encode()
                    )
    (HERE / "panel.sha256").write_text(sha.hexdigest() + "\n")


def rebuild():
    patch = {}
    with gzip.open(DELTA, "rt") as f:
        for s in f:
            key, i, *diff = s.split(",")
            patch.setdefault(key, {})[int(i)] = tuple(map(int, diff))
    out = io.BytesIO()
    with gzip.open(HERE / "seconds.csv.gz", "rt") as f:
        out.write(next(f).encode())
        for key, old in records(f):
            for i, d in patch.pop(key, {}).items():
                old[i] = tuple(
                    a + b for a, b in zip(old.get(i, (0,) * 4), d, strict=True)
                )
            for sec, (b, v, a, w) in sorted(old.items()):
                if b or a:
                    out.write(f"{key},{sec},{b},{text(v)},{a},{text(w)}\n".encode())
    assert (
        not patch
        and hashlib.sha256(out.getbuffer()).hexdigest()
        == (HERE / "panel.sha256").read_text().strip()
    )
    out.seek(0)
    return out


if __name__ == "__main__":
    if len(sys.argv) > 1:
        build(Path(sys.argv[1]))
    replay(rebuild(), "raw-")
