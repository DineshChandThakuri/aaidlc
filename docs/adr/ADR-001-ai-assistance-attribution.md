# ADR-001 — AI-assistance attribution and reporting

- **Status:** Accepted
- **Date:** 2026-08-20
- **Deciders:** Dinesh (Chief AI Architect, CloudTechService)
- **Scope:** Shipped to all AAID users — the trailer vocabulary below is public API.

## Context

Organisations adopting AI-assisted development cannot answer two questions their
leadership and their clients now ask:

1. How much of our merged code was AI-assisted?
2. Is AI-assisted code better or worse than hand-written code?

Question 2 is the one that matters, and almost nobody can answer it, because the
tools that would know (assistants) do not record gate or defect outcomes, and the
tools that know outcomes (CI) do not record assistance.

AAID is unusually well placed: `.aaid/state.json` already records every agent run
(`sdlc.history[]` → `{phase, agent, completedAt, output}`) and every gate result
(`sdlc.gates`), and already installs a git hook. Attribution is therefore a
**projection of existing state onto a commit**, consistent with the locked model
that `state.json` is machine truth and everything else is a projection.

## Decision

### 1. A four-level taxonomy, not a boolean

`AI-assisted: yes/no` conflates "an agent wrote 800 lines" with "a human wrote
everything and AAID ran the lint gate", and so cannot support question 2.

| Level | Meaning | Detected from |
|---|---|---|
| `agent-authored` | An AAID agent produced the code under gates | `sdlc.history` entry whose `filesTouched` intersect the staged set |
| `agent-assisted` | Human drove an AI in chat; no AAID agent ran | story state advanced with no dev-agent run |
| `agent-reviewed` | Human wrote it; AAID gates or `aaid review` ran | gate results only, no authorship |
| `human` | AAID installed, nothing ran | no matching records |

`human` is stamped explicitly rather than omitted. Silence is ambiguous between
"a human wrote this" and "this repo is not instrumented", and the denominator of
every percentage depends on telling those apart.

### 2. Commit trailers are the substrate

Trailers are host-agnostic, survive rebase and cherry-pick, need no API token,
and are parsed natively by git:

```
AAID-Level: agent-authored
AAID-Agents: dev,qa
AAID-Story: STORY-042
AAID-Gates: code-standards=pass,test-coverage=87,security-scan=pass
AAID-Version: 1.13.0
Co-Authored-By: AAID dev agent <aaid+dev@cloudtechservice.com>
```

`git log --format='%(trailers:key=AAID-Level,valueonly)'` yields machine output
with no regex parsing, which is why reporting is robust and CI-safe.

The human remains the commit **author**; the agent is a co-author. Blame,
ownership and accountability stay with a person.

### 3. Consent applies to staging, not to labelling

Deciding what enters a commit is a human decision and is always confirmed.
Recording that an agent touched those files is an observation and is never
prompted:

- `aaid commit` / `/aaid-commit` — shows the file list, scans for secrets, asks, then commits.
- `git commit` (any client) — `prepare-commit-msg` stamps trailers silently.

The hook **must never prompt**: it runs without a TTY under GUI clients, IDE git
panels and scripted commits, where a prompt hangs or crashes. Automatic stamping
is also what keeps coverage complete — a metric that only counts commits made
through our own command is a wrong percentage, not a partial one.

### 4. Reports are mechanical projections

Every report is derivable from `state.json` plus `git log`. Reports therefore
make **no model call**, take no API key, run in CI, cost nothing, and are
deterministic. An optional `--narrative` flag may add an LLM-written summary;
never the default.

### 5. Per-contributor identity is opt-in, aggregate by default

```yaml
reports:
  contributor_identity: aggregate    # aggregate | pseudonymous | named
```

Per-developer AI-usage metrics corrupt the dataset they are drawn from:
developers who know they are measured strip trailers, use `--no-verify`, or route
trivial work through an agent to inflate counts — destroying the org-level
numbers, which are the valuable ones. Lines of AI-assisted code has never
predicted individual effectiveness.

