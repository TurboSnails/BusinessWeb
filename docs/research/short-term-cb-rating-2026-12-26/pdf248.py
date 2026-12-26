"""Only ordinary issuer result notices. Store hashes and compact labels, not reports."""

import re
import subprocess
import time
from concurrent.futures import ThreadPoolExecutor

from fetch248 import CACHE, HERE, f


def candidates():
    companies = {
        r["CONVERT_STOCK_CODE"]
        for r in f.read(f.SNAP)["cb_list"]
        if r["LISTING_DATE"] and not r["SECURITY_CODE"].startswith("404")
    }
    meta = HERE / "search4.json.gz"
    rows = [v for part in f.read(meta) for v in part["rows"]]
    selected = {}
    for v in rows:
        t = v["title"]
        if (
            v["stock"] in companies
            and all(w in t for w in ["跟踪", "评级", "结果"])
            and re.search("转债|可转|转换公司", t)
            and not re.search("意见|更正|补充|修订|核查|受托管理|可交换", t)
            and re.fullmatch(r"finalpage/[0-9-]+/\d+\.pdf", v["path"], re.IGNORECASE)
        ):
            selected[v["id"]] = v
    return sorted(selected.values(), key=lambda r: r["id"])


def get(v):
    dest = CACHE / (v["id"] + ".txt")
    if dest.exists():
        return
    try:
        time.sleep(0.42)
        p = f.load(f.PDF + v["path"])
        return p
    except ValueError:
        # Some files are the entire report, not the usual two-page notice.
        raw = subprocess.check_output(
            [
                "curl",
                "-fsSL",
                "--compressed",
                "--max-time",
                "150",
                "--retry",
                "2",
                f.PDF + v["path"],
            ]
        )
        assert raw.startswith(b"%PDF")
        path = CACHE / v["path"].split("/")[-1].lower()
        path.write_bytes(raw)
        return path


def main():
    import pymupdf

    data = candidates()
    with ThreadPoolExecutor(5) as pool:
        for v, p in zip(data, pool.map(get, data), strict=True):
            if p:
                with pymupdf.open(p) as doc:
                    text = "".join(doc[i].get_text() for i in range(min(len(doc), 5)))
                    (CACHE / (v["id"] + ".txt")).write_text(re.sub(r"\s+", "", text))


if __name__ == "__main__":
    main()
