import { save } from "@tauri-apps/plugin-dialog";
import { useEffect, useMemo, useState } from "react";
import { api, errorText } from "../api";
import { ASSET_TYPE_LABEL, CRITICALITY_LABEL, EVIDENCE_LABEL, localToday, RISK_STATUS_LABEL, type EditableKind } from "../lib/editor";
import { dashboard, dependencies, dependents, EMPTY_INVENTORY_FILTER, filterAssets, isOpenRisk, owners, reach, riskLevel, riskScore } from "../lib/inventory";
import type { Doc, DocKind, Summary } from "../types";
import { CriticalityBadge, DocView, EvidenceBadge } from "./DocView";

interface Props {
  selected: string | null;
  onSelect: (id: string) => void;
  onOpen: (id: string) => void;
  onEdit: (kind: EditableKind, doc: Doc | undefined, existingIds: string[]) => void;
  onImport: (kind: DocKind) => void;
  refresh: unknown;
  onCommands?: (assetId: string) => void;
}

function useKind(kind: DocKind, refresh: unknown): Summary[] {
  const [docs, setDocs] = useState<Summary[]>([]);
  useEffect(() => {
    api.docList(kind).then(setDocs, () => setDocs([]));
  }, [kind, refresh]);
  return docs;
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-lg border border-stone-200 bg-white px-4 py-2.5">
      <div className="text-xs text-stone-500">{label}</div>
      <div className={`text-xl font-semibold tabular-nums ${tone ?? ""}`}>{value}</div>
    </div>
  );
}

function AssetLink({ id, assets, onSelect, extra }: { id: string; assets: Summary[]; onSelect: (id: string) => void; extra?: React.ReactNode }) {
  const a = assets.find((x) => x.id === id);
  return (
    <li>
      <button onClick={() => onSelect(id)} title={id} className="flex w-full items-center gap-2 rounded px-2 py-1 text-left text-sm hover:bg-stone-100">
        {a && <CriticalityBadge value={a.meta.criticality} />}
        <span className="min-w-0 truncate">{a?.title ?? id}</span>
        {extra && <span className="ml-auto shrink-0 text-xs text-stone-500">{extra}</span>}
      </button>
    </li>
  );
}

