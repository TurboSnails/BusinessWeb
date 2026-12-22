import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { OWNER_CAPITAL_USD, OWNER_START, OWNER_ENTRY } from '../features/investment-plan/ownerPortfolio'
import { Callout, Page } from '../components/ui'
import { localToday } from '../features/invest-start/checks'
import { BackupControls } from '../features/investment-plan/components/BackupControls'
import { FundingEditor } from '../features/investment-plan/components/FundingEditor'
import { AllocationEditor } from '../features/investment-plan/components/AllocationEditor'
import { ContributionEditor } from '../features/investment-plan/components/ContributionEditor'
import { HistoryPanel } from '../features/investment-plan/components/HistoryPanel'
import { ImportStartReviewPanel } from '../features/investment-plan/components/ImportStartReviewPanel'
import { LegacyImportPanel } from '../features/investment-plan/components/LegacyImportPanel'
import { MigrationPreviewPanel } from '../features/investment-plan/components/MigrationPreview'
import { PlanWizard } from '../features/investment-plan/components/PlanWizard'
import { PortfolioView } from '../features/investment-plan/components/PortfolioView'
import { OwnerPortfolioView } from '../features/investment-plan/components/OwnerPortfolioView'
import { ReviewFlow } from '../features/investment-plan/components/ReviewFlow'
import { peekStartReview } from '../features/investment-plan/migration'
import { createEmptyPlan, PLAN_KEYS } from '../features/investment-plan/types'
import { getPlanRepository } from '../features/investment-plan/repository'
import { selectPlanStatus } from '../features/investment-plan/selectors'
import { equityShareLine, selectEquityShare } from '../features/investment-plan/equityShare'
import { usePlan } from '../features/investment-plan/usePlan'
import ThreeMarketVotesHint from '../features/macro-posture/ThreeMarketVotesHint'
import { PRIVACY_LOCAL, PRIVACY_OWNER_SYNCED, writeReasonLabel } from '../features/investment-plan/uiLabels'
import { ArrowUpRight, ChevronRight, HardDrive, CalendarDays, Wallet, PieChart, FileInput } from 'lucide-react'
import { LocalPlanHome } from '../features/investment-plan/components/LocalPlanHome'
import '../styles/investment-plan.css'
import '../styles/local-plan.css'

const OwnerSyncLazy = lazy(async () => {
  const m = await import('../features/investment-plan/components/OwnerSyncPanel')
  return { default: m.OwnerSyncPanel }
})

/** /invest/my-plan「我的持仓」：顶部是作者写死的持仓（ownerPortfolio.ts，收益对比 QQQ / SPY、仓位分布），对所有访客一样；
 * 访客自己的计划（预算 / 配置类别 / 检查日 / 复盘 / 备份）可通过 ?view=local 直接打开，原入口仍在页面最下方，本机计划里的研究持仓不在顶部显示。
 * 顶部会读本站价格与基金持仓等静态数据；本机计划不发业务网络请求。 */
