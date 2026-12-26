"""Audit contractual ex dates, rate and bond identification against issuer PDFs."""

import re
import time
import unicodedata
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256

from fetch254 import CACHE, HERE, f
from select254 import DS, IX, load, save


def dates(t):
    return {
        f"{int(y)}-{int(m):02d}-{int(d):02d}"
        for y, m, d in re.findall(r"(20\d\d)[年./-](\d{1,2})[月./-](\d{1,2})", t)
    }


def download(r):
    dest = CACHE / (r["id"] + ".txt")
    if not dest.exists():
        time.sleep(0.45)
    return f.load(f.PDF + r["path"])


def main():
    import pymupdf

    data = load("sample.csv")
    if (HERE / "ambiguous.csv").exists():
        data += load("ambiguous.csv")
    rows = []
    with ThreadPoolExecutor(4) as pool:
        for r, p in zip(data, pool.map(download, data), strict=True):
            dest = CACHE / (r["id"] + ".txt")
            if not dest.exists():
                with pymupdf.open(p) as doc:
                    txt = "".join(pg.get_text() for pg in doc)
                    dest.write_text(
                        re.sub(r"\s+", "", unicodedata.normalize("NFKC", txt))
                    )
            t = dest.read_text()
            reg = DS[IX[r["ex"]] - 1]
            cash = re.findall(
                r"(?:票面利率|本期利率|年利率|付息利率|计息利率|债券利率)[^%。，;]{0,22}?(\d+(?:\.\d+)?)%",
                t,
            )
            record = dates(
                " ".join(re.findall(r"(?:登记日|登记时间|登记日期).{0,26}", t))
            )
            day = dates(
                " ".join(
                    re.findall(
                        r"(?:付息日|除息日|兑息日|派息日|付息时间|付息日期).{0,28}", t
                    )
                )
            )
            checks = [
                r["code"] in t or r["name"] in t,
                reg in record,
                r["ex"] in day,
                float(r["coupon"]) in map(float, cash),
            ]
            rows.append(
                {
                    "id": r["id"],
                    "code": r["code"],
                    "reg": reg,
                    "ex": r["ex"],
                    "coupon": r["coupon"],
                    "flags": "".join("1" if x else "0" for x in checks),
                    "sha256": sha256(p.read_bytes()).hexdigest(),
                    "path": r["path"],
                }
            )
    save("audit.csv", rows)
    print(Counter(x["flags"] for x in rows))


if __name__ == "__main__":
    main()
