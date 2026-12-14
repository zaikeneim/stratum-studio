import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api, errorText } from "./api";
import { Academy, Glossary, Issues, Runbook } from "./components/Areas";
import { DocEditor } from "./components/DocEditor";
import { ImportReportDialog } from "./components/ImportReportDialog";
import { SearchPalette } from "./components/SearchPalette";
import { Sidebar, type Area } from "./components/Sidebar";
import { Welcome } from "./components/Welcome";
import type { Doc, DocKind, ImportReport, Status } from "./types";

const AREA_OF: Record<DocKind, Area> = { track: "academy", lesson: "academy", term: "glossary", procedure: "runbook" };

export default function App() {
  const [status, setStatus] = useState<Status | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [area, setArea] = useState<Area>("academy");
  const [selected, setSelected] = useState<string | null>(null);
  const [searching, setSearching] = useState(false);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ kind: "procedure" | "term"; doc?: Doc; existingIds: string[] } | null>(null);

  useEffect(() => {
    api.workspaceStatus().then(setStatus).finally(() => setLoaded(true));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && status && !editing) {
        e.preventDefault();
        setSearching(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [status, editing]);

  const go = (a: Area, id: string | null = null) => {
    setArea(a);
    setSelected(id);
  };

  /** Opens any document by id in the area that owns its kind. */
  const openDoc = (id: string) =>
    api.docGet(id).then((d) => go(AREA_OF[d.kind], id), (e) => setError(errorText(e)));

  const importProcedures = async () => {
    const file = await open({ title: "Importa procedure", filters: [{ name: "Procedure", extensions: ["yaml", "yml", "json"] }] });
    if (typeof file !== "string") return;
    try {
      const [r, s] = await api.proceduresImport(file);
      setStatus(s);
      setReport(r);
    } catch (e) {
      setError(errorText(e));
    }
  };

  if (!loaded) return null;
  if (!status) return <Welcome onOpened={(s) => { setStatus(s); go("academy"); }} />;

  const props = {
    selected,
    onSelect: setSelected,
    onOpen: openDoc,
    onEdit: (kind: "procedure" | "term", doc: Doc | undefined, existingIds: string[]) => setEditing({ kind, doc, existingIds }),
    refresh: status,
  };
  return (
    <div className="flex h-full">
      <Sidebar
        status={status}
        area={area}
        onArea={(a) => go(a)}
        onSearch={() => setSearching(true)}
        onImport={importProcedures}
        onClose={() => api.workspaceClose().then(() => setStatus(null))}
      />
      <div className="relative min-w-0 flex-1">
        {error && (
          <div className="absolute inset-x-0 top-0 z-10 flex justify-between bg-red-50 px-4 py-2 text-sm text-red-800">
            {error}
            <button onClick={() => setError(null)} aria-label="Chiudi errore">✕</button>
          </div>
        )}
        {area === "academy" && <Academy {...props} />}
        {area === "glossary" && <Glossary {...props} />}
        {area === "runbook" && <Runbook {...props} />}
        {area === "issues" && <Issues issues={status.issues} />}
      </div>
      {searching && (
        <SearchPalette
          onClose={() => setSearching(false)}
          onPick={(h) => {
            setSearching(false);
            go(AREA_OF[h.kind], h.id);
          }}
        />
      )}
      {report && <ImportReportDialog report={report} onClose={() => setReport(null)} />}
      {editing && (
        <DocEditor
          {...editing}
          onCancel={() => setEditing(null)}
          onSaved={(id, s) => {
            setEditing(null);
            setStatus(s);
            go(editing.kind === "term" ? "glossary" : "runbook", id);
          }}
        />
      )}
    </div>
  );
}
