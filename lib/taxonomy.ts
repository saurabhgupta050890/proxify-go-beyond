import skillsJson from "@/skills.json";

interface RawTaxonomySkill {
  id: number;
  name: string;
  parent_id: number | null;
}

export interface TaxonomySkill {
  id: number;
  name: string;
  parent_id: number | null;
  parentName: string | null;
}

const rawSkills = skillsJson as RawTaxonomySkill[];

const byId = new Map<number, RawTaxonomySkill>();
for (const item of rawSkills) {
  byId.set(item.id, item);
}

const enrichedSkills: TaxonomySkill[] = rawSkills.map((item) => ({
  id: item.id,
  name: item.name,
  parent_id: item.parent_id,
  parentName: item.parent_id !== null ? (byId.get(item.parent_id)?.name ?? null) : null,
}));

const byNormalizedName = new Map<string, TaxonomySkill>();
for (const skill of enrichedSkills) {
  byNormalizedName.set(skill.name.trim().toLowerCase(), skill);
}

export function getTaxonomySkills(): TaxonomySkill[] {
  return enrichedSkills;
}

export function findTaxonomySkillByName(name: string): TaxonomySkill | null {
  return byNormalizedName.get(name.trim().toLowerCase()) ?? null;
}

export function findTaxonomySkillById(id: number): TaxonomySkill | null {
  const found = byId.get(id);
  if (!found) return null;
  return byNormalizedName.get(found.name.trim().toLowerCase()) ?? null;
}

export function getChildSkills(parentId: number): TaxonomySkill[] {
  return enrichedSkills.filter((skill) => skill.parent_id === parentId);
}

export function getRelatedSkills(skillId: number): TaxonomySkill[] {
  const current = findTaxonomySkillById(skillId);
  if (!current) return [];

  const related: TaxonomySkill[] = [];
  if (current.parent_id !== null) {
    const parent = findTaxonomySkillById(current.parent_id);
    if (parent) related.push(parent);
    for (const sibling of getChildSkills(current.parent_id)) {
      if (sibling.id !== current.id) related.push(sibling);
    }
  }
  for (const child of getChildSkills(current.id)) {
    related.push(child);
  }
  return related;
}
