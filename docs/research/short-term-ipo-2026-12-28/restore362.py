"""Re-extract numeric suffixes from the original allotment notices."""

import gzip
import hashlib
import json
import re
import sys
import unicodedata
from pathlib import Path

import pymupdf

HERE = Path(__file__).resolve().parent


def extract(text):
    s = unicodedata.normalize("NFKC", text).replace("●", "").replace("未“", "末“")
    s = re.sub(r"(?m)^\s*\d{1,2}\s*$", "页", s)
    norm = re.sub(r"\s+", "", s)
    parts = re.split(r'末[“"”―‖]?([三四五六七八九十3-9]|10)[“"”―‖]?位数?', norm)
    out = []
    for word, body in zip(parts[1::2], parts[2::2], strict=True):
        n = int(word) if word.isdigit() else "〇一二三四五六七八九十".index(word)
        body = re.split(r"[^\d,、:;。]", body)[0]
        for digits in re.findall(r"\d{3,}", body):
            if (
                n == 5
                and len(digits) == 6
                and digits in ("502734", "702734", "902734", "302734", "102734")
            ):
                # 688516 prints six digits in the row headed five. Preserve the actual digits.
                out.append(digits)
            elif len(digits) % n == 0:
                out.extend(digits[i : i + n] for i in range(0, len(digits), n))
    return list(dict.fromkeys(out))


def restore(cache):
    out = {}
    for file in sorted(cache.glob("*.gz")):
        v = json.loads(gzip.decompress(file.read_bytes()))
        path = cache / v["path"].split("/")[-1].lower()
        with pymupdf.open(path) as doc:
            text = "\n".join(doc[i].get_text() for i in range(min(14, len(doc))))
        terms = extract(text)
        out[v["stock"]] = {
            "path": v["path"],
            "sha256": hashlib.sha256(path.read_bytes()).hexdigest(),
            "terms": terms,
        }
    print(len(out))
    (HERE / "corrections.json.gz").write_bytes(
        gzip.compress(json.dumps(out, sort_keys=True).encode(), mtime=0)
    )


if __name__ == "__main__":
    restore(Path(sys.argv[1]))
