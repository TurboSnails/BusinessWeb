import React, { useState } from 'react'
import { BookOpen, Download, X } from 'lucide-react'
import { Dialog } from '../ui'
import CopyExample from './CopyExample'
import { type CatalogGroup, type CatalogSkill, downloadUrl, skillUrl } from './catalogData'
import { ClientPicker, InstallSteps, type SkillPreferences } from './SkillInstall'
import { packageFor, promptFor } from './skillPackages'

export default function SkillTile({ skill, group, prefs }: {
  skill: CatalogSkill; group: CatalogGroup; prefs: SkillPreferences
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const Icon = skill.icon
  const bundled = group.bundle?.shared ? group.bundle : undefined
  const pack = packageFor(group, skill)
  const example = promptFor(skill, prefs.prefix)
  const download = (
    <a href={pack.href} download={pack.file} className="catalog-action catalog-download"
      onClick={() => prefs.setFile(pack.file)}
      aria-label={bundled ? `下载${bundled.label}` : `下载${skill.name}完整 ZIP`}>
      <Download size={16} aria-hidden />{bundled ? '下载三件套' : '下载 ZIP'}
    </a>
  )
  return (
    <article className="catalog-tile" aria-labelledby={`name-${skill.id}`}>
      <div className="catalog-tile-heading">
        <span className="catalog-symbol"><Icon size={21} aria-hidden /></span>
        <div>
          <h3 id={`name-${skill.id}`}>{skill.name}</h3>
          <code><span aria-hidden>{prefs.prefix}</span>{skill.id}</code>
        </div>
      </div>
      <p>{skill.summary}</p>
      <div className="catalog-tile-actions">
        <button type="button" className="catalog-action catalog-details" onClick={() => setOpen(true)}
          aria-haspopup="dialog" aria-label={`查看 ${skill.name} 的示例与安装`}>
          <BookOpen size={16} aria-hidden />示例与安装
        </button>
        {bundled ? <CopyExample key={prefs.prefix} text={example} label={`复制${skill.name}示例`} /> : download}
      </div>
      <Dialog open={open} onClose={() => setOpen(false)} title={skill.name} icon={<Icon size={21} />}
        className="catalog-dialog" size="lg" actions={download}>
        <button type="button" className="catalog-close" aria-label="关闭详情" onClick={() => setOpen(false)}>
          <X size={20} aria-hidden />
        </button>
        <div className="catalog-step-header">
          <h3>试一句提示词</h3>
          <ClientPicker prefs={prefs} />
        </div>
        <div className="catalog-prompt">
          <p>{example}</p>
          <CopyExample key={prefs.prefix} text={example} />
        </div>
        <InstallSteps pack={pack} prefs={prefs} invoke={skill.invoke ?? skill.id} />
        <div className="catalog-notes">
          {skill.detail}
          {bundled && <a href="https://github.com/frankchu91/elemental-agent-skills">Frank Chu 的原始仓库 · MIT</a>}
        </div>
      </Dialog>
    </article>
  )
}

export function GroupHeading({ group, onDownload }: { group: CatalogGroup; onDownload: (file: string) => void }): JSX.Element {
  const { guide, bundle } = group
  return (
    <div className="catalog-group-heading">
      <h2 id={`${group.id}-title`}>{group.title}</h2>
      <div className="catalog-group-links">
        {guide && <a className="catalog-action" href={guide.href} download={`${guide.label}Skills-使用说明.md`}
          aria-label={`下载${guide.label}使用说明`}>使用说明</a>}
        {bundle && <a className="catalog-action" href={downloadUrl(group, bundle.file)}
          onClick={() => onDownload(bundle.file)}
          download={bundle.file} aria-label={`下载${bundle.label}`}>
          <Download size={16} aria-hidden />{bundle.shared ? '下载三件套' : '下载合集'}
        </a>}
        {group.id === 'video-skills' && (
          <a className="catalog-action" href={skillUrl('chatGPT_video_prompt_builder.skill')}
            download="chatGPT_video_prompt_builder.skill"><Download size={16} aria-hidden />下载原始 .skill</a>
        )}
      </div>
    </div>
  )
}
