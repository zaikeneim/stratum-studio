# v0.6 verification — Windows, 2026-12-14

## Scope delivered

- Product Governance is a primary navigation entry with Backlog, Roadmap, Technical debt, RACI, 90-day onboarding and Report views.
- Three new document kinds share the existing document model: validation, typed references, revision checks, atomic writes and schema editor.
  - `backlog_item` (`backlog/BL-NNN.md`)
  - `raci` (`raci/RACI-NNN.md`)
  - `onboarding` (`onboarding/ONB-NNN.md`)
- The editor gained free numeric fields and table fields (RACI activities, plan tasks).
- Prioritisation, all computed and never stored:
  - weighted technical score (0.35 impact + 0.40 risk reduction + 0.25 urgency) / effort, with levels;
  - RICE and WSJF;
  - impact/effort quadrant;
  - operational context from linked assets and open risks.
- Every score is shown with its formula and values, live in the editor and in the item view.
- Escalations (incident, regulatory, vulnerability) need a reason and rank above any score. Unscored items are listed last and marked as such.
- A backlog item saved as `done` without a date gets `closed_at` set to today, so period reports can count it.
- RACI: at least one Responsible and exactly one Accountable per activity; a people × activities matrix is derived.
- 90-day plan: created from the role's deliverables and per-stakeholder questions. Shows day, current phase, progress and late tasks. Ticking a task saves the file through the usual revision check.
- Periodic report (7/14/30/90 days) for management or technical teams, built from workspace documents and saved as Markdown (`report_save`, `.md` only), by default in `reports/`.
- `reports/` and `infrastructure/` are no longer scanned as documents. This also fixes a v0.5 defect: a Markdown file inside an infrastructure folder, such as a chart README, was reported as an invalid document.
- Quality & Reliability moves to v0.8 in the navigation roadmap, together with the SonarQube connectors. In v0.6 quality enters only through the operational context and the technical debt register.

## Proof

| Check | Result |
|---|---|
| `npm test` | 39 frontend unit tests passed. They cover scoring, ranking, roadmap, context, the RACI matrix, plan progress, both report audiences and form round-trips. |
| `cargo test --lib` | 57 passed: new kinds, references, the automatic closing date and the scan exclusions. The manual PDF sample generator is ignored. |
| `cargo clippy --lib --tests -- -D warnings` | passed |
| `npm run build` | passed |
| `npm audit` | 0 vulnerabilities |
| `npm run test:desktop` | 12 Playwright tests passed against the real Windows Tauri app, 4 of them new for Product Governance |

The new desktop tests cover:

- **Backlog item:**
  - created in the editor; the live score shows 2.04 · alta and the quick-win quadrant;
  - linked to a critical asset and an open risk, shown as operational context (Critica, 20);
  - ranked below an escalation under both the weighted and RICE models;
  - shown in the Roadmap and Technical debt views.
- **RACI:** two Accountables are rejected live; the saved matrix shows the people and their roles.
- **90-day plan:** created from the template with 12 tasks. Day 1 is shown, and ticking a task writes `done: true` to the file.
- **Report:**
  - generated for both audiences; the management version omits the technical sections;
  - saved through `report_save`, which rejects other extensions;
  - files in `reports/` do not appear as workspace issues.

No JavaScript page errors were observed. Workspaces and screenshots are in `.test-artifacts/`, which is excluded from Git.

## Limits

- The weights and thresholds of the weighted model are fixed in v0.6. Making them configurable is listed as an open question in SPEC §11.
- RICE and WSJF have no absolute levels: their values only rank items under the same model.
- The native save dialog cannot be driven by Playwright. The test calls the same command the dialog calls.
- Governance documents are not yet importable from CSV or YAML. They are created in the editor or written as files.
