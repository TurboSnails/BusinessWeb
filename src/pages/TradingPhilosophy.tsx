import React, { useState, useEffect, useRef } from 'react'
import { PageTitle } from '../components/ui/PageTabs'
import { Page } from '../components/ui'
import { scrollChildIntoViewX, useOverflowFade } from '../hooks/useOverflowFade'
import { Brain, Sparkles, Settings, Target, Clock, Shield, BarChart2, Lightbulb, CheckCircle2, ChevronUp } from 'lucide-react'
import { ChapterDao } from './trading-philosophy/ChapterDao'
import { ChapterOptimization } from './trading-philosophy/ChapterOptimization'
import { ChapterShu } from './trading-philosophy/ChapterShu'
import { ChapterExecution } from './trading-philosophy/ChapterExecution'
import { ChapterTime } from './trading-philosophy/ChapterTime'
import { ChapterRisk } from './trading-philosophy/ChapterRisk'
import { ChapterPath } from './trading-philosophy/ChapterPath'
import { ChapterUnderstanding } from './trading-philosophy/ChapterUnderstanding'
import { ChapterAction } from './trading-philosophy/ChapterAction'
import { ChapterClosing } from './trading-philosophy/ChapterClosing'
import { Link } from 'react-router-dom'
import PlainCard from '../components/PlainCard'
import PlainFold, { openFold } from '../components/PlainFold'
import '../styles/guide-plain.css'
import '../styles/trading-philosophy.css'

/** 章节目录：页内锚点跳转，不是互斥页签——用 nav，不用 role=tablist */
function ChapterToc({
  sections,
  activeId,
  onJump,
}: {
  sections: Array<{ id: string; label: string; icon: React.ReactNode }>
  activeId: string
  onJump(id: string): void
}): JSX.Element {
  const activeRef = useRef<HTMLButtonElement | null>(null)
  const { ref: overflowRef, sync: syncOverflow } = useOverflowFade<HTMLElement>()

  useEffect(() => {
    const child = activeRef.current
    const container = child?.parentElement
    if (child && container) scrollChildIntoViewX(container, child)
    syncOverflow()
    const id = requestAnimationFrame(syncOverflow)
    return () => cancelAnimationFrame(id)
  }, [activeId, syncOverflow])

  return (
    <div className="page-tabs">
      <nav
        className="page-tabs__inner"
        aria-label="章节"
        ref={overflowRef}
      >
        {sections.map(section => {
          const active = section.id === activeId
          return (
            <button
              key={section.id}
              type="button"
              ref={active ? activeRef : undefined}
              className={active ? 'page-tab is-active' : 'page-tab'}
              aria-current={active ? 'true' : undefined}
              onClick={() => onJump(section.id)}
            >
              {section.icon}
              {section.label}
            </button>
          )
        })}
      </nav>
    </div>
  )
}

