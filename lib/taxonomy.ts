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

/**
 * Common real-world aliases mapped to exact canonical names in skills.json.
 * Keys must be lowercase with single spaces.
 */
export const SKILL_ALIASES: Record<string, string> = {
  react: "React.js",
  reactjs: "React.js",
  "react js": "React.js",
  node: "Node.js",
  nodejs: "Node.js",
  "node js": "Node.js",
  next: "Next.js",
  nextjs: "Next.js",
  "next js": "Next.js",
  vue: "Vue.js",
  vuejs: "Vue.js",
  "vue js": "Vue.js",
  express: "Express.js",
  expressjs: "Express.js",
  "express js": "Express.js",
  nest: "Nest.js",
  nestjs: "Nest.js",
  "nest js": "Nest.js",
  postgres: "PostgreSQL",
  psql: "PostgreSQL",
  postgre: "PostgreSQL",
  mongo: "MongoDB",
  mongodb: "MongoDB",
  k8s: "Kubernetes",
  kube: "Kubernetes",
  go: "Golang",
  "go lang": "Golang",
  "go language": "Golang",
  gcp: "Google Cloud",
  "google cloud platform": "Google Cloud",
  "amazon web services": "AWS",
  s3: "AWS S3",
  "amazon s3": "AWS S3",
  lambda: "AWS Lambda",
  "amazon lambda": "AWS Lambda",
  "tailwind css": "Tailwind",
  tailwindcss: "Tailwind",
  ts: "TypeScript",
  js: "JavaScript",
  ecmascript: "JavaScript",
  es6: "JavaScript",
  esnext: "JavaScript",
  dotnet: ".NET",
  "dot net": ".NET",
  "microsoft .net": ".NET",
  "dotnet core": ".NET Core",
  ".net core": ".NET Core",
  "asp.net core": ".NET Core",
  "aspnet core": ".NET Core",
  csharp: "C#",
  "c sharp": "C#",
  cpp: "C++",
  "c plus plus": "C++",
  rest: "REST API",
  restful: "REST API",
  "restful api": "REST API",
  "rest apis": "REST API",
  "restful apis": "REST API",
  ml: "Machine Learning",
  "power bi": "Microsoft Power BI",
  powerbi: "Microsoft Power BI",
  "power platform": "Microsoft Power Platform",
  "ms sql": "MSSQL",
  "sql server": "MSSQL",
  "microsoft sql server": "MSSQL",
  tsql: "MSSQL",
  "t-sql": "MSSQL",
  "github action": "GitHub Actions",
  "gh actions": "GitHub Actions",
  spring: "Spring Boot",
  springboot: "Spring Boot",
  "react-native": "React Native",
  html5: "HTML",
  css3: "CSS",
  shell: "Bash",
  "bash scripting": "Bash",
  "shell scripting": "Bash",
  "microsoft 365": "MS 365",
  "office 365": "MS 365",
  o365: "MS 365",
  m365: "MS 365",
  openai: "OpenAI API",
  "openai apis": "OpenAI API",
  copilot: "GitHub Copilot",
  "quality assurance": "QA",
  "software qa": "QA",
  "automated testing": "Automation Testing",
  "test automation": "Automation Testing",
  "agile methodology": "Agile",
  "agile methodologies": "Agile",
  "scrum master": "Scrum",
  "scrum framework": "Scrum",
  pm: "Project Management",
  "project management": "Project Management",
  "fast api": "FastAPI",
  "gitlab ci": "GitLab",
  "gitlab ci/cd": "GitLab",
  "azure devops services": "Azure DevOps",
  ado: "Azure DevOps",
  "data analysis": "Data Analytics",
  "artificial intelligence": "AI",
  "retrieval augmented generation": "RAG",
  "retrieval-augmented generation": "RAG",
};

function cleanSkillWhitespace(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

function matchTaxonomyDirectOrAlias(cleaned: string): TaxonomySkill | null {
  const direct = findTaxonomySkillByName(cleaned);
  if (direct) return direct;

  const aliasTarget = SKILL_ALIASES[cleaned.toLowerCase()];
  if (aliasTarget) {
    return findTaxonomySkillByName(aliasTarget);
  }
  return null;
}

/**
 * Resolves a raw skill string to its canonical skills.json entry (via exact
 * match, curated alias, or version-stripped match). Returns the cleaned raw
 * name with `taxonomyMatch: null` when the skill sits outside skills.json.
 */
export function resolveCanonicalSkillName(rawName: string): {
  canonicalName: string;
  taxonomyMatch: TaxonomySkill | null;
} {
  const cleaned = cleanSkillWhitespace(rawName);
  if (!cleaned) {
    return { canonicalName: "", taxonomyMatch: null };
  }

  const directMatch = matchTaxonomyDirectOrAlias(cleaned);
  if (directMatch) {
    return { canonicalName: directMatch.name, taxonomyMatch: directMatch };
  }

  // Strip trailing version numbers (e.g. "React 18", "PostgreSQL 15", "Python 3.11")
  // only after direct matching so skills like "MS 365" stay intact.
  const withoutVersion = cleaned.replace(/\s+v?\d+(?:\.\d+)*$/i, "").trim();
  if (withoutVersion && withoutVersion !== cleaned) {
    const versionStrippedMatch = matchTaxonomyDirectOrAlias(withoutVersion);
    if (versionStrippedMatch) {
      return {
        canonicalName: versionStrippedMatch.name,
        taxonomyMatch: versionStrippedMatch,
      };
    }
  }

  return { canonicalName: cleaned, taxonomyMatch: null };
}

/**
 * Validates that an enrichment parent suggestion for an out-of-taxonomy skill
 * resolves to a real entry in skills.json.
 */
export function resolveEnrichedParentName(
  candidateParent: string | null | undefined
): string | null {
  if (!candidateParent || !candidateParent.trim()) return null;
  const { taxonomyMatch } = resolveCanonicalSkillName(candidateParent);
  return taxonomyMatch?.name ?? null;
}

/**
 * Compact serialization of the 100-skill taxonomy graph for LLM prompts.
 */
export function formatTaxonomyForPrompt(): string {
  return enrichedSkills
    .map((skill) =>
      skill.parentName
        ? `${skill.name} (parent: ${skill.parentName})`
        : skill.name
    )
    .join(", ");
}
