import type { Summary } from "../types";

const ids = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);

/** Assets that `id` depends on directly. */
export function dependencies(assets: Summary[], id: string): string[] {
  return ids(assets.find((a) => a.id === id)?.meta.depends_on);
}

/** Assets that depend on `id` directly. */
export function dependents(assets: Summary[], id: string): string[] {
  return assets.filter((a) => ids(a.meta.depends_on).includes(id)).map((a) => a.id);
}

/**
 * Transitive closure from `id` with the distance of each reached asset.
 * "up": what breaks if `id` breaks (dependents). "down": what `id` needs.
 * Cycles are safe: each asset is visited once, at its shortest distance.
 */
export function reach(assets: Summary[], id: string, direction: "up" | "down"): { id: string; depth: number }[] {
  const next = direction === "up" ? (x: string) => dependents(assets, x) : (x: string) => dependencies(assets, x);
  const seen = new Set([id]);
  const out: { id: string; depth: number }[] = [];
  let frontier = [id];
  for (let depth = 1; frontier.length; depth++) {
    const nextFrontier: string[] = [];
    for (const x of frontier) {
      for (const y of next(x)) {
        if (seen.has(y)) continue;
        seen.add(y);
        out.push({ id: y, depth });
        nextFrontier.push(y);
      }
    }
    frontier = nextFrontier;
  }
  return out;
}

export function riskScore(meta: Summary["meta"]): number {
  const p = Number(meta.probability) || 0;
  const i = Number(meta.impact) || 0;
  return p * i;
}

export function riskLevel(score: number): "alto" | "medio" | "basso" {
  return score >= 15 ? "alto" : score >= 8 ? "medio" : "basso";
}

export const isOpenRisk = (r: Summary) => r.meta.status === "open" || r.meta.status === "mitigating";

export interface Dashboard {
  total: number;
  byType: [string, number][];
  toVerify: number;
  withoutOwner: number;
  /** Critical or high-criticality databases and storage with no restore test on record. */
  untestedBackups: string[];
  openRisks: number;
}

export function dashboard(assets: Summary[], risks: Summary[]): Dashboard {
  const byType = new Map<string, number>();
  for (const a of assets) byType.set(String(a.meta.asset_type), (byType.get(String(a.meta.asset_type)) ?? 0) + 1);
  return {
    total: assets.length,
    byType: [...byType].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
    toVerify: assets.filter((a) => a.meta.evidence === "to-verify").length,
    withoutOwner: assets.filter((a) => !a.meta.owner_team).length,
    untestedBackups: assets
      .filter((a) => ["database", "storage"].includes(String(a.meta.asset_type)) && ["high", "critical"].includes(String(a.meta.criticality)) && !a.meta.last_restore_test)
      .map((a) => a.id),
    openRisks: risks.filter(isOpenRisk).length,
  };
}

export interface InventoryFilter {
  type: string;
  criticality: string;
  evidence: string;
  owner: string;
  text: string;
}

export const EMPTY_INVENTORY_FILTER: InventoryFilter = { type: "", criticality: "", evidence: "", owner: "", text: "" };

const CRIT_ORDER = ["critical", "high", "medium", "low"];

export function filterAssets(assets: Summary[], f: InventoryFilter): Summary[] {
  const q = f.text.trim().toLowerCase();
  return assets
    .filter(
      (a) =>
        (!f.type || a.meta.asset_type === f.type) &&
        (!f.criticality || a.meta.criticality === f.criticality) &&
        (!f.evidence || a.meta.evidence === f.evidence) &&
        (!f.owner || a.meta.owner_team === f.owner) &&
        (!q || a.id.includes(q) || a.title.toLowerCase().includes(q)),
    )
    .sort((a, b) => CRIT_ORDER.indexOf(String(a.meta.criticality)) - CRIT_ORDER.indexOf(String(b.meta.criticality)) || a.title.localeCompare(b.title));
}

export function owners(assets: Summary[]): string[] {
  return [...new Set(assets.map((a) => a.meta.owner_team).filter((o): o is string => typeof o === "string"))].sort();
}
