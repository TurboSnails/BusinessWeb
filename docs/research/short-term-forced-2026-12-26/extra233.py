"""Post hoc check of all P2 disclosures."""

from concurrent.futures import ThreadPoolExecutor

import pandas as pd

from docs233 import check, get
from source233 import HERE, source, write


def targets():
    records = {r["id"]: r for r in source()[0]}
    events = pd.read_csv(HERE / "events.csv.gz", dtype={"id": str})
    return [records[k] for k in events[events.V].id]


if __name__ == "__main__":
    items = targets()
    with ThreadPoolExecutor(4) as pool:
        list(pool.map(get, items))
    write(HERE / "extra.json.gz", [check(r) for r in items])
