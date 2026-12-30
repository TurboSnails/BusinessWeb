import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Details } from '../../components/ui/Details'
import { ClipboardPen } from 'lucide-react'
import { Link } from 'react-router-dom'
import { OPPORTUNITIES, checkpointDates } from '../../data/opportunities'
import './weeklyReviewForm.css'
import {
  STATUS_LABEL,
  STORAGE_KEY,
  PEOPLE_MAX,
  TEXT_LIMIT,
  addDays,
  askText,
  clearWeeklyReview,
  daysBetween,
  emptyStore,
  exportText,
  formatSavedClock,
  lastTalk,
  monthSummary,
  peopleText,
  previousWeekStart,
  readWeeklyReview,
  recentWeeks,
  saveWeek,
  weekStart,
  type WeekRecord,
  type WeekStatus,
  type StoreV1,
} from './weeklyReviewStore'

const EMPTY_DRAFT = {
  delivered: '',
  hours: '',
  talked: '',
  paid: '',
  talkedOn: '',
  feedback: '',
  wrong: '',
  next: '',
  stop: '',
  status: null as WeekStatus | null,
}

type Draft = typeof EMPTY_DRAFT

function draftFrom(record: WeekRecord | undefined): Draft {
  if (!record) return { ...EMPTY_DRAFT }
  return {
    delivered: record.delivered,
    hours: record.hours === null ? '' : String(record.hours),
    talked: record.talked === null ? '' : String(record.talked),
    paid: record.paid === null ? '' : String(record.paid),
    talkedOn: record.talkedOn,
    feedback: record.feedback,
    wrong: record.wrong,
    next: record.next,
    stop: record.stop,
    status: record.status,
  }
}

function loadView(today: string) {
  const read = readWeeklyReview()
  const current = read.store.weeks[weekStart(today)]
  return {
    broken: read.broken,
    store: read.store,
    draft: draftFrom(current),
    savedAt: current?.savedAt ?? '',
  }
}

const sameDraft = (a: Draft, b: Draft): boolean => (Object.keys(EMPTY_DRAFT) as (keyof Draft)[]).every(k => a[k] === b[k])

const COPY_BY_HAND = '浏览器不允许写入剪贴板，请手动复制。'

/** 连续这么多天没和客户说上话，就不建新的机会卡。和 opportunityMethod 的硬规则一致 */
const TALK_DAYS = 14

/** 填表之前先对账：上次说上话是什么时候，下一个期限是什么 */
function Clock({ store, today }: { store: StoreV1; today: string }): JSX.Element {
  const { startedOn } = OPPORTUNITIES
  const date = lastTalk(store.weeks, startedOn)
  const days = daysBetween(date ?? startedOn, today)
  const late = days >= TALK_DAYS
  const due = checkpointDates().find(c => c.date >= today)
  const pause = '就先不建新的机会卡，多去找人聊；查线索、推进手上的照常'
  const talk = late ? `已经 ${days} 天没和客户说上话，${pause}。`
    : date ? `上次是 ${date}，过了 ${days} 天。到 ${addDays(date, TALK_DAYS)} 还没有下一次，${pause}。`
      : `从 ${startedOn} 开始算，还没有记录。到 ${addDays(startedOn, TALK_DAYS)} 还没有，${pause}。`
  return (
    <dl className="weekly-review__clock" data-testid="wr-clock">
      <div data-late={late || undefined}><dt>和客户说上话（只看这台设备的记录）</dt><dd>{talk}</dd></div>
      {due && <div><dt>下一个期限 {due.date}</dt><dd>{due.must}。没做到，就{due.otherwise}。 <Link to="/life/opportunities#opp-deadline">看四个期限</Link></dd></div>}
    </dl>
  )
}

