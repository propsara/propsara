# Specs

The specs in this folder are the history of changes to PropSara: what changed, why, and how. A developer's change bigger than a small fix starts as a spec that is reviewed before it is built. A product manager's change, small ones included, gets a spec that Claude writes as its record (see below).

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

## Changes made by product managers

Claude writes the spec while it builds the change, and it goes in the same pull request. Nobody approves it: the product manager agrees the brief, and the developer reviews the pull request. Its job is to record the change.

- **Small change** (wording, translations, colours, spacing on one page): only `requirements.md`, a few lines on what changed and why.
- **Anything bigger:** all three files. The requirements come from the brief the product manager agreed; Claude writes the design and the tasks.
- **Status:** `Record`. Below the status line goes `Agreed with the product manager on <date>`, or for a small change `Requested by the product manager on <date>`.
- **If review changes the plan,** Claude updates the spec in the same pull request, so it says what was actually built.
- **Index:** Claude adds a row below. If two pull requests both add a row, the merge keeps both.

## Index

| Started | Spec | Status |
| --- | --- | --- |
| 15 Dec 2026 | [APCRDA local copy](2026-12-15-apcrda-local-copy/requirements.md) | In progress |
| 16 Dec 2026 | [Search: full-width map and filter bar](2026-12-16-search-full-map/requirements.md) | Record |
| 17 Dec 2026 | [Schema migrations](2026-12-17-schema-migrations/requirements.md) | In progress |
| 22 Dec 2026 | [Admin System page](2026-12-22-admin-system-page/requirements.md) | In progress |
