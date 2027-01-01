import React, { useState } from 'react'
import { Terminal } from 'lucide-react'
import { openFold } from '../PlainFold'
import { ClientPicker, type SkillPreferences } from './SkillInstall'
import { haPackage, localCount, portable } from './skillPackages'
import type { Command } from './catalogData'
import CopyExample from './CopyExample'

export default function HaCommands({ rows, searching, prefs }: {
  rows: Command[]
  searching: boolean
  prefs: SkillPreferences
}): JSX.Element {
  const { prefix } = prefs
  const [chosen, setChosen] = useState('')
  const groups = [...new Set(rows.map(row => row.group))]
  const selected = searching ? '' : chosen
  const example = `${prefix}ha 帮我审查今天的改动`
  const localOnly = rows.every(row => row.local)
  const guide = (
    <a href="#skill-install" onClick={() => { prefs.setFile(haPackage.file); openFold('skill-install') }}>
      安装 HA 通用包
    </a>
  )

  return (
    <section id="ha-commands" className="catalog-commands" aria-labelledby="ha-commands-title">
      <div className="catalog-group-heading">
        <h2 id="ha-commands-title">HA 快捷命令</h2>
        <ClientPicker prefs={prefs} />
      </div>
      {searching ? (
        <p className="catalog-ha-hint">
          {localOnly ? '仅在 BusinessWeb 项目中使用，HA 通用包不包含这些命令。'
            : <>{guide}后即可使用快捷命令。{rows.some(row => row.local) && '标有「项目专用」的命令仅限 BusinessWeb。'}</>}
        </p>
      ) : <div className="catalog-ha-intro">
        <p>{guide}后，输入 <code>{prefix}ha</code> 加上任务，助手会自动选命令。</p>
        <div className="catalog-ha-demo">
          <code><Terminal size={16} aria-hidden />{example}</code>
          <CopyExample text={example} key={prefix} label="复制 ha 总入口示例" />
        </div>
        <p>通用包包含总入口和 {portable.length} 个命令。另外 {localCount} 个标有「项目专用」的命令仅在 BusinessWeb 中使用。</p>
      </div>}
      {!searching && <label className="catalog-command-filter">
        按任务筛选
        <select value={selected} onChange={e => setChosen(e.target.value)}>
          <option value="">全部命令（{rows.length}）</option>
          {groups.map(name => <option key={name} value={name}>{name}（{rows.filter(r => r.group === name).length}）</option>)}
        </select>
      </label>}
      {groups.filter(name => !selected || name === selected).map(name => (
        <div className="catalog-command-group" key={name}>
          <h3>{name}</h3>
          <ul aria-label={`${name} HA 命令示例`}>
            {rows.filter(row => row.group === name).map(row => (
              <li key={row.command}>
                <div className="catalog-command-name">
                  <strong>{row.name}</strong>
                  <code>{prefix}{row.command}</code>
                  {row.local && <span className="tag">项目专用</span>}
                </div>
                <span>{row.example}</span>
                <CopyExample key={prefix} text={`${prefix}${row.command} ${row.example}`} label={`复制 ${row.command} 示例`} />
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  )
}
