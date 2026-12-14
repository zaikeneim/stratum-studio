# v0.4 verification — Windows, 2026-12-14

## Scope delivered

- Architecture Studio and ADRs are primary navigation entries.
- Markdown-backed C4 context/container/component views with editable nodes, directed relationships, saved positions and ELK automatic layout.
- AS-IS copies become independent TO-BE proposals with stable element ids and a typed baseline reference.
- Semantic comparison shows added/removed/changed nodes and relationships, context changes and before/after values. Layout-only changes are ignored.
- Contextual Rust review uses declared design facts or linked inventory evidence. Missing facts remain explicit; inventory is never modified by a proposal.
- ADRs reuse the existing schema editor, revision protection, document search and navigation.
- Backend validation rejects malformed graph fields, endpoints, ids, wrong-kind references and invalid baselines. Invalid external files are isolated with cascading reference exclusion.

## Proof

| Check | Result |
|---|---|
| `npm test` | 26 frontend unit tests passed |
| `cargo test --lib --manifest-path src-tauri/Cargo.toml` | 35 passed; the pre-existing manual PDF sample generator is ignored |
| `cargo clippy --lib --manifest-path src-tauri/Cargo.toml -- -D warnings` | passed |
| `npm run build` | TypeScript and production frontend build passed |
| `npm run test:desktop` | 5 Playwright tests passed against the real Windows Tauri app, WebView2 IPC and workspace files |

The desktop suite creates a workspace with starter content, saves and reviews the demo, compares development with critical production, creates a TO-BE, edits facts and graph elements, runs ELK, checks semantic comparison, rejects invalid and stale saves without changing external edits, saves an accepted ADR, navigates its architecture reference, searches globally and reopens the saved workspace. No JavaScript page errors were observed. Rust tests additionally delete/rebuild the index and verify dependency exclusion, layout-insensitive comparison and inventory fact overrides.

Generated demo workspaces and screenshots live under `.test-artifacts/` and are excluded from Git. No private workspace or production system was used.

## Impact review and limits

GitNexus was bound to `C:\Users\aless\Documents\projects\stratum`, on branch `codex/architecture-studio`. Shared document validation, typed references and saving have CRITICAL graph impact: their callers include workspace loading, imports and all editors. The existing regressions plus new backend and desktop tests cover those paths. The graph's FTS extension cannot load because of a missing Windows runtime DLL; graph/context/impact queries remain available. Text searches corroborated dynamic React entry points and the frontend/Rust command boundary.

Vite reports large chunks for the diagram dependencies and a dependency's `use no memo` directive. ELK loads only when automatic layout is requested; the native desktop tests verified that path. No production installer, signing or macOS/Linux runtime test was performed for this iteration. v0.5+ remains the roadmap in SPEC.md. C4 deployment diagrams and automatic infrastructure discovery are not part of this release.
