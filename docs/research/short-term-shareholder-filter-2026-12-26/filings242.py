"""Only issuer reports dated before the entry. Cache extracts outside the repository."""

import csv
import hashlib
import re
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pymupdf
import requests

HERE = Path(__file__).resolve().parent
CACHE = Path("/tmp/L242/pdf")
URL = "https://pdf.dfcfw.com/pdf/H2_{}_1.pdf"


def selection():
    with (HERE / "slots.csv").open() as f:
        flags = {
            (r["code"], r["day"], r["period"]): int(float(r["n"]))
            for r in csv.DictReader(f)
            if r["skip"] == "True" and r["book"] in ("G", "E")
        }
    with (
        HERE.parent / "short-term-gap-calendar-2026-12-25" / "timing.csv"
    ).open() as f:
        ids = {}
        for r in csv.DictReader(f):
            key = (r["code"], r["day"], r["report_period"])
            if key in flags and r["eligible"] == "True":
                assert re.fullmatch("AN[0-9]+", r["article"])
                ids[r["article"]] = [*key, flags[key], r["time"]]
    print("available", len(ids))
    return [
        (k, ids[k])
        for k in sorted(ids, key=lambda x: hashlib.sha256(x.encode()).hexdigest())[:12]
    ]


def extract(row):
    name, values = row
    file = CACHE / (name + ".pdf")
    digest = None
    try:
        if not file.exists():
            a = requests.get(
                URL.format(name), headers={"User-Agent": "Mozilla/5.0"}, timeout=35
            )
            a.raise_for_status()
            assert a.content.startswith(b"%PDF")
            file.write_bytes(a.content)
        digest = hashlib.sha256(file.read_bytes()).hexdigest()
        with pymupdf.open(file) as d:
            pages = [re.sub(r"\s+", "", p.get_text()) for p in d]
        (CACHE / (name + ".txt")).write_text("\f".join(pages))
        for i, p in enumerate(pages, 1):
            x = re.search(
                "普通股股东总数|普通股股东人数|报告期末股东总数|期末股东总数|股东总数（户）",
                p,
            )
            if x:
                print(
                    name,
                    values[3],
                    i,
                    p[max(0, x.start() - 15) : x.end() + 68],
                    flush=True,
                )
    except (
        OSError,
        ValueError,
        AssertionError,
        RuntimeError,
        requests.RequestException,
    ) as exc:
        print(name, "unavailable", exc)
    return [name, *values, digest]


if __name__ == "__main__":
    CACHE.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=3) as pool:
        rows = list(pool.map(extract, selection()))
    with (HERE / "filings.csv").open("w") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["id", "code", "day", "period", "n", "time", "sha256"])
        w.writerows(rows)
    with (HERE / "pages.csv").open("w") as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["id", "code", "page", "holders", "url"])
        for name, code, day, period, n, stamp, digest in rows:
            if digest is None:
                w.writerow([name, code, None, None, URL.format(name)])
                continue
            text = (
                (CACHE / (name + ".txt")).read_text().replace(",", "").replace("，", "")
            )
            found = re.search(r"股东总数(?:（户）|\(户\))?(\d+)", text)
            page = text[: found.start()].count("\f") + 1 if found else None
            w.writerow(
                [
                    name,
                    code,
                    page,
                    found[1] if found else None,
                    URL.format(name) + ("#page=" + str(page) if page else ""),
                ]
            )
