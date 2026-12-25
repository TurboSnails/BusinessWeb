"""Checks on the stored audit trails plus constructed, as-of-date half-year examples."""
import unittest
from panel184 import (pd,np,HERE,release,shape,surprise,json,select,RULES,EXCLUDE)
from run184 import nearest,holm
from price184 import winners

class Check(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.v=pd.read_csv(HERE/'events.csv',dtype={'code':str,'news':str})
        cls.p=pd.read_csv(HERE/'pairs.csv.gz',dtype={'code':str})
        cls.r=json.loads((HERE/'results.json').read_text())

    def test_release_clock(self):
        cal=pd.to_datetime(['2022-07-08','2022-07-11'])
        for d,value in [('08 08:59',(0,False)),('08 09:00',(1,True)),('08 15:59',(1,True)),
                        ('08 16:00',(1,False)),('09 10:15',(1,False))]:
            self.assertEqual(release(cal,pd.Timestamp('2022-07-'+d)),value)
        self.assertTrue(EXCLUDE.search('DELAY IN PUBLICATION OF RESULTS'))
        self.assertTrue(EXCLUDE.search('Profit warning'))
        self.assertFalse(EXCLUDE.search('Interim results'))

    def test_history(self):
        rows=[]
        halves=np.array([1.,5.,7.,2.,10.,15.,1.,20.,4.,7.])
        for i,h in enumerate(halves):
            year=2010+i//2
            d=pd.Timestamp(year,6,30) if i%2==0 else pd.Timestamp(year,12,31)
            rows.append(dict(code='00001',announce_date=d+np.timedelta64(45,'D'),avail_date=d+np.timedelta64(46,'D'),
                         announce_rule='declared',period_start=pd.Timestamp(year,1,1),report_period=d,code_reused=False,
                         report_type='annual' if i%2 else 'interim',currency='HKD',doc_type='periodic',
                         value=h+(halves[i-1] if i%2 else 0),period_months=12 if i%2 else 6))
        df=pd.DataFrame(rows)
        z=surprise(df)
        np.testing.assert_array_equal(z.half,halves)
        delta=halves[2:]-halves[:-2]
        self.assertAlmostEqual(z.score.iloc[-1],delta[-1]/np.std(delta,ddof=1))
        self.assertTrue(z.score.iloc[:7].isna().all())
        df.loc[8,'avail_date']=pd.Timestamp('2020-01-01')
        self.assertTrue(np.isnan(surprise(df).set_index('report_period').loc[pd.Timestamp('2014-12-31'),'score']))
        df=pd.DataFrame(rows)
        df.loc[8,'currency']='USD'
        self.assertTrue(np.isnan(surprise(df).set_index('report_period').loc[pd.Timestamp('2014-12-31'),'score']))

    def test_nearest(self):
        y=np.zeros((6,4))
        y[0,2]=.10
        idx=nearest(np.zeros(4),y,np.array([0,6,3,4,5,1]))
        self.assertEqual(idx.tolist(),[5,2,3,4,1])
        t=np.array([[.02,0],[-.02,.021],[-.02,.020]])
        self.assertEqual(shape(t).tolist(),[True,False,False])
        self.assertEqual(shape(t,True).tolist(),[False,True,False])

    def test_universe(self):
        v=self.v
        self.assertTrue((pd.to_datetime(v.time)<pd.to_datetime(v.day)+np.timedelta64(9,'h')).all())
        self.assertTrue((v.buy>v.day).all() and (v.exit<'2023-10-01').all())
        self.assertTrue((v.G^v.R).all() and (v.S<=v.G).all() and (v.W<=v.G).all())
        self.assertFalse((v.S&v.W).any() or v.duplicated(['day','code']).any())
        scored=v[v.S|v.W]
        self.assertTrue((scored.avail_date<=scored.buy).all())
        self.assertTrue((v[v.S].score>1).all() and (v[v.W].score<=0).all())
        self.assertEqual(list(v[list(RULES)].sum()),[572,178,76,109])

    def test_match(self):
        p=self.p
        b=p[~p.signal]
        self.assertEqual(len(p[p.signal]),len(self.v))
        self.assertTrue(set(zip(b.t,b.code)).isdisjoint(zip(self.v.t,self.v.code)))
        self.assertFalse(p.duplicated(['key','code']).any())
        self.assertTrue((self.v.t.to_numpy()[b.key]==b.t).all())
        self.assertTrue((self.v.n<=5).all())
        for key,z in b.groupby('key'):
            r=self.v.iloc[key]
            self.assertTrue(shape(z[['gap','intra']].to_numpy(),r.R).all())
            self.assertEqual(r.n,len(z))
            self.assertAlmostEqual(r.main,r.net0-z.gross0.mean())

    def test_stats(self):
        for k in RULES:
            r=self.r['results'][k]
            q=self.v[self.v[k]&self.v.n.gt(0)].groupby('day').main.mean()
            self.assertEqual(len(q),r['matched_days'])
            self.assertAlmostEqual(q.mean(),r['avg']['main'])
            self.assertAlmostEqual(q.sort_values().iloc[:-10].mean(),r['no_top10'])
        z={k:dict(p=p,basic=True) for k,p in zip('ABCD',[.05,.01,.02,.9])}
        holm(z)
        np.testing.assert_allclose([r['holm'] for r in z.values()],[.1,.04,.06,.9])

    def test_account(self):
        o=pd.read_csv(HERE/'orders.csv.gz',dtype={'code':str})
        curves=pd.read_csv(HERE/'curves.csv.gz')
        for run,g in o.groupby('run'):
            r=self.r['accounts'][run]
            c=curves[curves.run==run]
            self.assertTrue(g.closed.all() and c.cash.min()>=0)
            np.testing.assert_allclose(c.nav,c.cash+c.exposure)
            self.assertAlmostEqual(g.pnl.sum()+1e6,r['nav'])
            self.assertAlmostEqual(c.nav.iloc[-1],r['nav'])
            self.assertAlmostEqual(r['dd'],min(c.nav/c.nav.cummax()-1))
            if run.endswith('1'):
                b=g.merge(self.v,on=['day','code'])
                self.assertEqual(len(b),len(g))
                np.testing.assert_allclose(b.pnl/b.cost,b.net0,atol=1e-10)
        self.assertEqual(set(o.loc[(o.code=='00670')&(o.day=='2015-03-30'),'sell']),{'2015-04-24'})

    def test_pdf(self):
        docs=json.loads((HERE/'checks.json').read_text())
        self.assertEqual([x['news'] for x in docs],select(self.v).news.tolist())
        self.assertEqual(len(docs),10)
        self.assertEqual(sum(abs(r['diff'])>500 for r in docs),1)
        for x in docs:
            if x['diff']:
                self.assertAlmostEqual(self.v.loc[self.v.news==x['news'],'score'].item(),x['old'])
                self.assertEqual(x['old']>1,x['replaced']>1)
                self.assertEqual(x['old']<=0,x['replaced']<=0)

    def test_second_feed(self):
        q=pd.DataFrame(json.loads((HERE/'quotes.json').read_text()))
        w=winners(self.v)
        self.assertEqual(len(q),len(w))
        m=w.merge(q,on=['code','day','rule'],validate='1:1')
        self.assertEqual(len(m),len(w))
        self.assertTrue((m.exit_y<'2023-10-01').all())
        np.testing.assert_allclose(m.gross,m.gross0,atol=1e-5)
if __name__=='__main__':unittest.main()
