# Specs

Every change bigger than a small fix starts as a spec in this folder, is reviewed, and only then gets built.

## Layout

One folder per change, named by the date the spec was started: `specs/YYYY-MM-DD-short-name/` (for example `2026-12-15-apcrda-local-copy`). The date sorts the folders in order; refer to a spec by its folder name.

| File | Answers | Contents |
| --- | --- | --- |
| `requirements.md` | What and why | Context, goals, non-goals, requirements with numbered acceptance criteria (`R1.1`, `R1.2`...), decisions, open questions |
| `design.md` | How | Architecture, data model, API and config changes, privacy, performance, testing, rollout, risks |
| `tasks.md` | In what order | Small steps, each naming the requirements it covers and how to check it is done |

## Workflow

1. **Draft** the requirements and design. Status: `Draft`.
2. **Review.** Open questions are answered and the spec is updated. Status: `Approved`.
3. **Build** by working through `tasks.md`, ticking tasks off. Tests name the acceptance criteria they check (for example `test("R3.4 unknown code is a 404")`).
4. **Change of plan.** Update the spec first, then the code, so the spec stays true.
5. **Done** when every task is ticked and every acceptance criterion has a passing test or a recorded manual check. Status: `Done`.

## Index

| Started | Spec | Status |
| --- | --- | --- |
| 15 Dec 2026 | [APCRDA local copy](2026-12-15-apcrda-local-copy/requirements.md) | In progress |
| 16 Dec 2026 | [Search: full-width map and filter bar](2026-12-16-search-full-map/requirements.md) | Draft |
| 17 Dec 2026 | [Schema migrations](2026-12-17-schema-migrations/requirements.md) | In progress |
