import React, { useState } from 'react'
import { Link } from 'react-router-dom'
import { Download, FolderOpen } from 'lucide-react'
import PlainFold from '../PlainFold'
import { Segmented } from '../ui'
import CopyExample from './CopyExample'
import { haPackage, localCount, packages, portable, type SkillPackage } from './skillPackages'

const clients = [{ id: '$', label: 'Codex' }, { id: '/', label: 'Claude Code' }]
const scopes = [{ id: 'project', label: '当前项目' }, { id: 'global', label: '所有项目' }]

export function useSkillPreferences() {
  const [prefix, setPrefix] = useState('$')
  const [scope, setScope] = useState('project')
  const [file, setFile] = useState(haPackage.file)
  return { prefix, setPrefix, scope, setScope, file, setFile }
}
export type SkillPreferences = ReturnType<typeof useSkillPreferences>

export function ClientPicker({ prefs }: { prefs: SkillPreferences }) {
  return <Segmented items={clients} label="选择 AI 助手" value={prefs.prefix} onChange={prefs.setPrefix} />
}

function TeamSetup({ prefix }: { prefix: string }) {
  return (
    <ol>
      <li>准备 Node 20+、支持团队协作的 Orca 和已登录的执行器。解压后保留 README.md 与整个 dev-team 文件夹。</li>
      <li>用实际路径替换下面的两个占位路径，初始化目标项目。
        <code className="catalog-script">node /path/to/dev-team/scripts/dev-team.mjs init --project /path/to/project</code>
      </li>
      <li>在项目根目录运行自检，核对配置后在 Orca 重开对话，查找 <code>{prefix}dev-team</code>。
        <code className="catalog-script">node .agents/skills/dev-team/scripts/dev-team.mjs doctor --models</code>
      </li>
    </ol>
  )
}

export function InstallSteps({ pack, prefs, invoke }: {
  pack: SkillPackage
  prefs: SkillPreferences
  invoke?: string
}) {
  const { prefix, scope, setScope } = prefs
  const directory = (scope === 'global' ? '~/' : '') + (prefix === '$' ? '.agents/' : '.claude/') + 'skills/'
  const entry = invoke ?? pack.ids[0]
  const entryPath = directory + entry + '/SKILL.md'
  const isHA = pack === haPackage
  const isTeam = pack.ids[0] === 'dev-team'

  return (
    <div className="catalog-install">
      <div className="catalog-step-header">
          <h3>{isTeam ? '在 Orca 初始化项目' : '安装到哪里'}</h3>
        {!isTeam && <Segmented items={scopes} value={scope} onChange={setScope} label="选择安装范围" />}
      </div>
      {isTeam ? <TeamSetup prefix={prefix} /> : <>
        <div className="catalog-path">
          <FolderOpen size={18} aria-hidden />
          <code>{directory}</code>
          <CopyExample key={directory} text={directory} action="复制目录" />
        </div>
        <p className="catalog-path-note">{scope === 'project' ? '在项目根目录下查找或创建此目录。' : '“~” 代表你的用户主目录。'}</p>
        <ol>
          <li>解压 <code>{pack.file}</code>，
            {pack.folder ? <>打开 <code>{pack.folder}</code>，把里面的全部技能文件夹并排放进上面的目录。</>
              : pack.ids.length > 1 ? <>把{isHA ? '所有' : ' ' + pack.ids.length + ' 个'}含 SKILL.md 的文件夹并排放进上面的目录。</>
                : <>把整个 <code>{pack.ids[0]}/</code> 文件夹放进上面的目录。</>}
            已有同名文件夹时先比对，避免覆盖。
          </li>
          <li>检查 <code>{entryPath}</code> 是否存在。新开对话，输入 <code>{prefix}{entry}</code>，确认能选到它。
            {pack.folder && <>首次使用先运行 <code>{prefix}setup-matt-pocock-skills</code> 配置工单工具。</>}
          </li>
        </ol>
        {isHA && <p>包含 {prefix}ha 总入口和 {portable.length} 个通用命令。{localCount} 个项目专用命令仅限 BusinessWeb。团队协作另需配置 Orca。</p>}
        {pack.file === 'elemental-agent-skills.zip' && <p>三个技能共用模板，请保留全部目录。运行校验器需要 Python 3。</p>}
        <details className="catalog-extra">
          <summary>找不到命令怎么办？</summary>
          {scope === 'project'
            ? <p>先确认助手打开了正确的项目。例如项目文件夹叫 my-app，文件应在 <code>my-app/{entryPath}</code>。若在终端操作，先用 <code>pwd</code> 核对当前目录。</p>
            : <p>确认文件放在运行助手的用户主目录下。检查是否误放在某个项目中，或创建了名叫“~”的文件夹。</p>}
          <p>打开 <code>{directory}</code>，进入 <code>{entry}/</code> 就应看到 SKILL.md。若中间多了一层解压目录，把里面的技能文件夹移出来，再重开对话。</p>
        </details>
      </>}
    </div>
  )
}

export default function SkillInstall({ prefs }: { prefs: SkillPreferences }): JSX.Element {
  const pack = packages.find(item => item.file === prefs.file) ?? haPackage
  return (
    <PlainFold id="skill-install" note title="下载后怎么用" plain="选好下载包和助手，查看安装步骤">
      <div className="skill-install catalog-guide">
        <div className="catalog-step-header">
          <div className="catalog-package">
            <select aria-label="下载包" value={pack.file} onChange={e => prefs.setFile(e.target.value)}>
              {packages.map(item => <option key={item.file} value={item.file}>{item.label}</option>)}
            </select>
            <a className="catalog-action" href={pack.href} download={pack.file} aria-label="下载所选 ZIP">
              <Download size={16} aria-hidden />下载 ZIP
            </a>
          </div>
          <ClientPicker prefs={prefs} />
        </div>
        <InstallSteps pack={pack} prefs={prefs} />
        {pack.ids[0] === 'dev-team' && <Link to="/ai/dev-team" className="catalog-action">使用说明 README</Link>}
        <details className="catalog-extra">
          <summary>其他助手与文件格式</summary>
          <p>项目目录中，Antigravity CLI 用 <code>.agents/skills/</code>，OpenCode 用 <code>.opencode/skills/</code>，CodeBuddy Code 用 <code>.codebuddy/skills/</code>。</p>
          <p>投资分析需要公开数据查询能力。视频原始 .skill 仅适用于支持该格式的工具，其他助手可用 ZIP。</p>
        </details>
      </div>
    </PlainFold>
  )
}
