"""Additional document evidence for the 71 volume-screened disclosures."""

from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from docs228 import check, get
from source228 import HERE, source, write

if __name__ == "__main__":
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"id": str})
    selected = set(e.loc[e.V, "id"])
    docs = sorted(
        [r for r in source()[0] if r["id"] in selected], key=lambda r: r["id"]
    )
    assert len(docs) == len(selected)
    with ThreadPoolExecutor(3) as pool:
        list(pool.map(get, docs))
    write(HERE / "extra.json.gz", [check(r) for r in docs])
