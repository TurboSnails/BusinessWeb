import unittest,math
from statistics import mean
from twins188 import HERE,json,load,Market,signal,laggard,growth,leg,panel,evaluate,sequence,holm,outcome,PAIRS
from corrected188 import dates
from diagnose188 import report

def read(k):
    return json.loads((HERE/(k+'.json')).read_text())

class TestTwins(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.raw=load('prices')
        cls.m=Market(cls.raw)
        cls.events=load('events')
        cls.primary=read('results')['tests']
        cls.checked=read('corrected')['verified']
        cls.halts=dates(load('evidence'),read('halts'))[0]

    def test_boundary(self):
        self.assertEqual(laggard(1000,1000,1005,1000)[0],1)
        self.assertEqual(laggard(1000,1000,1000,1005)[0],0)
        self.assertIsNone(laggard(1000,1000,1004,1000))
        self.assertIsNone(laggard(1000,3000,1100,3300))

    def test_action_exclusions(self):
        for y in self.events:
            for c in PAIRS[y['pair']]:
                self.assertFalse(any(y['t']-5<d<=y['t'] for d in self.m.action[c]))
            self.assertGreaterEqual(min(y['amount_a'],y['amount_b']),1e7)
            self.assertEqual(self.m.days[y['t']+1],y['buy'])

    def test_future_not_used(self):
        y=self.events[-1];pair=PAIRS[y['pair']];t=y['t']
        before=signal(self.m,pair,t)
        c=pair[0];old=self.m.p[c][t+1]
        try:
            self.m.p[c][t+1]=None
            self.assertEqual(signal(self.m,pair,t),before)
            self.assertEqual(outcome(self.m,t,before)['edge'],0)
        finally:self.m.p[c][t+1]=old

    def test_split(self):
        d=self.m.days.index('2022-07-05')
        self.assertEqual(leg(self.m,'159941',d-1,d,1),(2384,604,4.,0.))
        self.assertAlmostEqual(growth(leg(self.m,'159941',d-1,d,1)),604*4/2384)
        self.assertEqual(leg(self.m,'159941',d,d+5,1)[2],1.)
    def test_dividend(self):
        d=self.m.days.index('2024-01-18')
        self.assertAlmostEqual(leg(self.m,'510300',d-1,d,1)[3],69)
        self.assertEqual(leg(self.m,'510300',d,d+5,1)[3],0)
        self.assertAlmostEqual(growth((1000,950,1,50),1,.001),(949*.999+50)/(1001*1.001))

    def test_cost(self):
        for x in self.events:
            self.assertGreaterEqual(x['zero_tick'],x['edge'])
            self.assertGreaterEqual(x['edge'],x['two_ticks'])
            if not x['change'] or not x['fill']:self.assertEqual(x['edge'],0.)
            if x['swap_ready']:self.assertLess(x['swap'],x['gross'])

    def test_hold(self):
        for k in PAIRS:
            rows=[r for r in self.events if r['pair']==k]
            s=self.primary[k]
            self.assertEqual(len(rows),s['n'])
            self.assertAlmostEqual(mean(a['edge'] for a in rows),s['mean'])
            path=[r for r in rows if r['fill'] and r['taken']]
            self.assertTrue(all(a['end']<=b['t'] for a,b in zip(path,path[1:])))
            self.assertAlmostEqual(math.prod(1+x['pick_ret'] for x in path),s['account']['pick'])

    def test_holm(self):
        inp={k:dict(screen=True,p_boot=p) for k,p in enumerate([.011,.012,.2,None])}
        holm(inp)
        self.assertEqual([x['holm'] for x in inp.values()],[.044,.044,.4,1])
        self.assertFalse(any(x['watch'] for x in self.checked['tests'].values()))

    def test_verified_halts(self):
        self.assertIn(('159612','2025-03-14'),self.halts)
        self.assertIn(('513520','2026-10-08'),self.halts)
        self.assertNotIn(('513520','2024-02-29'),self.halts)
        m=Market(self.raw);m.closed=self.halts
        a={x['day']:x for x in panel(m,'sp')}
        self.assertEqual(a['2025-03-06']['sell'],'2025-03-17')
        self.assertFalse(a['2025-03-13']['fill'])
        self.assertFalse(a['2025-01-09']['fill'])
        self.assertAlmostEqual(a['2025-03-06']['edge'],.121006212)
        b={x['day']:x for x in panel(m,'nikkei')}
        self.assertFalse(b['2026-09-30']['fill'])
        self.assertIsNone(read('corrected')['stress']['tests']['sp']['account'])

    def test_cross(self):
        for k,z in read('audit')['results'].items():
            x=z['cross']
            self.assertEqual((x['same'],x['n']),(self.primary[k]['n'],)*2)
            self.assertLess(abs(x['other_all']-self.primary[k]['mean']),.00001)

    def test_nav_attribution(self):
        for k,z in self.checked['detail'].items():
            a=z['attribution']['decomposition']
            self.assertAlmostEqual(a['nav']+a['pricing']+a['friction'],a['net'])
            self.assertAlmostEqual(sum(r['net'] for r in a['rows']),self.checked['tests'][k]['mean']*self.primary[k]['n'])
            self.assertEqual(z['attribution']['entries'],a['n'])

    def test_coverage(self):
        self.assertEqual(len(self.events),1685)
        self.assertEqual(len(self.primary),8)
        self.assertTrue(all(v['stuck']==0 for v in self.checked['tests'].values()))

if __name__=='__main__':unittest.main()
