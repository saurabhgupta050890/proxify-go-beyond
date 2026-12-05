import { SkillsWorkspace } from "@/components/skills/skills-workspace";
import { getTaxonomySkills } from "@/lib/taxonomy";

export default function SkillsPage() {
  const taxonomy = getTaxonomySkills();
  return <SkillsWorkspace taxonomy={taxonomy} />;
}
