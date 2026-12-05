"use client";

import * as React from "react";
import {
  FileTextIcon,
  FileUpIcon,
  ListPlusIcon,
  PlusIcon,
  SparklesIcon,
  XIcon,
} from "lucide-react";

import { useAgentJobs } from "@/components/agent-jobs-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import { type TaxonomySkill } from "@/lib/taxonomy";
import {
  type AgentJob,
  DEFAULT_SKILL_LEVEL,
  SKILL_LEVEL_ITEMS,
  type SkillEntry,
  type SkillLevel,
  normalizeSkillLevel,
} from "@/lib/types";

interface AddSkillsPanelProps {
  taxonomy: TaxonomySkill[];
  onSkillsChanged: (skills: SkillEntry[]) => void;
}

const MANUAL_LEVEL_ITEMS = [
  { value: "default", label: "Default (3 · Intermediate)" },
  ...SKILL_LEVEL_ITEMS,
];

const ACCEPTED_RESUME_EXTENSIONS = [".pdf", ".doc", ".docx", ".md", ".txt"];

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AddSkillsPanel({
  taxonomy,
  onSkillsChanged,
}: AddSkillsPanelProps) {
  const { trackJob } = useAgentJobs();

  // Manual tab state
  const [selectedSkill, setSelectedSkill] =
    React.useState<TaxonomySkill | null>(null);
  const [skillQuery, setSkillQuery] = React.useState("");
  const [selectedLevel, setSelectedLevel] = React.useState<string>("default");
  const [manualSubmitting, setManualSubmitting] = React.useState(false);
  const [manualError, setManualError] = React.useState<string | null>(null);

  // Text tab state
  const [textInput, setTextInput] = React.useState("");
  const [textSubmitting, setTextSubmitting] = React.useState(false);
  const [textError, setTextError] = React.useState<string | null>(null);

  // Resume upload tab state
  const [resumeFile, setResumeFile] = React.useState<File | null>(null);
  const [resumeSubmitting, setResumeSubmitting] = React.useState(false);
  const [resumeError, setResumeError] = React.useState<string | null>(null);
  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const handleAddManualSkill = async (event: React.FormEvent) => {
    event.preventDefault();
    const skillName = (selectedSkill?.name ?? skillQuery).trim();
    if (!skillName) {
      setManualError("Select a skill from the list or type a skill name.");
      return;
    }

    const resolvedLevel: SkillLevel =
      selectedLevel === "default"
        ? DEFAULT_SKILL_LEVEL
        : normalizeSkillLevel(selectedLevel);

    setManualSubmitting(true);
    setManualError(null);
    try {
      const res = await fetch("/api/skills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: skillName,
          level: resolvedLevel,
        }),
      });
      const data = (await res.json()) as {
        skills?: SkillEntry[];
        error?: string;
      };
      if (!res.ok || !data.skills) {
        setManualError(data.error ?? "Failed to add skill.");
        return;
      }

      onSkillsChanged(data.skills);
      setSelectedSkill(null);
      setSkillQuery("");
      setSelectedLevel("default");
      toast.add({
        title: "Skill saved",
        description: `${skillName} added to your skill rubric.`,
        type: "success",
      });
    } catch {
      setManualError("Network error while saving skill.");
    } finally {
      setManualSubmitting(false);
    }
  };

  const handleExtractText = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!textInput.trim()) {
      setTextError("Paste your resume text or describe your skills first.");
      return;
    }

    setTextSubmitting(true);
    setTextError(null);
    try {
      const res = await fetch("/api/skills/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: "text", text: textInput.trim() }),
      });
      const data = (await res.json()) as { job?: AgentJob; error?: string };
      if (!res.ok || !data.job) {
        setTextError(data.error ?? "Could not start text extraction agent.");
        return;
      }
      trackJob(data.job);
      setTextInput("");
    } catch {
      setTextError("Network error while queuing text extraction.");
    } finally {
      setTextSubmitting(false);
    }
  };

  const handleSelectFile = (file: File | null) => {
    setResumeError(null);
    if (!file) {
      setResumeFile(null);
      return;
    }
    const lower = file.name.toLowerCase();
    const valid = ACCEPTED_RESUME_EXTENSIONS.some((ext) => lower.endsWith(ext));
    if (!valid) {
      setResumeError(
        "Unsupported format. Please upload .pdf, .doc, .docx, .md, or .txt."
      );
      setResumeFile(null);
      return;
    }
    setResumeFile(file);
  };

  const handleUploadResume = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!resumeFile) {
      setResumeError("Choose a resume file to upload.");
      return;
    }

    setResumeSubmitting(true);
    setResumeError(null);
    try {
      const formData = new FormData();
      formData.append("file", resumeFile);

      const res = await fetch("/api/skills/extract", {
        method: "POST",
        body: formData,
      });
      const data = (await res.json()) as { job?: AgentJob; error?: string };
      if (!res.ok || !data.job) {
        setResumeError(data.error ?? "Could not start resume extraction agent.");
        return;
      }

      trackJob(data.job);
      setResumeFile(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    } catch {
      setResumeError("Network error while uploading resume.");
    } finally {
      setResumeSubmitting(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-xl">Add Skills</CardTitle>
      </CardHeader>
      <CardContent>
        <Tabs defaultValue="manual" className="gap-4">
          <TabsList className="h-10 w-full">
            <TabsTrigger value="manual" className="text-sm">
              <ListPlusIcon data-icon="inline-start" />
              Autocomplete
            </TabsTrigger>
            <TabsTrigger value="text" className="text-sm">
              <FileTextIcon data-icon="inline-start" />
              Text / Paste
            </TabsTrigger>
            <TabsTrigger value="resume" className="text-sm">
              <FileUpIcon data-icon="inline-start" />
              Resume
            </TabsTrigger>
          </TabsList>

          <TabsContent value="manual">
            <form onSubmit={handleAddManualSkill} className="flex flex-col gap-4">
              <FieldGroup>
                <Field data-invalid={Boolean(manualError) || undefined}>
                  <FieldLabel htmlFor="skill-autocomplete">Skill</FieldLabel>
                  <Combobox
                    items={taxonomy}
                    value={selectedSkill}
                    onValueChange={(val) => {
                      setSelectedSkill(val);
                      if (val) setSkillQuery(val.name);
                      if (manualError) setManualError(null);
                    }}
                    inputValue={skillQuery}
                    onInputValueChange={(val) => {
                      setSkillQuery(val);
                      if (selectedSkill && val !== selectedSkill.name) {
                        setSelectedSkill(null);
                      }
                      if (manualError) setManualError(null);
                    }}
                    itemToStringLabel={(item) => item.name}
                    itemToStringValue={(item) => String(item.id)}
                  >
                    <ComboboxInput
                      id="skill-autocomplete"
                      placeholder="Search skills.json (e.g., TypeScript, Rust, AWS)..."
                      showClear={Boolean(skillQuery)}
                      className="w-full"
                    />
                    <ComboboxContent>
                      <ComboboxEmpty>
                        No match — click Add Skill to add &ldquo;
                        {skillQuery.trim()}&rdquo;.
                      </ComboboxEmpty>
                      <ComboboxList>
                        {(skill: TaxonomySkill) => (
                          <ComboboxItem key={skill.id} value={skill}>
                            <div className="flex flex-1 items-center justify-between gap-2">
                              <span className="text-sm">{skill.name}</span>
                              {skill.parentName && (
                                <Badge variant="outline">
                                  {skill.parentName}
                                </Badge>
                              )}
                            </div>
                          </ComboboxItem>
                        )}
                      </ComboboxList>
                    </ComboboxContent>
                  </Combobox>
                  {manualError && <FieldError>{manualError}</FieldError>}
                </Field>

                <Field>
                  <FieldLabel htmlFor="manual-skill-level">
                    Proficiency Level{" "}
                    <span className="font-normal text-muted-foreground">
                      (optional)
                    </span>
                  </FieldLabel>
                  <Select
                    items={MANUAL_LEVEL_ITEMS}
                    value={selectedLevel}
                    onValueChange={(val) => {
                      if (val) setSelectedLevel(val);
                    }}
                  >
                    <SelectTrigger id="manual-skill-level" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {MANUAL_LEVEL_ITEMS.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </FieldGroup>

              <Button type="submit" disabled={manualSubmitting}>
                {manualSubmitting ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <PlusIcon data-icon="inline-start" />
                )}
                Add Skill to Rubric
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="text">
            <form onSubmit={handleExtractText} className="flex flex-col gap-4">
              <FieldGroup>
                <Field data-invalid={Boolean(textError) || undefined}>
                  <FieldLabel htmlFor="skills-text-input">
                    Skill Description or Pasted Resume
                  </FieldLabel>
                  <Textarea
                    id="skills-text-input"
                    rows={6}
                    value={textInput}
                    onChange={(e) => {
                      setTextInput(e.target.value);
                      if (textError) setTextError(null);
                    }}
                    placeholder="e.g., 4 years building React.js and TypeScript apps with Node.js APIs and PostgreSQL. Familiar with Docker and AWS..."
                    aria-invalid={Boolean(textError) || undefined}
                    disabled={textSubmitting}
                  />
                  {textError && <FieldError>{textError}</FieldError>}
                </Field>
              </FieldGroup>

              <Button type="submit" disabled={textSubmitting}>
                {textSubmitting ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <SparklesIcon data-icon="inline-start" />
                )}
                Extract Skills with Agent
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="resume">
            <form onSubmit={handleUploadResume} className="flex flex-col gap-4">
              <FieldGroup>
                <Field data-invalid={Boolean(resumeError) || undefined}>
                  <FieldLabel htmlFor="resume-file-input">
                    Upload Resume Document
                  </FieldLabel>

                  <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed bg-muted/30 p-5 text-center">
                    <FileUpIcon className="size-6 text-muted-foreground" />
                    <div className="flex flex-col gap-1">
                      <p className="text-base font-medium">
                        Select a resume file
                      </p>
                      <p className="text-sm text-muted-foreground">
                        .pdf, .doc, .docx, .md, or .txt (max 10 MB)
                      </p>
                    </div>
                    <input
                      ref={fileInputRef}
                      id="resume-file-input"
                      type="file"
                      accept=".pdf,.doc,.docx,.md,.txt"
                      className="sr-only"
                      onChange={(e) =>
                        handleSelectFile(e.target.files?.[0] ?? null)
                      }
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => fileInputRef.current?.click()}
                      disabled={resumeSubmitting}
                    >
                      Choose File
                    </Button>
                  </div>

                  {resumeFile && (
                    <div className="flex items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-sm">
                      <div className="flex min-w-0 items-center gap-2">
                        <FileTextIcon className="size-4 shrink-0 text-muted-foreground" />
                        <span className="truncate font-medium">
                          {resumeFile.name}
                        </span>
                        <Badge variant="secondary">
                          {formatFileSize(resumeFile.size)}
                        </Badge>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Remove selected file"
                        onClick={() => {
                          setResumeFile(null);
                          if (fileInputRef.current) {
                            fileInputRef.current.value = "";
                          }
                        }}
                      >
                        <XIcon />
                      </Button>
                    </div>
                  )}

                  {resumeError && <FieldError>{resumeError}</FieldError>}
                </Field>
              </FieldGroup>

              <Button
                type="submit"
                disabled={resumeSubmitting || !resumeFile}
              >
                {resumeSubmitting ? (
                  <Spinner data-icon="inline-start" />
                ) : (
                  <SparklesIcon data-icon="inline-start" />
                )}
                Upload &amp; Extract Skills
              </Button>
            </form>
          </TabsContent>
        </Tabs>
      </CardContent>
    </Card>
  );
}
