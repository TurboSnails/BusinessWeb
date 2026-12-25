"""Matched P2 or drawdown peers and concentration of existing signals."""

from stake215 import HERE, H, Market, base, load, np, pd, write


def exposure(m, z, e):
    vol, sign = base.raw_tape(m)
    rows = []
    for t, s in e[e.V | e.D].groupby("t"):
        ids = np.flatnonzero(
            m.pool[t] & np.isfinite(vol[t]) & np.isfinite(vol[t - 1]) & (m.c[t - 1] > 0)
        )
        other = ~np.isin(ids, z.loc[z.t == t, "j"])
        v = base.patterns(
            vol[t - 10 : t + 1, ids],
            sign[t - 10 : t + 1, ids],
            m.c[t - 59 : t + 1, ids],
        )[0][2]
        down = m.c[t, ids] / m.c[t - 20, ids] - 1 <= -0.10
        labels = m.group[t, ids]
        gross, net, _, _status = m.legs(t, ids, t + 1 + H)
        for k, mask in [("D", down), ("V", v)]:
            for r in s[s[k]].itertuples():
                i = np.searchsorted(ids, r.j)
                assert ids[i] == r.j and mask[i] and np.isclose(net[i], r.net)
                ctl = np.flatnonzero(other & mask & (labels == labels[i]))
                item = {
                    "rule": k,
                    "code": r.code,
                    "date": r.day,
                    "net": net[i],
                    "n": len(ctl),
                }
                if len(ctl) >= 5:
                    item.update(
                        gross_other=gross[ctl].mean(),
                        net_other=net[ctl].mean(),
                        net_gross=net[i] - gross[ctl].mean(),
                        net_net=net[i] - net[ctl].mean(),
                    )
                rows.append(item)
    return pd.DataFrame(rows)


def summarize(m, e, p, k):
    x = p[p.rule == k].dropna()
    d = x.groupby("date").mean(numeric_only=True)
    full = e[e[k]].groupby("day").mean(numeric_only=True)
    asc = full.sort_values("net", kind="stable")
    trim = {
        str(n): asc.iloc[:-n][["net", "style", "industry", "tape"]].mean().to_dict()
        for n in [1, 3, 5]
    }
    return {
        "n": len(x),
        "days": len(d),
        "avg": d.mean().to_dict(),
        "median_daily": full.net.median(),
        "trim": trim,
        "best": asc.iloc[-3:].net.sum() / full.net.sum(),
        "tests": {
            r: base.boot(d[r], pd.Series(1.0, index=d.index), m.days, H)
            for r in ["net_gross", "net_net"]
        },
    }


def main():
    m = Market()
    z, _ = load(m)
    e = pd.read_csv(HERE / "events.csv.gz", dtype={"code": str}, parse_dates=["day"])
    p = exposure(m, z, e)
    p.to_csv(HERE / "peers.csv", index=False)
    report = {k: summarize(m, e, p, k) for k in "DV"}
    for k, r in report.items():
        held = {}
        overlap = 0
        for row in e[e[k]].sort_values("t").itertuples():
            i = row.t + 1
            j = row.j
            if held.get(j, -1) >= i:
                overlap += 1
            elif not m.buy[i, j]:
                continue
            else:
                held[j] = int(m.next_sell[i + H, j])

        r["overlap_if_no_cap"] = overlap
    delayed = []
    for row in e[e.status == 2].itertuples():
        j = m.next_sell[row.t + 1 + H, row.j]
        delayed.append(
            {
                "code": row.code,
                "buy": row.buy,
                "due": str(m.days[row.t + 1 + H].date()),
                "marked": str(m.days[row.t + 1 + H + 20].date()),
                "sell": str(m.days[j].date()) if j <= m.last else None,
            }
        )
    write("attribution.json", {"groups": report, "stuck": delayed})


if __name__ == "__main__":
    main()
