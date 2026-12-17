// Extended lesson metadata (SPEC 3.0 §7.1, §8.2, §8.4). Validated in Rust (`doc.rs`); this module only
// reads it defensively, so a lesson written before 2.5 (no metadata) shows nothing rather than failing.

export const SKILL_LEVEL_LABEL: Record<string, string> = {
  L1: "L1 · Fundamentals",
  L2: "L2 · Practitioner",
  L3: "L3 · Production Engineer",
  L4: "L4 · Technical Owner",
};

export const DIATAXIS_LABEL: Record<string, string> = {
  tutorial: "Tutorial",
  explanation: "Spiegazione",
  "how-to": "Guida pratica",
  reference: "Riferimento",
  troubleshooting: "Troubleshooting",
  "incident-response": "Incident response",
  lab: "Engineering Lab",
  "production-readiness": "Production readiness",
  "disaster-recovery": "Disaster recovery",
};

export interface QuizQuestion {
  question: string;
  options: string[];
  answer: number;
  explanation: string;
}

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : []);

export interface LessonMeta {
  skillLevel?: string;
  diataxis?: string;
  prerequisites: string[];
  objectives: string[];
  compatibleVersions: string[];
  lastReviewed?: string;
  quiz: QuizQuestion[];
}

export function lessonMeta(meta: Record<string, unknown>): LessonMeta {
  const quiz = Array.isArray(meta.quiz)
    ? meta.quiz.flatMap((q): QuizQuestion[] => {
        if (!q || typeof q !== "object") return [];
        const { question, options, answer, explanation } = q as Record<string, unknown>;
        const opts = strings(options);
        if (typeof question !== "string" || typeof explanation !== "string" || typeof answer !== "number" || answer < 0 || answer >= opts.length) return [];
        return [{ question, options: opts, answer, explanation }];
      })
    : [];
  return {
    skillLevel: typeof meta.skill_level === "string" ? meta.skill_level : undefined,
    diataxis: typeof meta.diataxis === "string" ? meta.diataxis : undefined,
    prerequisites: strings(meta.prerequisites),
    objectives: strings(meta.objectives),
    compatibleVersions: strings(meta.compatible_versions),
    lastReviewed: typeof meta.last_reviewed === "string" ? meta.last_reviewed : undefined,
    quiz,
  };
}

export interface LessonFilter {
  skillLevel: string;
  diataxis: string;
}

/** Track page filters; an empty value means "all". */
export function filterLessons<T extends { meta: Record<string, unknown> }>(lessons: T[], f: LessonFilter): T[] {
  return lessons.filter((l) => (!f.skillLevel || l.meta.skill_level === f.skillLevel) && (!f.diataxis || l.meta.diataxis === f.diataxis));
}
