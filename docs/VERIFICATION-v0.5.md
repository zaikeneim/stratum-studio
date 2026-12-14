# v0.5 verification — Windows, 2026-12-14

## Scope delivered

- Infrastructure Studio is a primary navigation entry. Files live in `infrastructure/` as plain Kubernetes, Helm, Terraform and Fleet sources, grouped by kind and analysis unit (chart directory, module directory, manifest file).
- Monaco editor bundled locally (editor worker, codicon font, YAML/HCL/Markdown grammars): no CDN and no CSP change. Findings appear as markers; clicking a finding reveals the line, including lines of rendered Helm output.
- In-process static analysis, with no external binary, cluster or cloud call:
  - Kubernetes: required fields, mutable image tags, memory limits, requests, probes, privilege settings, host access, literal Secret data, Services selecting no workload (the 503 case) and Ingress backends pointing to missing Services.
  - Helm: `Chart.yaml` checks and local rendering. Rendering uses gtmpl-ng with Helm/Sprig functions plus `include`, `tpl`, `nindent`, `lookup` and `semverCompare`, and is bounded in time, output size and recursion depth. Errors point to the template file and line; rendered manifests go through the Kubernetes rules.
  - Terraform: HCL block inventory with file and line, dependency graph (React Flow + ELK), version constraints, backend locking and encryption, sensitive variables, a public EKS endpoint, database exposure, backup and encryption settings, and open security groups.
  - Fleet: known `fleet.yaml` keys, namespace, Helm release and chart version, and target selectors.
- Analysis includes unsaved buffers of the same unit.
- Saving reuses revision checks and atomic writes, and rejects literal secrets. Reads and writes are confined to `infrastructure/`: no `..` and no symlinks. State, plan, tfvars, env, kubeconfig and key files are never opened and are reported when present. The generated `.gitignore` now also excludes `.terraform/`, `*.tfvars` and `*.tfvars.json`.
- Four bundled templates: Kubernetes web service, Helm service chart, EKS (terraform-aws-modules `eks ~> 21.0`, `vpc ~> 6.0`, S3 backend with lockfile) and Rancher Fleet. They never overwrite existing files and analyse without warnings.

## Proof

| Check | Result |
|---|---|
| `npm test` | 31 frontend unit tests passed |
| `cargo test --lib` | 55 passed; the manual PDF sample generator is ignored |
| `cargo clippy --lib --tests -- -D warnings` | passed |
| `npm run build` | TypeScript and production build passed; worker and font emitted as local assets |
| `npm audit` | 0 vulnerabilities (dompurify override, see limits) |
| `npm run test:desktop` | 8 Playwright tests passed against the real Windows Tauri app: 5 from v0.4 and 3 for Infrastructure Studio |

The Infrastructure Studio desktop tests cover these flows:

- Helm template:
  - Creates a chart from the template and checks it analyses clean.
  - Renders `deployment.yaml` locally.
  - Types a literal password in Monaco: the live analysis reports it as critical, the save is refused and the file on disk is unchanged.
  - Discards the change.
- Hand-written manifest:
  - Writes a manifest with a mismatched Service selector and a `latest` image.
  - Drops a `terraform.tfstate` into the workspace and checks it is reported as blocked.
  - Checks the 503, image-tag and readiness findings, and that clicking a finding jumps to its line.
- EKS template:
  - Creates the module and checks it has no warnings.
  - Shows the module graph and block table.
  - Changes `main.tf` outside the app, then saves a concurrent edit: the save is refused and the external edit is preserved.

No JavaScript page errors were observed. Screenshots are in `.test-artifacts/`, which is excluded from Git.

## Limits

- The analysis is static. Helm rendering does not run hooks, does not resolve chart dependencies (`charts/`) and does not reproduce every edge case of Helm's own template engine. The Terraform rules read configuration only; they do not resolve modules, run providers or produce a plan.
- Template module inputs follow the major versions above and must be checked against the module documentation before use.
- Monaco 0.58 ships its own copy of DOMPurify 3.4.17. That copy is affected by GHSA-qm7q-q8h9-jg8q and GHSA-hrxw-jjj6-2g2j only in `SAFE_FOR_TEMPLATES` mode, which Monaco does not use. The npm `overrides` entry updates the installed dependency but not the copy bundled inside Monaco's sources.