There is also a hard constraint: in EU engagements, per-individual productivity
metrics can trigger works-council consultation and GDPR purpose-limitation
duties. As a consultancy shipping this into client repositories, defaulting to
named per-person metrics would create that exposure on the client's side.

`pseudonymous` yields the distribution shape — whether adoption is concentrated
in two people or spread across twelve — which answers the real adoption question
without naming anyone. `named` remains available where a client contractually
requires it.

## Consequences

- `PhaseResult` gains `filesTouched?: string[]` and `storyId?: string`. Without the
  file list, a commit can only claim agent runs by time window, which misattributes
  when someone runs an agent and then commits unrelated work.
- The trailer keys and the four level names become public API. Renaming
  `AAID-Level` later would silently break third-party dashboards.
- Squash-merge configured to use the PR title only **discards trailers at merge**.
  This is why the PR body block and labels (1.14.0) exist as independent layers.
  Documented as a repository-settings prerequisite.
- Attribution is self-reported and therefore spoofable (`--no-verify`, hand-written
  trailers). Adequate for internal engineering metrics; **not** audit-grade. A
  GitHub App posting a Check Run is the upgrade path if that is ever required, and
  must not be presented as available before it is built.
- Trailers must never carry prompt content — agent names, story IDs and gate
  results only. Commit messages are permanent and often public, and prompts can
  contain client-confidential context.

## Delivery

- **1.13.0** — attribution substrate: `filesTouched`, trailers, `prepare-commit-msg`
  hook, `aaid commit` + `/aaid-commit` with consent and secret scanning,
  `aaid report ai-usage`, `reports/` layout.
- **1.14.0** — DONE. PR layer: `aaid pr` with GitHub / GitLab / Azure DevOps / Bitbucket
  adapters, PR body canonical-data block, labels. Bitbucket has no CLI and no PR
  labels, so it falls back to printing the body plus a create-request link — the
  same fallback used when a host CLI is not installed.
- **1.15.0** — report suite: menu dispatcher, sprint / backlog / velocity /
  contributors / gates / exec / flow, single `/aaid-report` chat dispatcher.
- **2.0.0** — DONE. Chat-mode evidence: a Claude Code `PostToolUse` hook records
  agent file writes to an append-only `.aaid/agent-writes.jsonl`, and
  `detectAttribution` joins those paths to the staged set as a second evidence
  source. `agent-assisted` becomes **observed rather than declared**, which is
  what finally lets the `prepare-commit-msg` path report it — that path passes no
  `declaredLevel`, so the level was previously unreachable on every plain
  `git commit`. The hook lives in `.claude/settings.json`, a normal repo file, so
  it travels with the clone; existing settings are merged and an unparseable file
  is left untouched. Precedence: an `aaid run` outranks a chat write, being the
  stronger claim and the one that ran under gates.

  The HEAD-date cutoff is what keeps hand-written work honest: once an agent's
  edit is committed, HEAD advances past that ledger entry, so a later hand-edit of
  the same file reports `human`. Content-matching against HEAD was considered and
  rejected — it inverts on exactly that case, since a fresh hand-edit makes the
  file differ from HEAD again and the spent entry looks live.

  Deliberately **not** a new trailer key: the keys are public API that third-party
  dashboards parse, and `AAID-Agents` means aaid agent names. The harness is shown
  at the prompt via display-only `chatSources` / `chatFiles` instead.

  Major version for the **data**, not the API — no flag removed, no key renamed,
  but commits previously reported as `human` now report `agent-assisted`, so
  figures either side of the upgrade are not comparable.

Tutorial, `/aaid-help` and next-step wiring ship **with each phase**, never batched
to the end.

## Rejected alternatives

- **Git notes** — not pushed by default, poor host support, invisible in review.
- **PR labels alone** — GitHub-specific, mutable by anyone, absent when a PR is
  opened outside the tool, and non-existent on Bitbucket.
- **A separate chat command per report** — the palette is already 42 commands;
  eight more makes it unnavigable. One `/aaid-report` dispatcher taking
  `$ARGUMENTS` preserves direct access without growing the surface.
