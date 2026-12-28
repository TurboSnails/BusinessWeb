"""Extract searchable text to a temporary cache only. Tested with pymupdf 1.28.7."""

import hashlib
import re
import unicodedata

from fetch376 import CACHE, notices


def normalize(s):
    joined = re.sub(r"[\s\u200b\ufeff]", "", unicodedata.normalize("NFKC", s))
    return re.sub(
        r"(?<=\d),(?=\d{3}(?!\d))",
        "",
        joined,
    )


def read(uid):
    p = CACHE / (uid + ".pdf")
    if not p.is_file():
        return "", ""
    sha = hashlib.sha256(p.read_bytes()).hexdigest()
    q = CACHE.parent / "text-v2" / (sha + ".txt")
    if not q.exists():
        import pymupdf

        q.parent.mkdir(exist_ok=True, parents=True)
        with pymupdf.open(p) as doc:
            q.write_text(
                normalize(
                    "\n".join(
                        re.sub(
                            r"(?m)^\s*[-—]?\s*" + str(i) + r"\s*[-—]?\s*\Z",
                            "",
                            page.get_text(),
                        )
                        for i, page in enumerate(doc, 1)
                    )
                )
            )
    return sha, q.read_text()


if __name__ == "__main__":
    print(sum(bool(read(r["ann_id"])[1]) for r in notices()))
