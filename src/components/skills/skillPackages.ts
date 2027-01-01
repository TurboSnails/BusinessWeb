import commands from '../../data/haSkills.json'
import { downloadUrl, groups, skillUrl, type CatalogGroup, type CatalogSkill } from './catalogData'

export const portable = commands.filter(row => !row.local)
export const localCount = commands.length - portable.length

export type SkillPackage = {
  file: string
  label: string
  href: string
  ids: string[]
  folder?: string
}

export const haPackage: SkillPackage = {
  file: 'ha-skills.zip', label: 'HA 通用包', href: skillUrl('ha-skills.zip'),
  ids: ['ha', ...portable.flatMap(row => [row.command, row.source])],
}

// Build from the full catalog. A filtered group can contain just one of the three shared skills.
export const packages: SkillPackage[] = [haPackage, ...groups.flatMap(group => {
  const options: SkillPackage[] = []
  if (group.bundle) {
    const { file, label } = group.bundle
    options.push({ file, label, href: downloadUrl(group, file), ids: group.items.map(item => item.id) })
  }
  if (!group.bundle?.shared) {
    for (const skill of group.items) {
      const file = skill.id + '.zip'
      options.push({
        file, label: skill.name, href: downloadUrl(group, file), ids: [skill.id],
        folder: skill.id === 'matt-workflow' ? 'matt-workflow/skills/' : undefined,
      })
    }
  }
  return options
})]

export function packageFor(group: CatalogGroup, skill: CatalogSkill): SkillPackage {
  const file = group.bundle?.shared ? group.bundle.file : skill.id + '.zip'
  return packages.find(item => item.file === file)!
}

export function promptFor(skill: CatalogSkill, prefix: string) {
  return prefix + (skill.invoke ?? skill.id) + ' ' + skill.example
}
