"""Offline settlement, differential and account tests. Does not poll current markets."""
import unittest
from datetime import date
import json
from repo186 import HERE,load,settle,cents,selected,holm
from overlay186 import principal
from audit186 import read,pay,D

def artifact(name):
    return json.loads((HERE/(name+'.json')).read_text())

class RepoTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.days,cls.quotes,cls.checks=load()
        cls.results=artifact('results')
        cls.windows=read('windows')

    def test_sources_and_calendar(self):
        self.assertEqual(len(self.days),2332)
        self.assertEqual(self.results['checks'],self.checks)
        self.assertEqual(self.checks['510300'][1],'2026-11-27')
        self.assertNotIn(date(2020,1,31),self.days)
        self.assertTrue(all(x.weekday()<5 for x in self.days))

    def test_official_example(self):
        i=self.days.index(date(2017,5,25))
        j,n=settle(self.days,i,1)
        self.assertEqual((self.days[j],self.days[j+1],n),(date(2017,5,26),date(2017,5,31),5))
        self.assertEqual(cents(3000,n,1),4010)
        j,n=settle(self.days,i+1,4)
        self.assertEqual((self.days[j],self.days[j+1],n),(date(2017,5,31),date(2017,6,1),1))

    def test_calendar_shift(self):
        for i in range(len(self.days)-15):
            j,n=settle(self.days,i,7)
            self.assertGreaterEqual((self.days[j]-self.days[i]).days,7)
            self.assertLess((self.days[j-1]-self.days[i]).days,7)
            self.assertEqual(sum(settle(self.days,k,1)[1] for k in range(i,j)),n)

    def test_decimal(self):
        for rate in [0,1,365,720,1015,3500,5005,11000]:
            for span in [1,3,7,11]:
                for term in (1,7):
                    for units in [0,1,13]:
                        self.assertEqual(cents(rate,span,term,units),100*pay(units*100000,D(rate)/1000,span,term))
        self.assertEqual(cents(365,1,1),0)
        self.assertLess(cents(100,1,1),0)

    def test_signals(self):
        self.assertFalse(selected(date(2022,12,24),2,2)['P'])
        self.assertTrue(selected(date(2022,12,25),2,3)['M'])
        self.assertFalse(selected(date(2023,1,2),1,2)['M'])
        for r in self.windows:
            d=date.fromisoformat(r['day'])
            t=self.days.index(d)
            a,b=[self.quotes['em_'+r['market']+n][self.days[t-1]][1] for n in '17']
            self.assertEqual(r['P']=='True',b>a)
            self.assertEqual(int(r['prev1']),a)
            self.assertEqual(int(r['prev7']),b)

    def test_no_overlap(self):
        for s in 'HS':
            w=[r for r in self.windows if r['market']==s and r['chain']=='True']
            self.assertEqual(len(w),482)
            self.assertEqual([r['usable'] for r in w[:-1]],[r['day'] for r in w[1:]])
            for k in 'FPM':
                r=self.results['tests'][s+k]
                net=sum(int(z['open_seven'] if z[k]=='True' else z['open_one']) for z in w)/100
                self.assertAlmostEqual(net,r['account']['open']['net'])
                self.assertFalse(r['watch'])
            self.assertAlmostEqual(sum(int(z['open_one']) for z in w)/100,self.results['base'][s+'O']['account']['open']['net'])

    def test_family(self):
        rows={k:dict(p_boot=p,screen=True) for k,p in zip('ABC',[.05,.01,.02])}
        holm(rows)
        self.assertEqual([r['holm'] for r in rows.values()],[.05,.03,.04])
        self.assertAlmostEqual(self.results['tests']['SP']['holm'],.0366)
        self.assertLess(self.results['tests']['SP']['post'],0)

    def test_sizing(self):
        self.assertEqual(principal(100100,0),1)
        self.assertEqual(principal(100100,1),0)
        self.assertEqual(principal(1e6,0),9)
        self.assertEqual(principal(1e6,999999),0)

    def test_cash(self):
        data=read('balances')
        for case,r in artifact('overlay').items():
            q=[x for x in data if x['case']==case]
            self.assertEqual(q[-1]['withdraw'],'2023-09-28')
            self.assertAlmostEqual(r['stock_nav']+sum(int(x['close']) for x in q)/100,r['total'])
            for i,x in enumerate(q):
                left=float(x['free'])-float(x['buy'])
                self.assertGreaterEqual(left,100000*int(x['units'])+100)
                if i+1<len(q):
                    self.assertAlmostEqual(left+float(x['sale']),float(q[i+1]['free']))
                    self.assertEqual(x['usable'],q[i+1]['day'])
            self.assertAlmostEqual(r['extra'],artifact('audit')['overlay'][case]['fixed']['net'])

    def test_equity_path(self):
        from path186 import paths
        analysis=paths()
        self.assertEqual(analysis,artifact('path'))
        for key,row in analysis.items():
            self.assertAlmostEqual(row['fixed']['gap'],artifact('overlay')[key]['diff_vs_passive'],places=2)
            for case in row.values():
                self.assertAlmostEqual(sum(case['by_year'].values()),case['gap'],delta=.03)
                self.assertLess(case['drawdown'],case['passive_drawdown'])

    def test_alt_signal_sources(self):
        for s,table in artifact('audit')['native'].items():
            self.assertEqual(table['em']['n'],self.results['tests'][s+'P']['n_days'])
            self.assertTrue(all(z['recent']<0 for z in table.values()))
if __name__=='__main__':unittest.main()
