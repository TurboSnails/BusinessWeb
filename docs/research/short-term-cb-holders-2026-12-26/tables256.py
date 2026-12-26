"""Locate convertible bond holder tables, caching extracts outside the repository."""

import hashlib
import json
import re
import subprocess
import time
import unicodedata
from concurrent.futures import ProcessPoolExecutor

from fetch256 import CACHE, HERE, f, read


def candidate(t, issue):
    if issue:
        return bool(
            re.search(
                r"前(?:10|十)(?:名|大|位).{0,26}(?:券|债|配售|持有)|(?:持有|配售).{0,20}前(?:10|十)(?:大|名|位)",
                t,
            )
        )
    return bool(
        re.search(
            r"(?:债券|转债|债权|可转).{0,8}持有人(?:名称|情况|数量|总数|名册)|前(?:十|10)(?:名|大|位).{0,18}(?:转债|债券|债权)|(?:转债|债券).{0,15}前(?:10|十)(?:大|名|位)|持有(?:可转债|债券|可转换债券)(?:数量|金额|面额)|可转换公司债券持有人",
            t,
        )
    )


def extract(job):
    import pymupdf

    id, path, issue = job
    dest = CACHE / (id + ".pages")
    if dest.exists():
        return
    time.sleep(0.6)
    try:
        raw = subprocess.check_output(
            [
                "curl",
                "-fsSL",
                "--max-time",
                "80",
                "--retry",
                "2",
                "--compressed",
                f.PDF + path,
            ]
        )
        with pymupdf.open(stream=raw, filetype="pdf") as doc:
            pages = {}
            for i, page in enumerate(doc):
                text = page.get_text()
                t = re.sub(r"\s+", "", unicodedata.normalize("NFKC", text))
                if candidate(t, issue):
                    pages[i + 1] = text
                    if i + 1 < len(doc):
                        pages[i + 2] = doc[i + 1].get_text()
            obj = {
                "pages": pages,
                "n": len(doc),
                "sha256": hashlib.sha256(raw).hexdigest(),
            }
            dest.write_text(json.dumps(obj, ensure_ascii=False))
        print(id, len(pages), len(raw), flush=True)
    except (subprocess.CalledProcessError, OSError, ValueError, RuntimeError) as ex:
        print("ERR", id, ex, flush=True)


# Issuer category lookups for empty title hits or withdrawn originals.
ADDITIONS = {
    "127021": ("2021-06-19", "1210293319", "2020年年度报告（更新后）"),
    "127035": ("2021-08-20", "1210792128", "2021年半年度报告"),
    "113624": ("2021-08-24", "1210829316", "2021年半年度报告"),
    "123130": ("2022-04-01", "1212810220", "2021年年度报告（更正后）"),
}


def sources():
    for r in read(HERE / "reports.json.gz"):
        opts = [
            x
            for x in r["options"]
            if "督导" not in x[2] and x[0] not in ["1209757028", "1223022172"]
        ]
        if not opts:
            d, k, title = ADDITIONS[r["code"]]
            opts = [[k, f"finalpage/{d}/{k}.PDF", title]]
        assert len(opts) == 1, r
        k, path, title = opts[0]
        yield {
            "kind": r["kind"],
            "code": r["code"],
            "name": r["name"],
            "when": r["when"],
            "listed": r["listed"],
            "id": k,
            "path": path,
            "title": title,
        }


if __name__ == "__main__":
    import sys

    extra = {
        r["code"] for r in read(HERE / "reports.json.gz") if len(r["options"]) != 1
    }
    work = {
        (r["id"], r["path"], r["kind"] == "issue")
        for r in sources()
        if "--extra" not in sys.argv or (r["code"] in extra and r["kind"] != "issue")
    }
    with ProcessPoolExecutor(3) as pool:
        list(pool.map(extract, sorted(work)))
