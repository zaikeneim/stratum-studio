# v0.7 verification — Windows, 2026-12-14

## Scope delivered

- Engineering Lab is a primary navigation entry. It is the only part of the app that runs commands (Lab mode, SPEC §3, §4.8).
- Labs are bundled, read-only app content in `content/labs/<id>/`: `lab.yaml`, `guide.md` and manifests.
  - Each lab has three stages: healthy environment, incident, fix. Every stage has expected checks.
  - Read-only diagnosis commands follow the steps of the runbook procedure the lab exercises.
- Two labs, both validated on a real kind cluster:
  - `http-503`: HAProxy gateway → Service → Pods. A release changes the Service selector, the EndpointSlices empty and the gateway returns 503. The fix realigns the selector. Exercises RUN-K8S-023.
  - `oom-killed`: the batch grows from 16 to 160 MB under a 64 Mi limit. The new container is `OOMKilled` while the old Pod keeps serving. The fix raises the limit to 256 Mi. Exercises the new starter procedure RUN-K8S-024 (draft).
- User flows:
  - Run each stage.
  - *Verify my fix* runs the fix checks without applying anything, for a fix made from the user's own terminal. The UI shows the exact kubectl line to use.
  - *Run all stages* is the automated lab test. When it passes, the UI links the procedures; promoting them to `lab-tested` stays a manual edit.
  - *Delete cluster*.
- Tool status covers kind, kubectl, the Docker client, the Docker daemon and the cluster. Each missing piece comes with what to do; the rest of the app works without them.
- Gate, enforced in the backend (`src-tauri/src/lab.rs`):
  - Programs: only `kind`, `kubectl` and `docker` (status only). Argv is built from bundled definitions; the frontend sends only a lab id, a stage or a diagnosis index.
  - Cluster: one kind cluster, `stratum-lab`. Its kubeconfig lives in the app's local data folder and is passed both as `--kubeconfig` and as `KUBECONFIG`, so the user's kubeconfig is never read.
  - Every kubectl call is pinned to that file, the `kind-stratum-lab` context and the `lab-<id>` namespace. Context, namespace, identity and server flags are refused.
  - The API server must be on loopback before every stage, verification and diagnosis.
  - Manifests: allowed namespaced kinds only, no `metadata.namespace`, no host namespaces, no `hostPath`, no privileged containers.
  - Operations: one at a time, with per-command timeouts and no console windows. Status checks may run alongside.
- Audit: every command, status checks included, is appended to `audit/lab-YYYY-MM.jsonl` in the workspace with UTC time, lab, command line, exit code and duration. The kubeconfig path is replaced by `<lab-kubeconfig>`. `audit/` is not scanned as documents.
- `scripts/test-desktop.ps1` now keeps the app's stdout and stderr in `.test-artifacts/`.

## Proof

| Check | Result |
|---|---|
| `cargo test --lib` | 61 passed. New: bundled labs pass the gate; manifests and flags are confined; non-loopback kubeconfigs are refused; the kubeconfig path is hidden; check matching; UTC dates. The manual PDF sample generator is ignored. |
| `cargo clippy --lib --tests -- -D warnings` | passed |
| `npm test` | 42 passed (3 new for lab helpers) |
| `npx tsc --noEmit`, `npm run build` | passed |
| `npm audit` | 0 vulnerabilities |
| `npm run test:desktop` | 15 passed against the real Windows Tauri app, Docker Desktop 29.9.3 and kind v0.33.0. The 3 new lab tests take about 4–5 minutes with images cached. |

The new desktop tests cover:

- **Gate, without needing Docker:**
  - both labs are listed with tool status;
  - an unknown lab id (`../../etc`) and an out-of-range diagnosis index are refused;
  - the terminal hint is pinned to the lab context and namespace;
  - RUN-K8S-024 is in the starter workspace.
- **HTTP 503, stage by stage:**
  - 200 on setup;
  - 503 and empty endpoints after the release;
  - the diagnosis shows the wrong selector and the EndpointSlice;
  - *Verify my fix* fails before the fix;
  - the reference fix brings back 200 and ready endpoints.
- **OOMKilled, automated run:**
  - all stages pass and a container is terminated for `OOMKilled`;
  - the fixed rollout still processes 160 MB batches;
  - the diagnosis shows the 256 Mi limit;
  - the procedure link opens RUN-K8S-024;
  - the audit file has the pinned command lines and no AppData path.

Both scenarios were also reproduced by hand with kubectl before the UI runs.

## Defects found and fixed during verification

- HAProxy was `OOMKilled` under 64 Mi: without `maxconn` and `nbthread` it sizes itself from the host's ulimit and its 24 CPUs. The config now fixes `maxconn 256` and `nbthread 1`, and the limit is 128 Mi.
- `kubectl logs deployment/report --previous` can pick the healthy Pod during a rolling update and fail. The lab and RUN-K8S-024 now use `logs -l <label> --previous --prefix --ignore-errors`, which shows the killed container's log.
- Narrow window layout: the stage buttons now sit under the description, and the side panels are narrower.

## Environment note

Docker Desktop would not start: a stale `%LOCALAPPDATA%\docker-secrets-engine\engine.sock` from 2026-11-22 could not be renamed or deleted. With the user's agreement the folder was renamed to `docker-secrets-engine.stale-20261214`, and Docker Desktop recreated it on start. No factory reset; no images or containers were touched. The renamed folder can be deleted once it is no longer locked.

## Open points

- In one of the last three full runs the test app closed by itself right after the first HTTP 503 stage had passed. The audit shows the stage checks and the status checks had completed. The next runs passed and stderr capture shows nothing, so the cause is unknown. It is now captured if it recurs.
- Promoting RUN-K8S-023 and RUN-K8S-024 to `lab-tested` is left to the user, as the procedure lifecycle requires.
- The `stratum-lab` cluster stays after the tests, to reuse cached images. *Delete cluster* or `kind delete cluster --name stratum-lab` removes it.
- Docker Compose and K3d labs, and later scenarios (Helm, MongoDB, PostgreSQL PITR, RabbitMQ), use the same `lab.yaml` format and are listed under SPEC §11.