function Relations({ id, assets, risks, onSelect, onOpen }: { id: string; assets: Summary[]; risks: Summary[]; onSelect: (id: string) => void; onOpen: (id: string) => void }) {
  const needs = dependencies(assets, id);
  const usedBy = dependents(assets, id);
  const impact = reach(assets, id, "up");
  const linkedRisks = risks.filter((r) => Array.isArray(r.meta.assets) && r.meta.assets.includes(id));
  const box = "rounded-lg border border-stone-200 bg-white p-4";
  const title = "mb-2 text-xs font-semibold tracking-wide text-stone-500 uppercase";
  return (
    <div className="mt-6 grid max-w-3xl grid-cols-2 gap-4" data-testid="relations">
      <section className={box}>
        <h2 className={title}>Dipende da ({needs.length})</h2>
        {needs.length ? <ul>{needs.map((d) => <AssetLink key={d} id={d} assets={assets} onSelect={onSelect} />)}</ul> : <p className="text-sm text-stone-500">Nessuna dipendenza dichiarata.</p>}
      </section>
      <section className={box}>
        <h2 className={title}>Usato da ({usedBy.length})</h2>
        {usedBy.length ? <ul>{usedBy.map((d) => <AssetLink key={d} id={d} assets={assets} onSelect={onSelect} />)}</ul> : <p className="text-sm text-stone-500">Nessun asset dipende da questo.</p>}
      </section>
      <section className={`${box} col-span-2`}>
        <h2 className={title}>Impatto se non disponibile ({impact.length})</h2>
        {impact.length ? (
          <ul>{impact.map((x) => <AssetLink key={x.id} id={x.id} assets={assets} onSelect={onSelect} extra={x.depth === 1 ? "diretto" : `${x.depth} livelli`} />)}</ul>
        ) : (
          <p className="text-sm text-stone-500">Nessun altro asset coinvolto.</p>
        )}
      </section>
      {linkedRisks.length > 0 && (
        <section className={`${box} col-span-2`}>
          <h2 className={title}>Rischi collegati</h2>
          <ul>
            {linkedRisks.map((r) => (
              <li key={r.id}>
                <button onClick={() => onOpen(r.id)} className="flex w-full gap-2 rounded px-2 py-1 text-left text-sm hover:bg-stone-100">
                  <span className="font-mono text-xs">{r.id}</span>
                  {r.title}
                  <span className="ml-auto text-xs text-stone-500">{RISK_STATUS_LABEL[String(r.meta.status)]} · {riskScore(r.meta)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function Inventory({ selected, onSelect, onOpen, onEdit, onImport, refresh, onCommands }: Props) {
  const assets = useKind("asset", refresh);
  const risks = useKind("risk", refresh);
  const [filter, setFilter] = useState(EMPTY_INVENTORY_FILTER);
  const [message, setMessage] = useState<string | null>(null);
  const visible = useMemo(() => filterAssets(assets, filter), [assets, filter]);
  const stats = useMemo(() => dashboard(assets, risks), [assets, risks]);
  const set = (k: keyof typeof filter) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setFilter({ ...filter, [k]: e.target.value });
  const select = "min-w-0 flex-1 rounded border border-stone-300 bg-white px-2 py-1 text-sm";

  const exportCsv = async () => {
    const path = await save({ title: "Esporta inventario", defaultPath: `inventario-${localToday()}.csv`, filters: [{ name: "CSV", extensions: ["csv"] }] });
    if (!path) return;
    api.inventoryExportCsv(path).then((n) => setMessage(`${n} asset esportati in ${path}`), (e) => setMessage(errorText(e)));
  };

  return (
    <div className="flex h-full flex-col">
      <header className="border-b border-stone-200 bg-stone-50 px-6 py-4">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-semibold">Asset Inventory</h1>
          <div className="flex gap-2 text-sm">
            <button onClick={() => onImport("asset")} className="rounded border border-stone-300 bg-white px-3 py-1 hover:border-teal-600">Importa / Template…</button>
            <button onClick={exportCsv} disabled={assets.length === 0} className="rounded border border-stone-300 bg-white px-3 py-1 hover:border-teal-600 disabled:opacity-40">Esporta CSV…</button>
            <button onClick={() => onEdit("asset", undefined, assets.map((a) => a.id))} className="rounded bg-teal-700 px-3 py-1 font-medium text-white hover:bg-teal-800">+ Nuovo asset</button>
          </div>
        </div>
        {message && <p className="mt-2 text-sm break-all text-stone-700">{message}</p>}
        <div className="mt-3 grid grid-cols-5 gap-3" data-testid="dashboard">
          <Stat label="Asset censiti" value={stats.total} />
          <Stat label="Da verificare" value={stats.toVerify} tone={stats.toVerify ? "text-amber-700" : ""} />
          <Stat label="Senza team" value={stats.withoutOwner} tone={stats.withoutOwner ? "text-amber-700" : ""} />
          <Stat label="Backup senza restore test" value={stats.untestedBackups.length} tone={stats.untestedBackups.length ? "text-red-700" : ""} />
          <Stat label="Rischi aperti" value={stats.openRisks} tone={stats.openRisks ? "text-red-700" : ""} />
        </div>
        {stats.byType.length > 0 && (
          <p className="mt-2 text-xs text-stone-500">{stats.byType.map(([t, n]) => `${ASSET_TYPE_LABEL[t] ?? t} ${n}`).join(" · ")}</p>
        )}
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-96 shrink-0 flex-col border-r border-stone-200 bg-white">
          <div className="space-y-2 border-b border-stone-200 p-3">
            <input placeholder="Filtra per nome o id" value={filter.text} onChange={set("text")} className="w-full rounded border border-stone-300 px-2 py-1 text-sm" />
            <div className="flex gap-2">
              <select value={filter.type} onChange={set("type")} className={select} aria-label="Tipo">
                <option value="">Ogni tipo</option>
                {Object.entries(ASSET_TYPE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <select value={filter.criticality} onChange={set("criticality")} className={select} aria-label="Criticità">
                <option value="">Ogni criticità</option>
                {Object.entries(CRITICALITY_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
            <div className="flex gap-2">
              <select value={filter.evidence} onChange={set("evidence")} className={select} aria-label="Evidenza">
                <option value="">Ogni evidenza</option>
                {Object.entries(EVIDENCE_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
              <select value={filter.owner} onChange={set("owner")} className={select} aria-label="Team">
                <option value="">Ogni team</option>
                {owners(assets).map((o) => <option key={o} value={o}>{o}</option>)}
              </select>
            </div>
          </div>
          <div className="px-4 py-2 text-xs text-stone-500">{visible.length} di {assets.length} asset</div>
          <ul className="flex-1 overflow-y-auto">
            {visible.map((a) => (
              <li key={a.id}>
                <button onClick={() => onSelect(a.id)} className={`block w-full px-4 py-2 text-left text-sm ${a.id === selected ? "bg-teal-50 text-teal-900" : "hover:bg-stone-100"}`}>
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{a.title}</span>
                    <span className="ml-auto text-xs text-stone-500">{String(a.meta.owner_team ?? "—")}</span>
                  </div>
                  <div className="mt-1 flex gap-1.5">
                    <CriticalityBadge value={a.meta.criticality} />
                    <span className="text-xs text-stone-500">{ASSET_TYPE_LABEL[String(a.meta.asset_type)]}</span>
                    {a.meta.evidence === "to-verify" && <EvidenceBadge value="to-verify" />}
                  </div>
                </button>
              </li>
            ))}
          </ul>
        </aside>
        <main className="flex-1 overflow-y-auto">
          {selected && assets.some((a) => a.id === selected) ? (
            <DocView id={selected} onOpen={onOpen} refresh={refresh} onEdit={(d) => onEdit("asset", d, assets.map((a) => a.id))}>
              {onCommands && (
                <button onClick={() => onCommands(selected)} className="mt-6 rounded border border-stone-300 bg-white px-3 py-1 text-sm hover:border-teal-600">
                  Comandi operativi per questo asset →
                </button>
              )}
              <Relations id={selected} assets={assets} risks={risks} onSelect={onSelect} onOpen={onOpen} />
            </DocView>
          ) : (
            <p className="p-10 text-stone-500">{assets.length ? "Seleziona un asset." : "Inventario vuoto: crea un asset o importa un CSV."}</p>
          )}
        </main>
      </div>
    </div>
  );
}

const LEVEL_STYLE = { alto: "bg-red-100 text-red-800", medio: "bg-amber-100 text-amber-900", basso: "bg-stone-200 text-stone-700" };

export function Risks({ selected, onSelect, onOpen, onEdit, onImport, refresh }: Props) {
  const risks = useKind("risk", refresh);
  const assets = useKind("asset", refresh);
  const [showClosed, setShowClosed] = useState(false);
  const visible = risks.filter((r) => showClosed || r.meta.status !== "closed").sort((a, b) => riskScore(b.meta) - riskScore(a.meta) || a.id.localeCompare(b.id));
  const open = risks.filter(isOpenRisk);
  const cell = (p: number, i: number) => open.filter((r) => Number(r.meta.probability) === p && Number(r.meta.impact) === i).length;

  return (
    <div className="flex h-full">
      <aside className="flex w-96 shrink-0 flex-col border-r border-stone-200 bg-white">
        <div className="border-b border-stone-200 p-3">
          <div className="text-xs font-semibold tracking-wide text-stone-500 uppercase">Matrice rischi aperti</div>
          <div className="mt-2 flex gap-2 text-[10px] text-stone-500">
            <div className="flex flex-col justify-between py-1 [writing-mode:vertical-rl] rotate-180">probabilità</div>
            <div className="grid flex-1 grid-cols-5 gap-0.5" data-testid="risk-matrix">
              {[5, 4, 3, 2, 1].flatMap((p) =>
                [1, 2, 3, 4, 5].map((i) => {
                  const n = cell(p, i);
                  const level = riskLevel(p * i);
                  return (
                    <div key={`${p}-${i}`} title={`P${p} × I${i}`} className={`flex h-7 items-center justify-center rounded-sm text-xs font-semibold ${n ? LEVEL_STYLE[level] : "bg-stone-100 text-transparent"}`}>
                      {n || "·"}
                    </div>
                  );
                }),
              )}
            </div>
          </div>
          <div className="mt-1 text-center text-[10px] text-stone-500">impatto →</div>
        </div>
        <div className="flex items-center justify-between px-4 py-2 text-xs text-stone-500">
          <label className="flex items-center gap-1.5">
            <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} /> Mostra chiusi
          </label>
          <span className="flex gap-3">
            <button onClick={() => onImport("risk")} className="text-teal-700 hover:underline">Importa…</button>
            <button onClick={() => onEdit("risk", undefined, risks.map((r) => r.id))} className="text-teal-700 hover:underline">+ Nuovo</button>
          </span>
        </div>
        <ul className="flex-1 overflow-y-auto">
          {visible.map((r) => {
            const score = riskScore(r.meta);
            return (
              <li key={r.id}>
                <button onClick={() => onSelect(r.id)} className={`flex w-full items-center gap-3 px-4 py-2 text-left text-sm ${r.id === selected ? "bg-teal-50" : "hover:bg-stone-100"}`}>
                  <span className={`w-9 shrink-0 rounded py-0.5 text-center text-xs font-semibold ${LEVEL_STYLE[riskLevel(score)]}`}>{score}</span>
                  <span className="min-w-0">
                    <span className="block font-mono text-xs text-stone-500">{r.id} · {RISK_STATUS_LABEL[String(r.meta.status)]}</span>
                    <span className="block truncate">{r.title}</span>
                  </span>
                </button>
              </li>
            );
          })}
          {visible.length === 0 && <li className="px-4 py-2 text-sm text-stone-500">Nessun rischio registrato.</li>}
        </ul>
      </aside>
      <main className="flex-1 overflow-y-auto">
        {selected && risks.some((r) => r.id === selected) ? (
          <DocView id={selected} onOpen={onOpen} refresh={refresh} onEdit={(d) => onEdit("risk", d, risks.map((r) => r.id))}>
            {(() => {
              const r = risks.find((x) => x.id === selected)!;
              const score = riskScore(r.meta);
              const linked = Array.isArray(r.meta.assets) ? (r.meta.assets as string[]) : [];
              return (
                <div className="mt-6 max-w-3xl rounded-lg border border-stone-200 bg-white p-4">
                  <div className="flex items-center gap-3">
                    <span className={`rounded px-2 py-1 text-sm font-semibold ${LEVEL_STYLE[riskLevel(score)]}`}>Punteggio {score} · {riskLevel(score)}</span>
                    <span className="text-sm text-stone-500">probabilità {String(r.meta.probability)} × impatto {String(r.meta.impact)}</span>
                  </div>
                  <h2 className="mt-4 mb-1 text-xs font-semibold tracking-wide text-stone-500 uppercase">Asset coinvolti</h2>
                  <ul>{linked.map((id) => <AssetLink key={id} id={id} assets={assets} onSelect={onOpen} />)}</ul>
                </div>
              );
            })()}
          </DocView>
        ) : (
          <p className="p-10 text-stone-500">Seleziona un rischio.</p>
        )}
      </main>
    </div>
  );
}
