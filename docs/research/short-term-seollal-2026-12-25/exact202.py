"""Count all year-to-label assignments at 1e-13 return precision.

Condition on the subset assigned to the first rows. Sorting one half turns
each remaining row sum into two counts by binary search, including ties.
"""

from itertools import combinations, permutations
from math import factorial

import numpy as np

from data202 import HERE, read, write


def count(grid):
    a = np.rint(np.asarray(grid) * 1e13).astype(np.int64)
    n = len(a)
    assert a.shape == (n, n) and 2 <= n <= 13
    split = n // 2
    threshold = np.trace(a)

    def indexes(m):
        return np.asarray(list(permutations(range(m))))

    p, q = indexes(split), indexes(n - split)
    left_rows, right_rows = np.arange(split), np.arange(split, n)
    below = through = total = 0
    for group in combinations(range(n), split):
        left = np.array(group)
        right = np.setdiff1d(np.arange(n), left, assume_unique=True)
        x = a[left_rows, left[p]].sum(axis=1)
        y = np.sort(a[right_rows, right[q]].sum(axis=1))
        below += int(np.searchsorted(y, threshold - x, side="left").sum())
        through += int(np.searchsorted(y, threshold - x, side="right").sum())
        total += len(x) * len(y)
    assert total == factorial(n)
    return {
        "total": total,
        "higher": total - through,
        "tied": through - below,
        "at_least": total - below,
        "share": (total - below) / total,
    }


if __name__ == "__main__":
    result = count(read(HERE / "alignment.json")["paired"]["grid"])
    print(result)
    write(HERE / "exact.json", result)
