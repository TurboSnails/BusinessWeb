import React, { useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  ArrowLeft, BookOpen, Download, LayoutGrid, Search, SearchX, Terminal, X, type LucideIcon,
} from 'lucide-react'
import { SearchInput } from '../ui/SearchInput'
import { openFold } from '../PlainFold'
import { searchCatalog } from './catalogSearch'
import { suggestions } from './taskHints'
import { haPackage } from './skillPackages'
import HaCommands from './HaCommands'
import SkillInstall, { useSkillPreferences } from './SkillInstall'
import SkillTile, { GroupHeading } from './SkillTile'
import '../../styles/skill-catalog.css'

const all = 'skills'
const ha = 'ha-commands'

export default function SkillCatalog(): JSX.Element {
  const { hash } = useLocation()
  const [query, setQuery] = useState('')
  const prefs = useSkillPreferences()
  const input = useRef<HTMLInputElement>(null)
  const status = useRef<HTMLSpanElement>(null)
  const { sections, results, firstCommands: preferCommands, router, rows, total, searching } = searchCatalog(query)
  const category = sections.find(section => hash === '#' + section.id)
  const active = category?.id ?? (hash === '#' + ha ? ha : all)
  const examples = suggestions[active] ?? []
  const retry = examples[0]
  const firstCommands = active === ha || preferCommands
  const showCommands = active === ha || (searching && active === all && rows.length > 0)
  const shown = active === ha ? [] : category ? [category] : results
  const skillCount = shown.reduce((sum, group) => sum + group.items.length, 0)
  const commandCount = showCommands ? rows.length : 0
  const empty = !skillCount && !commandCount
  const count = [skillCount && `${skillCount} 项技能`, commandCount && `${commandCount} 条命令`].filter(Boolean).join(' · ')
  const commands = commandCount > 0 && (
    <HaCommands rows={rows} searching={searching && !router} prefs={prefs} />
  )

  function clear() {
    setQuery('')
    input.current?.focus()
  }

  function filter(id: string, title: string, Icon: LucideIcon, amount: number) {
    return (
      <Link to={'#' + id} key={id} aria-label={title} aria-current={active === id ? 'true' : undefined}>
        <Icon size={18} aria-hidden />
        <span>{title}</span>
        <span aria-hidden className="catalog-count">{amount}</span>
      </Link>
    )
  }

  return (
    <>
      <div className="catalog-topline">
        <Link to="/ai" className="catalog-action"><ArrowLeft size={16} aria-hidden />AI实验室</Link>
        <div>
          <a className="catalog-action" href="#skill-install" onClick={() => openFold('skill-install')}>
            <BookOpen size={16} aria-hidden />安装指南
          </a>
          <a className="catalog-action catalog-primary" href={haPackage.href} download={haPackage.file}
            onClick={() => prefs.setFile(haPackage.file)}>
            <Download size={16} aria-hidden />下载 HA 通用包
          </a>
        </div>
      </div>
      <header className="catalog-hero" data-scene="studio">
        <h1>AI Skills 工具库</h1>
        <p>说说你想做什么，先看示例再下载。</p>
        <div className="catalog-search">
          <Search size={20} aria-hidden />
          <SearchInput ref={input} type="search" value={query} onQuery={setQuery} aria-label="搜索技能或命令"
            enterKeyHint="search" onKeyDown={e => {
              if (e.key === 'Enter' && status.current) {
                status.current.focus({ preventScroll: true })
                status.current.scrollIntoView?.({ block: 'start' })
              }
            }}
            placeholder={category ? `在「${category.title}」中搜索` : active === ha ? '搜 HA 命令、任务或原技能名' : '搜索技能、任务或 HA 命令'} />
          {query && <button type="button" aria-label="清空搜索" onClick={clear}><X size={18} aria-hidden /></button>}
        </div>
        {examples.length > 0 && <div className="catalog-suggestions" role="group" aria-label="试试这些任务">
          <span>试试</span>
          {examples.map(task => (
            <button type="button" key={task} aria-pressed={query === task}
              onClick={() => setQuery(query === task ? '' : task)}>{task}</button>
          ))}
        </div>}
      </header>

      <div id="skills" className="catalog-layout">
        <nav className="catalog-nav" aria-label="Skills 分类目录">
          {filter(all, searching ? '全部结果' : '全部技能', LayoutGrid, searching ? total + rows.length : total)}
          {filter(ha, 'HA 命令', Terminal, rows.length)}
          {sections.map(group => filter(group.id, group.title, group.icon, group.items.length))}
        </nav>
        <div className="catalog-results">
          {searching && (
            <div className="catalog-status">
              <span ref={status} tabIndex={-1} role="status" aria-atomic>{empty ? '没有找到匹配的结果' : count}</span>
              {active !== all && total + rows.length > skillCount + commandCount &&
                <Link to="#skills">查看全部结果（{total + rows.length}）</Link>}
            </div>
          )}
          {empty && <div className="catalog-empty" id={active === all ? undefined : active}>
            <SearchX size={32} aria-hidden />
            {active !== all && total + rows.length > 0
              ? <p>其他分类有匹配，可以保留搜索词查看全部结果。</p>
              : retry && <p>换个说法，或试试
                <button className="catalog-action" type="button" onClick={() => {
                  setQuery(retry)
                  status.current?.focus()
                }}>「{retry}」</button>
              </p>}
            <button type="button" className="catalog-action" onClick={clear}>重新搜索</button>
          </div>}
          {firstCommands && commands}
          {shown.filter(group => group.items.length).map(group => (
            <section key={group.id} id={group.id} className="catalog-group" aria-labelledby={`${group.id}-title`}>
              <GroupHeading group={group} onDownload={prefs.setFile} />
              <div className={`catalog-grid catalog-grid--${group.items.length}`}>
                {group.items.map(skill => <SkillTile key={skill.id} skill={skill} group={group} prefs={prefs} />)}
              </div>
            </section>
          ))}
          {!firstCommands && commands}
          {!searching && active !== ha && <Link className="catalog-more" to="#ha-commands">
            <Terminal size={18} aria-hidden />已安装 HA？查看全部 {rows.length} 个快捷命令
          </Link>}
        </div>
      </div>
      <SkillInstall prefs={prefs} />
    </>
  )
}
