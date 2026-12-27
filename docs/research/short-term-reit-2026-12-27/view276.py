from source276 import ROOT, json, read


def main():
    ref, alt = [read(ROOT / name) for name in ("books.json.gz", "volume.json.gz")]
    dates = [d[0] for d in ref["DH"]["path"]]
    out = {}
    for k, b in ref.items():
        nav = []
        for z in (b["path"], alt[k]["nav"]):
            assert dates == [r[0] for r in z]
            nav.append([round(r[4] / 1e6 - 1e6, 2) for r in z])
        out[k] = nav
    a = json.loads((ROOT / "audit.json").read_text())
    r = json.loads((ROOT / "results.json").read_text())["rules"]
    table = {
        k: [
            v["opportunities"],
            a[k]["gross"],
            v["tests"]["avg"][0],
            a[k]["volume"]["smaller"],
            a[k]["volume"]["deferred"],
        ]
        for k, v in r.items()
    }
    payload = json.dumps([dates, out, table], separators=(",", ":"))
    (ROOT / "viewer.html").write_text(
        (ROOT / "viewer.tpl").read_text().replace("__DATA__", payload)
    )


if __name__ == "__main__":
    main()
