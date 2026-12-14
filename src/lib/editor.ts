import type { DocKind, Meta, Source } from "../types";

/** Editable fields of procedures and terms. Lists are edited as text. */
export interface Form {
  id: string;
  title: string;
  domain: string;
  category: string;
  risk: string;
  environments: string[];
  validation: string;
  verified_at: string;
  prerequisites: string; // one per line
  rollback: string;
  aliases: string; // comma separated
  tech: string;
  tags: string;
  links: string;
  sources: Source[];
  body: string;
}

const str = (v: unknown) => (typeof v === "string" ? v : "");
const list = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
const splitComma = (s: string) => s.split(",").map((x) => x.trim()).filter(Boolean);
const splitLines = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);

export function formFromMeta(meta: Partial<Meta>, body: string): Form {
  return {
    id: str(meta.id),
    title: str(meta.title),
    domain: str(meta.domain),
    category: str(meta.category) || "triage",
    risk: str(meta.risk) || "read-only",
    environments: meta.environments ? list(meta.environments) : ["lab"],
    validation: str(meta.validation) || "draft",
    verified_at: str(meta.verified_at),
    prerequisites: list(meta.prerequisites).join("\n"),
    rollback: str(meta.rollback),
    aliases: list(meta.aliases).join(", "),
    tech: list(meta.tech).join(", "),
    tags: list(meta.tags).join(", "),
    links: list(meta.links).join(", "),
    sources: (meta.sources ?? []).map((s) => ({ ...s })),
    body,
  };
}

/**
 * Applies the form onto the original frontmatter. Fields the editor does not
 * know are kept untouched; empty optional fields are removed from the file.
 */
export function metaFromForm(kind: DocKind, base: Partial<Meta>, f: Form): Meta {
  const m: Record<string, unknown> = { ...base, id: f.id.trim(), kind, title: f.title.trim() };
  const set = (key: string, value: unknown) => {
    const empty = value === "" || (Array.isArray(value) && value.length === 0);
    if (empty) delete m[key];
    else m[key] = value;
  };
  if (kind === "procedure") {
    set("domain", f.domain.trim());
    set("category", f.category);
    set("risk", f.risk);
    set("environments", f.environments);
    set("validation", f.validation);
    set("prerequisites", splitLines(f.prerequisites));
    set("rollback", f.rollback.trim());
  }
  if (kind === "term") set("aliases", splitComma(f.aliases));
  set("verified_at", f.verified_at.trim());
  set("tech", splitComma(f.tech));
  set("tags", splitComma(f.tags));
  set("links", splitComma(f.links));
  set(
    "sources",
    f.sources
      .map((s) => ({ ...s, title: s.title.trim(), url: s.url?.trim() || undefined }))
      .filter((s) => s.title)
      .map((s) => JSON.parse(JSON.stringify(s)) as Source), // drop undefined keys
  );
  return m as Meta;
}

/** Next free RUN-<CODE>-<NNN> for a domain code, e.g. "K8S". */
export function nextProcedureId(existing: string[], code: string): string {
  const c = code.toUpperCase().replace(/[^A-Z0-9]/g, "") || "GEN";
  const prefix = `RUN-${c}-`;
  const max = existing
    .filter((id) => id.startsWith(prefix))
    .map((id) => Number(id.slice(prefix.length)))
    .filter(Number.isInteger)
    .reduce((a, b) => Math.max(a, b), 0);
  return `${prefix}${String(max + 1).padStart(3, "0")}`;
}

/** Local calendar date, YYYY-MM-DD. */
export function localToday(now = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

/** Slug for new glossary ids: "Persistent Volume" -> "term-persistent-volume". */
export function termId(title: string): string {
  const slug = title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return slug ? `term-${slug}` : "";
}
