import React, { Suspense, lazy } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom'
import ErrorBoundary from './components/ErrorBoundary'
import Header from './components/Header'
import Footer from './components/Footer'
import InvestShell from './components/invest-menu/InvestShell'
import RouteSeo from './components/RouteSeo'
import ScrollToHash from './components/ScrollToHash'
import ScrollManager from './components/ScrollManager'
import BackToTop from './components/BackToTop'
import SongPlayerLauncher from './features/song-player/SongPlayerLauncher'
import { CommandPaletteProvider } from './components/CommandPalette'
import { useTrackRecent } from './features/recent-pages/useTrackRecent'
import NotFound from './pages/NotFound'
import StaticPageRedirect from './components/StaticPageRedirect'
import LegacyRedirect from './components/LegacyRedirect'
import { TRAIN_REVIEW_PATH } from './data/notesLinks'
import { preloadHomeArtwork } from './utils/homeArtwork'
import { loadDataJson } from './utils/dataJson'
import { resolveInvestTarget } from './data/siteMap'

const Home = lazy(() => {
  preloadHomeArtwork()
  return import('./pages/Home')
})

// 与路由 JS 同时开始，页面的正式校验、重试与共享缓存仍由原读取器负责。
function preloadDecisionRules() {
  for (const name of ['combined-strategy.json', 'macro-posture-daily.json', 'macro-posture.json']) {
    void loadDataJson(name, { priority: 'high', timeoutMs: name === 'macro-posture-daily.json' ? 20000 : 15000 }).catch(() => {})
  }
}

