import { open } from "@tauri-apps/plugin-dialog";
import { useEffect, useState } from "react";
import { api, errorText } from "../api";
import type { Recent, Status, WorkspaceKind } from "../types";

export function Welcome({ onOpened }: { onOpened: (s: Status) => void }) {
  const [recent, setRecent] = useState<Recent[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [path, setPath] = useState("");
  const [name, setName] = useState("Personale");
  const [kind, setKind] = useState<WorkspaceKind>("personal");
  const [starter, setStarter] = useState(true);

  useEffect(() => {
    api.workspaceRecent().then(setRecent, () => setRecent([]));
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

  return (
    <div className="mx-auto flex h-full max-w-4xl flex-col justify-center gap-10 px-8">
      <header>
        <h1 className="text-3xl font-semibold">Stratum Studio</h1>
        <p className="mt-1 text-stone-600">Engineering & Product Operations</p>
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
              Includi contenuti iniziali (Academy, glossario, runbook)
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
    </div>
  );
}