export default function MyPlan(): JSX.Element {
  const repo = useMemo(() => getPlanRepository(), [])
  const { snapshot, create, patch, refresh } = usePlan(repo)
  const today = localToday()
  const location = useLocation()
  const showOwner = location.hash === '#owner-sync'

  const [mode, setMode] = useState<'home' | 'wizard' | 'migrate' | 'empty-confirm' | 'import-review' | 'legacy-import'>('home')
  const [preferStartImport, setPreferStartImport] = useState(false)
  const [live, setLive] = useState('')
  const [feedback, setFeedback] = useState('')
  useEffect(() => {
    if (!feedback) return
    const timeout = window.setTimeout(() => setFeedback(''), 2400)
    return () => window.clearTimeout(timeout)
  }, [feedback])
  const [saveError, setSaveError] = useState('')
  const [restored, setRestored] = useState(0)
  const [notice, setNotice] = useState('')
  const [skippedStartReview, setSkippedStartReview] = useState<string | null>(null)

  useEffect(() => {
    refresh()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname])

  const storage = useMemo(() => {
    try {
      return typeof localStorage === 'undefined' ? null : localStorage
    } catch {
      return null
    }
  }, [])

  const startReview = peekStartReview(storage)

  // 旧投资计划页「复制到我的计划」入口：/invest/my-plan?from=plan2026。空计划走建计划预览，已有计划走只填空项的复制
  const params = new URLSearchParams(location.search)
  const simulationTicket = params.get('simulation')
  const fromLegacy = params.get('from') === 'plan2026'
  const localView = params.get('view') === 'local' || fromLegacy
  useEffect(() => {
    if (!fromLegacy) return
    if (snapshot.mode === 'empty') setMode('migrate')
    else if (snapshot.document) setMode('legacy-import')
    // 只在进入页面时响应一次入口参数
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fromLegacy])
  const ownerSynced = (() => {
    if (!storage) return false
    try {
      const raw = storage.getItem(PLAN_KEYS.sync)
      if (!raw) return false
      const meta = JSON.parse(raw) as { baseRevision?: number | null }
      return meta.baseRevision != null
    } catch {
      return false
    }
  })()

  const doPatch = async (
    change: (latest: NonNullable<typeof snapshot.document>) => NonNullable<typeof snapshot.document>,
    expectedLocalRevision?: number,
  ): Promise<{ ok: boolean; reason?: string; document?: NonNullable<typeof snapshot.document> }> => {
    // 用户编辑传编辑器所见 revision；向导链式第二步省略 → 用仓库最新
    const rev = expectedLocalRevision ?? repo.getSnapshot().document?.localRevision
    if (rev == null) return { ok: false, reason: 'protected' }
    const r = await patch(rev, change)
    if (r.ok) {
      setSaveError('')
      setLive(r.persisted ? '已保存' : '未写入本机，请备份')
      if (localView && r.persisted) setFeedback(mode === 'wizard' && expectedLocalRevision == null ? '向导进度已记录' : '本次修改已保存')
      return { ok: true, document: r.document }
    }
    if (r.reason === 'revision-conflict') {
      refresh()
    }
    const reason = r.issues?.some(issue => issue.code === 'payload-too-large') ? 'payload-too-large' : r.reason
    const msg = writeReasonLabel(reason)
    setFeedback('')
    setSaveError(msg)
    setLive(msg)
    return { ok: false, reason }
  }

  /** 仅创建空计划；带入检查日必须走 MigrationPreviewPanel，不得直写 review */
  const createEmpty = async (): Promise<void> => {
    const id = crypto.randomUUID?.() ?? `plan-${Date.now()}`
    if (startReview) setSkippedStartReview(startReview.anchor)
    else setSkippedStartReview(null)
    const r = await create(createEmptyPlan(new Date().toISOString(), id))
    if (r.ok) {
      setMode('wizard')
      setLive(r.persisted ? '已创建空计划' : '创建在内存中，请备份')
      setSaveError(r.persisted ? '' : '未写入本机，编辑仍可用；请备份或重试。')
    } else {
      setLive(`无法创建：${writeReasonLabel(r.reason)}`)
      setSaveError(writeReasonLabel(r.reason))
    }
  }

  const requestEmpty = (): void => {
    if (startReview) {
      setMode('empty-confirm')
      return
    }
    void createEmpty()
  }

  const openStartMigrate = (): void => {
    setPreferStartImport(true)
    setMode('migrate')
  }

  const openMigrate = (): void => {
    setPreferStartImport(false)
    setMode('migrate')
  }

  const openImportReview = (): void => {
    setMode('import-review')
  }

  const status = snapshot.document ? selectPlanStatus(snapshot.document, today) : null
  const privacy = ownerSynced ? PRIVACY_OWNER_SYNCED : PRIVACY_LOCAL
  const canImportOrphanReview = !!snapshot.document && !snapshot.document.review && !!startReview
  const homeReady = !!snapshot.document && mode === 'home' && !!status
  const showBackup = (snapshot.mode === 'ready' || snapshot.mode === 'corrupt' || snapshot.unsaved) && mode !== 'import-review'
  // 正常保存的首页把备份收进「计划工具」；未保存、损坏或在向导等其他流程里时照旧放在页尾，随时能下载
  const backupInTools = homeReady && snapshot.mode === 'ready' && !snapshot.unsaved
  const toolsSummary = localView ? '我的计划工具' : '计划工具（可选）：预算、配置类别、检查日、复盘、备份'
  const backup = (
    <BackupControls
      repository={repo}
      storage={storage}
      now={new Date().toISOString()}
      corrupt={snapshot.mode === 'corrupt'}
      onCleared={() => {
        setMode('home')
        setSaveError('')
        setFeedback('')
        setNotice('')
        setLive('已清除本页计划')
      }}
      onRestored={localView ? () => {
        setRestored(n => n + 1)
        setMode('home')
        setSaveError('')
        setNotice('')
        setLive('已读取备份')
        setFeedback('已从备份恢复计划')
      } : undefined}
    />
  )

  return (
    <Page className={localView ? 'investment-plan lp-page' : 'investment-plan ip-public'}>
      <header className={localView ? 'page-head ip-head' : 'rf rf-top hf-top'}>
        {localView && <h1 className="visually-hidden">本机计划</h1>}
        {localView ? (
          <div className="lp-heading">
            <div className="lp-device">
              <HardDrive size={18} />
              <strong>{ownerSynced ? '本机与云端' : '本机计划'}</strong>
              <span className="lp-badge" data-tone={saveError || snapshot.unsaved || snapshot.mode === 'corrupt' || snapshot.mode === 'unavailable' ? 'red' : snapshot.document ? 'green' : 'gray'}>
                {snapshot.mode === 'corrupt' ? '记录异常' : snapshot.mode === 'unavailable' || snapshot.unsaved ? '未写入本机' :
                  saveError ? '保存异常' : snapshot.document ? '本机有记录' : '尚未建立'}
              </span>
              {snapshot.document && !snapshot.unsaved && <small>上次保存 {new Date(snapshot.document.updatedAt).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })}</small>}
            </div>
            <nav aria-label="相关页面">
              <Link to="/invest/returns">我的收益归因</Link>
              <Link to="/invest/my-plan">返回我的持仓 <ChevronRight size={15} /></Link>
            </nav>
          </div>
        ) : <>
          <div>
            <h1 className="rf-title">我的持仓</h1>
            <p className="rf-sub">
              作者模拟组合 · 本金 {OWNER_CAPITAL_USD.toLocaleString('en-US')} 美元 · 按美东时间 {OWNER_ENTRY?.asOf ?? OWNER_START} 的报价模拟建仓 · 未执行真实交易，<span data-testid="ip-disclaimer">不构成投资建议，不承诺收益</span>
            </p>
          </div>
          <Link className="rf-link" to="/invest/returns" title="打开本机账本的收益归因">我的收益归因 · 本机账本<ArrowUpRight size={15} aria-hidden="true" /></Link>
        </>}
      </header>

      <p className="ip-sr-only" aria-live="polite">
        {live}
      </p>

      {localView && feedback && snapshot.document && !snapshot.unsaved && <div className="lp-feedback" aria-hidden="true">{feedback}</div>}
      {!localView && <OwnerPortfolioView />}

      <div className="ip-local">
        {saveError && (
          <p className="ip-error" role="alert">
            {saveError}
          </p>
        )}
        {localView && simulationTicket && !snapshot.document &&
          <p role="alert">本机没有可接收模拟方案的计划。请先建立或恢复计划，再重新模拟。</p>}
        {notice && mode === 'home' && (
          <Callout tone="info" title="旧页记录已复制">
            <p>{notice}。旧页原记录仍留在本机；从旧页带来的金额没有估值日期，用来做检查前先核对。</p>
          </Callout>
        )}

        {(snapshot.unsaved || snapshot.mode === 'unavailable') && (
          <Callout tone="warn" title="这次尚未保存">
            <p>关页会丢失，请备份。编辑计算仍可用。可稍后重试写入本机。</p>
          </Callout>
        )}

        {snapshot.mode === 'corrupt' && (
          <Callout tone="warn" title="本机计划无法识别">
            <p>原记录已保留。请先下载原文，确认后再恢复或重建。不会回退到旧 plan2026 / start 资金。</p>
          </Callout>
        )}

        {snapshot.mode === 'empty' && mode === 'home' && (
          <details className="ip-details ip-tools" open={localView}>
            <summary>{toolsSummary}</summary>
            {localView ? <div className="lp-start">
              <section className="lp-create" aria-labelledby="ip-empty-title">
                <div>
                  <h2 id="ip-empty-title">建立你的投资计划</h2>
                  <p>先算家庭开支和应急需求，再安排投资预算。每一步都可以跳过，之后再补齐。</p>
                  {startReview && <p className="ip-warn">自测检查日为 {startReview.anchor}，每 {startReview.intervalMonths} 个月检查一次。可先预览，再决定是否带入。</p>}
                  <div className="ip-actions">
                    {startReview && <button type="button" className="tool-btn ip-btn lp-primary" onClick={openStartMigrate}>用自测结果建立计划</button>}
                    <button type="button" className={'tool-btn ip-btn' + (startReview ? '' : ' lp-primary')} onClick={requestEmpty}>
                      新建我的计划 <ChevronRight size={17} />
                    </button>
                    <Link className="ip-inline" to="/investment-plan-2026">看作者示例</Link>
                  </div>
                </div>
                <ol aria-label="建计划的四个步骤">
                  <li><Wallet size={19} /><b>家庭资金</b><span>支出与应急月数</span></li>
                  <li><PieChart size={19} /><b>三笔预算</b><span>底仓、研究、备用金</span></li>
                  <li><FileInput size={19} /><b>持仓配置</b><span>目标比例与实际市值</span></li>
                  <li><CalendarDays size={19} /><b>检查日</b><span>复核周期与定投备忘</span></li>
                </ol>
              </section>
              <div className="lp-imports">
                <section>
                  <h2 className="ip-h2">以前在本站填过</h2>
                  <p className="ip-muted">核对自测和旧投资计划里的记录，确认后再复制。</p>
                  <button type="button" className="tool-btn ip-btn" onClick={openMigrate}>预览本机已有记录</button>
                </section>
                {backup}
              </div>
              <p className="lp-privacy"><HardDrive size={17} />{privacy}</p>
            </div> : <section className="ip-empty" aria-labelledby="ip-empty-title">
              <h2 id="ip-empty-title" className="ip-h2">
                还没有你自己的计划
              </h2>
              <p>新建一份计划，记录你自己的家庭资金与三预算、配置类别、检查日和复盘。{privacy}</p>
              {startReview && (
                <p>
                  自测页已有检查日 {startReview.anchor}（每 {startReview.intervalMonths} 个月
                  {startReview.completedDates.length ? `，已完成 ${startReview.completedDates.length} 次` : ''}
                  ）。建议用自测结果建立计划，默认带入检查日并保留原日历身份。
                </p>
              )}
              <div className="ip-actions">
                <button type="button" className="tool-btn tool-btn--primary ip-btn" onClick={requestEmpty}>
                  新建我的计划
                </button>
              </div>
              <p className="ip-muted">
                旧投资计划页现在是作者示例、不再保存填写。你以前在那里存下的记录还在本机，可以预览后复制过来，之后在本页维护。
              </p>
              <div className="ip-actions">
                {startReview ? (
                  <button type="button" className="tool-btn ip-btn" onClick={openStartMigrate}>
                    用自测结果建立计划
                  </button>
                ) : null}
                <button type="button" className="tool-btn ip-btn" onClick={openMigrate}>
                  预览本机已有记录
                </button>
                <Link className="ip-inline" to="/investment-plan-2026">
                  看作者示例（旧投资计划页）
                </Link>
              </div>
            </section>}
          </details>
        )}

        {snapshot.mode === 'empty' && mode === 'empty-confirm' && startReview && (
          <section className="ip-empty" aria-labelledby="ip-empty-confirm-title">
            <h2 id="ip-empty-confirm-title" className="ip-h2">
              新建计划
            </h2>
            <p>
              自测页已有检查日 {startReview.anchor}。带入检查日须走自测预览确认（保留日历身份与收据），不能直接写入。
              若不带入，本页计划会没有检查日；自测记录仍保留，之后可再带入。
            </p>
            <div className="ip-actions">
              <button type="button" className="tool-btn ip-btn" onClick={openStartMigrate}>
                去自测预览并带入检查日
              </button>
              <button type="button" className="tool-btn ip-btn" onClick={() => void createEmpty()}>
                不带入，仅空计划
              </button>
              <button type="button" className="tool-btn ip-btn" onClick={() => setMode('home')}>
                取消
              </button>
            </div>
          </section>
        )}

        {mode === 'migrate' && (
          <MigrationPreviewPanel
            storage={storage}
            repository={repo}
            today={today}
            now={new Date().toISOString()}
            idFactory={() => crypto.randomUUID?.() ?? `plan-${Date.now()}`}
            preferStartImport={preferStartImport}
            onDone={() => {
              setSkippedStartReview(null)
              setMode('wizard')
            }}
            onCancel={() => {
              setPreferStartImport(false)
              setMode('home')
            }}
          />
        )}

        {snapshot.document && mode === 'legacy-import' && (
          <LegacyImportPanel
            storage={storage}
            repository={repo}
            doc={snapshot.document}
            today={today}
            now={new Date().toISOString()}
            onDone={message => {
              refresh()
              setMode('home')
              setSaveError('')
              setLive(message)
              setNotice(message)
            }}
            onCancel={() => setMode('home')}
          />
        )}

        {snapshot.document && mode === 'import-review' && !snapshot.document.review && (
          <ImportStartReviewPanel
            storage={storage}
            repository={repo}
            doc={snapshot.document}
            today={today}
            now={new Date().toISOString()}
            onDone={result => {
              setSkippedStartReview(null)
              refresh()
              setMode('home')
              if (result?.warning) {
                setSaveError(result.warning)
                setLive(result.warning)
              } else {
                setSaveError('')
                setLive('已带入自测检查日')
              }
            }}
            onCancel={() => setMode('home')}
          />
        )}

        {snapshot.document && skippedStartReview && !snapshot.document.review && mode !== 'import-review' && (
          <Callout tone="warn" title="检查日未带入">
            <p>
              自测页的检查日 {skippedStartReview} 未带入本页计划。
              {startReview ? '需要时可用「带入自测检查日」打开预览。' : ''}
            </p>
            {canImportOrphanReview && (
              <div className="ip-actions">
                <button type="button" className="tool-btn ip-btn" onClick={openImportReview}>
                  带入自测检查日
                </button>
              </div>
            )}
          </Callout>
        )}

        {snapshot.document && mode === 'wizard' && !snapshot.document.wizard.completed && (
          <PlanWizard
            doc={snapshot.document}
            today={today}
            now={new Date().toISOString()}
            onPatch={doPatch}
            onComplete={() => setMode('home')}
            onPause={localView ? () => setMode('home') : undefined}
          />
        )}

        {snapshot.document && mode === 'home' && status && (
          <>
            {canImportOrphanReview && !skippedStartReview && (
              <Callout tone="info" title="自测检查日尚未带入">
                <p>
                  自测页曾保存检查日 {startReview!.anchor}（每 {startReview!.intervalMonths} 个月
                  {startReview!.completedDates.length ? `，已完成 ${startReview!.completedDates.length} 次` : ''}
                  ）。本页计划还没有检查日；不会自动覆盖，需先备份并显式确认。
                </p>
                <div className="ip-actions">
                  <button type="button" className="tool-btn ip-btn" onClick={openImportReview}>
                    带入自测检查日
                  </button>
                </div>
              </Callout>
            )}
            {localView ? (
              <LocalPlanHome key={snapshot.document.id + ':' + restored} simulationTicket={simulationTicket} status={status} doc={snapshot.document}
                onPatch={doPatch} today={today} resume={() => setMode('wizard')} privacy={privacy}
                backup={backupInTools ? backup : null} />
            ) : <details className="ip-details ip-tools">
              <summary>
                {toolsSummary}
                {!snapshot.document.wizard.completed && <span className="ip-tools-hint">（向导未走完，展开后可继续）</span>}
              </summary>
              <p className="ip-muted">{privacy}</p>
              <section className="ip-home-first" aria-labelledby="ip-home-title">
                <h2 id="ip-home-title" className="ip-h2">
                  本期待办
                </h2>
                <p aria-live="polite">
                  {!snapshot.document.review
                    ? '还没设检查日'
                    : status.review.due
                      ? `检查日 ${status.review.due} 已到`
                      : `下次检查日 ${status.review.next}，还有 ${status.review.daysToNext} 天`}
                </p>
                {status.todos.length > 0 ? (
                  <ul className="ip-todos">
                    {status.todos.map(t => (
                      <li key={t.id}>{t.label}</li>
                    ))}
                  </ul>
                ) : status.canSayNothingToDo ? (
                  <p role="status">
                    今天没有例行检查待办。未到检查日，资金安全、重大产品公告和家庭用款变化仍要及时处理。
                  </p>
                ) : (
                  <p className="ip-muted">资料尚未齐备，不能说「今天没有例行检查待办」。</p>
                )}
                <p className="ip-equity-share ip-muted" data-testid="ip-equity-share">
                  {equityShareLine(selectEquityShare(snapshot.document))}
                </p>
                <ThreeMarketVotesHint />
                {!snapshot.document.wizard.completed && (
                  <div className="ip-actions">
                    <button type="button" className="tool-btn ip-btn" onClick={() => setMode('wizard')}>
                      继续向导
                    </button>
                  </div>
                )}
              </section>

              <details className="ip-details" open={!snapshot.document.wizard.completed}>
                <summary>家庭资金与三预算</summary>
                <FundingEditor doc={snapshot.document} now={new Date().toISOString()} onPatch={doPatch} />
              </details>
              <details className="ip-details">
                <summary>配置类别（底仓）</summary>
                <AllocationEditor doc={snapshot.document} today={today} now={new Date().toISOString()} onPatch={doPatch} />
              </details>
              <details className="ip-details">
                <summary>组合视图：币种与市场敞口</summary>
                <p className="ip-muted"><Link to="/invest/portfolio-risk?source=plan">分析研究持仓的底层公司和行业 ↗</Link></p>
                <PortfolioView doc={snapshot.document} />
              </details>
              <details className="ip-details">
                <summary>检查日与定投备忘</summary>
                <ReviewFlow
                  doc={snapshot.document}
                  today={today}
                  now={new Date().toISOString()}
                  onPatch={doPatch}
                />
                <ContributionEditor doc={snapshot.document} today={today} onPatch={doPatch} />
              </details>
              <details className="ip-details">
                <summary>检查记录与年度复盘</summary>
                <HistoryPanel doc={snapshot.document} now={new Date().toISOString()} onPatch={doPatch} />
              </details>
              {backupInTools && (
                <details className="ip-details">
                  <summary>备份与恢复</summary>
                  {backup}
                </details>
              )}
            </details>}
          </>
        )}

        {showBackup && !backupInTools && (localView && mode === 'wizard' && !snapshot.unsaved ?
          <details className="ip-details"><summary>备份与恢复</summary>{backup}</details> : backup)}
        {localView && <p className="ip-muted ip-disclaimer-line" data-testid="ip-disclaimer">计划记录不构成投资建议，不承诺收益。</p>}
        {!localView && <p className="ip-muted ip-local-link">单独管理个人预算和检查日，可打开<Link to="/invest/my-plan?view=local">本机计划</Link>。</p>}
      </div>

      {showOwner && (
        <Suspense fallback={<p className="ip-muted">加载站长面板…</p>}>
          <OwnerSyncLazy repository={repo} storage={storage} />
        </Suspense>
      )}
    </Page>
  )
}
