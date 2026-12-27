"""Check dates in the original notices. Run with uvx --from pymupdf --with requests python pdf309.py."""

import hashlib
import json
import re
import unicodedata
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import pymupdf
import requests

from sources309 import HERE

CACHE = Path("/tmp/bw309/pdf")


def download(r):
    f = CACHE / r["id"]
    if f.exists():
        return f
    for _ in range(3):
        try:
            a = requests.get("https://static.cninfo.com.cn/" + r["path"], timeout=12)
            if a.content.startswith(b"%PDF"):
                f.write_bytes(a.content)
                return f
        except requests.RequestException:
            pass


def check(r, f):
    if not f:
        return {"error": "missing"}
    out = {"sha256": hashlib.sha256(f.read_bytes()).hexdigest()}
    try:
        with pymupdf.open(stream=f.read_bytes(), filetype="pdf") as doc:
            s = "".join(p.get_text() for p in doc)
    except (RuntimeError, ValueError, pymupdf.FileDataError):
        return dict(out, error="read")
    s = re.sub(r"\s", "", unicodedata.normalize("NFKC", s))
    d = date.fromisoformat(r["day"])
    match = list(re.finditer(rf"{d.year}年0?{d.month}月0?{d.day}日", s))
    out.update(
        code=r["code"] in s,
        dates=len(match),
        context=any(
            re.search(
                "复牌|恢复交易|起始日|撤销|恢复正常|开市起",
                s[max(0, m.start() - 35) : m.end() + 35],
            )
            for m in match
        ),
    )
    return out


if __name__ == "__main__":
    CACHE.mkdir(exist_ok=True, parents=True)
    rows = [
        r
        for r in json.loads((HERE / "roster.json").read_text())
        if "id" in r and "恢复上市" not in r["kind"]
    ]
    with ThreadPoolExecutor(6) as pool:
        result = {r["id"]: check(r, f) for r, f in zip(rows, pool.map(download, rows))}
    print(
        len(rows),
        sum(bool(v.get("code") and v.get("context")) for v in result.values()),
    )
    (HERE / "check.json").write_text(json.dumps(result, indent=1) + "\n")
