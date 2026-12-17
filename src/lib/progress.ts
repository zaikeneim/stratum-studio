// Academy progress (Stratum 3.0 §8.6, WP-4.1). Saved in the workspace by `progress.rs`, never in the bundled content.

export type LessonStatus = "not_started" | "in_progress" | "completed" | "practically_validated" | "needs_review";

export interface ProgressEntry {
  status: LessonStatus;
  /** Lab report id backing "practically_validated". */
  evidence?: string;
  updated: string;
}

export type Progress = Record<string, ProgressEntry>;

export const STATUS_LABEL: Record<LessonStatus, string> = {
  not_started: "Non iniziata",
  in_progress: "In corso",
  completed: "Completata",
  practically_validated: "Validata in pratica",
  needs_review: "Da rivedere",
};

/** Text plus colour, so the status does not rely on colour alone. */
export const STATUS_STYLE: Record<LessonStatus, string> = {
  not_started: "bg-stone-100 text-stone-700",
  in_progress: "bg-sky-100 text-sky-900",
  completed: "bg-emerald-100 text-emerald-900",
  practically_validated: "bg-teal-700 text-white",
  needs_review: "bg-amber-100 text-amber-900",
};

export const statusOf = (progress: Progress, lesson: string): LessonStatus => progress[lesson]?.status ?? "not_started";

/** Counts for a set of lessons: done means completed or practically validated. */
export function summarize(progress: Progress, lessons: string[]): { total: number; done: number; validated: number; review: number } {
  const statuses = lessons.map((id) => statusOf(progress, id));
  return {
    total: lessons.length,
    done: statuses.filter((s) => s === "completed" || s === "practically_validated").length,
    validated: statuses.filter((s) => s === "practically_validated").length,
    review: statuses.filter((s) => s === "needs_review").length,
  };
}
