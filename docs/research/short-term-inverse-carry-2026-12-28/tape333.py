"""Keep the underlying same-direction five-minute volume fields for actual order days."""

import csv
import gzip
import hashlib
import io
import json
import zipfile
from collections import defaultdict
from datetime import UTC, datetime
from decimal import Decimal as D

from fetch333 import CACHE, FACE, HERE, package


def slice_tape():
    need = defaultdict(set)
    with gzip.open(HERE / "orders.csv.gz", "rt") as fp:
        for r in csv.DictReader(fp):
            if r["mode"] == "normal":
                need[r["coin"]].update((r["day"], r["exit"]))
    files = json.loads((HERE / "sources.json").read_text())["files"]
    tape = []
    for item in files:
        c, m, k = item["coin"], item["month"], item["kind"]
        if k == "mark" or not any(day.startswith(m) for day in need[c]):
            continue
        rec, p = package((c, m, k))
        assert rec["sha"] == item["sha"]
        read(p, c, k, need[c], tape)
    for q in json.loads((HERE / "repairs.json").read_text()):
        if q["kind"] == "mark" or q["day"] not in need[q["coin"]]:
            continue
        p = CACHE / q["url"].split("/")[-1]
        assert hashlib.sha256(p.read_bytes()).hexdigest() == q["sha"]
        read(p, q["coin"], q["kind"], {q["day"]}, tape)
    assert len(tape) == sum(map(len, need.values())) * 2 * 37, (
        len(tape),
        sum(map(len, need.values())),
    )
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(
        ["coin", "kind", "day", "minute", "volume", "amount", "buyVolume", "buyAmount"]
    )
    w.writerows(sorted(tape))
    (HERE / "tape.csv.gz").write_bytes(gzip.compress(buf.getvalue().encode(), mtime=0))
    print(len(tape))


def read(p, c, k, days, out):
    with zipfile.ZipFile(p) as z:
        rows = csv.reader(
            io.TextIOWrapper(z.open(z.namelist()[0]), encoding="utf-8-sig")
        )
        for r in rows:
            if not r or not r[0].isdigit():
                continue
            ms = int(r[0])
            if ms >= 10**14:
                ms //= 1000
            minute = (ms // 60000) % 1440
            if not 1015 <= minute < 1200:
                continue
            day = datetime.fromtimestamp(ms / 1000, tz=UTC).date().isoformat()
            if day not in days:
                continue
            v, a, b, d = map(D, (r[5], r[7], r[9], r[10]))
            assert 0 <= b <= v and 0 <= d <= a
            if v > 0:
                price = a / v if k == "spot" else FACE[c] * v / a
                assert D(r[3]) * D("0.9999") <= price <= D(r[2]) * D("1.0001"), (
                    c,
                    k,
                    day,
                    price,
                    r,
                )
            out.append([c, k, day, minute, v, a, b, d])


if __name__ == "__main__":
    slice_tape()