// 重页面按路由拆包：首屏只下载首页和几个小页面，其余进入时再加载
const InvestHub = lazy(() => {
  const query = new URLSearchParams(window.location.search)
  const anchor = window.location.hash.replace(/^#invest-/, '')
  if (!query.get('q')?.trim() && resolveInvestTarget(query.get('section'), anchor === 'annex-title' ? 'verify' : anchor).desk.id === 'plan') preloadDecisionRules()
  return import('./pages/InvestHub')
})
const AiStudio = lazy(() => import('./pages/AiStudio'))
const LifeLab = lazy(() => import('./pages/LifeLab'))
const About = lazy(() => import('./pages/About'))
const BlogIndex = lazy(() => import('./pages/BlogIndex'))
const BlogArticle = lazy(() => import('./pages/BlogArticle'))
const BlogEditor = lazy(() => import('./pages/BlogEditor'))
const Pulse = lazy(() => import('./pages/Pulse'))
const Monitor = lazy(() => import('./pages/Monitor'))
const InvestmentPlan2026 = lazy(() => import('./pages/InvestmentPlan2026'))
const LimitUpAnalysis = lazy(() => import('./pages/LimitUpAnalysis'))
const FinanceNews = lazy(() => import('./pages/FinanceNews'))
const MacroCalendar = lazy(() => import('./pages/MacroCalendar'))
const MarketMood = lazy(() => import('./pages/MarketMood'))
const KplDaban = lazy(() => import('./pages/kpl/KplDaban'))
const KplLhb = lazy(() => import('./pages/kpl/KplLhb'))
const KplPlates = lazy(() => import('./pages/kpl/KplPlates'))
const KplFunds = lazy(() => import('./pages/kpl/KplFunds'))
const KplAbnormal = lazy(() => import('./pages/kpl/KplAbnormal'))
const KplReview = lazy(() => import('./pages/kpl/KplReview'))
const KplRank = lazy(() => import('./pages/kpl/KplRank'))
const KplAuction = lazy(() => import('./pages/kpl/KplAuction'))
const KplDisclosure = lazy(() => import('./pages/kpl/KplDisclosure'))
const KplTimeline = lazy(() => import('./pages/kpl/KplTimeline'))
const KplHolders = lazy(() => import('./pages/kpl/KplHolders'))
const KplIrm = lazy(() => import('./pages/kpl/KplIrm'))
const KplStock = lazy(() => import('./pages/kpl/KplStock'))
const ThsMood = lazy(() => import('./pages/ThsMood'))
const ThsMarket = lazy(() => import('./pages/ths/ThsMarket'))
const ThsCbond = lazy(() => import('./pages/ths/ThsCbond'))
const ThsDatacenter = lazy(() => import('./pages/ths/ThsDatacenter'))
const ThsHk = lazy(() => import('./pages/ths/ThsHk'))
const ThsEtf = lazy(() => import('./pages/ths/ThsEtf'))
const ThsScreener = lazy(() => import('./pages/ths/ThsScreener'))
const ThsIndustry = lazy(() => import('./pages/ths/ThsIndustry'))
const JixingStar = lazy(() => import('./pages/jixing/JixingStar'))
const JixingTable = lazy(() => import('./pages/jixing/JixingTable'))
const JixingThreshold = lazy(() => import('./pages/jixing/JixingThreshold'))
const JixingMap = lazy(() => import('./pages/jixing/JixingMap'))
const JixingDaily = lazy(() => import('./pages/jixing/JixingDaily'))
const JixingGlobal = lazy(() => import('./pages/jixing/JixingGlobal'))
const JixingSignals = lazy(() => import('./pages/jixing/JixingSignals'))
const DailyAnalysis = lazy(() => import('./pages/DailyAnalysis'))
const DailyAnalysisLegacy = lazy(() => import('./pages/DailyAnalysisLegacy'))
const TradingPhilosophy = lazy(() => import('./pages/TradingPhilosophy'))
const SectorRotation = lazy(() => import('./pages/SectorRotation'))
const MainlandInvestmentTargets = lazy(() => import('./pages/MainlandInvestmentTargets'))
const InvestmentStrategy = lazy(() => import('./pages/InvestmentStrategy'))
const FirstBook = lazy(() => import('./pages/FirstBook'))
const MyBooks = lazy(() => import('./pages/MyBooks'))
const ResearchNotes = lazy(() => import('./pages/ResearchNotes'))
const CompanyNotes = lazy(() => import('./features/company-notes/CompanyNotes'))
const CompanyDetail = lazy(() => import('./pages/CompanyDetail'))
const GridCalculator = lazy(() => import('./pages/GridCalculator'))
const MoneyFreedom = lazy(() => import('./pages/MoneyFreedom'))
const GridRecords = lazy(() => import('./pages/GridRecords'))
const EtfReview = lazy(() => import('./pages/EtfReview'))
const GridRecordDetail = lazy(() => import('./pages/GridRecordDetail'))
const Valuation = lazy(() => import('./pages/Valuation'))
const ComprehensiveValuation = lazy(() => import('./pages/ComprehensiveValuation'))
const AiTokenEconomics = lazy(() => import('./pages/AiTokenEconomics'))
const FundamentalQuant = lazy(() => import('./pages/FundamentalQuant'))
const MidTermTheme = lazy(() => import('./pages/MidTermTheme'))
const ShortTermTheme = lazy(() => import('./pages/ShortTermTheme'))
const Dcf = lazy(() => import('./pages/Dcf'))
const Candidates = lazy(() => import('./pages/Candidates'))
const Radar = lazy(() => {
  for (const file of ['dcf-prefill.json', 'lynch.json', 'company-refs.json', 'market-cycle-report.json']) {
    void loadDataJson(file).catch(() => {})
  }
  return import('./pages/Radar')
})
const Earnings = lazy(() => import('./pages/Earnings'))
const EtfTimingLab = lazy(() => import('./pages/EtfTimingLab'))
const PortfolioRebalanceLab = lazy(() => import('./pages/PortfolioRebalanceLab'))
const MacroMasters = lazy(() => import('./pages/MacroMasters'))
const MacroPosture = lazy(() => import('./pages/MacroPosture'))
const MarketRadar = lazy(() => import('./pages/MarketRadar'))
const PolymarketSentiment = lazy(() => import('./pages/PolymarketSentiment'))
const NarrativeEngine = lazy(() => import('./pages/NarrativeEngine'))
const CombinedStrategy = lazy(() => import('./pages/CombinedStrategy'))
const StrategySpec = lazy(() => import('./pages/StrategySpec'))
const StrategyLab = lazy(() => import('./pages/StrategyLab'))
const TrainLongBacktests = lazy(() => import('./pages/TrainLongBacktests'))
const VerifiedStrategies = lazy(() => import('./pages/VerifiedStrategies'))
const FactorLab = lazy(() => import('./pages/FactorLab'))
const IndexValuation = lazy(() => import('./pages/IndexValuation'))
const MacroMasterDetail = lazy(() => import('./pages/MacroMasterDetail'))
const EtfFlowLab = lazy(() => import('./pages/EtfFlowLab'))
const EtfUptrendLab = lazy(() => import('./pages/EtfUptrendLab'))
const EtfWatchPoolLab = lazy(() => import('./pages/EtfWatchPoolLab'))
const EtfSignalPlansLab = lazy(() => import('./pages/EtfSignalPlansLab'))
const EtfResearchListLab = lazy(() => import('./pages/EtfResearchListLab'))
const WatchBoard = lazy(() => import('./pages/WatchBoard'))
const FutureTrends = lazy(() => import('./pages/FutureTrends'))
const SolidStateCompany = lazy(() => import('./pages/SolidStateCompany'))
const FutureTrendCompany = lazy(() => import('./pages/FutureTrendCompany'))
const IndustryLandscape = lazy(() => import('./pages/IndustryLandscape'))
const KnowledgeCenter = lazy(() => import('./pages/KnowledgeCenter'))
const Directory = lazy(() => import('./pages/Directory'))
const SiteExplore = lazy(() => import('./features/site-explore/SiteExplore'))
const EtfGuide = lazy(() => import('./pages/EtfGuide'))
const BondFundReport = lazy(() => import('./pages/BondFundReport'))
const StartHere = lazy(() => import('./pages/StartHere'))
const MyPlan = lazy(() => import('./pages/MyPlan'))
const InvestmentReturns = lazy(() => import('./pages/InvestmentReturns'))
const StrategyHealth = lazy(() => import('./pages/StrategyHealth'))
const DailyDecision = lazy(() => {
  preloadDecisionRules()
  return import('./pages/DailyDecision')
})
const PortfolioRisk = lazy(() => import('./pages/PortfolioRisk'))
const DecisionQuality = lazy(() => import('./pages/DecisionQuality'))
const InvestmentDashboard = lazy(() => import('./pages/InvestmentDashboard'))
const IndustryEtf = lazy(() => import('./pages/IndustryEtf'))
const Notes = lazy(() => import('./pages/Notes'))
const NoteDetail = lazy(() => import('./pages/NoteDetail'))
const NationalTeam = lazy(() => import('./pages/NationalTeam'))
const BloggerViews = lazy(() => import('./pages/BloggerViews'))
const BloggerViewDetail = lazy(() => import('./pages/BloggerViewDetail'))
const AiLabDirection = lazy(() => import('./pages/AiLabDirection'))
const AiLearningPlan = lazy(() => import('./pages/AiLearningPlan'))
const PersonalLifeAnalysis = lazy(() => import('./pages/PersonalLifeAnalysis'))
const HumanLifePlan = lazy(() => import('./pages/HumanLifePlan'))
const OnePersonCompany = lazy(() => import('./pages/OnePersonCompany'))
const AiVideoStudio = lazy(() => import('./pages/AiVideoStudio'))
const AiShortDrama = lazy(() => import('./pages/AiShortDrama'))
const DualTrackCareer = lazy(() => import('./pages/DualTrackCareer'))
const DevTeamGuide = lazy(() => import('./pages/DevTeamGuide'))
const UsDataCenter = lazy(() => import('./pages/UsDataCenter'))
const TechEtfCompare = lazy(() => import('./pages/TechEtfCompare'))
const BearMarketOptions = lazy(() => import('./pages/BearMarketOptions'))
const CbondGuide = lazy(() => import('./pages/CbondGuide'))
const MyRules = lazy(() => import('./pages/MyRules'))
const Playbook = lazy(() => import('./pages/Playbook'))
const ResearchReview = lazy(() => import('./pages/ResearchReview'))

function LegacyAiToolsRedirect(): JSX.Element {
  const { search, hash } = useLocation()
  return <Navigate to={`/ai/ai-skills${search}${hash}`} replace />
}

function PageLoading(): JSX.Element {
  return <div role="status" className="container page-loading">加载中…</div>
}

function RecentTracker(): null {
  useTrackRecent()
  return null
}

function RoutedBoundary({ children }: { children: React.ReactNode }): JSX.Element {
  const { pathname } = useLocation()
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>
}

/** 把焦点移到 main（没有就退到 h1）；main 常驻 tabindex=-1，未 hydration 时靠锚点也能落到正文 */
function focusMainContent(): void {
  const target =
    document.getElementById('main-content') ??
    document.querySelector<HTMLElement>('main, [role="main"]') ??
    document.querySelector<HTMLElement>('h1')
  if (!target) return
  if (!target.hasAttribute('tabindex')) target.setAttribute('tabindex', '-1')
  target.focus()
  target.scrollIntoView()
}

/** 键盘与读屏用户跳过顶部导航 */
function SkipLink(): JSX.Element {
  return (
    <a
      className="skip-link"
      href="#main-content"
      onClick={e => {
        e.preventDefault()
        focusMainContent()
      }}
    >
      跳到主要内容
    </a>
  )
}

export default function App(): JSX.Element {
  return (
    <div className="app">
      <SkipLink />
      <BrowserRouter basename={import.meta.env.BASE_URL}>
        <CommandPaletteProvider>
        <RecentTracker />
        <ScrollManager />
        <ScrollToHash />
        <RouteSeo />
        <Header />
        <InvestShell>
        <RoutedBoundary>
        <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/valuation" element={<Valuation />} />
          <Route path="/invest/comprehensive-valuation" element={<ComprehensiveValuation />} />
          <Route path="/invest/macro-masters" element={<MacroMasters />} />
          <Route path="/invest/top-masters" element={<LegacyRedirect to="/invest/macro-masters?view=top" />} />
          <Route path="/invest/macro-posture" element={<MacroPosture />} />
          <Route path="/invest/market-radar" element={<MarketRadar />} />
          <Route path="/invest/polymarket" element={<PolymarketSentiment />} />
          <Route path="/invest/narrative" element={<NarrativeEngine />} />
          <Route path="/invest/strategy" element={<CombinedStrategy />} />
          <Route path="/invest/strategy/spec" element={<StrategySpec />} />
          <Route path="/invest/strategy-lab" element={<StrategyLab />} />
          <Route path="/invest/train-backtests" element={<TrainLongBacktests />} />
          <Route path="/invest/verified" element={<VerifiedStrategies />} />
          <Route path="/invest/factor-lab" element={<FactorLab />} />
          <Route path="/invest/index-valuation" element={<IndexValuation />} />
          <Route path="/invest/macro-masters/:slug" element={<MacroMasterDetail />} />
          <Route path="/invest/ai-token-economics" element={<AiTokenEconomics />} />
          <Route path="/invest/fundamental-quant" element={<FundamentalQuant />} />
          <Route path="/invest/short-term-theme" element={<ShortTermTheme />} />
          <Route path="/invest/mid-term/ai" element={<MidTermTheme id="ai" />} />
          <Route path="/invest/mid-term/oncology" element={<MidTermTheme id="oncology" />} />
          <Route path="/invest/mid-term/adas" element={<MidTermTheme id="adas" />} />
          <Route path="/invest/mid-term/robotics" element={<MidTermTheme id="robotics" />} />
          <Route path="/invest/mid-term/cn-semis" element={<MidTermTheme id="cn-semis" />} />
          <Route path="/invest/mid-term/biotech-global" element={<MidTermTheme id="biotech-global" />} />
          <Route path="/dcf" element={<Dcf />} />
          <Route path="/" element={<Home />} />
          <Route path="/invest" element={<InvestHub />} />
          <Route path="/invest/us-data" element={<UsDataCenter />} />
          <Route path="/invest/start" element={<StartHere />} />
          <Route path="/invest/my-plan" element={<MyPlan />} />
          <Route path="/invest/returns" element={<InvestmentReturns />} />
          <Route path="/invest/strategy-health" element={<StrategyHealth />} />
          <Route path="/invest/daily" element={<DailyDecision />} />
          <Route path="/invest/portfolio-risk" element={<PortfolioRisk />} />
          <Route path="/invest/decision-quality" element={<DecisionQuality />} />
          <Route path="/invest/dashboard" element={<InvestmentDashboard />} />
          <Route path="/invest/ai-tools" element={<LegacyAiToolsRedirect />} />
          <Route path="/invest/etf" element={<EtfGuide />} />
          <Route path="/invest/tech-etf-compare" element={<TechEtfCompare />} />
          <Route path="/invest/bear-market-options" element={<BearMarketOptions />} />
          <Route path="/invest/cbond-double-low-guide" element={<CbondGuide />} />
          <Route path="/invest/my-rules" element={<MyRules />} />
          <Route path="/invest/playbook" element={<Playbook />} />
          <Route path="/invest/review" element={<ResearchReview />} />
          <Route path="/invest/bond-fund-report" element={<BondFundReport />} />
          <Route path="/industry-etf" element={<IndustryEtf />} />
          <Route path="/notes" element={<Notes />} />
          <Route path="/notes/:slug" element={<NoteDetail />} />
          <Route path="/invest/national-team" element={<NationalTeam />} />
          <Route path="/invest/blogger-views" element={<BloggerViews />} />
          <Route path="/invest/blogger-views/:slug" element={<BloggerViewDetail />} />
          <Route path="/ai" element={<AiStudio />} />
          <Route path="/ai/fullstack-roadmap" element={<AiLearningPlan />} />
          <Route path="/ai/dev-team" element={<DevTeamGuide />} />
          <Route path="/ai/:slug" element={<AiLabDirection />} />
          <Route path="/knowledge" element={<KnowledgeCenter />} />
          <Route path="/directory" element={<Directory />} />
          <Route path="/explore" element={<SiteExplore />} />
          <Route path="/life" element={<LifeLab />} />
          <Route path="/life/human-3" element={<HumanLifePlan />} />
          <Route path="/life/one-person-company" element={<OnePersonCompany />} />
          <Route path="/life/ai-video-studio" element={<AiVideoStudio />} />
          <Route path="/life/ai-short-drama" element={<AiShortDrama />} />
          <Route path="/life/dual-track" element={<DualTrackCareer />} />
          <Route path="/life/my-analysis" element={<PersonalLifeAnalysis />} />
          <Route path="/about" element={<About />} />
          <Route path="/blog" element={<BlogIndex />} />
          <Route path="/blog/write" element={<BlogEditor />} />
          <Route path="/blog/:slug" element={<BlogArticle />} />
          <Route path="/blog/:slug/edit" element={<BlogEditor />} />
          <Route path="/pulse" element={<Pulse />} />
          <Route path="/watch" element={<WatchBoard />} />
          <Route path="/invest/news" element={<FinanceNews />} />
          <Route path="/invest/macro-calendar" element={<MacroCalendar />} />
          <Route path="/monitor" element={<Monitor />} />
          <Route path="/investment-plan-2026" element={<InvestmentPlan2026 />} />
          <Route path="/investment-targets" element={<Navigate to="/candidates" replace />} />
          <Route path="/limit-up-analysis" element={<LimitUpAnalysis />} />
          <Route path="/market-mood" element={<MarketMood />} />
          <Route path="/market-mood/daban" element={<KplDaban />} />
          <Route path="/market-mood/lhb" element={<KplLhb />} />
          <Route path="/market-mood/plates" element={<KplPlates />} />
          <Route path="/market-mood/funds" element={<KplFunds />} />
          <Route path="/market-mood/abnormal" element={<KplAbnormal />} />
          <Route path="/market-mood/review" element={<KplReview />} />
          <Route path="/market-mood/rank" element={<KplRank />} />
          <Route path="/market-mood/auction" element={<KplAuction />} />
          <Route path="/market-mood/disclosure" element={<KplDisclosure />} />
          <Route path="/market-mood/timeline" element={<KplTimeline />} />
          <Route path="/market-mood/holders" element={<KplHolders />} />
          <Route path="/market-mood/irm" element={<KplIrm />} />
          <Route path="/market-mood/stock" element={<KplStock />} />
          <Route path="/ths-mood" element={<ThsMood />} />
          <Route path="/ths-mood/market" element={<ThsMarket />} />
          <Route path="/ths-mood/cbond" element={<ThsCbond />} />
          <Route path="/ths-mood/datacenter" element={<ThsDatacenter />} />
          <Route path="/ths-mood/hk" element={<ThsHk />} />
          <Route path="/ths-mood/etf" element={<ThsEtf />} />
          <Route path="/ths-mood/screener" element={<ThsScreener />} />
          <Route path="/ths-mood/industry" element={<ThsIndustry />} />
          <Route path="/jixing" element={<JixingStar />} />
          <Route path="/jixing/table" element={<JixingTable />} />
          <Route path="/jixing/threshold" element={<JixingThreshold />} />
          <Route path="/jixing/map" element={<JixingMap />} />
          <Route path="/jixing/daily" element={<JixingDaily />} />
          <Route path="/jixing/global" element={<JixingGlobal />} />
          <Route path="/jixing/signals" element={<JixingSignals />} />
          <Route path="/daily-analysis" element={<DailyAnalysis />} />
          <Route path="/daily-analysis/legacy" element={<DailyAnalysisLegacy />} />
          <Route path="/trading-philosophy" element={<TradingPhilosophy />} />
          <Route path="/sector-rotation" element={<SectorRotation />} />
          <Route path="/mainland-investment-targets" element={<MainlandInvestmentTargets />} />
          <Route path="/investment-strategy" element={<InvestmentStrategy />} />
          <Route path="/first-book" element={<MyBooks />} />
          <Route path="/first-book/slow-is-fast" element={<FirstBook />} />
          <Route path="/first-book/read/:file" element={<FirstBook />} />
          <Route path="/first-book/:file" element={<FirstBook />} />
          <Route path="/future-trends" element={<FutureTrends />} />
          <Route path="/future-trends/solid-state/:id" element={<SolidStateCompany />} />
          <Route path="/future-trends/company/:id" element={<FutureTrendCompany />} />
          <Route path="/industry-landscape" element={<IndustryLandscape />} />
          <Route path="/candidates" element={<Candidates />} />
          <Route path="/radar" element={<Radar />} />
          <Route path="/earnings" element={<Earnings />} />
          <Route path="/lab/etf-timing" element={<EtfTimingLab />} />
          <Route path="/lab/portfolio-rebalance" element={<PortfolioRebalanceLab />} />
          <Route path="/lab/etf-flow" element={<EtfFlowLab />} />
          <Route path="/lab/etf-uptrend" element={<EtfUptrendLab />} />
          <Route path="/lab/etf-watch-pool" element={<EtfWatchPoolLab />} />
          <Route path="/lab/etf-macd-good" element={<EtfResearchListLab kind="macd-good" />} />
          <Route path="/lab/etf-hs300-timing" element={<EtfResearchListLab kind="hs300-timing" />} />
          <Route path="/lab/etf-timing-portfolio" element={<Navigate to="/lab/etf-watch-pool" replace />} />
          <Route path="/lab/etf-signal-plans" element={<EtfSignalPlansLab />} />
          <Route path="/research-notes" element={<ResearchNotes />} />
          <Route path="/research-notes/company/:market/:code/notes" element={<CompanyNotes />} />
          <Route path="/research-notes/:market/:code" element={<CompanyDetail />} />
          <Route path="/grid-trading" element={<GridCalculator />} />
          <Route path="/money-freedom" element={<MoneyFreedom />} />
          <Route path="/etf-review" element={<StaticPageRedirect to={TRAIN_REVIEW_PATH} />} />
          <Route path="/etf-review/legacy" element={<EtfReview />} />
          <Route path="/grid-trading/records" element={<GridRecords />} />
          <Route path="/grid-trading/records/:recordId" element={<GridRecordDetail />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
        </Suspense>
        </RoutedBoundary>
        </InvestShell>
        <Footer />
        <BackToTop />
        <SongPlayerLauncher />
        </CommandPaletteProvider>
      </BrowserRouter>
    </div>
  )
}