export default function TradingPhilosophy(): JSX.Element {
  const [showBackToTop, setShowBackToTop] = useState(false)
  const [activeSection, setActiveSection] = useState<string>('dao') // 默认选中第一个章节
  const [expandedTables, setExpandedTables] = useState<Set<string>>(new Set(['obv-table', 'strategy-table'])) // 默认展开关键表格
  const [checkedItems, setCheckedItems] = useState<Set<string>>(new Set()) // 已勾选的行动项

  useEffect(() => {
    // 页面加载时默认选中第一个章节（进页回到顶部、返回时恢复位置由 ScrollManager 负责）
    setActiveSection('dao')

    const handleScroll = () => {
      setShowBackToTop(window.scrollY > 400)

      // 检测当前激活的章节
      const sections = ['dao', 'optimization', 'shu', 'execution', 'time', 'risk', 'path', 'understanding', 'action']
      const current = sections.find(section => {
        const element = document.getElementById(`tp-${section}`)
        if (element) {
          const rect = element.getBoundingClientRect()
          return rect.top <= 120 && rect.bottom >= 120
        }
        return false
      })
      if (current) setActiveSection(current)
    }

    // 延迟一下再添加滚动监听，确保初始状态正确
    const timer = setTimeout(() => {
      window.addEventListener('scroll', handleScroll)
    }, 100)

    return () => {
      // 卸载时取消还没触发的定时器：否则它会在页面（或测试环境）销毁后再去访问 window
      clearTimeout(timer)
      window.removeEventListener('scroll', handleScroll)
    }
  }, [])

  const scrollToSection = (id: string) => {
    openFold(`tp-${id}`)
    const element = document.getElementById(`tp-${id}`)
    // 顶部有导航栏和吸顶章节目录，留出约 110px，避免标题被盖住
    if (element) {
      setActiveSection(id)
      window.scrollTo({ top: element.getBoundingClientRect().top + window.scrollY - 110, behavior: 'smooth' })
    }
  }

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const sections = [
    { id: 'dao', title: '一、投资之"道"', icon: <Brain size={18} /> },
    { id: 'optimization', title: '体系评估与优化', icon: <Sparkles size={18} /> },
    { id: 'shu', title: '二、投资之"术"', icon: <Settings size={18} /> },
    { id: 'execution', title: '三、实战执行方案', icon: <Target size={18} /> },
    { id: 'time', title: '四、时间分配', icon: <Clock size={18} /> },
    { id: 'risk', title: '五、风险控制', icon: <Shield size={18} /> },
    { id: 'path', title: '六、复盘与迭代', icon: <BarChart2 size={18} /> },
    { id: 'understanding', title: '七、我的深度理解', icon: <Lightbulb size={18} /> },
    { id: 'action', title: '当年的练习清单（已停用）', icon: <CheckCircle2 size={18} /> }
  ]

  return (
    <Page className="gp-page tp-page">
      <PageTitle>道与术（短线策略）</PageTitle>
      <PlainCard
        testId="trading-archived-card"
        tone="bad"
        title="这套方法已舍弃，别照着做"
        action={<>只当存档看。现在的做法看<Link to="/first-book">《正念投资》</Link>和<Link to="/investment-plan-2026">投资计划</Link>。</>}
        rows={[
          { id: 'why', label: '为什么舍弃', word: '要天天盯盘', tone: 'bad' },
          { id: 'book', label: '书里的方法', word: '不盯盘、不预测', tone: 'mid' },
        ]}
        note="这是早期的短线交易体系。下面是当时的原话，没有改过；里面写的“必做”“行动清单”现在都不用做。"
      />
      <ChapterToc
        activeId={activeSection}
        onJump={scrollToSection}
        sections={sections.map(section => ({
          id: section.id,
          label: section.title.replace(/[一二三四五六七八]、/, ''),
          icon: section.icon,
        }))}
      />

      {/* 一、投资之"道" */}
      <PlainFold id="tp-dao" title='一、投资之"道"(核心哲学)' plain="当时的信念：等条件凑齐才动手">
        <ChapterDao />
      </PlainFold>

      {/* 体系评估与优化建议 */}
      <PlainFold id="tp-optimization" title='体系评估与优化建议' plain="当时给这套方法列优点、画总图">
        <ChapterOptimization />
      </PlainFold>

      {/* 二、投资之"术" */}
      <PlainFold id="tp-shu" title='二、投资之"术"(操作系统)' plain="看成交量和价格找买点，分三类打法">
        <ChapterShu expandedTables={expandedTables} setExpandedTables={setExpandedTables} />
      </PlainFold>

      {/* 三、实战执行方案 */}
      <PlainFold id="tp-execution" title='三、实战执行方案' plain="每天开盘前查清单，按三个问题决定买卖">
        <ChapterExecution />
      </PlainFold>

      {/* 四、时间分配 */}
      <PlainFold id="tp-time" title='四、时间分配(1万小时计划)' plain="打算练 1 万小时，每天复盘和试单">
        <ChapterTime />
      </PlainFold>

      {/* 五、风险控制 */}
      <PlainFold id="tp-risk" title='五、风险控制(生存第一)' plain="几条不能碰的红线和亏损就卖的规矩">
        <ChapterRisk />
      </PlainFold>

      {/* 六、复盘与迭代机制 */}
      <PlainFold id="tp-path" title='六、复盘与迭代机制' plain="怎么从错误里学，分三个阶段练">
        <ChapterPath />
      </PlainFold>

      {/* 七、深度理解 */}
      <PlainFold id="tp-understanding" title='七、我的深度理解' plain="当时的体会：大部分时间应该什么都不做">
        <ChapterUnderstanding />
      </PlainFold>

      {/* 八、立即行动清单 */}
      <PlainFold id="tp-action" title='当年的练习清单（已停用）' plain="当时列的任务，现在都不用做">
        <ChapterAction checkedItems={checkedItems} setCheckedItems={setCheckedItems} />
      </PlainFold>

      {/* 最后的话 */}
      <PlainFold id="tp-closing" title='最后的话' plain="当时写给自己的结束语">
        <ChapterClosing />
      </PlainFold>

      {/* 返回顶部按钮 */}
      {showBackToTop && (
        <button
          onClick={scrollToTop}
          style={{
            position: 'fixed',
            bottom: 'calc(24px + env(safe-area-inset-bottom, 0px))',
            right: '16px',
            width: '48px',
            height: '48px',
            background: 'var(--accent)',
            color: 'white',
            border: 'none',
            borderRadius: '50%',
            cursor: 'pointer',
            fontSize: '1.5rem',
            boxShadow: 'var(--shadow-lg)',
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'all 0.3s'
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.transform = 'translateY(-4px)'
            e.currentTarget.style.boxShadow = '0 6px 16px rgba(0,0,0,0.2)'
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.transform = 'translateY(0)'
            e.currentTarget.style.boxShadow = '0 4px 12px rgba(0,0,0,0.15)'
          }}
        >
          <ChevronUp size={24} />
        </button>
      )}
    </Page>
  )
}

