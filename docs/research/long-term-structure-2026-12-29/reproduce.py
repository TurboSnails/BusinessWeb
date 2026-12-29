"""无需研究内核，从锁定的输入独立核验两份净值与公开的各项指标。"""
import csv
import json
from math import isclose
from pathlib import Path
from tempfile import TemporaryDirectory

import replicate
import restore
import run


def check():
    here = Path(__file__).resolve().parent
    restore.restore()
    with TemporaryDirectory() as work:
        folder = Path(work)
        for name, spec in json.loads((here / 'inputs.lock.json').read_text())['inputs'].items():
            digest = spec['sha256']
            (folder / name).symlink_to(restore.CACHE / digest[:2] / digest)
        run.main(folder, folder / 'main')
        replica = folder / 'replica.json'
        replicate.main(folder, replica)
        expected = json.loads((here / 'runs/1/results.json').read_text())['metrics']
        observed = json.loads(replica.read_text())
        # 去最佳年的四项不在公开归档中，只有本机完整版能核对。
        public = {k: v for k, v in observed.items() if not k.endswith('@drop_best_year')}
        for key, value in public.items():
            if not isclose(value, expected[key], abs_tol=1e-9, rel_tol=0):
                raise ValueError(key)
        with (folder / 'main/nav.csv').open() as f, (folder / 'nav.csv').open() as g:
            n = 0
            for a, b in zip(csv.DictReader(f), csv.DictReader(g), strict=True):
                if a['date'] != b['date'] or not isclose(float(a['nav']), float(b['nav']), abs_tol=1e-9, rel_tol=0):
                    raise ValueError(a['date'])
                n += 1
        if n != 901 or len(public) != 24:
            raise ValueError((n, len(observed)))
        print(n, '个月末净值点和', len(public), '项公开指标一致')


if __name__ == "__main__":
    check()
