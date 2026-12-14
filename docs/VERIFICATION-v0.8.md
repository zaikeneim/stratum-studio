# v0.8 verification — Windows, 2026-12-14

## Scope delivered

- Two primary navigation entries, Live Discovery and Quality & Reliability. This is Discovery mode from SPEC §3: read-only connections to environments the user authorises. SPEC §4.9 has the details.
- Connections live in `discovery/connections.yaml` inside the workspace they belong to. A company connection never appears in a personal workspace. The file holds no secrets.
- **Kubernetes connector.** It uses the user's own kubectl credentials and the kubeconfig context they choose; Stratum reads context names only.
  - Allowed commands: `config get-contexts -o name`, `version`, and `get` on namespaces, Deployments, StatefulSets, DaemonSets, CronJobs, Services and Ingresses. The backend refuses anything else before running it; Secrets and ConfigMaps are never requested.
  - Objects are rebuilt field by field from an allowlist. Env vars, args, command, annotations, volume contents and managed fields are never stored.
  - The Infrastructure Studio Kubernetes rules run on the live state, namespace by namespace.
- **Inventory import.** Each workload is new, changed or unchanged, matched through `source_ref`. A new workload can be linked to a hand-written asset.
  - The connector owns evidence, date, version, cluster, namespace, source and environment. Owner, criticality, SLO and body stay the user's.
  - Asset type and exposure are estimates on first import only.
  - Saves go through the normal document path: validation, revision check, atomic write.
  - Assets that disappeared from the cluster are flagged, never changed or deleted.
- **SonarQube connector.**
  - Token in the OS keychain (Windows Credential Manager here), one entry per workspace and connection, removed with the connection.
  - Requests: `GET` only, Bearer token, HTTPS (HTTP only to loopback), no redirects, no credentials in the URL, 20 s timeout.
  - Reads the Quality Gate plus coverage, bugs, vulnerabilities, hotspots, debt and size.
  - Linking a project to an asset writes `sonar_project`, `quality_gate`, `coverage` and `quality_checked_at`.
- **Quality & Reliability.** One row per asset: criticality, gate, coverage, vulnerabilities, debt, live errors and warnings, and highest open risk. Rows are in attention order, with the reasons spelled out; the ordering is a reading order, not a priority.
- **Shared runner.** `exec.rs` is the one process runner and audit writer, used by both Lab and Discovery.
  - Discovery audit: `audit/discovery-YYYY-MM.jsonl` holds command lines, or `GET /path` without query or token.
  - `discovery/` and `audit/` are not scanned as documents.
- **Desktop test harness.** The script gives the app a test-only kubeconfig for the lab cluster and restores `KUBECONFIG` afterwards.

## Proof

| Check | Result |
|---|---|
| `cargo test --lib` | 68 passed. New tests cover: connection validation (no secrets in the file); URL and command allowlists; sanitisation of a Deployment carrying a password in env, args, annotations and labels; workload ↔ Service ↔ Ingress matching; live lint; SonarQube over real HTTP against a loopback stub (Bearer header, query encoding, 401 and redirect errors, audit without the token); audit JSON lines. |
| `cargo clippy --lib --tests -- -D warnings` | passed |
| `npm test` | 47 passed (5 new: type and version guesses, new and merged assets, plan with new/changed/unchanged/missing, SonarQube fields and attention order) |
| `npx tsc --noEmit`, `npm run build` | passed |
| `npm audit` | 0 vulnerabilities |
| `npm run test:desktop` | 20 passed against the real Windows Tauri app, kind v0.33.0 (Kubernetes v1.37.0), the real Windows Credential Manager and a loopback SonarQube stand-in |

The new desktop tests:

- **Unsafe input:** a SonarQube URL over plain HTTP to a remote host is refused; an unknown connection id is refused.
- **Kubernetes, against the lab cluster.** A fixture namespace holds a Secret and a ConfigMap with a marker value. The same marker sits in a Deployment's env, args and annotations.
  - The run lists the Deployment and the StatefulSet and reports live findings.
  - The import links `orders` to a hand-written asset, which keeps owner Payments and criticality critical but becomes detected, version 2.3.1, environments prod + lab. It also creates `db` as a database asset with the chosen criticality.
  - The marker and `DB_PASSWORD` appear nowhere in the snapshot, the audit or the inventory.
  - Every audited command is `kubectl config get-contexts|version|get`; no `secrets` or `configmaps` appear.
  - After deleting the StatefulSet, a second run marks `orders` unchanged and flags `db` as no longer detected. Its file is kept.
- **SonarQube.**
  - The token is saved to the keychain and is absent from `connections.yaml` and the audit.
  - The three requests all carry the Bearer token.
  - The project is linked to the asset, and the asset file gets the gate and coverage.
- **Quality & Reliability:** the asset row shows the critical asset, the failed gate, the vulnerabilities and the live warnings, and opens the asset.
- **Keychain cleanup:** deleting the connection removes the token. Re-creating the same id without a token reports none. `cmdkey /list` shows no `stratum-studio-sonarqube` entry left after the suite.

## Defects found and fixed during verification

- The kubectl context field rendered as free text until the context list arrived. It now says it is loading, and the test waits for the list.
- Form hints sat inside the labels, so the SonarQube "Progetti" field's accessible name included the word "token". Hints are now outside the label.
- Table columns had no spacing (headers and values ran together). Cells now have right padding.

## Not covered

- No real SonarQube server: the stand-in returns canned responses for the four endpoints used. SonarQube older than 10, which does not accept Bearer tokens, is not supported.
- Kubernetes was tested on kind only. EKS through `aws eks get-token`, Rancher-issued kubeconfigs and namespaces restricted by RBAC are expected to behave the same through kubectl, but were not run here.
- AWS, Rancher, PostgreSQL, MongoDB and RabbitMQ connectors move to v0.9 (SPEC §8). SLO and incident sources for Quality & Reliability are open (SPEC §11).
