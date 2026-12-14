// Mirrors src-tauri/src/lab.rs, plus pure helpers for the Lab area.

export interface Stage {
  id: string;
  title: string;
  description: string;
  apply: string[];
  wait: string[];
  expect: string[];
}
export interface Lab {
  id: string;
  title: string;
  summary: string;
  level: string;
  duration: string;
  tech: string[];
  procedures: string[];
  images: string[];
  stages: Stage[];
  checks: { id: string; title: string }[];
  diagnose: { title: string; args: string[] }[];
  guide: string;
}
export interface CheckResult {
  id: string;
  title: string;
  passed: boolean;
  output: string;
}
export interface StageResult {
  stage: string;
  passed: boolean;
  checks: CheckResult[];
  error: string | null;
}
export interface Doctor {
  kind: string | null;
  kubectl: string | null;
  docker: string | null;
  daemon: boolean;
  cluster: boolean;
  problems: string[];
}

/** Lab can run only with every tool present and the Docker daemon up. */
export const ready = (d: Doctor | null) => !!d && d.problems.length === 0;

/** Stage the user should run next, given the results so far; null when all passed. */
export function nextStage(lab: Lab, results: Record<string, StageResult>): string | null {
  for (const s of lab.stages) if (!results[s.id]?.passed) return s.id;
  return null;
}

/** A full run validates the procedures only if every stage passed. */
export function validated(lab: Lab, results: StageResult[]): boolean {
  return results.length === lab.stages.length && results.every((r) => r.passed);
}

/** The diagnosis command as the user would type it in their own terminal. */
export function commandLine(args: string[], namespace: string): string {
  const quote = (a: string) => (/[\s{}'"$|]/.test(a) ? `'${a.replace(/'/g, "'\\''")}'` : a);
  return ["kubectl", "-n", namespace, ...args.map(quote)].join(" ");
}

/** Keeps the console bounded: the last `max` lines. */
export function appendLog(lines: string[], line: string, max = 400): string[] {
  const next = [...lines, line];
  return next.length > max ? next.slice(next.length - max) : next;
}
