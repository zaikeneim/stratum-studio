# v0.4 Architecture Studio

## Scope

Continue SPEC.md after the completed v0.3 release. Deliver a usable local architecture editor, C4 views, AS-IS/TO-BE comparison, Architecture Decision Records (ADR) and contextual rule review. Later releases remain roadmap items.

## Existing behavior and invariants

- Markdown with YAML frontmatter is the source of truth. SQLite is rebuilt from files.
- Document validation belongs in Rust. Invalid files are isolated; typed-reference exclusions propagate.
- Reuse `doc_save`: stable ids, optimistic revision checks, unknown frontmatter preservation and atomic writes.
- Study mode stays offline. Architecture editing changes workspace files only; it executes no infrastructure commands.
- Architecture facts are declared design evidence, never automatic proof of production readiness.

## Implementation

1. Extend document kinds with `architecture` and `adr`, folders `architecture/` and `decisions/`.
2. Architecture frontmatter stores scenario (`as-is`/`to-be`), C4 level (`context`/`container`/`component`), environment, criticality, nodes and directed relationships. Node ids are local and stable across a copied proposal; optional asset references are typed. A TO-BE can reference its AS-IS baseline. Validate bounds, ids, endpoints, dates and typed references in Rust.
3. Use React Flow for editing and ELK for automatic layout. Provide equivalent node/relationship forms, saved positions, removal with relationship cleanup, unsaved-change protection and visible validation failures.
4. Compare a saved TO-BE with its saved baseline by stable node/relationship ids. Report added, removed and changed semantic fields separately from positions. Preserve the baseline when creating a proposal.
5. Backend review derives severity from environment and criticality. Check database redundancy, restore evidence, public authentication, service resource limits, ownership and missing evidence. Missing facts are questions, never passing checks. Node design facts override linked inventory facts without editing inventory.
6. Reuse the schema editor for ADRs: proposed/accepted/deprecated/superseded, date, typed architecture and asset references, context, decision and consequences in Markdown. Accepted decisions require a decision and date; superseded decisions reference a replacement ADR.
7. Ship a clearly marked demo architecture and documentation. Verify Rust behavior, frontend editing helpers, production build and browser flows. Commit the verified release.

## Acceptance proof

- Save/reopen/rebuild retains diagrams, proposal links, ADRs and node positions.
- Broken graph endpoints, invalid C4 elements, wrong-kind references and stale saves cannot write files.
- Proposal creation preserves AS-IS; semantic comparison ignores layout-only changes.
- The same database topology receives different contextual severity in development and critical production; missing evidence remains visible.
- Canvas controls and forms can create/edit/remove nodes and relationships and persist a complete architecture.
- Existing v0.1–v0.3 tests remain green.