export function WeeklyReview({ today }: { today: string }): JSX.Element {
  const initial = useMemo(() => loadView(today), [today])
  const [broken, setBroken] = useState(initial.broken)
  const [store, setStore] = useState<StoreV1>(initial.store)
  const [draft, setDraft] = useState<Draft>(initial.draft)
  const [status, setStatus] = useState(initial.savedAt ? `已保存 ${formatSavedClock(initial.savedAt)}` : '')
  const [confirmClear, setConfirmClear] = useState(false)
  const [copyFallback, setCopyFallback] = useState('')
  // 别的标签页改过这一周：记下那份的保存时间，等本人选留哪份
  const [conflict, setConflict] = useState<string | null>(null)

  // 正在写的是哪一周。页面开着跨过周日，没保存的草稿仍算原来那周，不会写进新的一周
  const [monday, setMonday] = useState(() => weekStart(today))
  const thisMonday = weekStart(today)
  // 上次打开表单时，「这一周」是哪一周；和现在不同，就是跨过了周日
  const [seenMonday, setSeenMonday] = useState(thisMonday)
  const rolled = seenMonday !== thisMonday
  const dirty = !sameDraft(draft, draftFrom(store.weeks[monday]))
  const olderWeek = monday !== thisMonday
  const lastMonday = previousWeekStart(monday)
  const lastRecord = store.weeks[lastMonday]
  const lastNext = lastRecord?.next.trim() ?? ''
  const lastStop = lastRecord?.stop.trim() ?? ''
  const month = today.slice(0, 7)
  const summary = monthSummary(store.weeks, month)
  const past = recentWeeks(store.weeks, 8, thisMonday)

  // 手动复制框里的文字只对得上当时那份记录。一改、一保存、一换周就作废，还没跑完的复制也不许再写回来
  const copyRun = useRef(0)
  const dropCopy = useCallback(() => {
    copyRun.current += 1
    setCopyFallback('')
    setStatus(s => (s === COPY_BY_HAND ? '' : s))
  }, [])

  const edit = (patch: Partial<Draft>) => {
    dropCopy()
    setDraft(d => ({ ...d, ...patch }))
  }

  const openWeek = useCallback((key: string, note = '') => {
    dropCopy()
    setConflict(null)
    const view = loadView(key)
    setBroken(view.broken)
    setStore(view.store)
    setDraft(view.draft)
    setMonday(key)
    setSeenMonday(thisMonday)
    setStatus(note || (view.savedAt ? `已保存 ${formatSavedClock(view.savedAt)}` : ''))
  }, [dropCopy, thisMonday])

  // 新的一周到了：没有没保存的内容就直接换过去，有就留给本人决定
  useEffect(() => {
    if (rolled && !dirty) openWeek(thisMonday)
  }, [rolled, dirty, thisMonday, openWeek])

  const switchWeek = (key: string) => {
    if (dirty) {
      setStatus('有修改还没保存。先点「保存」，再换。')
      return
    }
    openWeek(key)
  }

  const applyStore = (next: StoreV1, nextBroken: boolean) => {
    setBroken(nextBroken)
    setStore(next)
    const current = next.weeks[monday]
    setDraft(draftFrom(current))
  }

  const save = (base = store.weeks[monday]?.savedAt ?? '') => {
    if (broken) {
      setStatus('本机记录损坏，没有覆盖。清空后才能再保存。')
      return
    }
    const result = saveWeek(monday, {
      delivered: draft.delivered,
      hours: draft.hours,
      talked: draft.talked,
      paid: draft.paid,
      talkedOn: draft.talkedOn,
      feedback: draft.feedback,
      wrong: draft.wrong,
      next: draft.next,
      stop: draft.stop,
      status: draft.status,
      base,
    })
    if (!result.ok) {
      setConflict(result.conflict ?? null)
      setStatus(result.error)
      return
    }
    if (olderWeek) {
      openWeek(thisMonday, `已存进 ${monday} 那一周。下面是这一周。`)
      return
    }
    dropCopy()
    setConflict(null)
    setStore(result.store)
    setDraft(draftFrom(result.record))
    setStatus(`已保存 ${formatSavedClock(result.record.savedAt)}`)
  }

  const onSave = (event: React.FormEvent) => {
    event.preventDefault()
    save()
  }

  const copyText = async (text: string, done: string) => {
    dropCopy()
    const run = copyRun.current
    try {
      if (!navigator.clipboard?.writeText) throw new Error('no clipboard')
      await navigator.clipboard.writeText(text)
      if (run === copyRun.current) setStatus(done)
    } catch {
      if (run !== copyRun.current) return
      setCopyFallback(text)
      setStatus(COPY_BY_HAND)
    }
  }

  // 复制的都是已经保存的内容；改了没保存就先拦下，免得把删掉的旧话贴出去
  const copySaved = (text: () => string, done: string) => {
    if (dirty) {
      setStatus('有修改还没保存。先点「保存」，再复制。')
      return
    }
    return copyText(text(), done)
  }

  const onCopy = () => copySaved(() => exportText(store.weeks), '已复制全部记录。')

  const onCopyAsk = () => {
    const saved = store.weeks[monday]
    if (!saved && !dirty) {
      setStatus('这周还没写，先填好点「保存」。')
      return
    }
    return copySaved(() => askText(monday, saved), '已复制这周的记录，贴给 Claude 或 Codex，让它起草决策单。')
  }

  // 记录损坏时先让人把原文拿走，再决定要不要清空
  const onCopyRaw = () => {
    let raw = ''
    try { raw = localStorage.getItem(STORAGE_KEY) ?? '' } catch { /* 读不到就给空 */ }
    return copyText(raw, '已复制原始数据。')
  }

  const onClear = () => {
    if (!clearWeeklyReview()) {
      setStatus('清空失败，本机存储不可写。')
      return
    }
    dropCopy()
    applyStore(emptyStore(), false)
    setConfirmClear(false)
    setStatus('已清空本机记录。')
  }

  return (
    <section className="weekly-review life-panel" aria-labelledby="weekly-review-title">
      <header>
        <div className="life-head">
          <h2 id="weekly-review-title"><ClipboardPen aria-hidden="true" />本周复盘</h2>
          <p className="weekly-review__sub">{olderWeek ? '正在写' : '本周从'} {monday}（周一）{olderWeek ? '那一周' : '开始'}</p>
        </div>
        <p className="weekly-review__sub">只存在这台设备的浏览器里，不上传、不发给 AI。要让 AI 帮忙，得你自己复制过去。</p>
      </header>

      {!broken && <Clock store={store} today={today} />}

      {broken && (
        <div className="weekly-review__warn" role="alert">
          本机周复盘数据读不出来，页面不会覆盖它。可以先复制原始数据留底，确认不再需要后再清空重来。
        </div>
      )}

      {olderWeek && dirty && !broken && (
        <div className="weekly-review__warn" role="status">
          <p>{rolled && '新的一周开始了。'}下面是 {monday} 那一周的，还没保存。</p>
          <div className="weekly-review__actions">
            <button type="button" className="tool-btn" onClick={() => openWeek(thisMonday)}>不要了，写这一周</button>
          </div>
          <p>想留着就点「保存」，会存进 {monday} 那一周，再自动换到这一周。</p>
        </div>
      )}

      {lastRecord && lastNext && (
        <p className="weekly-review__remind">上周说这周要做：{lastNext}{lastStop && <><br />看到这个就停：{lastStop}</>}</p>
      )}

      <form onSubmit={onSave}>
        <div className="weekly-review__field">
          <label htmlFor="wr-delivered">本周交付了什么（或暂停原因）</label>
          <textarea
            id="wr-delivered"
            rows={2}
            name="delivered"
            maxLength={TEXT_LIMIT}
            value={draft.delivered}
            disabled={broken}
            onChange={e => edit({ delivered: e.target.value })}
          />
        </div>
        <div className="weekly-review__field">
          <label htmlFor="wr-feedback">收到什么反馈（没有就写没有）</label>
          <textarea
            id="wr-feedback"
            rows={2}
            name="feedback"
            maxLength={TEXT_LIMIT}
            value={draft.feedback}
            disabled={broken}
            onChange={e => edit({ feedback: e.target.value })}
          />
        </div>
        <div className="weekly-review__field">
          <label htmlFor="wr-wrong">哪个判断被现实推翻了（没有就写没有）</label>
          <textarea
            id="wr-wrong"
            rows={2}
            name="wrong"
            maxLength={TEXT_LIMIT}
            value={draft.wrong}
            disabled={broken}
            onChange={e => edit({ wrong: e.target.value })}
          />
        </div>
        <div className="weekly-review__numbers">
          {([['talked', '和几个可能的客户说上话（回了话才算）'], ['paid', '几个人付了钱']] as const).map(([name, label]) => (
            <div key={name} className="weekly-review__field weekly-review__hours">
              <label htmlFor={`wr-${name}`}>{label}</label>
              <input
                id={`wr-${name}`}
                name={name}
                type="number"
                inputMode="numeric"
                min={0}
                max={PEOPLE_MAX}
                step={1}
                value={draft[name]}
                disabled={broken}
                onChange={e => edit({ [name]: e.target.value } as Partial<Draft>)}
              />
            </div>
          ))}
          <div className="weekly-review__field weekly-review__hours">
            <label htmlFor="wr-talkedOn">这周最近一次回话或付钱是哪天</label>
            <input
              id="wr-talkedOn"
              name="talkedOn"
              type="date"
              min={monday}
              max={olderWeek ? addDays(monday, 6) : today}
              value={draft.talkedOn}
              disabled={broken}
              onChange={e => edit({ talkedOn: e.target.value })}
            />
          </div>
          <div className="weekly-review__field weekly-review__hours">
            <label htmlFor="wr-hours">实际用时（小时）</label>
            <input
              id="wr-hours"
              name="hours"
              type="number"
              inputMode="decimal"
              min={0}
              max={80}
              step="any"
              value={draft.hours}
              disabled={broken}
              onChange={e => edit({ hours: e.target.value })}
            />
          </div>
        </div>
        <div className="weekly-review__field">
          <label htmlFor="wr-next">下周唯一动作</label>
          <textarea
            id="wr-next"
            rows={2}
            name="next"
            maxLength={TEXT_LIMIT}
            value={draft.next}
            disabled={broken}
            onChange={e => edit({ next: e.target.value })}
          />
        </div>
        <div className="weekly-review__field">
          <label htmlFor="wr-stop">这件事，看到什么就停</label>
          <textarea
            id="wr-stop"
            rows={2}
            name="stop"
            maxLength={TEXT_LIMIT}
            value={draft.stop}
            disabled={broken}
            onChange={e => edit({ stop: e.target.value })}
          />
        </div>
        <fieldset className="weekly-review__status" disabled={broken}>
          <legend>这周结论</legend>
          <div className="weekly-review__radios">
            {(['continue', 'adjust', 'pause'] as const).map(value => (
              <label key={value}>
                <input
                  type="radio"
                  name="wr-status"
                  value={value}
                  checked={draft.status === value}
                  onChange={() => edit({ status: value })}
                />
                {STATUS_LABEL[value]}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="weekly-review__actions">
          <button type="submit" className="tool-btn tool-btn--primary" disabled={broken}>保存</button>
          {broken
            ? <button type="button" className="tool-btn" onClick={() => void onCopyRaw()}>复制原始数据</button>
            : <button type="button" className="tool-btn" onClick={() => void onCopy()}>复制全部记录</button>}
          {!broken && <button type="button" className="tool-btn" onClick={() => void onCopyAsk()}>复制这周，让 AI 起草决策单</button>}
          {!broken && <button type="button" className="tool-btn" onClick={() => switchWeek(lastMonday)}>写前一周</button>}
          {!broken && olderWeek && !dirty && <button type="button" className="tool-btn" onClick={() => switchWeek(thisMonday)}>回到这一周</button>}
          {broken && !confirmClear && (
            <button type="button" className="tool-btn" onClick={() => setConfirmClear(true)}>清空重来</button>
          )}
        </div>
        <p className="weekly-review__status-line" aria-live="polite">{dirty && (!status || status.startsWith('已')) ? '有修改，还没保存。' : status}</p>
        {conflict !== null && (
          <div className="weekly-review__warn weekly-review__conflict">
            <p>{monday} 那一周，别的标签页刚存过一份。下面选一份留下，另一份就没了。</p>
            <div className="weekly-review__actions">
              <button type="button" className="tool-btn" onClick={() => openWeek(monday)}>用那边存的</button>
              <button type="button" className="tool-btn" onClick={() => save(conflict)}>用这里写的</button>
            </div>
          </div>
        )}
      </form>

      {broken && confirmClear && (
        <div className="weekly-review__confirm" role="group" aria-label="确认清空">
          <p>确定清空本机周复盘？坏数据也会一起去掉，这一步不能撤回。</p>
          <div className="weekly-review__actions">
            <button type="button" className="tool-btn tool-btn--primary" onClick={onClear}>确认清空</button>
            <button type="button" className="tool-btn" onClick={() => setConfirmClear(false)}>取消</button>
          </div>
        </div>
      )}

      {copyFallback && (
        <label className="weekly-review__field">
          请手动复制下面的记录
          <textarea className="weekly-review__copybox" readOnly value={copyFallback} />
        </label>
      )}

      <div className="weekly-review__history">
        <Details foldId="month">
          <summary>本月小结</summary>
          <div className="weekly-review__fold">
            {summary.weekCount === 0 ? (
              <p className="weekly-review__empty">这个月还没有周记录。</p>
            ) : (
              <>
                <p className="weekly-review__stat">已有 {summary.weekCount} 周 · 总用时 {summary.totalHours} 小时</p>
                <p className="weekly-review__stat">说上话累计 {summary.talked} 人次{summary.talkedBlank > 0 && `（${summary.talkedBlank} 周没填）`} · 付钱累计 {summary.paid} 人次{summary.paidBlank > 0 && `（${summary.paidBlank} 周没填）`}</p>
                <p className="weekly-review__stat">
                  继续 {summary.counts.continue} · 调整 {summary.counts.adjust} · 暂停 {summary.counts.pause}
                  {summary.counts.unset ? ` · 未选 ${summary.counts.unset}` : ''}
                </p>
                <p className="weekly-review__stat">最近一条下周唯一动作：{summary.latestNext || '（空）'}</p>
              </>
            )}
          </div>
        </Details>

        <Details foldId="past">
          <summary>往期记录</summary>
          <div className="weekly-review__fold">
            {past.length === 0 ? (
              <p className="weekly-review__empty">还没有往期记录。</p>
            ) : (
              <ul className="weekly-review__past">
                {past.map(({ key, record }) => (
                  <li key={key}>
                    <strong>{key} 这一周</strong>
                    <p>交付：{record.delivered || '（空）'}</p>
                    <p>用时：{record.hours === null ? '未记' : `${record.hours} 小时`}</p>
                    <p>说上话：{peopleText(record.talked)}，付了钱：{peopleText(record.paid)}{record.talkedOn && `，最近一次 ${record.talkedOn}`}</p>
                    <p>反馈：{record.feedback || '（空）'}</p>
                    <p>推翻的判断：{record.wrong || '（空）'}</p>
                    <p>下周：{record.next || '（空）'}</p>
                    <p>看到就停：{record.stop || '（空）'}</p>
                    <p>结论：{record.status ? STATUS_LABEL[record.status] : '未选'}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Details>
      </div>
    </section>
  )
}
