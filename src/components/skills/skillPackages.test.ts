import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import commands from '../../data/haSkills.json'
import { groups } from './catalogData'
import { haPackage, packageFor, packages, promptFor } from './skillPackages'

// Read the actual public archives without installing them or executing their contents.
function readArchives() {
  const files = Object.fromEntries(packages.map(pack => [
    pack.file, join('public', pack.href.slice(import.meta.env.BASE_URL.length)),
  ]))
  return JSON.parse(execFileSync('python3', ['-I', '-c', String.raw`import json, re, sys, zipfile
output = {}
for file, path in json.load(sys.stdin).items():
    with zipfile.ZipFile(path) as archive:
        broken = archive.testzip()
        if broken:
            raise ValueError((file, broken))
        output[file] = {}
        for entry in archive.namelist():
            if entry.endswith('/SKILL.md'):
                header = archive.read(entry).decode('utf-8-sig').split('---', 2)[1]
                output[file][entry] = re.search(r'^name:\s*(.+)$', header, re.M)[1].strip()
print(json.dumps(output))
`], { encoding: 'utf8', input: JSON.stringify(files) })) as Record<string, Record<string, string>>
}

it('下载包、解压目录、示例命令与包内技能名一致', () => {
  const archives = readArchives()
  expect(Object.keys(archives)).toHaveLength(17)
  for (const pack of packages) {
    const content = archives[pack.file]
    for (const id of pack.ids) {
      expect(content[(pack.folder ?? '') + id + '/SKILL.md'], pack.file).toBe(id)
    }
  }
  for (const group of groups) {
    for (const skill of group.items) {
      const pack = packageFor(group, skill)
      for (const prefix of ['$', '/']) {
        const [command, ...args] = promptFor(skill, prefix).split(' ')
        const id = command.slice(1)
        expect(command[0]).toBe(prefix)
        expect(args.join(' ')).toBe(skill.example)
        expect(archives[pack.file][(pack.folder ?? '') + id + '/SKILL.md'], skill.id).toBe(id)
      }
    }
  }
  const matt = archives['matt-workflow.zip']
  expect(Object.keys(matt)).toHaveLength(12)
  expect(matt['matt-workflow/skills/setup-matt-pocock-skills/SKILL.md']).toBe('setup-matt-pocock-skills')
  const entries = Object.values(archives[haPackage.file])
  for (const row of commands.filter(row => row.local)) {
    expect(entries).not.toContain(row.command)
    expect(entries).not.toContain(row.source)
  }
})
