"""Warm the temporary PDF cache via persistent connections; pdf306 verifies and retries."""

import threading
from concurrent.futures import ThreadPoolExecutor

import requests

from pdf306 import CACHE, f, roster

local = threading.local()


def warm(r):
    path = CACHE / (r["id"] + ".pdf")
    if path.exists():
        return True
    if not hasattr(local, "session"):
        local.session = requests.Session()
        local.session.headers.update({"User-Agent": "Mozilla/5.0"})
    try:
        res = local.session.get(f.PDF + r["path"], timeout=12)
        res.raise_for_status()
        if res.content.startswith(b"%PDF"):
            tmp = path.with_suffix(".part")
            tmp.write_bytes(res.content)
            tmp.replace(path)
            return True
    except requests.RequestException as ex:
        print(type(ex).__name__)
    return False


if __name__ == "__main__":
    with ThreadPoolExecutor(8) as pool:
        for i, ok in enumerate(pool.map(warm, roster()[::-1])):
            if i % 100 == 0:
                print(i, ok)
