import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import { nextTheme, THEME_LABEL, type ThemeMode } from "../lib/theme";
import type { Recent, Status, WorkspaceKind } from "../types";
import { EnvironmentDoctor } from "./EnvironmentDoctor";

interface DemoInfo {
  id: string;
  title: string;
  subtitle: string;
  highlights: string[];
}

export function Welcome({ onOpened, theme, onTheme }: { onOpened: (s: Status) => void; theme: ThemeMode; onTheme: (m: ThemeMode) => void }) {
  const [recent, setRecent] = useState<Recent[]>([]);
  const [demos, setDemos] = useState<DemoInfo[]>([]);
  const [showDoctor, setShowDoctor] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [path, setPath] = useState("");
  const [name, setName] = useState("Personale");
  const [kind, setKind] = useState<WorkspaceKind>("personal");
  const [starter, setStarter] = useState(true);

  useEffect(() => {
    api.workspaceRecent().then(setRecent, () => setRecent([]));
    api.demoList().then(setDemos, () => setDemos([]));
  }, []);

  const run = (p: Promise<Status>) => {
    setError(null);
    p.then(onOpened, (e) => setError(errorText(e)));
  };

  const pickFolder = async () => {
    const dir = await open({ directory: true, title: "Cartella vuota per il nuovo workspace" });
    if (typeof dir === "string") setPath(dir);
  };

  // Restore goes into an empty or new folder; the backup's own workspace kind is kept.
  const restore = async () => {
    const archive = await open({ title: "Backup da ripristinare", filters: [{ name: "Backup Stratum", extensions: ["zip"] }] });
    if (typeof archive !== "string") return;
    const dir = await open({ directory: true, title: "Cartella vuota in cui ripristinare" });
    if (typeof dir !== "string") return;
    run(api.workspaceRestore(archive, dir).then(([, s]) => s));
  };

  const openExisting = async () => {
    const dir = await open({ directory: true, title: "Apri workspace Stratum" });
    if (typeof dir === "string") run(api.workspaceOpen(dir));
  };

  const launchDemo = async (demo: DemoInfo) => {
    const dir = await open({ directory: true, title: `Cartella vuota per demo: ${demo.title}` });
    if (typeof dir === "string") run(api.workspaceCreateDemo(dir, demo.id));
  };

  return (
    <div className="mx-auto flex min-h-full max-w-5xl flex-col justify-center gap-8 overflow-y-auto px-8 py-8">
      <header className="flex items-start justify-between">
        <div>
          <h1 className="text-3xl font-semibold">Stratum Studio</h1>
          <p className="mt-1 text-stone-600">Engineering &amp; Product Operations</p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => setShowDoctor(true)} className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-600">
            Environment Doctor
          </button>
          <button onClick={() => onTheme(nextTheme(theme))} className="rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-600">
            Tema: {THEME_LABEL[theme]}
          </button>
        </div>
      </header>

      {error && <p className="rounded border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">{error}</p>}

      <div className="grid grid-cols-2 gap-8">
        <section className="rounded-lg border border-stone-200 bg-white p-6">
          <h2 className="font-semibold">Nuovo workspace</h2>
          <form
            className="mt-4 space-y-4 text-sm"
            onSubmit={(e) => {
              e.preventDefault();
              run(api.workspaceCreate(path, name, kind, starter));
            }}
          >
            <label className="block">
              <span className="text-stone-600">Cartella (vuota o nuova)</span>
              <div className="mt-1 flex gap-2">
                <input className="min-w-0 flex-1 rounded border border-stone-300 px-2 py-1.5" value={path} onChange={(e) => setPath(e.target.value)} required />
                <button type="button" onClick={pickFolder} className="rounded border border-stone-300 px-3 hover:bg-stone-100">Sfoglia</button>
              </div>
            </label>
            <label className="block">
              <span className="text-stone-600">Nome</span>
              <input className="mt-1 w-full rounded border border-stone-300 px-2 py-1.5" value={name} onChange={(e) => setName(e.target.value)} required />
            </label>
            <fieldset>
              <legend className="text-stone-600">Tipo</legend>
              <div className="mt-1 flex gap-4">
                {(["personal", "company"] as const).map((k) => (
                  <label key={k} className="flex items-center gap-1.5">
                    <input type="radio" name="kind" checked={kind === k} onChange={() => setKind(k)} />
                    {k === "personal" ? "Personale" : "Aziendale"}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={starter} onChange={(e) => setStarter(e.target.checked)} />
              Includi runbook di esempio (Academy e glossario sono sempre disponibili)
            </label>
            <button className="rounded bg-teal-700 px-4 py-2 font-medium text-white hover:bg-teal-800">Crea</button>
          </form>
        </section>

        <section className="rounded-lg border border-stone-200 bg-white p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Recenti</h2>
            <div className="flex gap-2">
              <button onClick={restore} className="rounded border border-stone-300 px-3 py-1 text-sm hover:bg-stone-100">Ripristina da backup…</button>
              <button onClick={openExisting} className="rounded border border-stone-300 px-3 py-1 text-sm hover:bg-stone-100">Apri cartella…</button>
            </div>
          </div>
          {recent.length === 0 ? (
            <p className="mt-4 text-sm text-stone-500">Nessun workspace recente.</p>
          ) : (
            <ul className="mt-4 divide-y divide-stone-100">
              {recent.map((r) => (
                <li key={r.path}>
                  <button onClick={() => run(api.workspaceOpen(r.path))} className="w-full py-2 text-left hover:text-teal-700">
                    <div className="font-medium">{r.name}</div>
                    <div className="truncate text-xs text-stone-500">{r.path}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {demos.length > 0 && (
        <section aria-label="Progetti dimostrativi preinstallati" className="rounded-lg border border-stone-200 bg-white p-6">
          <div className="flex items-baseline justify-between">
            <h2 className="font-semibold">Progetti dimostrativi preinstallati ({demos.length})</h2>
            <span className="text-xs text-stone-500">Dati sintetici pronti per esplorare tutte le aree di Stratum Studio</span>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {demos.map((d) => (
              <div key={d.id} className="flex flex-col justify-between rounded border border-stone-200 p-3.5 text-sm">
                <div>
                  <div className="font-medium">{d.title}</div>
                  <p className="mt-1 text-xs text-stone-600">{d.subtitle}</p>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {d.highlights.map((h) => (
                      <span key={h} className="rounded bg-stone-100 px-1.5 py-0.5 text-[11px] text-stone-700">{h}</span>
                    ))}
                  </div>
                </div>
                <button onClick={() => launchDemo(d)} className="mt-3 w-full rounded border border-stone-300 px-2.5 py-1 text-xs font-medium hover:border-teal-600">
                  Crea demo in una cartella…
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
      {showDoctor && (
        <div className="fixed inset-0 z-20 flex items-center justify-center bg-stone-900/50 p-6" onMouseDown={() => setShowDoctor(false)}>
          <div role="dialog" aria-label="Environment Doctor" className="relative flex h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-lg bg-stone-50 shadow-2xl" onMouseDown={(e) => e.stopPropagation()}>
            <button onClick={() => setShowDoctor(false)} aria-label="Chiudi Environment Doctor" className="absolute top-3 right-32 z-10 rounded border border-stone-300 bg-white px-3 py-1.5 text-sm hover:border-teal-600">
              Chiudi
            </button>
            <EnvironmentDoctor />
          </div>
        </div>
      )}
    </div>
  );
}
