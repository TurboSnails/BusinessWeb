"""After seeing the sample, check long-holiday confounding and the holiday gap. No tuning."""
import gzip
import json
from math import comb
import numpy as np
from replay import CODES, DATES, HERE, INPUT, prices, windows


def diagnose(raw, dates):
    frames = {c:prices(raw,c) for c in CODES}
    base = frames["510300"]
    days = base.index
    out = {}
    for code in CODES[1:]:
        f = frames[code].reindex(days)
        result = {}
        for holiday, cal in [("cny", dates),
                             ("oct", [f"{y}-10-01" for y in range(2017,2027)]),
                             ("may", [f"{y}-05-01" for y in range(2017,2027)])]:
            i = windows(days, cal)
            def segments(frame):
                c = frame.close.to_numpy()
                o = frame.open.to_numpy()
                return np.stack([c[i+3]/c[i], o[i+4]/c[i+3], c[i+6]/o[i+4], c[i+6]/c[i]], axis=1)
            target, benchmark = segments(f), segments(base)
            diff = target - benchmark
            np.testing.assert_allclose(target[:,:3].prod(axis=1), target[:,3])
            net = target[:,3]*(.999/1.001)**2-benchmark[:,3]
            wins = int((net>0).sum())
            result[holiday] = dict(pre=diff[:,0].mean(), gap=diff[:,1].mean(), post=diff[:,2].mean(),
                                   net=net.mean(), wins=wins, years=net.tolist(),
                                   sign_tail=sum(comb(len(i),k) for k in range(wins,len(i)+1))/2**len(i))
        out[code] = result
    return out


if __name__ == "__main__":
    out = diagnose(json.loads(gzip.decompress(INPUT.read_bytes())), json.loads(DATES.read_text())["cny"]["dates"])
    (HERE/"diagnose.json").write_text(json.dumps(out, indent=2, allow_nan=False)+"\n")
