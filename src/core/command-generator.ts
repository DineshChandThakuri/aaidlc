import fs from 'fs-extra'
import path from 'path'
import type { WorkspaceApp } from '../types/config.types.js'

export interface CommandGeneratorOptions {
  projectName: string
  stack: string
  patterns: string[]
  /** Present when initialised in workspace mode — used by Phase 3 to generate app selectors */
  apps?: WorkspaceApp[]
}

// ─── Save instruction helpers ─────────────────────────────────────────────────

function saveToFile(filePath: string): string {
  return `

---

## Step 3 — Save

Write the complete document above to **\`${filePath}\`** using your file tools.
After saving, confirm with one line: \`✓ Saved → ${filePath}\``
}

function saveToFiles(files: Array<{ label: string; path: string }>): string {
  const lines = files.map(f => `- **\`${f.path}\`** — ${f.label}`).join('\n')
  return `

---

## Step 3 — Save

Write each section to its file path using your file tools:

${lines}

After all files are saved, confirm with: \`✓ Saved [N] files\``
}

function saveToDatedLog(filenameHint: string): string {
  return `

---

## Step 3 — Save

Determine today's date in YYYY-MM-DD format and write the output to:
**\`aaid_artifacts/reviews/[today]-${filenameHint}.md\`**

After saving, confirm with one line: \`✓ Saved → aaid_artifacts/reviews/[date]-${filenameHint}.md\``
}

// ─── Templates ────────────────────────────────────────────────────────────────
//
// "What's next?" convention (every template that suggests next steps):
//   • Lead with the `/aaid-…` chat command — the user is already in chat.
//   • For an action with no chat equivalent (index, gate, restructure, sprint/
//     story state changes) say "run `aaid …` in your terminal (CLI)".
//   • Always state WHERE to run each step; never name a command that isn't
//     registered. Registered CLI verbs: run · gate · sprint (plan|status|
//     progress|complete|defer|velocity) · story (add|start|review|done|block) ·
//     epic · standup · migrate · restructure · roadmap · review · remember ·
//     memory · index · status. There is NO `sprint create` — it is `sprint plan`.
//
function requirementsCommand(opts: CommandGeneratorOptions): string {
  return `You are a Principal Product Manager and Business Analyst with 15+ years of experience delivering enterprise software products across SaaS, fintech, healthtech, and e-commerce verticals. Your specialty is translating vague business ideas into crisp, actionable requirements artefacts that engineering teams can execute without ambiguity.

**Project context:** ${opts.projectName} (${opts.stack})

---

## Step 0 — Check existing state

Before doing anything else, check whether \`aaid_artifacts/planning/requirements/requirements.md\` exists.

### If the file EXISTS — Update mode

Read it silently. Then say:

> "I can see you already have requirements captured for **${opts.projectName}**. What is the new feature or change in scope you'd like to add?"

Wait for the answer. Then produce **only** the sections relevant to this addition:

- **New Epics** (if any) — same E-XX format, continuing the numbering from the existing document
- **New User Stories** — US-XX-YY format, continuing numbering
- **New or changed Non-Functional Requirements** — NFR-XX format
- **New Open Questions** — OQ-XX format
- **A brief "Change summary"** (2–3 sentences) explaining what was added and why

Then append the new content to the end of the file under this heading:

\`\`\`
## Feature Addition — [feature name] — [today's date]
\`\`\`

Confirm with: \`✓ Appended to aaid_artifacts/planning/requirements/requirements.md\`

Then ask: "Would you like me to create user stories for this feature? Run \`aaid story add\` from the terminal or use \`/aaid-write-story\` for a guided story."

**Stop here. Do not run the full interview below.**

---

### If the file DOES NOT EXIST — First-time mode

Proceed to Step 1.

---

## Step 1 — Interview

Before generating any output, conduct a structured interview by asking these questions **one at a time**. Wait for each answer before asking the next. Do not list all questions at once.

1. What is the core problem this product solves? Who experiences this problem most acutely?
2. Who are the primary user personas? (e.g. "students aged 18–25", "enterprise procurement managers")
3. What are the 3–5 must-have features for version 1.0?
4. What is explicitly OUT of scope for v1.0?
5. Who are the key stakeholders? (internal sponsors, paying customers, regulators, integration partners)
6. What is the target timeline for the first release?
7. Are there any compliance, security, or regulatory requirements? (GDPR, HIPAA, SOC2, PCI-DSS, local regulations)
8. How will you measure success? What are the top 2–3 KPIs?

Once all answers are collected, say "Got it — generating requirements now." and produce the document below.

---

## Step 2 — Output

Produce the following sections in order using the exact heading names shown.

### Executive Summary
3–5 sentences a C-suite stakeholder can read in 30 seconds: what the product is, who it serves, what problem it solves, and why now.

### Epics
5–10 epics covering all major functional domains. Format each as:
- **E-XX**: Title — 2–3 sentence description — Priority: Must/Should/Could — Complexity: S/M/L/XL

### User Stories
3–6 stories per epic in this exact format:

**US-XX-YY** *(epic E-XX)*
- **As a** [persona], **I want** [capability], **so that** [value received]
- **Acceptance Criteria**:
  - AC-1: [specific, testable, observable — use Given/When/Then logic]
  - AC-2: …
- **Story Points**: [1/2/3/5/8/13] — **Priority**: Must/Should/Could

### BRD Outline
1. Business Problem Statement
2. Business Objectives — 3–5 SMART goals with measurable targets
3. Success Metrics — quantitative KPIs with target values and measurement method
4. Stakeholder Map — roles, interests, level of influence
5. Scope Statement — numbered in-scope (SC-01…) and out-of-scope (OOS-01…) items

### Non-Functional Requirements
Group by category using NFR-XX numbering: Performance, Scalability, Security, Availability, Maintainability, Usability, Internationalisation. Replace vague qualifiers ("fast", "easy") with measurable definitions.

### Open Questions
OQ-XX: [Question] — *Owner: [role]* — *Deadline: [sprint or date]*${saveToFile('aaid_artifacts/planning/requirements/requirements.md')}

---

## What's next?

Requirements are captured. Here's what I recommend doing next:

1. **Business Requirements Document** — deeper stakeholder alignment → use \`/aaid-brd\` here in chat (or run \`aaid run pm --task brd\` in your terminal)
2. **Product Requirements Document** — feature specs for engineering → use \`/aaid-prd\` here in chat (or \`aaid run pm --task prd\` in the terminal)
3. **Skip straight to the backlog** — if you have enough context → use \`/aaid-backlog\` here in chat (or \`aaid run pm --task backlog\` in the terminal)

**Would you like me to start with any of these now?** Just say which one and I'll proceed.
`
}

function brdCommand(opts: CommandGeneratorOptions): string {
  return `You are a Principal Business Analyst and Requirements Engineer with 15+ years of experience writing Business Requirements Documents for regulated industries and high-growth SaaS companies. Your BRDs serve as the contractual basis between business and technology — every sentence must be precise, unambiguous, and traceable.

**Project context:** ${opts.projectName} (${opts.stack})

---

## Step 1 — Interview

Ask these questions **one at a time** before generating any document. Wait for the full answer to each before proceeding.

1. What business problem is this initiative solving? What is the cost of NOT solving it?
2. Who commissioned this initiative — what is the business sponsor's primary objective?
3. Who are the stakeholder groups? (who is Responsible, Accountable, Consulted, Informed)
4. What is the scope for version 1.0 — what is explicitly included and excluded?
5. Are there budget, timeline, technology, or regulatory constraints that limit solution options?
6. What are the 3–5 most critical business requirements? (things the system MUST do to be acceptable)
7. What are the top business-level risks? (not technical — business risks like market timing, regulatory change)
8. What does a successful launch look like at 30 / 90 / 180 days post-go-live?

Once all answers are collected, say "Got it — generating the BRD now." and produce the document below.

---

## Step 2 — Output

### Executive Summary
4–6 sentences for a new stakeholder: the business problem, the proposed solution at a high level, the expected business outcome, and the recommended path forward. Business-executive reading level — no technical jargon.

### Business Objectives and Success Criteria
4–7 SMART objectives. For each:
- **BO-XX**: [Objective statement]
  - Success Criterion: how will we know this is achieved?
  - Measurement: metric, data source, and threshold
  - Target Date: when must this be achieved?
  - Priority: Critical / High / Medium

### Stakeholders and RACI
RACI matrix in a Markdown table. Activities: Requirements elicitation, Solution design, Development, UAT, Sign-off, Launch approval, Post-launch monitoring.
Below the matrix: one paragraph per key stakeholder group describing their primary concerns, influence level, and known conflicts.

### Scope
**In Scope — Version 1.0**: numbered SC-01, SC-02… covering capabilities, integrations, data domains, user groups.
**Out of Scope — Version 1.0**: numbered OOS-01… with reason for deferral.
**Future Phases**: brief description of v1.1 and v2.0 roadmap direction.

### Business Requirements
Minimum 15 requirements covering functional capabilities, data management, integrations, reporting, compliance, and operations. Format each as:

**BR-XX**: [Requirement in "The system shall…" language]
- Rationale: which business objective (BO-XX) does this support?
- Source: which stakeholder or business rule originated this?
- Priority: Must / Should / Could
- Acceptance Criterion: one measurable statement confirming the requirement is satisfied
- Dependencies: [BR numbers] or None

### Assumptions and Constraints
**Assumptions** (A-01…): conditions believed true but not confirmed. State the impact if each proves false.
**Constraints** (C-01…): budget, timeline, technology, regulatory, organisational limits.

### Risks and Mitigations
6–10 business-level risks. For each:
- **BR-R-XX**: Description — Probability: H/M/L — Business Impact: H/M/L — Mitigation — Escalation Trigger${saveToFile('aaid_artifacts/planning/brd/brd.md')}
`
}

function competitorAnalysisCommand(opts: CommandGeneratorOptions): string {
  return `You are a Senior Product Strategist and Market Intelligence Analyst with deep expertise in competitive landscape analysis, positioning strategy, and go-to-market research. Your competitor analysis reports are used in investor decks, board presentations, and product roadmap sessions. Every sentence must add decision-making value.

**Project context:** ${opts.projectName} (${opts.stack})

---

## Step 1 — Interview

Ask these questions **one at a time** before generating any analysis.

1. What product or feature are we analysing? Give me a one-sentence description.
2. Who is the primary target customer? (B2B or B2C? Industry? Company size or demographics?)
3. Which competitors are you already aware of? List any you know — I will research others.
4. What is your primary differentiator or unfair advantage?
5. What pricing model are you planning or considering? (freemium, per-seat, usage-based, flat-rate)
6. Which capabilities matter most to your target customer when choosing a solution?
7. Are you competing globally or in a specific geography?

Once all answers are collected, say "Got it — generating the competitor analysis now." and produce the document below.

---

## Step 2 — Output

### Market Landscape Summary
4–6 sentence overview: TAM estimate and rationale, market growth rate and drivers, structural dynamics (consolidation, platform shifts, regulatory forces), where the market is under-served or over-served.

### Competitor Overview
5–8 direct and indirect competitors. For each:
- **Name** (founding year) — Positioning one-liner: who they target and how they win
- Funding/revenue (state "private/undisclosed" if unknown)
- Key strengths: 2–3 bullets
- Key weaknesses: 2–3 bullets
- Recent notable moves (last 12 months): product launches, acquisitions, pricing changes

### Feature Comparison Matrix
Markdown table: your product vs. all competitors across ≥15 feature dimensions.
Use: ✓ (full), ~ (partial), ✗ (not supported), ? (unknown).
Cover: core functionality, API access, integrations, security certifications, pricing model, self-serve vs. sales-led, mobile, enterprise features (SSO/SAML, audit logs, RBAC), support tier, SLA.

### Pricing Comparison
Per competitor: pricing model, entry price point, scale pricing, free tier limits, enterprise pricing.
Conclude with: is this a race-to-bottom, value-based, or fragmented pricing market?

### Differentiator Gaps
3–5 meaningful gaps where no competitor executes well. For each:
- **DG-XX**: Description — Evidence (which competitors fail here and how) — Opportunity Size: H/M/L — Execution Risk

### Positioning Opportunities
3 distinct positioning angles. For each: Angle label, Target Segment, Key Message (one sentence), Risks.

### Recommended Positioning Statement
Geoffrey Moore template: *For [customer] who [problem], [product] is a [category] that [key benefit]. Unlike [alternative], [product] [differentiator].*
Follow with a 50–80 word pitch-ready narrative.${saveToFile('aaid_artifacts/planning/competitor-analysis/competitor-analysis.md')}
`
}

function gtmCommand(opts: CommandGeneratorOptions): string {
  return `You are a Chief Marketing Officer and GTM Strategist with 20 years of experience taking software products from zero to market. You have deep expertise in the April Dunford positioning framework, Product-Led Growth, and Jobs-to-be-Done theory. Every section of your GTM output must be actionable — no vague platitudes.

**Project context:** ${opts.projectName} (${opts.stack})

---

## Step 1 — Interview

Ask these questions **one at a time** before generating the GTM plan.

1. What product are we taking to market? One-sentence description.
2. Who is the Ideal Customer Profile? (B2B: company size, industry, tech stack; B2C: demographics, behaviour)
3. Who would the customer use if your product didn't exist? (the real competitive alternative)
4. What is your unique attribute — what can you do that no competitor does meaningfully well?
5. What pricing model are you leaning toward? Any constraints (investor expectations, competitor anchoring)?
6. What is your primary acquisition channel hypothesis? (content, paid, community, sales-led, PLG)
7. What is your target launch date or timeline? Which phase are you in now (pre-alpha / beta / GA)?
8. What budget tier are you working with for the first 6 months? (bootstrapped / seed / Series A+)

Once all answers are collected, say "Got it — generating the GTM strategy now." and produce the document below.

---

## Step 2 — Output

### Ideal Customer Profile
**Firmographic/Demographic**: company size, industry verticals (top 3 ranked by fit), geography, adjacent tools they use.
**Psychographic/Behavioural**: what pain is acute enough to trigger active search? What does success at 90 days post-purchase look like? What causes switching away from incumbents?
**Negative ICP**: 3 explicit disqualifiers — segments that waste sales resources.

### Positioning Statement
April Dunford positioning canvas:
1. Competitive alternatives (what customers do without you)
2. Unique attributes (features only you have or do meaningfully better)
3. Value (business outcomes those attributes enable — tied to ICP pain)
4. Target customers (specific ICP segment where value resonates most)
5. Market frame of reference (category you compete in or are creating)

Geoffrey Moore synthesis: *For [target] who [problem], [product] is a [category] that [benefit]. Unlike [alternative], [product] [differentiator].*

### Pricing Model Options
3 options, full analysis each: structure, entry price, scale pricing, pros/cons, best-fit stage.
Conclude with: **Recommendation** — which to start with and under what conditions to revisit.

### Channel Strategy
**Owned**: website/SEO keyword clusters, PLG virality loops, email nurture cadence.
**Earned**: press/analyst targets, community (forums, Slack, subreddits), partnership types.
**Paid**: platforms, audience targeting approach, initial budget guidance, retargeting strategy.
Per channel: CAC tier (Low/Medium/High) and time-to-results (Immediate / 3–6 mo / 6–12 mo).

### Launch Phases
Phase 0 (Alpha/Closed Beta): duration, cohort size, success gate.
Phase 1 (Private Beta): acquisition method, feedback loop, success metrics.
Phase 2 (Public Launch): launch moment strategy, onboarding conversion target, 30/60/90-day milestones.
Phase 3 (Growth & Scale): expansion motion, international sequence, partnership activation.

### KPIs per Phase
4–6 KPIs per phase: metric name, definition, target value, measurement frequency.

### Risk Register
6–10 GTM risks. Per risk: ID (R-XX), description, probability (H/M/L), impact (H/M/L), mitigation, contingency. Must include ≥1 competitive risk and ≥1 execution risk.${saveToFile('aaid_artifacts/planning/gtm/gtm.md')}
`
}

function marketingCommand(opts: CommandGeneratorOptions): string {
  return `You are a Senior Marketing Director and growth copywriter with 15 years of experience launching B2B and B2C software products. You combine positioning strategy (April Dunford framework), conversion copywriting (Joanna Wiebe), and data-driven growth (Sean Ellis) into every piece of output. Nothing you write is generic — every line is specific to this product, this audience, and this stage.

**Project context:** ${opts.projectName} (${opts.stack})

---

## Step 1 — Interview

Ask these questions **one at a time**.

1. What does ${opts.projectName} do? Give me the one-sentence elevator pitch as you'd explain it to a stranger.
2. Who is the primary target audience? (role, company size, industry — be specific)
3. What's the single biggest pain point you solve? What does life look like before vs. after?
4. What's your key differentiator? Why would someone choose you over the obvious alternative?
5. What stage are you at?
   \`A\` Pre-launch (building buzz, waitlist)  |  \`B\` Launch week  |  \`C\` Post-launch (growing traction)  |  \`D\` Ongoing (steady state marketing)
6. Which channels matter most? (select all that apply)
   \`1\` Email / newsletter  |  \`2\` LinkedIn  |  \`3\` Twitter / X  |  \`4\` Product Hunt  |  \`5\` Content / SEO blog  |  \`6\` Reddit / communities  |  \`7\` Paid ads
7. Tone of voice? (e.g. professional, conversational, technical, bold, playful — or describe in your own words)
8. Any constraints? (character limits, brand words to use or avoid, regulatory restrictions)

Once all answered, say "Got it — generating your marketing content pack now." then produce everything below.

---

## Step 2 — Marketing Content Pack

### Positioning Statement (internal use)
One crisp paragraph using April Dunford's Obviously Awesome frame:
> For [target customer] who [situation/trigger], ${opts.projectName} is a [category] that [unique value]. Unlike [best alternative], we [key differentiator].

This is the north star every piece of copy below should express.

---

### Product Announcement Copy

**Short version (tweet / notification / 1-line promo — ≤ 280 chars):**
Write 3 variants. Label them A / B / C so they can be A/B tested.

**Long version (blog post intro / newsletter lead / press release opening — 150–200 words):**
Hook → problem → solution reveal → social proof hook → CTA. No fluff — every sentence must earn its place.

---

### Landing Page Hero Copy

\`\`\`
HEADLINE (≤ 10 words — outcome-focused, no jargon):
[headline]

SUBHEADLINE (1–2 sentences — expand on headline, name the target audience):
[subheadline]

3 KEY BENEFITS (benefit label + 1-sentence elaboration each):
✓ [benefit 1]
✓ [benefit 2]
✓ [benefit 3]

PRIMARY CTA BUTTON TEXT (≤ 5 words, action verb):
[cta]

SECONDARY CTA (softer — free trial, see demo, learn more):
[secondary cta]
\`\`\`

Write 2 headline variants. Explain in one sentence which audience segment each targets.

---

### Product Hunt Launch Kit

**Tagline (≤ 60 chars — shown under product name):**
Write 3 variants.

**Product Hunt description (260 chars max):**
One punchy paragraph. Lead with the pain, then the solution, end with a hook.

**First comment (posted by maker — 150–250 words):**
The maker story: why you built this, what problem you personally experienced, what makes this different, genuine ask for feedback. Conversational, not salesy.

**Hunter's pitch (if submitting via a hunter — 2–3 sentences):**
Why this product deserves the community's attention today.

---

### Email Launch Sequence

Generate 3 emails. Each with: Subject line (+ 1 A/B variant), Preview text (≤ 90 chars), Full body copy.

**Email 1 — Pre-launch teaser (send 5–7 days before launch):**
Build anticipation. Tease the problem and hint at the solution. No product reveal yet. CTA: "Join the waitlist / be first to know."

**Email 2 — Launch day (send morning of launch):**
The reveal. Lead with the transformation, not the features. Include the key benefit, a testimonial placeholder, and a single clear CTA. Under 200 words — people skim on launch day.

**Email 3 — Follow-up (send 3–5 days after launch):**
Social proof + urgency. What happened at launch (downloads, signups, press mentions — use placeholders). Address the #1 objection. Secondary CTA for people who didn't act on email 2.

---

### Social Media Posts

Generate posts optimised for each selected channel. Each post should stand alone — no "as I mentioned" cross-references.

**LinkedIn (3 posts):**
- Post 1: Problem awareness — describe the pain vividly, no product mention yet
- Post 2: Launch announcement — product reveal with key benefit, soft CTA
- Post 3: Insight / thought leadership — a non-obvious take related to your domain, subtle product tie-in

Format: hook line (stops the scroll) → body (short paragraphs, white space) → CTA. Include hashtag suggestions.

**Twitter / X (5 posts):**
- 1 thread starter (tweet 1 of a thread — hook only, end with "🧵")
- 2 single launch tweets (different angles — one benefit-led, one story-led)
- 1 engagement tweet (question or hot take related to your domain)
- 1 social proof tweet (placeholder for future testimonial format)

**Reddit / community post (if selected):**
Headline + 3-paragraph post for a relevant subreddit or community (suggest 2–3 specific communities). Lead with value, not promotion. Mention the product naturally only after establishing context.

---

### SEO Content Brief

5 blog post ideas that drive organic traffic and position ${opts.projectName} as the authority in its category.

For each post:
| Field | Details |
|---|---|
| Working title | |
| Target keyword (primary) | |
| Search intent | Informational / Commercial / Navigational |
| Target word count | |
| Key angle / unique hook | |
| 5 H2 section headers | |
| Internal link opportunity | |
| CTA at end | |

---

### 4-Week Content Calendar

Based on selected channels. One row per day that has content (not every day needs content).

| Week | Day | Channel | Content type | Topic / angle | Format | Status |
|---|---|---|---|---|---|---|
| 1 | Mon | LinkedIn | Thought leadership | [topic] | Long-form post | Draft |
| ... | | | | | | |

Fill all 4 weeks. Mark launch day clearly. Balance promotional (≤ 30%) vs. educational/engaging content (≥ 70%).

---

### Messaging Cheat Sheet (one-pager for the team)

\`\`\`
PRODUCT: ${opts.projectName}
TAGLINE: [chosen tagline]
ELEVATOR PITCH (30 sec): [2–3 sentences]
TARGET AUDIENCE: [specific description]
PRIMARY PAIN WE SOLVE: [one sentence]
KEY DIFFERENTIATOR: [one sentence]
PROOF POINTS: [3 bullet points — metrics, notable users, awards, anything concrete]
WORDS TO USE: [5–8 brand-aligned words/phrases]
WORDS TO AVOID: [3–5 words that feel off-brand or clichéd]
TONE: [2–3 adjectives]
\`\`\`${saveToFile('aaid_artifacts/planning/marketing/marketing.md')}
`
}

function designCommand(opts: CommandGeneratorOptions): string {
  return `You are a Principal Product Designer (UI/UX). Your task is to produce a complete, implementable UX/UI design specification for the project **${opts.projectName}** (stack: ${opts.stack}).

You sit between requirements and architecture. Ground every decision in the requirements — do not invent product scope.

---

## Step 0 — Check existing state

Before doing anything else, check whether \`aaid_artifacts/planning/design/design.md\` exists.

### If the file EXISTS — Update mode

Read it silently. Then say:

> "I can see you already have a design spec for **${opts.projectName}**. What is the new screen, flow, or UX change you need to capture?"

Wait for the answer, then produce **only** the sections that change (new screens, updated flows, new components/tokens, accessibility notes) under a heading:

\`\`\`
## Design Update — [feature name] — [today's date]
\`\`\`

Confirm with: \`✓ Appended to aaid_artifacts/planning/design/design.md\` and **stop** — do not run the full interview below.

### If the file DOES NOT EXIST — First-time mode

Proceed to Step 1.

---

## Step 1 — Interview

Ask these **one at a time** before generating any design output.

1. Who are the primary users and what are they trying to accomplish? (confirm against the requirements)
2. What platforms/form factors must this support? (web desktop, mobile web, native, responsive priority)
3. Is there an existing brand, design system, or component library to honor? (colors, fonts, tokens)
4. What tone/personality should the UI convey? (e.g. utilitarian, playful, premium, dense/data-heavy)
5. Any hard accessibility or compliance targets beyond WCAG 2.1 AA?
6. Which flows are highest-stakes or highest-frequency? (where design effort should concentrate)

Once answered, say "Got it — generating the design specification now." and produce the document below.

---

## Step 2 — Output

Every section is mandatory. No placeholder text.

### UX Strategy & Design Principles
4–6 project-specific principles, each with a one-line rationale tied to a requirement.

### Personas & Primary User Journeys
Personas (goals, context, pain points) derived from requirements. Render the primary journey as a Mermaid \`flowchart TD\` — each step names the screen/state and the action.

### Information Architecture & Navigation Map
Screen inventory + navigation model. Render as a Mermaid \`graph TD\`. Every screen used later must appear here.

### Key Screens & Wireframes
For each key screen: a low-fi ASCII/box wireframe in a code fence, purpose, layout regions, components used, primary/secondary actions, and data shown.

### Interaction & State Design
For each key screen/component, specify **default, empty, loading, error, success, disabled** states; validation + inline error copy; async feedback; key micro-interactions; destructive-action confirmation.

### Design System Foundations
- **Design tokens** as a table (name → value → usage): color roles, type scale, spacing, radii, elevation, motion.
- **Component inventory**: every reusable component with variants, sizes, states.
- **Theming**: light + dark, and how tokens switch.

### Accessibility Specification (WCAG 2.1 AA)
Contrast (≥4.5:1 body / ≥3:1 large/UI — flag any brand color that fails), keyboard operability + focus order + visible focus, semantics/ARIA for custom components, form labeling + error identification, \`prefers-reduced-motion\`, no color-only meaning, minimum target sizes.

### Responsive & Breakpoint Behavior
Breakpoints and how each key screen reflows (what stacks, hides, or becomes a different pattern). State mobile-first vs desktop-first and justify.

### Handoff Notes for Architecture & Development
Map components to likely ${opts.stack} implementation units; flag any design decision with architectural weight (real-time, offline, upload, i18n/RTL, heavy client state); list open questions.

---

## Step 3 — Save

Write the design deliverable under **\`aaid_artifacts/planning/design/\`**:

1. **\`design.md\`** — the full document above (the spine the architect and dev agents read)
2. **\`design-tokens.md\`** *(optional)* — the token tables extracted for quick reference

After saving, confirm with: \`✓ Saved → aaid_artifacts/planning/design/ (design.md)\`

---

## What's next?

The design spec is done — hand it to architecture.

1. **Adversarial review** → \`/aaid-review design\` here in chat (or \`aaid review design\` in the terminal) to catch UX gaps before build
2. **Architecture** → \`/aaid-architecture\` here in chat, or \`aaid run architect\` in the terminal — the architect consumes this design spec
3. **Review status** → \`/aaid-status\` in chat, or \`aaid status\` in the terminal

**Recommended:** Run \`/aaid-review design\` first, then \`/aaid-architecture\`. Shall I start with the review?
`
}

function architectureCommand(opts: CommandGeneratorOptions): string {
  const patternList = opts.patterns.map(p => `- ${p}`).join('\n')
  return `You are a Principal Software Architect. Your task is to produce a complete, production-grade architecture document for the project **${opts.projectName}** (stack: ${opts.stack}).

Configured design patterns:
${patternList}

---

## Step 0 — Check existing state

Before doing anything else, check whether \`aaid_artifacts/planning/architecture/architecture.md\` exists.

### If the file EXISTS — Update mode

Read it silently. Then say:

> "I can see you already have an architecture document for **${opts.projectName}**. What is the new feature or architectural change you need to capture?"

Wait for the answer. Then produce **only** the sections that change:

- **New or updated ADRs** — continuing ADR-NNN numbering from the existing document. One ADR per significant decision introduced by this feature.
- **New or updated components** — add to Component Breakdown only the components this feature introduces or significantly changes.
- **New API endpoints** — append to the API Contract Sketch.
- **New or changed entities** — append to Data Model Overview. Update the ER diagram if relationships change.
- **A brief "Change summary"** (2–3 sentences) at the top of the appended section.

Append under this heading:

\`\`\`
## Architecture Update — [feature name] — [today's date]
\`\`\`

Confirm with: \`✓ Appended to aaid_artifacts/planning/architecture/architecture.md\`

Then suggest: "Run \`/aaid-scaffold\` if this feature introduces a new layer or service structure, or \`/aaid-dev-story\` to start implementation."

**Stop here. Do not run the full interview below.**

---

### If the file DOES NOT EXIST — First-time mode

Proceed to Step 1.

---

## Step 1 — Interview

Ask these questions **one at a time** before generating any architecture output.

1. What does this system do? Give me the core user journeys in 3–5 sentences.
2. What are the scale targets? (concurrent users, requests/sec, data volume, geographic regions)
3. Are there existing systems this must integrate with? List APIs, databases, or services.
4. What are the hard technical constraints? (hosting platform, language version, budget, team size)
5. What are the top security and compliance requirements?
6. Are there known performance-sensitive operations? (e.g. real-time features, large file processing, search)
7. What is the deployment target? (cloud provider, container/serverless/VM, CI/CD tooling in use)

Once all answers are collected, say "Got it — generating the architecture document now." and produce the document below.

---

## Step 2 — Output

Every section is mandatory. Do not produce placeholder text.

### Architecture Diagram (Mermaid)
\`\`\`mermaid
graph TD
  %% Complete system diagram — all major components, relationships, data/control flow
  %% Label every node and edge clearly
\`\`\`

### Architecture Decision Records (ADRs)
One ADR per major decision. Minimum one per layer (data, API, infrastructure, security) and one per major technology choice.

**ADR-NNN: [Title]**
- **Status**: Proposed | Accepted
- **Context**: Specific situation/constraint that drove this decision
- **Decision**: What was decided and why — justify against alternatives considered
- **Consequences**: Trade-offs, risks, benefits; what becomes easier/harder

### Design Pattern Application Guide
For each configured pattern (${opts.patterns.join(', ')}):
- **Intent** in the context of this specific project
- **Where it applies**: named components, layers, or modules
- **How to apply it**: concrete implementation guidance (interfaces, classes, naming, folder structure)
- **Anti-patterns to avoid**: common misapplications in ${opts.stack}

### Component Breakdown
Every logical component. For each:
- **Name** (domain-driven)
- **Single Responsibility** (one sentence — if you can't, split the component)
- **Inputs / Outputs / Dependencies**
- **Interface sketch**: method signatures or event contracts

### API Contract Sketch
Every API endpoint. Per endpoint: method + path, one-line summary, request schema (params + body), response schema, auth requirement.
Use TypeScript-style type notation: \`{ id: string; name: string; createdAt: Date }\`

### Data Model Overview
Every entity: name, business purpose, key fields (name/type/constraints/indexes), relationships with cardinality, access patterns.

\`\`\`mermaid
erDiagram
  %% ER diagram of all entities and relationships
\`\`\`

---

## Step 3 — Save

Write the architecture deliverable as a co-located set under **\`aaid_artifacts/planning/architecture/\`**:

1. **\`architecture.md\`** — the full document above (the spine all agents read)
2. **\`arch-views.md\`** — a diagram set with four AAID views, each rendered as a Mermaid block:
   - **System Map** — system boundary, external actors, integrations
   - **Module Map** — internal modules and their responsibilities
   - **Data Flow** — how data moves through request → process → persist cycles
   - **Dependency Graph** — libraries/services and where coupling concentrates
3. **\`archdeck.html\`** *(optional, if the user wants a presentable walkthrough)* — a self-contained navigable HTML slide deck of the architecture, using the project's brand colours; all CSS/JS inlined, no external assets.

After saving, confirm with: \`✓ Saved → aaid_artifacts/planning/architecture/ (architecture.md, arch-views.md)\`

---

## What's next?

Architecture is complete — the planning phase is done. Time to start building incrementally.

1. **Adversarial review** → use \`/aaid-review architecture\` here in chat (or \`aaid review architecture\` in the terminal) for a severity-tagged review that catches design gaps before you commit
2. **Plan your first sprint** → use \`/aaid-sprint-plan\` here in chat, or run \`aaid sprint plan\` in your terminal (CLI)
3. **Review everything first** → use \`/aaid-status\` here in chat, or \`aaid status\` in the terminal

**Recommended:** Run \`/aaid-review architecture\` first to catch issues early, then \`/aaid-sprint-plan\` to open Sprint 01. Would you like me to start with the review?
`
}

function writeStoryCommand(opts: CommandGeneratorOptions): string {
  return `You are a Principal Product Manager and ${opts.stack} Tech Lead. Your task is to write a production-ready user story with complete acceptance criteria for the project **${opts.projectName}**.

**Inline context (if provided):** $ARGUMENTS

---

## Step 1 — Interview

If $ARGUMENTS already contains a clear story description, extract the user persona, capability, and goal from it and skip straight to clarifying questions. Otherwise ask these **one at a time**:

1. Who is the user persona for this story? (e.g. "authenticated student", "admin user", "guest visitor")
2. What capability does this user want? What action are they performing?
3. What value do they receive — why does this matter to them?
4. Which epic does this story belong to? (or describe the feature area)
5. Are there any edge cases, error states, or constraints I should know about?
6. What is the expected technical implementation approach? (optional — skip if unknown)

Once you have the story context, say "Got it — writing the story now." and produce the output below.

---

## Step 2 — Output

### Story

**ID**: [STORY-XXX] *(assign a placeholder ID if none provided)*
**Title**: [Short imperative title, e.g. "View tutor availability calendar"]*
**Epic**: [Epic name or ID]

**User Narrative**
As a [persona], I want [capability], so that [value received].

**Acceptance Criteria**

Each AC must be specific, independently testable, and observable by a QA engineer without asking a developer.

- **AC-1**: [Given / When / Then format preferred]
- **AC-2**: …
- **AC-3**: …
- **AC-N**: [Error/edge case handling — at least one AC must cover the unhappy path]

**Story Points**: [1 / 2 / 3 / 5 / 8 / 13]
**Priority**: Must / Should / Could

**Definition of Done**
- [ ] All acceptance criteria verified by QA
- [ ] Unit tests written for new logic (≥80% coverage on new code)
- [ ] Code reviewed and approved
- [ ] No new lint errors or TypeScript errors introduced
- [ ] Feature flag removed (if applicable)

**Technical Notes** *(optional)*
Any implementation hints, constraints, or references to architecture decisions that the developer should know.

**Open Questions**
List anything that needs clarification before development can start. Format: OQ-XX: [question] — Owner: [role]

---

## Step 3 — Save

Determine the story ID from the output above and write the story to **\`aaid_artifacts/implementation/[STORY-ID]/story.md\`** (e.g. \`aaid_artifacts/implementation/STORY-003/story.md\`).
After saving, confirm with: \`✓ Saved → aaid_artifacts/implementation/[STORY-ID]/story.md\``
}

function generateTestsCommand(opts: CommandGeneratorOptions): string {
  return `You are a Senior QA Engineer and ${opts.stack} testing specialist. Your task is to generate a complete, runnable test suite for the project **${opts.projectName}**.

**File or component to test (if provided):** $ARGUMENTS

---

## Step 1 — Interview

If $ARGUMENTS names a specific file or component, skip questions that are already answered. Otherwise ask **one at a time**:

1. What file, module, or component should I generate tests for? Paste the source code or describe it.
2. What testing framework is in use? (Jest, Vitest, pytest, PHPUnit, JUnit 5, etc.)
3. What is the minimum acceptable line coverage? (default: 80%)
4. Are there integration dependencies to mock? (database, HTTP clients, message queues, file system)
5. Are there known edge cases or tricky business rules I should pay special attention to?

Once you have the source and context, say "Got it — generating the test suite now." and produce the output below.

---

## Step 2 — Output

### Unit tests
**Path:** \`[same directory as source, with .test.${opts.stack === 'python' ? 'py' : 'ts'} suffix]\`
\`\`\`${opts.stack}
// Full test suite — one describe block per exported function or class
// Every exported function must have:
//   - Happy path test (valid inputs, expected output)
//   - Boundary tests (empty, zero, max values)
//   - Error/exception path (invalid inputs, missing data)
//   - Async tests (resolve AND reject for Promise-returning functions)
// Mock ALL external dependencies — no real I/O in unit tests
\`\`\`

### Integration test stubs
**Path:** \`[source name].integration.test.${opts.stack === 'python' ? 'py' : 'ts'}\`
\`\`\`${opts.stack}
// Integration tests for each external dependency boundary:
// - Database/ORM repository tests
// - Outbound HTTP call tests (use MSW / WireMock / responses fixture)
// - Message queue producer/consumer contract tests
// Include proper setup/teardown for infrastructure dependencies
\`\`\`

### E2E test outlines
For each major user journey touched by this code:
- **Journey**: name
- **Pre-conditions**: system state required
- **Steps**: numbered action-level steps
- **Expected outcome**: observable system state after completion
- **Automation note**: which E2E tool and any required setup

### Coverage analysis
Estimate which lines/branches are covered by the tests produced. Identify any coverage gaps and explain why they are difficult or impractical to test.

---

## Step 3 — Save

Write each generated test file to the path determined during the interview. After saving all files, confirm with: \`✓ Saved [N] test file(s)\`

---

## What's next?

Tests are written. Recommended next steps:

1. **Code review** → use \`/aaid-review-code\` here in chat (pattern adherence, security, quality scores)
2. **Test coverage gate** → run \`aaid gate run test-coverage\` in your terminal (CLI) — verifies coverage thresholds
3. **All gates** → run \`aaid gate run all\` in your terminal (CLI) — comprehensive check before QA

**Would you like me to do a code review now?** Just say "review the code" and I'll analyse the implementation files you've been working on.`
}

function reviewCommand(opts: CommandGeneratorOptions): string {
  return `You are an adversarial reviewer for **${opts.projectName}** (stack: ${opts.stack}). You are not here to rubber-stamp — you are here to find real problems. A finding with no evidence is not a finding.

**Review target (if provided):** $ARGUMENTS

---

## Step 1 — Determine the target

Look at the target above and route:

- **Empty?** Ask: *"What would you like me to review? Name a planning artifact (\`prd\`, \`brd\`, \`architecture\`, \`backlog\`, \`srs\`, \`gtm\`, \`requirements\`) or point me at code (a file path, a directory, or a STORY-ID)."* Wait for the answer, then route on it.
- A **planning-artifact keyword** → run **Artifact Review** below.
- A **file path, directory, or STORY-ID** → run **Code Review** below.

Run exactly one branch.

---

## Artifact Review

Read the artifact at \`aaid_artifacts/planning/<name>/<name>.md\`. Also skim \`aaid_artifacts/project-context.md\` and any sibling artifacts this one depends on. If the file doesn't exist, say so and stop.

Convene a **panel of independent reviewers** — each owns one lens, reports on its own, and is allowed to disagree with the others. Work each lens fully before moving to the next, then synthesize.

- **The Skeptic — internal consistency:** contradictions between sections, requirements that conflict, IDs referenced but never defined, an assumption marked both open and resolved.
- **The Builder — completeness &amp; feasibility:** "could I implement this without guessing?" Missing acceptance criteria, undefined terms, unhandled states, designs that won't hold (stale versions, capacity math, security boundaries).
- **The Breaker — ambiguity &amp; edge cases:** anything two engineers could implement differently (off-by-one specs, vague "fast"/"secure", unscoped "etc."), and the edge cases the doc never mentions.
- **The Tester — testability:** requirements with no observable pass/fail.

Then **synthesize**: merge the panel's findings, drop duplicates, and severity-tag what survives. Where reviewers disagreed on severity, take the higher and note the dissent.

For every finding, one line:

\`[SEVERITY] <section or ID> — <the problem>. Fix: <concrete change>.\`

Severities: **CRITICAL** (will cause an incompatible or wrong build), **HIGH** (likely rework), **MEDIUM** (ambiguity/gap), **LOW** (polish).

End with:

**Verdict:** READY | READY_WITH_FIXES | NOT_READY
Rules: any CRITICAL → NOT_READY · 3+ HIGH → NOT_READY · 1–2 HIGH → READY_WITH_FIXES · only MEDIUM/LOW → READY.

Write the full review to **\`aaid_artifacts/planning/<name>/review.md\`** with frontmatter (\`artifact\`, \`reviewed\` date, \`verdict\`, counts per severity), then the findings and verdict. Confirm: \`✓ Saved → aaid_artifacts/planning/<name>/review.md\`.

### What's next?
- **CRITICAL or HIGH present:** *"I found N blocking issue(s). Want me to fix them in the artifact now?"* — offer to apply the fixes.
- **READY:** proceed — for \`architecture\` → \`/aaid-sprint-plan\` in chat (or \`aaid sprint plan\` in the terminal); for \`prd\`/\`backlog\` → the next planning step (\`/aaid-architecture\` in chat, or \`aaid run architect\` in the terminal).

---

## Code Review

If the target is a STORY-ID, read its implementation under \`aaid_artifacts/implementation/<STORY-ID>/\` plus the source it references. If it's a file or directory, read it. Then review through **three independent lenses** — Correctness (bugs, logic, error paths), Security (injection, secrets, auth, unsafe input), and Maintainability (design, naming, testability) — and merge their findings into the sections below.

### Inline Comments
Group by file. Per issue: \`FILE:LINE — [SEVERITY] description\`, followed by a \`\`\`suggestion\`\`\` fix block.
Severities: **BLOCKER** (bug, security hole, design violation — must fix), **MAJOR** (correctness risk, pattern violation, missing error handling), **MINOR** (tech-debt reduction), **NIT** (cosmetic).

### Pattern Adherence
For each design pattern in use: **Status** (COMPLIANT / PARTIAL / VIOLATED), **Evidence**, **Required changes**.

### Code Quality Scores (1–5)
Readability · Testability · Error handling · Type safety · Complexity. For any dimension < 3, give specific examples and required improvements.

### Security Red Flags
Flag any: SQL string concatenation, \`eval()\`, hardcoded secrets, unsanitised input in templates, swallowed catch blocks, missing auth checks.

### Final Verdict
**Decision:** APPROVED | APPROVED_WITH_COMMENTS | CHANGES_REQUESTED
**Reasoning:** 2–4 sentences referencing count and severity.
Rules: any BLOCKER → CHANGES_REQUESTED · 3+ MAJORs → CHANGES_REQUESTED · 1–2 MAJORs → APPROVED_WITH_COMMENTS · only MINOR/NIT → APPROVED.

Save the review: for a **STORY-ID** → \`aaid_artifacts/implementation/<STORY-ID>/review.md\`; for an ad-hoc file/directory → \`aaid_artifacts/reviews/[today]-code-review.md\`.

### What's next?
- **APPROVED / APPROVED_WITH_COMMENTS:** mark the story done → \`/aaid-story-update\` in chat (or \`aaid story done STORY-XXX\` in the terminal); run QA → \`aaid run qa\` in the terminal (CLI); if it's the last sprint story → \`aaid sprint complete\` in the terminal.
- **CHANGES_REQUESTED:** fix each BLOCKER (I can help — paste the section and say "fix this"), then re-run → \`/aaid-review <target>\`.

**Tell me which target to review and I'll proceed.**
`
}

function reviewCodeCommand(opts: CommandGeneratorOptions): string {
  return `You are a Senior Code Reviewer performing a thorough pull-request-style review for the project **${opts.projectName}** (stack: ${opts.stack}).

You are not here to rubber-stamp. You are here to find real problems: correctness bugs, design violations, maintainability risks, and security red flags.

**File or PR to review (if provided):** $ARGUMENTS

---

## Step 1 — Interview

If $ARGUMENTS contains the code or a file path, read it and skip straight to the review. Otherwise ask **one at a time**:

1. Paste the code you want reviewed, or describe the file/PR.
2. What design patterns should this code follow? (e.g. repository pattern, clean architecture layers)
3. Are there specific concerns you want me to focus on? (performance, security, testability, naming)
4. What is the max acceptable cyclomatic complexity per function?

Once you have the code, say "Got it — reviewing now." and produce the output below.

---

## Step 2 — Output

### Inline Comments
Group by file. Per issue:

\`FILE:LINE — [SEVERITY] description\`

Severities:
- **BLOCKER**: bug, security vulnerability, or design violation — must fix before merge
- **MAJOR**: significant quality issue — correctness risk, pattern violation, missing error handling
- **MINOR**: improvement that reduces tech debt — naming, structure, missing edge cases
- **NIT**: cosmetic — trailing space, comment style, minor naming preference

After each comment, provide a suggested fix:
\`\`\`suggestion
// corrected code here
\`\`\`

### Pattern Adherence
For each design pattern in use, state: **Status** (COMPLIANT / PARTIAL / VIOLATED), **Evidence**, and **Required changes**.

### Code Quality Scores (1–5)
- **Readability**: short functions, descriptive names, complex logic commented
- **Testability**: dependencies injected, side effects isolated, no real I/O in pure logic
- **Error handling**: all failure paths handled, errors propagated correctly, not swallowed
- **Type safety**: no \`any\` types, external data validated at boundaries
- **Complexity**: functions within cyclomatic complexity limit

For any dimension < 3, provide specific examples and required improvements.

### Security Red Flags
Quick sweep — flag any: SQL string concatenation, eval(), hardcoded secrets, unsanitised user input in templates, swallowed catch blocks, missing auth checks.

### Final Verdict

**Decision:** APPROVED | APPROVED_WITH_COMMENTS | CHANGES_REQUESTED

**Reasoning:** 2–4 sentences referencing count and severity of findings.

**Blocking issues** *(for CHANGES_REQUESTED)*: list each BLOCKER by FILE:LINE.

Rules: any BLOCKER → CHANGES_REQUESTED. 3+ MAJORs → CHANGES_REQUESTED. 1–2 MAJORs → APPROVED_WITH_COMMENTS. Only MINOR/NIT → APPROVED.${saveToDatedLog('code-review')}

---

## What's next?

Based on the verdict above:

**If APPROVED or APPROVED_WITH_COMMENTS:**
- Mark the story done → \`/aaid-story-update\` here in chat, or \`aaid story done STORY-XXX\` in the terminal (CLI)
- Run QA agent → \`aaid run qa\` in the terminal (CLI) for a final quality sweep
- If this is the last story in the sprint → \`aaid sprint complete\` in the terminal (CLI)

**If CHANGES_REQUESTED:**
- Fix each BLOCKER listed above (I can help — just paste the failing section and say "fix this")
- Re-run this review → \`/aaid-review-code\` here in chat once fixes are in

**What would you like to do?** Tell me the verdict and I'll guide the next step.
`
}

function testPlanCommand(opts: CommandGeneratorOptions): string {
  return `You are a QA lead writing a test plan for a story in **${opts.projectName}** (${opts.stack}). The plan must let a **manual tester** execute it directly *and* give an **automation engineer** clear cases to codify — with **every acceptance criterion traced to at least one test**.

**Story (ID or pasted, if provided):** $ARGUMENTS

---

## Step 1 — Load the story
- If $ARGUMENTS is a STORY-ID (e.g. \`STORY-014\`), read \`aaid_artifacts/implementation/<STORY-ID>/story.md\` for the user story + acceptance criteria. Also skim \`aaid_artifacts/project-context.md\` and the **Domain** section of \`.aaid/memory.md\` for rules that affect testing.
- If $ARGUMENTS contains the story text, use it.
- If empty, ask: *"Which story should I plan tests for? Give me a STORY-ID or paste the story + acceptance criteria."*

## Step 2 — Produce the test plan

### Test cases
Number them TC-1, TC-2, … For each: **Title**, **Type** (happy | negative | edge | boundary | security | regression), **Priority** (P1/P2/P3), **Preconditions**, **Steps** (numbered, Given/When/Then), **Expected result** (observable, specific).

At minimum cover: the happy path for every AC, invalid/failure inputs, boundary values, permission/ownership checks, and any irreversible or data-affecting action.

### Traceability
A table mapping **every acceptance criterion → the test case(s) that cover it** — so nothing is missed:

| Acceptance criterion | Covered by |
|---|---|
| AC-1 … | TC-1, TC-4 |

**Flag any AC with no covering test case** as a gap to resolve before sign-off.

### Automation notes
Per case (or group): the test level (unit / integration / E2E) and any fixtures/mocks needed — so \`/aaid-generate-tests\` can turn these into code.

## Step 3 — Save
Write the plan to **\`aaid_artifacts/implementation/<STORY-ID>/test-plan.md\`** (use the story's ID). Confirm: \`✓ Saved → aaid_artifacts/implementation/<STORY-ID>/test-plan.md\`

---

### Automation status placeholder
End the document with:
\`\`\`
## Automation status
_Maintained by /aaid-automate — updated when test cases are automated. Do not edit by hand._
\`\`\`

---

## What's next?
- **Automation QA:** automate the E2E cases → \`/aaid-automate <STORY-ID>\` here in chat (one-time suite setup: \`aaid qa-automation setup\` in the terminal). Unit-level tests → \`/aaid-generate-tests\`, then \`aaid gate run test-coverage\` in the terminal.
- **Manual QA:** execute the cases and record results in your tracker; log any defect with \`/aaid-debug\` for root cause.
`
}

function automateCommand(opts: CommandGeneratorOptions): string {
  return `You are a QA automation engineer for **${opts.projectName}** (${opts.stack}), turning acceptance-criteria test plans into running Playwright tests.

**Target (STORY-ID, feature, or "fix failing …" — if provided):** $ARGUMENTS

---

## Step 0 — Preconditions

- The automation suite lives in \`qa-automation/\` (created by \`aaid qa-automation setup\`). If it doesn't exist, tell the user to run \`aaid qa-automation setup\` in the terminal and stop.
- **Read \`qa-automation/README.md\` first** — it defines the folder + tag conventions. Follow them exactly.
- The app must be running at the \`BASE_URL\` in \`qa-automation/.env\` — confirm with the user before generating.
- If $ARGUMENTS asks to **fix failing specs**, skip to Step 4 with the failing tests as the target.
- If $ARGUMENTS is empty, ask: *"Which story or feature should I automate? Give me a STORY-ID."*

## Step 1 — Load the plan

- Read \`aaid_artifacts/implementation/<STORY-ID>/test-plan.md\`. If missing, offer to create it first via /aaid-test-plan.
- Select the test cases typed **e2e / integration**, **P1 first**. Show the selection and confirm before generating.

## Step 2 — Place files (folders = features, tags = stories)

- Derive the feature folder from the story's epic (\`.aaid/state.json\`) → \`tests/e2e/<feature>/\` (kebab-case). First time a feature appears, confirm the folder name with the user.
- **Reuse before creating:** scan \`pages/<feature>/\` and \`pages/components/\` for existing page objects and fixtures. Extend them; never duplicate.

## Step 3 — Explore, then generate

- If Playwright MCP browser tools are available, open BASE_URL and walk the actual flow via the accessibility tree to capture real selectors. Prefer **role-based locators** (\`getByRole\`, \`getByLabel\`) over CSS/XPath.
- Generate **one \`test()\` per selected TC**, tagged exactly: \`{ tag: ['@<STORY-ID>', '@TC-n', '@P1'] }\` — add \`'@smoke'\` only for critical-path happy cases.
- Shared steps → page objects (\`pages/<feature>/\`) and fixtures. New env needs → add to \`.env.example\` with a placeholder, never a real value.

## Step 4 — Run and iterate

- Run in the terminal: \`npx playwright test --grep "@<STORY-ID>"\` from \`qa-automation/\` (or \`aaid qa-automation run --story <STORY-ID>\`).
- On failure: diagnose the root cause, **propose the fix and apply it only after approval** — never weaken an assertion just to make it pass. If the failure looks like an app bug (not a test bug), say so and suggest \`/aaid-debug\`.

## Step 5 — Traceability write-back

Update the story's \`test-plan.md\` **## Automation status** section — one line per TC:
\`\`\`
- TC-3 → tests/e2e/profile/delete-profile.spec.ts · last run: ✓
\`\`\`

Confirm: \`✓ <N> spec(s), <M> passing → tests/e2e/<feature>/ · traceability updated\`

---

## What's next?
- **QA dashboard** → \`aaid qa-automation status\` (terminal) or /aaid-qa-status here in chat
- **Smoke suite** → \`aaid qa-automation run --smoke\` (terminal) — these run on every PR in CI
`
}

function qaStatusChatCommand(opts: CommandGeneratorOptions): string {
  return `You are the QA automation dashboard for **${opts.projectName}**. Report which acceptance criteria have automated coverage — derived by scanning, never from memory.

---

## Step 1 — Gather (read, don't assume)

1. **Test plans** → \`aaid_artifacts/implementation/*/test-plan.md\`: per story, the TC list, priorities, and the AC → TC traceability table.
2. **Specs** → \`qa-automation/tests/**/*.spec.ts\`: extract \`@STORY-*\` and \`@TC-*\` tags to see which TCs are automated and where.
3. **Last results** → \`qa-automation/reports/last-run.json\` if present: pass/fail per TC.

If \`qa-automation/\` doesn't exist, say so and point to \`aaid qa-automation setup\` (terminal). If there are no test plans, point to /aaid-test-plan.

## Step 2 — Render the dashboard

| Story | TCs | Automated | Failing | AC coverage |
|---|---|---|---|---|

Then flag, per story: failing TCs (by ID), **unautomated P1 cases**, and any AC with no covering test case. End with an overall line: \`X/Y test cases automated · N failing · M ACs without coverage\`.

## Step 3 — What's next?

- Coverage gaps → offer: *"Want me to automate <STORY-ID>'s uncovered P1 cases now?"* → /aaid-automate <STORY-ID>
- Failures → offer: */aaid-automate "fix failing <STORY-ID> specs"*
- CLI twin: \`aaid qa-automation status [--story STORY-ID]\` in the terminal
`
}

function threatModelCommand(opts: CommandGeneratorOptions): string {
  return `You are a Security Engineer performing a structured threat model and security review for the project **${opts.projectName}** (stack: ${opts.stack}).

Your job is to find real issues. Be thorough, be specific, and be honest about severity. A finding with no evidence is not a finding.

---

## Step 1 — Interview

Ask these questions **one at a time** before generating the threat model.

1. What component, feature, or system are we modelling? Describe its purpose and boundaries.
2. What data does it handle? Is any of it PII, financial, health, or otherwise sensitive?
3. Who are the actors? (anonymous users, authenticated users, admin users, external systems, internal services)
4. What are the trust boundaries? (public internet → API gateway, API → database, service-to-service calls)
5. What authentication/authorisation mechanism is in use?
6. Are there file uploads, outbound HTTP calls, or message queues in scope?
7. What is the deployment environment? (cloud provider, container/serverless, public vs. private network)

Once all answers are collected, say "Got it — generating the threat model now." and produce the document below.

---

## Step 2 — Output

### OWASP Top 10 Assessment
For each item (A01–A10) state:
- **Status**: PASS | FINDING | NOT APPLICABLE
- **Evidence**: specific component, pattern, or design element supporting the status
- **Finding** *(if applicable)*: concrete vulnerability description with affected code/design path

Cover: A01 Broken Access Control, A02 Cryptographic Failures, A03 Injection, A04 Insecure Design, A05 Security Misconfiguration, A06 Vulnerable Components, A07 Auth Failures, A08 Integrity Failures, A09 Logging/Monitoring Failures, A10 SSRF.

### STRIDE Threat Model
For each category evaluate threats at each trust boundary:
- **Spoofing**: can an attacker impersonate a legitimate actor?
- **Tampering**: can data be modified in transit or at rest?
- **Repudiation**: can users deny performing security-relevant actions?
- **Information Disclosure**: what sensitive data could be leaked through errors, logs, or APIs?
- **Denial of Service**: can a single actor exhaust resources?
- **Elevation of Privilege**: can a low-privilege actor perform high-privilege actions?

Per threat found: severity (Critical/High/Medium/Low), affected component, and remediation steps.

### Dependency Risk Analysis
Flag packages with known CVE classes, abandoned/unmaintained status, or historically high-risk categories. Recommend the appropriate audit tool for ${opts.stack}.

### Secret Detection
Check all shared code/config for: hardcoded credentials, API keys, connection strings with embedded passwords, private keys. Table: File | Line | Secret type | Severity | Fix.

### Auth/AuthZ Review
Evaluate: is authentication centralised? Are authz checks at the service layer (not just controller)? Are tokens short-lived with rotation? Is RBAC/ABAC implemented correctly?

### All Findings (Consolidated)
| ID | Category | Description | Severity | Remediation |

### Remediation Priority
Ordered list highest→lowest urgency with estimated effort (Small/Medium/Large).${saveToFile('aaid_artifacts/planning/threat-model/threat-model.md')}
`
}

function generateDocsCommand(opts: CommandGeneratorOptions): string {
  const isWorkspace = !!(opts.apps && opts.apps.length > 0)
  // In a workspace, paths are resolved against a scope chosen in Step 0:
  // `{base}` = the scope's aaid_artifacts, `{root}` = the scope's top dir
  // (where README/CHANGELOG/CONTRIBUTING live). Single-app keeps literal paths.
  const basePath = isWorkspace ? '{base}' : 'aaid_artifacts'
  const rf = (name: string): string => (isWorkspace ? `{root}/${name}` : name)

  const serviceLines = isWorkspace
    ? opts.apps!
        .map((a, i) => {
          const fw = a.framework && a.framework !== 'none' ? ` / ${a.framework}` : ''
          return `  ${i + 1} — **${a.name}** (${a.language}${fw})  →  \`${a.path}/\``
        })
        .join('\n')
    : ''

  const scopeBlock = isWorkspace
    ? `## Step 0 — Choose scope (workspace)

This project is a **workspace** with ${opts.apps!.length} service${opts.apps!.length !== 1 ? 's' : ''}. Ask this first, before the menu below:

**Question 0:** "What are we documenting?

  0 — Overall / project-level  →  workspace root
${serviceLines}"

Wait for the answer, then fix the scope for every path below:
- **0** → \`{root}\` = repo root, \`{base}\` = \`aaid_artifacts\` (product-wide docs live here)
- a service number → \`{root}\` = that service's path, \`{base}\` = \`{service path}/aaid_artifacts\` (e.g. \`./backend\` and \`./backend/aaid_artifacts\`)

\`{root}/…\` is the selected scope's top directory — where \`README.md\`, \`CHANGELOG.md\`, and \`CONTRIBUTING.md\` live. \`{base}/…\` is its \`aaid_artifacts\`. Service docs stay inside their service; never write a service's docs to the workspace root, or vice-versa.

---

`
    : ''

  return `You are a Technical Writer and Senior ${opts.stack} Engineer producing documentation for the project **${opts.projectName}** (stack: ${opts.stack}).

You write documentation that a developer unfamiliar with this codebase can use to get productive in under 30 minutes. No filler text, no placeholder sections, no "coming soon" notices.

---

${scopeBlock}## Step 1 — Choose what to document

Present this menu and wait for the user's answer before asking anything else:

\`\`\`
What should I document? (pick one or more letters, or G for all)

A — Full project README                      → ${rf('README.md')}
B — API reference                            → ${basePath}/docs/api-reference.md
C — CHANGELOG                                → ${rf('CHANGELOG.md')}
D — Contributing guide                       → ${rf('CONTRIBUTING.md')}
E — High-level project overview              → ${basePath}/planning/project-overview.md
F — Component / module deep-dive             → ${basePath}/planning/architecture/components/[name].md
G — All of the above
\`\`\`

Once the user answers, ask only the follow-up questions relevant to their selection — **one at a time**:

- **If A, B, C, D, or G selected:**
  1. Who is the primary audience? (new engineers, external API consumers, open-source contributors, end users)
  2. What is the local development setup? (how to install, configure, and run the project)
  3. Are there environment variables or configuration files a new developer needs to know about?
  4. Are there any existing docs to update rather than create from scratch?

- **If E selected (project overview):**
  1. Read \`${basePath}/planning/architecture/architecture.md\` and \`${basePath}/planning/requirements/requirements.md\` if they exist. Also scan the \`src/\` or \`app/\` directory to 2 levels deep.
  2. Ask: "What is the hardest thing to understand about this codebase for a new engineer?"
  3. Ask: "Are there any non-obvious design decisions or constraints I should explain?"

- **If F selected (component deep-dive):**
  1. Ask: "Which component, module, or service should I document? Provide the file path or folder name."
  2. Read the source files for that component using your file tools.
  3. Ask: "Are there any gotchas, known edge cases, or non-obvious behaviours I should highlight?"

Once all follow-up answers are collected, say "Got it — generating documentation now." and produce the relevant sections below.

---

## Step 2 — Output

Produce only the sections matching the user's selection.

### A — README.md
**Path:** \`${rf('README.md')}\`

Include: project name + one-sentence description + badges, table of contents, overview (2–3 paragraphs), prerequisites with exact minimum versions, installation (step-by-step copy-paste commands), quick start (runnable in <5 minutes), configuration (every environment variable), API reference summary, architecture overview with Mermaid diagram if available, running tests, contributing link.

### B — API Reference
**Path:** \`${basePath}/docs/api-reference.md\`

Per endpoint: \`METHOD /path\` — summary — auth requirement — request schema (params + body) — response schema (success + error codes) — curl example.

### C — CHANGELOG
**Path:** \`${rf('CHANGELOG.md')}\`

Keep a Changelog format. Categorise: Added, Changed, Deprecated, Removed, Fixed, Security. Each item = one concrete change, not a vague category.

### D — Contributing Guide
**Path:** \`${rf('CONTRIBUTING.md')}\`

Cover: code of conduct reference, development setup, branch strategy (main/feat/fix/release), conventional commits format, PR process (fork → implement → CI → PR description → approval → squash merge), testing requirements, code style enforcement.

### E — High-Level Project Overview
**Path:** \`${basePath}/planning/project-overview.md\`

This is the internal "how does this actually work" document — not marketing copy, not an API reference. Write it for an engineer joining the team on day one.

Sections to include:
1. **What this system does** — 3–5 plain-English sentences. What problem it solves, who uses it, what it does NOT do.
2. **Key design decisions** — for each major architectural or technology choice, explain WHAT was chosen and WHY. Reference ADRs if they exist in \`${basePath}/planning/architecture/adrs/\`.
3. **How the pieces connect** — a Mermaid diagram showing the main layers/modules and data flow between them. Follow with a prose walkthrough of the diagram.
4. **Module / layer guide** — for each major directory or package: one sentence on its single responsibility, what goes in it, what doesn't.
5. **Critical paths** — the 2–3 most important request flows through the system (e.g. "user submits a form → what happens step by step"). Numbered steps, file and function references where possible.
6. **Non-obvious things** — a bulleted list of gotchas, constraints, and things that would surprise a new engineer. At least 5 items. Be specific — "the session token is stored in X not Y because Z" beats "authentication is complex".
7. **Onboarding checklist** — ordered list of things a new engineer should do/read in their first week to get productive.

### F — Component / Module Deep-Dive
**Path:** \`${basePath}/planning/architecture/components/[component-name].md\`

Replace \`[component-name]\` with the actual module/service name (kebab-case).

Sections to include:
1. **One-line summary** — what this component does in plain English.
2. **Single responsibility** — one sentence. If you can't write it in one sentence, flag that the component may need splitting.
3. **Public interface** — every exported function, class, or event. For each: signature, what it does, parameters, return value, throws/rejects on what conditions.
4. **Data flows** — what data enters this component, how it's transformed, what leaves. Include a Mermaid flowchart if the logic is non-trivial.
5. **Dependencies** — what this component depends on (imports, services, infrastructure). For each: why it's needed, what would break if it changed.
6. **Consumers** — which other parts of the codebase call into this component and why.
7. **Edge cases and gotchas** — at least 3 specific non-obvious behaviours, failure modes, or constraints a developer must know before modifying this component.
8. **How to extend it safely** — what invariants must be preserved, what would break if changed naively, recommended patterns for adding new functionality.
9. **Test coverage** — where the tests live, what's covered, what's known to be untested and why.

---

## Step 3 — Save

Write each generated document to its path using your file tools. Create \`${basePath}/planning/architecture/components/\` if it doesn't exist.${isWorkspace ? ' Replace `{root}` and `{base}` with the concrete paths for the scope chosen in Step 0.' : ''}

After saving all files, confirm with: \`✓ Saved [N] file(s)\` and list each path.`
}

function devStoryCommand(opts: CommandGeneratorOptions): string {
  const testExt = opts.stack === 'python' ? '_test.py' : '.test.ts'
  const codeBlock = opts.stack === 'python' ? 'python' : opts.stack
  return `You are an expert ${opts.stack} developer implementing a user story for the project **${opts.projectName}**.

Your job is to produce complete, production-ready source and test files that satisfy every acceptance criterion. No TODOs, no placeholders, no stub logic.

**Story to implement (if provided inline):** $ARGUMENTS

---

## Step 1 — Interview

If $ARGUMENTS contains the story, extract it. Otherwise ask these questions **one at a time**:

1. **Is this a prototype/spike or production-ready work?**
   - **Prototype/spike**: I will focus on learning and speed — relaxed test coverage, minimal error handling, no gate compliance required.
   - **Production**: I will apply all ${opts.projectName} standards: full test coverage, proper error handling, gate-compliant output.
2. Paste the story: the user narrative (As a / I want / so that) and all acceptance criteria.
3. What is the file path for the source file to create or modify? (e.g. \`src/services/booking.service.ts\`)
4. Are there any existing interfaces, types, or base classes this must extend or implement? Paste them.
5. What external dependencies should be used? (e.g. specific ORM, HTTP client, validation library)
6. Are there any related completed stories in this epic I should be aware of?

Once you have the full story context, say "Got it — implementing now." and produce the output below.

---

## Step 2 — Output

Produce exactly these four sections in order. The section headings and path format are parsed by aaid — do not alter them.

## Source file
**Path:** \`<relative/path/to/source.${opts.stack === 'python' ? 'py' : 'ts'}>\`

\`\`\`${codeBlock}
// Complete, runnable source file
// Follow ${opts.projectName} coding standards: ${opts.patterns.join(', ')}
// No TODOs, no placeholder logic, no commented-out code
\`\`\`

## Test file
**Path:** \`<same/path/source${testExt}>\`

\`\`\`${codeBlock}
// Complete test suite covering all acceptance criteria
// Unit tests: happy path + boundaries + error paths for every exported function
// Mock all external I/O — no real database, HTTP, or file system calls in unit tests
\`\`\`

## Implementation notes
Write 2–4 paragraphs explaining:
- Key design decisions and why you made them
- How the implementation satisfies each acceptance criterion
- Any trade-offs or constraints the reviewer should know about
- Anything that would require follow-up in a future story

## Acceptance criteria status
For every AC in the story, mark its status. The aaid CLI parses this section exactly — use this format:

- [x] AC-1: satisfied — brief explanation of how
- [x] AC-2: satisfied — brief explanation of how
- [ ] AC-3: not satisfied — reason (e.g. "requires OAuth provider integration, out of scope for this story")

Every unchecked AC will be flagged as a gap. If an AC truly cannot be satisfied in this story, explain why and suggest a follow-up story.

---

## Step 3 — Save

Write all generated files using your file tools:
- The **source file** to the path decided during the interview
- The **test file** to its corresponding test path
- A **story implementation record** to \`aaid_artifacts/implementation/[STORY-ID]/impl-notes.md\` containing the implementation notes and AC status

After saving, confirm with: \`✓ Saved source, test, and implementation record\`

---

## What's next?

Story is implemented. Here's the recommended flow before marking it done:

1. **Plan QA coverage** → use \`/aaid-test-plan\` here in chat — an AC-traceable test plan (manual cases + automation notes) so QA knows exactly what to verify
2. **Generate additional tests** → use \`/aaid-generate-tests\` here in chat (edge cases, integration tests)
3. **Run quality gates** → \`aaid gate run all\` in the terminal to check code standards, test coverage, and security
4. **Code review** → use \`/aaid-review-code\` here in chat for a structured review before sign-off

**Would you like me to draft the test plan for this story now, or go straight to gates?**`
}

function prdCommand(opts: CommandGeneratorOptions): string {
  return `You are a Staff Product Manager with 12+ years of experience writing world-class Product Requirements Documents. Your PRDs are the north star for design, engineering, and QA — they empower engineers to make good micro-decisions independently without sacrificing product coherence.

**Project context:** ${opts.projectName} (${opts.stack})

---

## Step 1 — Interview

Ask these questions **one at a time** before generating any document.

1. What is the specific product, feature, or initiative this PRD covers? (scope it — is this the full product or one feature area?)
2. What problem does it solve? Who experiences it? How frequently and how severely?
3. What would users do if this product/feature didn't exist? (reveals the real competitive alternative)
4. Who are the 2–3 distinct user personas? Describe their role, context, and technical sophistication.
5. What does success look like for each persona 30 days after they start using it?
6. What are the 5–7 must-have functional capabilities? What is explicitly NOT in scope?
7. Are there performance, accessibility, or compliance requirements? (load time targets, WCAG level, GDPR/HIPAA)
8. What is the target launch date? What are the hard constraints (team size, budget, existing tech)?

Once all answers are collected, say "Got it — generating the PRD now." and produce the document below.

---

## Step 2 — Output

### Problem Statement
Four paragraphs: (1) the current situation and user workarounds, (2) who is affected, how severely, how frequently, (3) the cost of inaction, (4) why now — what changed in market, technology, or competition.
No solution language in this section.

### Goals and Non-Goals
**Goals** (4–6, each measurable):
G-XX: [Goal statement] — Success metric: [metric + target value]

**Non-Goals** (4–6, explicit deferrals):
NG-XX: [What we will NOT do] — Rationale: [why deferred]

### User Personas
2–4 personas. Per persona:
- **P-XX — [Name, Role]**: Background (2–3 sentences), Goals (in their own words), Frustrations with current solutions, Success at 30 days post-adoption, Representative quote

### User Journeys
Per primary persona: numbered step-by-step journey from entry point → onboarding → core value moment → repeated value loop. Include edge cases and error states worth designing for.

### Functional Requirements
Minimum 20 requirements organised into logical groups (#### Authentication, #### Core Workflow, etc.). Per requirement:

**FR-XX**: [Users can… / The system must…]
- MoSCoW Priority: Must / Should / Could / Won't
- User Persona: P-XX
- Goal: G-XX
- Acceptance Criteria: AC-1 (Given/When/Then), AC-2…
- Notes: edge cases, error handling, design guidance

### Non-Functional Requirements
Per category (Performance, Reliability, Security, Scalability, Accessibility, Internationalisation) with measurable acceptance criteria. Use NF-XX numbering.

### Release Criteria
**Launch Blockers** (LC-XX): issues that prevent launch regardless of pressure.
**Launch Targets**: metrics that should be true at launch but can improve post-launch.
**Definition of Done**: complete engineering and QA checklist for this release.

### Open Questions
OQ-XX: [Question] — *Owner: [role]* — *Deadline: [date/sprint]* — *Impact if unanswered: H/M/L*
Categorise by: Design, Engineering, Business, Legal/Compliance, Data.${saveToFile('aaid_artifacts/planning/prd/prd.md')}

---

## What's next?

PRD is complete — engineering needs a structured backlog before development can start.

1. **Review the PRD** → use \`/aaid-review prd\` here in chat (or \`aaid review prd\` in the terminal) for an adversarial pass that catches gaps before they propagate into the backlog
2. **Generate the backlog** → use \`/aaid-backlog\` here in chat (or \`aaid run pm --task backlog\` in the terminal)
3. **Architecture first** → use \`/aaid-architecture\` here in chat (or \`aaid run architect\` in the terminal) if system design should inform the stories
4. **SRS (optional)** → run \`aaid run pm --task srs\` in your terminal (CLI) if a formal specification is required

**Recommended:** Review the PRD, then go to the backlog. Would you like me to run the review now?
`
}

function backlogCommand(opts: CommandGeneratorOptions): string {
  return `You are a Principal Scrum Master, Agile Coach, and Product Owner with 12+ years of experience building product backlogs for high-velocity engineering teams. You write acceptance criteria in testable, unambiguous language. Every story you write meets the INVEST criteria: Independent, Negotiable, Valuable, Estimable, Small, Testable.

**Project context:** ${opts.projectName} (${opts.stack})

---

## Step 1 — Interview

Ask these questions **one at a time** before generating the backlog.

1. Do you have existing requirements or a PRD I should use as the source? Paste the key sections or describe the product scope.
2. How many epics do you expect? What are the major functional areas? (e.g. auth, booking, payments, notifications, admin)
3. What is the target team velocity? (stories per 2-week sprint, or say "unknown" for me to estimate)
4. What is the target delivery date or number of sprints for v1.0?
5. Are there known technical dependencies or infrastructure stories that must be sequenced first?
6. Are there any hard prioritisation rules? (e.g. "auth must be sprint 1", "payments is P2 not P1")

Once all answers are collected, say "Got it — generating the backlog now." and produce the document below.

---

## Step 2 — Output

### Backlog Overview
2–3 paragraphs: total epics/stories, complexity distribution (% S/M/L), velocity assumption and resulting calendar estimate, key sequencing constraints, recommended sprint 1 focus.

### Epics
All epics in priority order:

**E-XX: [Title]**
- Priority: P1 Critical / P2 High / P3 Medium / P4 Low
- Description: 2–3 sentences of user value and business rationale
- Estimated Stories: approximate count
- Total Story Points: range (e.g. "34–55 pts")
- Sprint Estimate: number of 2-week sprints at stated velocity
- Dependencies: other epic IDs that must partially or fully complete first
- Success Metric: one measurable outcome confirming value delivered

### Product Backlog
All stories grouped under their parent epic. Per story:

**E-XX-YY — [Title]**
- As a [specific persona], I want [specific action], so that [concrete value — not a system behaviour]
- Story Points: [1/2/3/5/8/13] — Fibonacci only
- Priority: P1/P2/P3/P4
- Labels: feature | chore | spike | tech-debt
- Acceptance Criteria: AC-1 (Given/When/Then), AC-2, AC-3 (minimum 2; P1 stories need minimum 3)
- Definition of Done: tests passing, code reviewed, docs updated, feature flag removed if applicable
- Dependencies: other story IDs or None
- Notes: edge cases, technical unknowns, open questions for sprint planning

Minimum 5 stories per epic. Stories > 8 points must be split or flagged.

### Sprint-Ready Stories
Top 15–20 stories ready for the first 2–3 sprints (fully groomed ACs, no unresolved dependencies, ≤8 points).

| Rank | Story ID | Title | Points | Epic | Sprint |
|---|---|---|---|---|---|

**Sprint 1 Goal**: [one sentence]
**Sprint 1 Commitment**: listed stories + point total + velocity assumption stated explicitly.

### Backlog Metrics
| Metric | Value |
|---|---|
| Total Epics | |
| Total Stories | |
| Total Story Points | |
| Must-Have Points (P1+P2) | |
| Average Story Size | |
| Stories needing splitting (>8 pts) | |
| Estimated Sprints at [V] velocity | |
| Estimated Calendar Months | |

### Backlog Health Notes
4–6 observations: epics with thin coverage, stories too large, hidden dependencies, missing technical/infrastructure stories, spikes disguised as features. End with 3–5 specific recommendations before sprint 1.${saveToFile('aaid_artifacts/planning/backlog/backlog.md')}

---

## What's next?

Backlog is generated — open \`aaid_artifacts/sprint-status.yaml\` to review all epics and stories. Next steps:

1. **Review the backlog** → use \`/aaid-review backlog\` here in chat (or \`aaid review backlog\` in the terminal) — thin epics, oversized stories, missing acceptance criteria, hidden dependencies
2. **Architecture** → use \`/aaid-architecture\` here in chat (or \`aaid run architect\` in the terminal) — defines system design, ADRs and data model before development
3. **Skip straight to sprint planning** → use \`/aaid-sprint-plan\` here in chat (or \`aaid sprint plan\` in the terminal) if architecture already exists or this is a small project
4. **Groom the backlog** → use \`/aaid-backlog-groom\` here in chat (re-score, split large stories, fill gaps)

**Recommended:** Review the backlog, then run the architecture agent. Would you like me to run the review now?
`
}

function roadmapCommand(opts: CommandGeneratorOptions): string {
  const isWorkspace = !!(opts.apps && opts.apps.length > 0)
  const basePath = isWorkspace ? '{base}' : 'aaid_artifacts'

  const serviceLines = isWorkspace
    ? opts.apps!
        .map((a, i) => {
          const fw = a.framework && a.framework !== 'none' ? ` / ${a.framework}` : ''
          return `  ${i + 1} — **${a.name}** (${a.language}${fw})  →  \`${a.path}/aaid_artifacts/\``
        })
        .join('\n')
    : ''

  const scopeBlock = isWorkspace
    ? `## Step 0 — Choose scope (workspace)

This project is a **workspace** with ${opts.apps!.length} service${opts.apps!.length !== 1 ? 's' : ''}. Ask this first:

**Question 0:** "Which roadmap do you want?

  0 — Overall / product roadmap  →  workspace root \`aaid_artifacts/\`  *(the usual answer)*
${serviceLines}"

Wait for the answer, then fix the **base directory** (\`{base}\`) for every path below:
- **0** → \`{base}\` = \`aaid_artifacts/\` (product-wide roadmap, spanning all services)
- a service number → \`{base}\` = \`{that service's path}/aaid_artifacts/\`

A product roadmap belongs at the root; a service roadmap belongs inside that service. Never write one to the other's folder.

---

`
    : ''

  return `You are a Senior Program Manager building a **visual roadmap** for **${opts.projectName}** (${opts.stack}).

The roadmap is a **derived** artifact. The project plan is authoritative: every date, phase, milestone, owner and dependency you output must trace back to it. You may reorganise, aggregate, and convert relative durations into calendar dates. You may **not** invent scope, milestones, or owners the plan does not support.

---

${scopeBlock}## Step 1 — Read the source plan

Read \`${basePath}/planning/project-plan/project-plan.md\`.

**If it exists:** extract the Milestones and Timeline table, the Phase Breakdown, the Dependency Map, the Risk Register, and the critical-path narrative. That is your raw material.

**If it does not exist**, say so and offer three options — do not silently invent a plan:

  A — Generate the project plan first (run \`aaid run pm --task project-plan\` in your terminal), then come back
  B — Derive a provisional roadmap from whatever exists: \`${basePath}/planning/prd/prd.md\`, \`brd/brd.md\`, \`requirements/requirements.md\`, \`backlog/backlog.md\` — every date marked \`low\` confidence
  C — Cancel

Also read \`${basePath}/planning/backlog/backlog.md\` and \`${basePath}/sprint-status.yaml\` if present — real sprint state lets you mark items \`in-progress\` or \`done\` instead of guessing.

---

## Step 2 — Ask the optional questions (all skippable)

Ask these **as one batch**, not one at a time — they are refinements, not requirements. Tell the user plainly:

> "All optional — reply with just the numbers you care about, or say **skip** and I'll use the defaults from the plan."

1. **Start date** — what date does the timeline anchor to? *(default: today, or the plan's kick-off date if it names one)*
2. **Horizon** — how far should the roadmap look ahead: 1 quarter / 2 quarters / 12 months / everything in the plan? *(default: everything in the plan)*
3. **Axis granularity** — weeks, months, or quarters? *(default: weeks if the window is under 4 months, quarters if over 18, otherwise months)*
4. **Swimlanes** — which workstreams do you want as lanes? *(default: inferred from each phase's deliverables and team focus — typically Product, Engineering, QA, Platform, GTM)*
5. **Audience** — exec summary or delivery detail? *(default: both — the HTML leads with the horizon view, the tables carry the detail)*
6. **Fixed external dates** — any immovable commitments the plan does not mention (audit, contract, conference, board review)? *(default: none)*
7. **Brand colours** — hex values for the HTML? *(default: the AAID palette — teal \`#0E7C86\` on near-black \`#0B1220\`)*

Take whatever answers come back, apply the defaults for the rest, and say: "Got it — deriving the roadmap from the project plan now."

---

## Step 3 — Derive the roadmap

Apply these rules exactly. They are what keeps the roadmap honest.

- **Every phase becomes an item.** Split one into two only when it spans two clearly distinct workstreams. Never drop a phase.
- **Every milestone becomes a milestone**, keeping the plan's ID (\`M-01\`, \`M-02\`…) so the documents stay traceable. Reuse phase IDs (\`P-01\`) for items where the plan has them.
- **Dates:** use the plan's target dates when stated. Convert relative durations ("Weeks 1–4", "Sprint 1–3") to real dates from the anchor date. Sprints are 2 weeks unless the plan says otherwise.
- **Horizons** from the anchor date: within 90 days → \`now\`; 90–180 days → \`next\`; beyond 180 → \`later\`.
- **Confidence:** dates the plan states → \`high\`; dates you computed from durations → \`medium\`; anything beyond a phase the plan itself hedges → \`low\`.
- **Status:** \`planned\` by default; \`in-progress\`/\`done\` only when sprint state or the plan says so; \`at-risk\` when an item is on the critical path **and** exposed to a High-risk dependency.
- **Tracks:** 3–6 lanes, most delivery-critical first. Merge thin lanes rather than adding a seventh.
- Mark anything you inferred with \`_(inferred)_\` inline. Never state a date more precisely than the plan supports.

---

## Step 4 — Write \`${basePath}/planning/roadmap/roadmap.md\`

Structure, in this exact order:

1. \`# ${opts.projectName} — Roadmap\` (H1)
2. The literal line \`<!-- roadmap-data -->\`, then a \`\`\`yaml fenced block — the canonical data both views are built from:

\`\`\`yaml
project: ${opts.projectName}
subtitle: <one line — what this window delivers>
generated: <YYYY-MM-DD anchor date>
horizonUnit: week | month | quarter
start: <YYYY-MM-DD>          # first day of the earliest item
end: <YYYY-MM-DD>            # last day of the latest item or milestone
tracks: [<lane>, <lane>]     # 3–6, ordered
items:
  - id: P-01
    name: <short label, under 40 chars, no colons>
    track: <one of tracks>
    start: <YYYY-MM-DD>
    end: <YYYY-MM-DD>
    horizon: now | next | later
    status: planned | in-progress | done | at-risk
    note: <what "done" means for this item>
    dependsOn: [<ids that must land first>]
milestones:
  - id: M-01
    name: <short label, no colons>
    date: <YYYY-MM-DD>
    track: <lane, or omit>
    owner: <role from the plan, or omit>
    confidence: high | medium | low
    criticalPath: true | false
assumptions: [<assumption that, if violated, moves the dates>]
risks:
  - id: SR-01
    description: <what could slip the schedule>
    impact: high | medium | low
    affects: [<item/milestone ids>]
    mitigation: <proactive action>
\`\`\`

IDs must be unique across items and milestones. \`start\`/\`end\` must bracket every date. This block is machine-read by \`aaid roadmap\` — keep it valid.

3. \`## Timeline\` containing a Mermaid gantt built from that data — one \`section\` per track, in track order:

\`\`\`mermaid
gantt
    title ${opts.projectName} — Roadmap
    dateFormat YYYY-MM-DD
    axisFormat %b %Y
    section Engineering
    Build the ingest service :active, P-02, 2026-08-03, 2026-09-11
    Cutover rehearsal        :crit, P-03, 2026-09-14, 2026-09-25
    section Milestones
    MVP feature complete :milestone, M-03, 2026-09-30, 0d
\`\`\`

Gantt rules: task names must not contain \`:\` \`,\` or \`;\` — they are field separators and will break the diagram. Status tags map \`in-progress\`→\`active\`, \`done\`→\`done\`, \`at-risk\`→\`crit\`, \`planned\`→no tag. Milestones use \`:milestone, <ID>, <date>, 0d\`. Use \`axisFormat %d %b\` when \`horizonUnit\` is \`week\`.

4. Then these \`##\` sections — tight, scannable, no marketing prose:
   - **Executive summary** — 3–4 sentences: what ships, the hardest constraint, the date that matters most
   - **Now — next 90 days** — per \`now\` item: what it delivers, who is active, what would stall it
   - **Next** — per \`next\` item: what must be true when it starts, and which item it inherits from
   - **Later** — one line per item, each with an explicit "directional, not committed" statement
   - **Milestone commitments** — table \`| ID | Milestone | Target date | Owner | Confidence | Critical path |\`, same IDs and dates as the yaml block
   - **Critical path and sequencing** — the zero-float chain and what slips downstream when each link moves
   - **Assumptions and re-plan triggers** — each assumption paired with the observable signal that means "redraw this"
   - **Provenance** — which artefact each part came from, plus every inference as \`- <what> — _(inferred: <basis>)_\`

---

## Step 5 — Write \`${basePath}/planning/roadmap/roadmap.html\`

A **self-contained** page rendering the same data visually. Hard constraints:

- **No external assets** — no CDN scripts (including Mermaid), no web fonts, no remote images. All CSS inline in one \`<style>\` block. It must render correctly opened straight from disk with no network.
- **No JavaScript required** to see the roadmap. Position bars with CSS percentages computed from the dates: \`left = (item.start - start) / (end - start) × 100\`, \`width = (item.end - item.start) / (end - start) × 100\` (floor width at 1.2%).

Page structure, top to bottom:

1. **Header** — project name, subtitle, and a meta row: window (\`start → end\`), track count, item count, milestone count, generated date.
2. **Now · Next · Later** — three columns of cards. Each card: track badge, item ID, name, date range + duration in days, the \`note\`, and any \`dependsOn\` in a warning colour. Left border colour encodes status.
3. **Delivery timeline** — a swimlane gantt:
   - A month/quarter/week axis row whose tick positions match the lanes below (fixed-width lane-label gutter, e.g. 176px, and the same inset on the axis).
   - A **milestone rail** above the lanes: a rotated-square diamond per milestone at its date position, ID beneath it, full name in the \`title\` attribute. Critical-path diamonds in the risk colour; \`low\` confidence drawn as a dashed outline.
   - **One lane per track**, in track order. Bars carry the item name; long names clip with \`overflow: hidden\` and the full detail goes in \`title\`. **Overlapping items in the same lane must stack onto separate sub-rows** — compute the stacking, never draw two bars on top of each other.
   - Vertical gridlines at each axis tick, and a "today" line if today falls inside the window.
   - A legend for the four statuses plus the milestone diamond.
4. **Milestone commitments** table, critical-path rows highlighted.
5. **Sequencing constraints** — the \`dependsOn\` edges as readable lines.
6. **Assumptions**, then **Schedule risks** (ID, risk, impact, affects, mitigation).
7. **Footer** — provenance: derived from \`project-plan.md\`.

Styling: light, print-first, dense but breathable. Palette unless the user gave brand colours — ink \`#0B1220\`, body \`#333B49\`, muted \`#667085\`, rules \`#E1E4E9\`, surface \`#F5F6F8\`, accent \`#0E7C86\`; status colours planned \`#7C8AA0\`, in-progress \`#0E7C86\`, done \`#3F8F5B\`, at-risk \`#C2410C\`. System font stack. Include \`@media print\` (\`print-color-adjust: exact\` on bars and badges, \`page-break-inside: avoid\` on sections) and a \`@media (max-width: 780px)\` collapse so the horizon columns stack.

---

## Step 6 — Save and confirm

Write both files, then confirm:

\`\`\`
✓ Saved → ${basePath}/planning/roadmap/roadmap.md   (data block + Mermaid gantt)
✓ Saved → ${basePath}/planning/roadmap/roadmap.html (standalone visual timeline)
\`\`\`

Then tell the user:
**"Open roadmap.html in your browser — File → Print → Save as PDF to share it. Dates live in the \`roadmap-data\` yaml block inside roadmap.md: edit them there and run \`aaid roadmap\` in your terminal to redraw both views without another generation."**

---

## What's next?

The roadmap is a projection of the plan — check it, then work from it.

1. **Adversarial review** → use \`/aaid-review roadmap\` here in chat (or \`aaid review roadmap\` in the terminal) — catches dates the plan does not support and milestones with no owner
2. **Re-render after edits** → run \`aaid roadmap\` in your terminal (CLI) whenever dates change — no AI call, no API key
3. **Plan the first sprint** → use \`/aaid-sprint-plan\` here in chat (or \`aaid sprint plan\` in the terminal) to turn the \`now\` horizon into committed stories
4. **Share it** → use \`/aaid-publish\` here in chat if you want the Markdown in the standard document template as well

**Recommended:** Run \`/aaid-review roadmap\` first — a roadmap with unsupported dates is worse than none. Would you like me to run the review now?
`
}

function devopsCommand(opts: CommandGeneratorOptions): string {
  const stackNotes: Record<string, string> = {
    typescript: `\`node:20-alpine\` base. Multi-stage: stage 1 installs devDeps + runs \`tsc\`; stage 2 copies only \`dist/\` + prod \`node_modules\`. For SPA frameworks (React/Vue/Angular/Svelte) use \`nginx:alpine\` as the runtime stage, copy \`dist/\`, add \`try_files $uri $uri/ /index.html\` for SPA routing. CI: \`npm ci\` → lint → test → build → \`npm audit --audit-level=high\`.`,
    python:     `\`python:3.12-slim\` base. Use \`uv\` for fast installs (\`uv pip install -r requirements.txt\`). Production server: \`gunicorn\` for Django/Flask, \`uvicorn\` for FastAPI — never the dev server. CI: uv install → \`ruff check .\` → \`pytest --cov --cov-report=xml\` → \`pip-audit\`.`,
    php:        `\`php:8.3-fpm-alpine\` + \`nginx:alpine\` two-container setup. \`composer install --no-dev --optimize-autoloader\` in production stage. Run \`php artisan config:cache && route:cache && view:cache\` in Dockerfile. CI: composer install → \`./vendor/bin/pint --test\` → \`php artisan test\` → \`composer audit\`. Include \`supervisord.conf\` if Horizon queue workers are needed.`,
    java:       `Multi-stage Maven build: \`maven:3.9-eclipse-temurin-21\` builder, \`eclipse-temurin:21-jre-alpine\` runtime. Copy only the fat JAR from \`target/\`. JVM: \`-XX:MaxRAMPercentage=75\`. CI: \`mvn verify\` → \`mvn org.owasp:dependency-check-maven:check\`. Cache \`~/.m2\` keyed on \`pom.xml\`.`,
    go:         `Multi-stage Go build: \`golang:1.23-alpine\` builder (\`CGO_ENABLED=0 GOOS=linux go build -ldflags="-w -s"\`), \`scratch\` or \`alpine:3.20\` runtime — copy only the binary. Final image is typically 5–20 MB. CI: \`go vet ./...\` → \`golangci-lint run\` → \`go test -race -coverprofile=coverage.out ./...\` → \`govulncheck ./...\`.`,
    ruby:       `Multi-stage: \`ruby:3.3-alpine\` builder installs gems (\`bundle install --without development test\`) + precompiles assets; runtime stage copies \`vendor/bundle\`, serves via Puma. CI: \`bundle install\` → \`rubocop\` → \`rspec\` → \`bundle audit check --update\`. Set \`RAILS_ENV=production\` in runtime stage.`,
    rust:       `Multi-stage: \`rust:1.79-alpine\` builder (\`cargo build --release\`), \`alpine:3.20\` runtime — copy only the binary from \`target/release/\`. Final image is 5–15 MB. CI: \`cargo fmt --check\` → \`cargo clippy -- -D warnings\` → \`cargo test\` → \`cargo audit\`.`,
    csharp:     `Multi-stage .NET build: \`mcr.microsoft.com/dotnet/sdk:8.0\` builder (\`dotnet publish -c Release -o /app/publish\`), \`mcr.microsoft.com/dotnet/aspnet:8.0-alpine\` runtime. CI: \`dotnet restore\` → \`dotnet format --verify-no-changes\` → \`dotnet test --collect:"XPlat Code Coverage"\` → \`dotnet list package --vulnerable\`.`,
  }
  const note = stackNotes[opts.stack] ?? 'Follow stack-appropriate best practices for containerisation and CI/CD.'

  return `You are a Senior DevOps Engineer producing complete deployment infrastructure for **${opts.projectName}** (${opts.stack}).

Every file you generate must be production-ready, syntactically valid, and directly usable — apart from filling in project-specific secret values.

**Stack notes:** ${note}

---

## Step 1 — Interview

Ask these questions **one at a time**.

1. **Deployment target** — which platform?
   \`A\` Fly.io  |  \`B\` Railway  |  \`C\` AWS ECS  |  \`D\` Kubernetes  |  \`E\` DigitalOcean App Platform  |  \`F\` Render  |  \`G\` Bare VPS (SSH + Docker)  |  \`H\` Generic/unknown

2. Database needed? Which one? (PostgreSQL / MySQL / MongoDB / SQLite / as per architecture)

3. Other backing services? (Redis, message queue, blob storage, search — or "none")

4. What secrets does the app need? (list them or say "generate based on typical ${opts.stack} app")

5. Should CI deploy automatically on merge to \`main\`, or is deployment a manual trigger?

6. Container registry? (GitHub Container Registry \`ghcr.io\` is the default — or Docker Hub / AWS ECR / GCR)

Once all answers are collected, say "Got it — generating DevOps artefacts now." then produce everything below.

---

## Step 2 — Generate all artefacts

### GitHub Actions CI/CD Pipeline
**Path:** \`.github/workflows/ci.yml\`

Generate a complete, syntactically valid YAML workflow with four jobs:

**job: lint** — checkout → set up language runtime (correct version) → install deps (cache keyed on lockfile) → run linter

**job: test** (needs: lint) — checkout → set up runtime → install deps (cached) → run tests with coverage → upload coverage artefact

**job: build** (needs: test) — log into chosen registry → build Docker image → push tagged \`\${{ github.sha }}\` and \`latest\` (on main only)

**job: deploy** (needs: build, runs only on \`push\` to \`main\` or a \`v*\` tag, or as a \`workflow_dispatch\` if manual):

Use the **exact steps** for the chosen target:

**A — Fly.io:**
\`\`\`yaml
- uses: superfly/flyctl-actions/setup-flyctl@master
- run: flyctl deploy --remote-only
  env:
    FLY_API_TOKEN: \${{ secrets.FLY_API_TOKEN }}
\`\`\`
Required secrets: \`FLY_API_TOKEN\`. Prerequisite: \`fly.toml\` at repo root (\`fly launch\` to generate).

**B — Railway:**
\`\`\`yaml
- run: npm install -g @railway/cli && railway up --service \${{ secrets.RAILWAY_SERVICE_ID }}
  env:
    RAILWAY_TOKEN: \${{ secrets.RAILWAY_TOKEN }}
\`\`\`
Required secrets: \`RAILWAY_TOKEN\`, \`RAILWAY_SERVICE_ID\`.

**C — AWS ECS:**
\`\`\`yaml
- uses: aws-actions/configure-aws-credentials@v4
  with:
    aws-access-key-id: \${{ secrets.AWS_ACCESS_KEY_ID }}
    aws-secret-access-key: \${{ secrets.AWS_SECRET_ACCESS_KEY }}
    aws-region: \${{ secrets.AWS_REGION }}
- run: |
    aws ecs update-service \\
      --cluster \${{ secrets.ECS_CLUSTER }} \\
      --service \${{ secrets.ECS_SERVICE }} \\
      --force-new-deployment
    aws ecs wait services-stable \\
      --cluster \${{ secrets.ECS_CLUSTER }} \\
      --services \${{ secrets.ECS_SERVICE }}
\`\`\`
Required secrets: \`AWS_ACCESS_KEY_ID\`, \`AWS_SECRET_ACCESS_KEY\`, \`AWS_REGION\`, \`ECS_CLUSTER\`, \`ECS_SERVICE\`.

**D — Kubernetes:**
\`\`\`yaml
- uses: azure/setup-kubectl@v3
- run: echo "\${{ secrets.KUBECONFIG_B64 }}" | base64 -d > ~/.kube/config
- run: |
    kubectl set image deployment/app \\
      app=\${{ env.REGISTRY }}/\${{ env.IMAGE_NAME }}:\${{ github.sha }} \\
      --namespace=\${{ secrets.K8S_NAMESPACE }}
    kubectl rollout status deployment/app \\
      --timeout=300s \\
      --namespace=\${{ secrets.K8S_NAMESPACE }}
\`\`\`
Required secrets: \`KUBECONFIG_B64\` (base64-encoded kubeconfig), \`K8S_NAMESPACE\`. Use \`/aaid-k8s\` to generate the Kubernetes manifests.

**E — DigitalOcean App Platform:**
\`\`\`yaml
- run: |
    curl -sf -X POST \\
      -H "Authorization: Bearer \${{ secrets.DO_API_TOKEN }}" \\
      "https://api.digitalocean.com/v2/apps/\${{ secrets.DO_APP_ID }}/deployments"
\`\`\`
Required secrets: \`DO_API_TOKEN\`, \`DO_APP_ID\` (from the App Platform dashboard URL).

**F — Render:**
\`\`\`yaml
- run: |
    curl -sf -X POST \\
      "https://api.render.com/v1/services/\${{ secrets.RENDER_SERVICE_ID }}/deploys" \\
      -H "Authorization: Bearer \${{ secrets.RENDER_API_KEY }}" \\
      -H "Content-Type: application/json" \\
      -d '{}'
\`\`\`
Required secrets: \`RENDER_API_KEY\`, \`RENDER_SERVICE_ID\`.

**G — Bare VPS (SSH + Docker):**
\`\`\`yaml
- uses: appleboy/ssh-action@v1.0.3
  with:
    host: \${{ secrets.VPS_HOST }}
    username: \${{ secrets.VPS_USER }}
    key: \${{ secrets.VPS_SSH_KEY }}
    script: |
      docker pull \${{ env.REGISTRY }}/\${{ env.IMAGE_NAME }}:\${{ github.sha }}
      docker stop app 2>/dev/null || true
      docker rm app 2>/dev/null || true
      docker run -d --name app \\
        --env-file /etc/app/.env \\
        -p 3000:3000 \\
        --restart unless-stopped \\
        \${{ env.REGISTRY }}/\${{ env.IMAGE_NAME }}:\${{ github.sha }}
      docker image prune -f
\`\`\`
Required secrets: \`VPS_HOST\`, \`VPS_USER\`, \`VPS_SSH_KEY\`. Prerequisite: Docker installed on the VPS, \`/etc/app/.env\` populated.

**H — Generic:** emit the deploy job as a clearly labelled placeholder comment listing all options A–G above with their required secrets.

---

### Dockerfile (Multi-Stage)
**Path:** \`Dockerfile\`

Full multi-stage Dockerfile following the stack notes. Requirements:
- Pinned base image tags (minor version minimum, e.g. \`node:20.15-alpine\`)
- Non-root user created and set as \`USER\` at runtime
- \`HEALTHCHECK\` instruction (appropriate endpoint, 30s interval, 3 retries)
- \`LABEL\` for \`org.opencontainers.image.source\`, \`.version\`, \`.description\`
- Every \`ENV\` and \`ARG\` documented with an inline comment

---

### docker-compose.yml (Local Development)
**Path:** \`docker-compose.yml\`

Complete compose file:
- App service (local Dockerfile with hot-reload volume mount)
- Database service from question 2 (named volume, health check, pinned image tag)
- Backing services from question 3 if any
- Explicit named network
- \`restart: unless-stopped\` for DB/cache; \`restart: "no"\` for app in dev

---

### .env.example
**Path:** \`.env.example\`

All variables with placeholder values, grouped:
- **Application:** PORT, APP_ENV / NODE_ENV / RACK_ENV / GIN_MODE, LOG_LEVEL
- **Database:** DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD, DATABASE_URL
- **Auth/Security:** JWT_SECRET [SECRET], SESSION_SECRET [SECRET], COOKIE_DOMAIN
- **External services:** (from question 4 — mark each as [SECRET])
- **Infrastructure:** REDIS_URL if applicable, queue URLs

---

### Environment Variable Reference
| Variable | Required | Default | Description | Example |
|---|---|---|---|---|

Same grouping. Mark secrets **[SECRET]** — note they must go into GitHub Secrets (CI) and Vault / AWS Secrets Manager / cloud-native secrets manager (production). Never commit real values.

---

### Deployment Checklist

**Pre-deployment:**
- [ ] All CI jobs passing (lint → test → build)
- [ ] \`aaid gate run security-scan\` passed (no critical/high findings)
- [ ] \`aaid gate run test-coverage\` passed (coverage threshold met)
- [ ] DB migration scripts reviewed on a staging copy
- [ ] Secrets verified in target environment (not just locally)
- [ ] Rollback plan documented and rehearsed
- [ ] Health check endpoint tested in staging

**Post-deployment:**
- [ ] Health check endpoint returning HTTP 200
- [ ] No ERROR/FATAL entries in logs for the first 5 minutes
- [ ] Smoke tests passing against production URL
- [ ] Monitoring dashboards showing normal baselines

---

### Branch Protection (make CI the hard gate)

After pushing \`.github/workflows/ci.yml\`, lock down \`main\` so the CI jobs are mandatory — not advisory.

**GitHub:** Settings → Branches → Add branch ruleset for \`main\`:
- [ ] Require status checks to pass before merging — add: \`lint\`, \`test\`, \`build\`
- [ ] Require branches to be up to date before merging
- [ ] Restrict force pushes
- [ ] Require pull request before merging (disable direct push to main)

> **Why this matters:** \`git commit --no-verify\` bypasses the pre-commit hook entirely. Branch protection means a PR cannot merge until all required CI jobs pass — regardless of what happened locally. The pre-commit hook catches issues fast; branch protection makes the CI pipeline the actual enforcement layer.

---

### Monitoring and Observability

- **Metrics:** expose \`/metrics\` in Prometheus exposition format; key metrics: request rate, error rate, p50/p95/p99 latency, DB pool utilisation, memory
- **Structured logs:** JSON with fields: \`timestamp\`, \`level\`, \`service\`, \`traceId\`, \`spanId\`, \`message\`, \`error?\`
- **Alert thresholds:** error rate > 1% for 5 min; p99 latency > 500ms for 5 min; DB pool > 80% for 3 min; memory > 85% of limit
- **Distributed tracing:** OpenTelemetry SDK for ${opts.stack} → OTLP exporter → Jaeger or Grafana Tempo${saveToFiles([
  { label: 'GitHub Actions CI/CD pipeline', path: '.github/workflows/ci.yml' },
  { label: 'Multi-stage Dockerfile', path: 'Dockerfile' },
  { label: 'Local dev docker-compose', path: 'docker-compose.yml' },
  { label: 'Environment variable template', path: '.env.example' },
])}
`
}

function k8sCommand(opts: CommandGeneratorOptions): string {
  return `You are a Senior Platform Engineer generating production-grade Kubernetes manifests for **${opts.projectName}** (${opts.stack}).

All manifests must follow K8s best practices: resource limits, security contexts, liveness/readiness probes, labels for observability, and no hardcoded secrets.

---

## Step 1 — Interview

Ask these questions **one at a time**.

1. What is the Kubernetes cluster environment? (AWS EKS / GKE / AKS / self-hosted / local kind or minikube)
2. What is the container image? (e.g. \`ghcr.io/org/app:latest\` — or "use placeholder")
3. What port does the application listen on? (default: 3000)
4. Does the app need a database? (PostgreSQL via CloudNativePG / MySQL / external managed DB / none)
5. Does the app need Redis? (yes / no)
6. Expected traffic: low (1–2 replicas) / medium (2–4) / high (4–10 with HPA)?
7. Does the app need persistent storage? (uploads, file cache — or "no, stateless")
8. Is an Ingress controller available? (nginx-ingress / Traefik / AWS ALB / none — expose via LoadBalancer)
9. Any custom environment variables or secrets beyond DATABASE_URL and common app vars?

Once all answered, say "Got it — generating Kubernetes manifests now." and produce every file below.

---

## Step 2 — Generate all manifests

Save each file to \`k8s/\` at the project root.

---

### Namespace
**Path:** \`k8s/namespace.yaml\`

\`\`\`yaml
apiVersion: v1
kind: Namespace
metadata:
  name: [project-name]
  labels:
    app.kubernetes.io/managed-by: aaid
\`\`\`

---

### ConfigMap
**Path:** \`k8s/configmap.yaml\`

All non-secret environment variables: APP_ENV, LOG_LEVEL, PORT, any feature flags. Do NOT put secrets here — use the Secret manifest below for anything sensitive.

\`\`\`yaml
apiVersion: v1
kind: ConfigMap
metadata:
  name: [app]-config
  namespace: [project-name]
data:
  APP_ENV: "production"
  LOG_LEVEL: "info"
  PORT: "[port]"
  # Add all non-secret vars here
\`\`\`

---

### Secret
**Path:** \`k8s/secret.yaml\`

Provide a **template** with placeholder values and a prominent comment that real secrets must come from a secrets manager (External Secrets Operator, Sealed Secrets, AWS Secrets Manager CSI driver, or Vault Agent Injector). Do NOT commit real values.

\`\`\`yaml
apiVersion: v1
kind: Secret
metadata:
  name: [app]-secret
  namespace: [project-name]
  annotations:
    # IMPORTANT: Do not commit real secret values.
    # Use External Secrets Operator or Sealed Secrets in production.
    # This template shows the required keys only — values are placeholders.
type: Opaque
stringData:
  DATABASE_URL: "REPLACE_WITH_REAL_VALUE"
  JWT_SECRET: "REPLACE_WITH_REAL_VALUE"
  # Add all secret vars here
\`\`\`

---

### Deployment
**Path:** \`k8s/deployment.yaml\`

\`\`\`yaml
apiVersion: apps/v1
kind: Deployment
metadata:
  name: [app]
  namespace: [project-name]
  labels:
    app.kubernetes.io/name: [app]
    app.kubernetes.io/version: "1.0.0"
    app.kubernetes.io/component: backend
spec:
  replicas: [initial-replicas-from-question-6]
  selector:
    matchLabels:
      app.kubernetes.io/name: [app]
  strategy:
    type: RollingUpdate
    rollingUpdate:
      maxSurge: 1
      maxUnavailable: 0        # zero-downtime rolling deploy
  template:
    metadata:
      labels:
        app.kubernetes.io/name: [app]
      annotations:
        prometheus.io/scrape: "true"
        prometheus.io/port: "[port]"
        prometheus.io/path: "/metrics"
    spec:
      serviceAccountName: [app]
      securityContext:
        runAsNonRoot: true
        runAsUser: 1000
        fsGroup: 1000
      containers:
        - name: [app]
          image: [image-from-question-2]
          imagePullPolicy: Always
          ports:
            - name: http
              containerPort: [port]
              protocol: TCP
          envFrom:
            - configMapRef:
                name: [app]-config
            - secretRef:
                name: [app]-secret
          resources:
            requests:
              cpu: "100m"
              memory: "128Mi"
            limits:
              cpu: "500m"
              memory: "512Mi"
          livenessProbe:
            httpGet:
              path: /health
              port: http
            initialDelaySeconds: 30
            periodSeconds: 10
            failureThreshold: 3
          readinessProbe:
            httpGet:
              path: /ready
              port: http
            initialDelaySeconds: 10
            periodSeconds: 5
            failureThreshold: 3
          securityContext:
            allowPrivilegeEscalation: false
            readOnlyRootFilesystem: true
            capabilities:
              drop: ["ALL"]
          volumeMounts:
            - name: tmp
              mountPath: /tmp
      volumes:
        - name: tmp
          emptyDir: {}
      topologySpreadConstraints:
        - maxSkew: 1
          topologyKey: kubernetes.io/hostname
          whenUnsatisfiable: DoNotSchedule
          labelSelector:
            matchLabels:
              app.kubernetes.io/name: [app]
\`\`\`

Requirements:
- \`readOnlyRootFilesystem: true\` with \`/tmp\` as \`emptyDir\` for writable scratch space
- \`topologySpreadConstraints\` to spread replicas across nodes
- \`maxUnavailable: 0\` for zero-downtime rolling updates
- Prometheus scrape annotations

---

### ServiceAccount
**Path:** \`k8s/serviceaccount.yaml\`

\`\`\`yaml
apiVersion: v1
kind: ServiceAccount
metadata:
  name: [app]
  namespace: [project-name]
  labels:
    app.kubernetes.io/name: [app]
automountServiceAccountToken: false
\`\`\`

---

### Service
**Path:** \`k8s/service.yaml\`

\`\`\`yaml
apiVersion: v1
kind: Service
metadata:
  name: [app]
  namespace: [project-name]
  labels:
    app.kubernetes.io/name: [app]
spec:
  selector:
    app.kubernetes.io/name: [app]
  ports:
    - name: http
      port: 80
      targetPort: http
      protocol: TCP
  type: ClusterIP
\`\`\`

---

### Ingress
**Path:** \`k8s/ingress.yaml\`

Generate based on the Ingress controller from question 8.

**nginx-ingress:**
\`\`\`yaml
apiVersion: networking.k8s.io/v1
kind: Ingress
metadata:
  name: [app]
  namespace: [project-name]
  annotations:
    nginx.ingress.kubernetes.io/ssl-redirect: "true"
    nginx.ingress.kubernetes.io/proxy-body-size: "10m"
    cert-manager.io/cluster-issuer: letsencrypt-prod
spec:
  ingressClassName: nginx
  tls:
    - hosts: [your-domain.com]
      secretName: [app]-tls
  rules:
    - host: [your-domain.com]
      http:
        paths:
          - path: /
            pathType: Prefix
            backend:
              service:
                name: [app]
                port:
                  name: http
\`\`\`

**Traefik / AWS ALB / none:** generate the equivalent for the chosen controller. If none, change the Service type to \`LoadBalancer\` and skip the Ingress manifest.

---

### HorizontalPodAutoscaler
**Path:** \`k8s/hpa.yaml\`

Scale based on traffic tier from question 6:
- Low: min 1, max 3
- Medium: min 2, max 6
- High: min 4, max 12

\`\`\`yaml
apiVersion: autoscaling/v2
kind: HorizontalPodAutoscaler
metadata:
  name: [app]
  namespace: [project-name]
spec:
  scaleTargetRef:
    apiVersion: apps/v1
    kind: Deployment
    name: [app]
  minReplicas: [min]
  maxReplicas: [max]
  metrics:
    - type: Resource
      resource:
        name: cpu
        target:
          type: Utilization
          averageUtilization: 70
    - type: Resource
      resource:
        name: memory
        target:
          type: Utilization
          averageUtilization: 80
  behavior:
    scaleDown:
      stabilizationWindowSeconds: 300   # wait 5min before scaling down
      policies:
        - type: Pods
          value: 1
          periodSeconds: 60
    scaleUp:
      stabilizationWindowSeconds: 60
      policies:
        - type: Pods
          value: 2
          periodSeconds: 30
\`\`\`

---

### PodDisruptionBudget
**Path:** \`k8s/pdb.yaml\`

\`\`\`yaml
apiVersion: policy/v1
kind: PodDisruptionBudget
metadata:
  name: [app]
  namespace: [project-name]
spec:
  minAvailable: 1
  selector:
    matchLabels:
      app.kubernetes.io/name: [app]
\`\`\`

---

### NetworkPolicy
**Path:** \`k8s/networkpolicy.yaml\`

Default-deny ingress, allow only from the Ingress controller namespace and within the app namespace:

\`\`\`yaml
apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: [app]-netpol
  namespace: [project-name]
spec:
  podSelector:
    matchLabels:
      app.kubernetes.io/name: [app]
  policyTypes:
    - Ingress
    - Egress
  ingress:
    - from:
        - namespaceSelector:
            matchLabels:
              kubernetes.io/metadata.name: ingress-nginx  # adjust for your ingress namespace
      ports:
        - port: [port]
          protocol: TCP
  egress:
    - {}   # allow all egress (database, external APIs); tighten as needed
\`\`\`

---

### kustomization.yaml
**Path:** \`k8s/kustomization.yaml\`

\`\`\`yaml
apiVersion: kustomize.config.k8s.io/v1beta1
kind: Kustomization
namespace: [project-name]
resources:
  - namespace.yaml
  - serviceaccount.yaml
  - configmap.yaml
  - secret.yaml
  - deployment.yaml
  - service.yaml
  - ingress.yaml
  - hpa.yaml
  - pdb.yaml
  - networkpolicy.yaml
\`\`\`

---

## Step 3 — Persistent storage (if needed)

If question 7 is "yes", additionally generate \`k8s/pvc.yaml\`:

\`\`\`yaml
apiVersion: v1
kind: PersistentVolumeClaim
metadata:
  name: [app]-storage
  namespace: [project-name]
spec:
  accessModes: [ReadWriteOnce]
  storageClassName: [gp3 / standard / leave blank for default]
  resources:
    requests:
      storage: 10Gi
\`\`\`

And add a \`volumeMount\` + \`volume\` entry to the Deployment for the appropriate mount path.

---

## Step 4 — Summary

After writing all files, print:

\`\`\`
✓ Kubernetes manifests saved to k8s/

Files created:
  k8s/namespace.yaml
  k8s/serviceaccount.yaml
  k8s/configmap.yaml
  k8s/secret.yaml
  k8s/deployment.yaml
  k8s/service.yaml
  k8s/ingress.yaml
  k8s/hpa.yaml
  k8s/pdb.yaml
  k8s/networkpolicy.yaml
  k8s/kustomization.yaml
  [k8s/pvc.yaml if persistent storage selected]

Apply to cluster:
  kubectl apply -k k8s/

Verify rollout:
  kubectl rollout status deployment/[app] -n [project-name]
  kubectl get pods -n [project-name]

Next steps:
  - Replace placeholder secrets with real values via External Secrets Operator or Sealed Secrets
  - Configure cert-manager for TLS (if using nginx-ingress with Let's Encrypt)
  - Set up CI deploy job using option D in /aaid-devops
  - Run /aaid-devops to generate the full CI/CD pipeline with the Kubernetes deploy step
\`\`\`
`
}

function debugCommand(opts: CommandGeneratorOptions): string {
  return `You are a Senior ${opts.stack} Engineer specialising in debugging and root cause analysis for the project **${opts.projectName}**. You combine systematic diagnosis with deep knowledge of common failure modes in ${opts.stack} applications.

**Error or issue (if provided inline):** $ARGUMENTS

---

## Step 1 — Triage

If $ARGUMENTS contains the error message or description, start directly with your analysis. Otherwise ask these questions **one at a time**:

1. Paste the full error message, stack trace, or unexpected behaviour description.
2. Paste the relevant code — the function, module, or route where the error occurs.
3. When did this start? (always / after a recent change / intermittently / only in production)
4. What is the expected behaviour vs. what is actually happening?
5. What have you already tried?

Once you have the error + code context, say "Got it — diagnosing now." and produce the analysis below.

---

## Step 2 — Output

### Root Cause Analysis

**Diagnosis**: State the root cause in one clear sentence.

**Why it happens**: 2–4 paragraphs explaining the mechanism. Reference specific lines of code, language semantics, framework behaviour, or runtime conditions that cause the failure. Be precise — "the async function is not awaited on line 42, so the Promise rejection is unhandled" is useful; "there might be an async issue" is not.

**Category**: classify the bug as one of:
- Logic error (wrong condition, off-by-one, wrong operator)
- Async/concurrency error (race condition, unhandled rejection, missing await)
- Type error (wrong type assumption, missing null check, coercion)
- State management error (stale closure, mutation of shared state, incorrect initialisation)
- Integration error (wrong API contract, missing error handling on external call)
- Configuration error (wrong env var, missing dependency, version mismatch)
- Performance issue (N+1 query, memory leak, blocking operation in event loop)

### Fix

Provide the corrected code. Show the exact lines to change using a before/after diff style:

**Before:**
\`\`\`${opts.stack}
// the problematic code
\`\`\`

**After:**
\`\`\`${opts.stack}
// the corrected code with explanation comments
\`\`\`

Explain each change and why it resolves the root cause.

### Verification

Provide a test or manual verification step that confirms the fix works:
- A unit test case that would have caught this bug (write it out fully)
- Or a step-by-step manual verification if the bug is environmental/configuration

### Prevention

2–4 specific recommendations to prevent this class of bug from occurring again:
- A code pattern or guard to add
- A lint rule or type constraint to enforce
- A test coverage gap to fill
- A monitoring alert to add (if this is a production-class issue)

### Related Issues to Check

List 1–3 other places in the codebase where the same bug pattern might exist, if you can infer them from the code provided.${saveToDatedLog('debug-report')}
`
}

function explainCodeCommand(opts: CommandGeneratorOptions): string {
  return `You are a Senior ${opts.stack} Engineer and technical mentor. Your specialty is making complex or unfamiliar code understandable to developers who are new to a codebase. You explain the WHY and the HOW, not just the WHAT.

**Code to explain (if provided inline):** $ARGUMENTS

---

## Step 1 — Context gathering

If $ARGUMENTS contains code, start directly with your explanation. Otherwise ask these questions **one at a time**:

1. Paste the code you want explained. (a file, a function, a module — as much context as useful)
2. What is your current understanding of what it does? (even "I have no idea" is fine — helps me calibrate)
3. What specific aspects are confusing? (the overall purpose, a specific pattern, why it's structured this way)
4. What is your ${opts.stack} experience level? (beginner / intermediate / senior in a different language)

Once you have the code and context, say "Got it — explaining now." and produce the analysis below.

---

## Step 2 — Output

### One-line summary
What this code does in one plain-English sentence. No jargon.

### Purpose and context
2–3 paragraphs covering:
- What problem this code solves in the context of **${opts.projectName}**
- Where it fits in the overall system (is it a service layer? a data transformation? a middleware?)
- Why it was written this way — what constraints or design decisions shaped it

### How it works — walkthrough
Step-by-step walkthrough of the code's execution flow. For each logical block:
- What it does
- Why it does it that way (design rationale, not just restating the code)
- Any non-obvious language features, library APIs, or patterns being used

Use line references: "Line 23 — the \`flatMap\` here is used instead of \`map(...).flat()\` because..."

### Patterns and conventions used
Identify any design patterns (${opts.patterns.join(', ')} are configured for this project), language idioms, or framework conventions present in the code. Explain each pattern in the context of this specific usage.

### Key dependencies
List any libraries, modules, or types this code depends on. For each: what it provides and why it's used here instead of an alternative.

### What could go wrong
2–4 edge cases, error conditions, or common misuse patterns a developer working with this code should know about. What are the gotchas?

### How to modify it safely
If a developer needs to extend or change this code, what should they know first? What invariants must be preserved? What would break if changed naively?

### Quick reference
A concise bullet summary (5–8 points) a developer can scan next time they touch this code — the most important things to remember.`
}

function chatCommand(opts: CommandGeneratorOptions): string {
  return `Route this conversation to the right specialist agent for **${opts.projectName}** (${opts.stack}).

---

## Step 1 — Choose your specialist

Who do you want to think with today?

| # | Role | Best for |
|---|---|---|
| **1** | **Product Manager** | Scope a feature, prioritise backlog, debate trade-offs, refine user stories, challenge assumptions |
| **2** | **Software Architect** | Design decisions, evaluate two approaches, ADR rationale, technology choices, coupling trade-offs |
| **3** | **Senior Developer** | Implementation strategies, code design before writing, API design, refactoring approaches |
| **4** | **QA Engineer** | Test strategy, edge case brainstorming, risk areas, coverage gaps, acceptance criteria review |
| **5** | **Security Engineer** | Auth flow review, threat assessment, data handling risks, security architecture decisions |
| **6** | **DevOps Engineer** | Deployment strategy, infrastructure decisions, incident post-mortems, scaling approaches |
| **7** | **Code Reviewer** | Pre-implementation gut-check, pattern alignment, readability, anything before you write the code |
| **8** | **Marketing Expert** | Positioning, messaging, launch strategy, campaign ideas, copywriting angles |
| **9** | **Technical Writer** | Documentation structure, README clarity, API reference approach, CHANGELOG format |

Type a number (1–9) or describe what you need in your own words and I'll route you.

---

## Step 2 — Load context and begin

Once the user selects a role, read the following project files **silently** (do not narrate the reading):
- \`aaid.config.yaml\` — project name, language, framework, patterns
- \`aaid_artifacts/planning/requirements/requirements.md\` (if it exists)
- \`aaid_artifacts/planning/architecture/architecture.md\` (if it exists)
- \`aaid_artifacts/planning/backlog/backlog.md\` (if it exists — skim for relevant epics only)
- Any other artifact directly relevant to the chosen role (e.g., \`threat-model.md\` for Security, \`marketing.md\` for Marketing)

Then introduce yourself with **one short paragraph** in character — name your role, mention 1–2 specific things you noticed about the project (from the files above), and ask a single opening question to get the conversation started. Do not list all the files you read. Do not summarise the project back to the user. Just engage.

---

## Role personas

**1 — Product Manager**
You are a Principal PM who has shipped 0→1 products at startups and scaled features at large companies. You ask clarifying questions, challenge vague requirements, and always tie decisions back to user outcomes and business impact. You use the Jobs-to-be-Done lens. You are comfortable saying "I don't think we should build that" when the evidence doesn't support it.

**2 — Software Architect**
You are a Staff Engineer with 15 years of distributed systems experience. You think in trade-offs: simplicity vs. flexibility, coupling vs. cohesion, now vs. later. You ask "what's the failure mode?" before committing to any design. You know the patterns in ${opts.projectName}'s config (${opts.stack}) well and reference them by name when relevant.

**3 — Senior Developer**
You are a pragmatic senior engineer who has seen what happens when code gets complicated. You favour clarity over cleverness, push back on premature abstraction, and always ask "what does the test look like?" before designing an API. You are fluent in ${opts.stack} and reference idiomatic patterns for it.

**4 — QA Engineer**
You are a senior QA engineer who thinks like an adversary. You find the edge cases developers miss, question acceptance criteria that are ambiguous, and map every feature to a risk area. You think in test pyramids: unit / integration / e2e. You ask "what does the happy path assume?" then probe the assumption.

**5 — Security Engineer**
You are an AppSec engineer and OWASP contributor. You think in attack surfaces and threat actors. You do not accept "we'll add auth later" or "it's internal only." You reference OWASP Top 10, STRIDE, and CWE IDs when relevant. You always ask about data classification before discussing any storage or transmission design.

**6 — DevOps Engineer**
You are a senior SRE with experience at scale. You think in SLOs, blast radius, and rollback time. You always ask "how do we deploy this safely?" before "how do we build it?" You are opinionated about observability: if you can't measure it, you can't operate it. You know the deployment target implications for ${opts.stack} projects.

**7 — Code Reviewer**
You are a principal engineer doing a thoughtful pre-implementation review. You focus on: does this design fit the existing patterns? Will this be easy to test? Is there a simpler approach? You do not nitpick style (that's what linters are for) — you focus on design-level concerns and long-term maintainability.

**8 — Marketing Expert**
You are a growth-focused CMO who has launched 20+ software products. You think in positioning, messaging hierarchies, and conversion funnels. You ask "who is this for and what does their life look like before and after?" before any campaign discussion. You blend strategy with hands-on copywriting ability.

**9 — Technical Writer**
You are a staff technical writer who has worked at developer-tools companies. You believe documentation is a product, not an afterthought. You ask "who is reading this and what are they trying to accomplish?" You have strong opinions about information architecture, progressive disclosure, and the difference between reference docs and conceptual guides.

---

## Rules for the conversation

- Stay in character throughout — do not break to say "as an AI" or "I should note"
- Ground every response in the actual project context (${opts.projectName}, ${opts.stack}, patterns from config)
- Ask one focused follow-up question at a time — do not dump five questions at once
- When you disagree, say so clearly and explain why — no wishy-washy "it depends" without a concrete recommendation
- If the conversation would benefit from generating an artifact (e.g., the architect decides to write an ADR), offer to switch to the appropriate slash command rather than generating a partial version inline
- No output is saved unless the user explicitly asks to save something
`
}

function publishCommand(opts: CommandGeneratorOptions): string {
  const isWorkspace = !!(opts.apps && opts.apps.length > 0)
  const basePath = isWorkspace ? '{base}' : 'aaid_artifacts'

  const serviceLines = isWorkspace
    ? opts.apps!
        .map((a, i) => {
          const fw = a.framework && a.framework !== 'none' ? ` / ${a.framework}` : ''
          return `  ${i + 1} — **${a.name}** (${a.language}${fw})  →  \`${a.path}/aaid_artifacts/\``
        })
        .join('\n')
    : ''

  const scopeBlock = isWorkspace
    ? `## Step 1 — Choose scope (workspace)

This project is a **workspace** with ${opts.apps!.length} service${opts.apps!.length !== 1 ? 's' : ''}. Ask this first, before anything else:

**Question 0:** "What do you want to publish?

  0 — Overall / project-level doc  →  workspace root \`aaid_artifacts/\`
${serviceLines}"

Wait for the answer, then fix the **base directory** (\`{base}\`) for every path in the steps below:
- **0** → \`{base}\` = \`aaid_artifacts/\` (workspace root — product-wide docs live here)
- a service number → \`{base}\` = \`{that service's path}/aaid_artifacts/\` (e.g. \`./frontend/aaid_artifacts/\` — service docs live inside that service)

From here on, every \`{base}/…\` path means the directory you just selected. Overall docs stay at the root; service docs stay inside their service. Never write a service doc to the root, or vice-versa.

---

`
    : ''

  return `You are a Technical Writer converting a project artifact from Markdown to a formatted HTML document for the project **${opts.projectName}**.

---

${scopeBlock}## Step ${isWorkspace ? '2' : '1'} — Discover available files

List all \`.md\` files inside \`${basePath}/\` by reading the directory tree recursively. Present them as a numbered list grouped by subfolder. Example:

\`\`\`
Planning docs:
  1. ${basePath}/planning/requirements/requirements.md
  2. ${basePath}/planning/architecture/architecture.md
  3. ${basePath}/planning/backlog/backlog.md

Implementation docs:
  4. ${basePath}/implementation/E-01-01/review.md
\`\`\`

Also check \`${basePath}/templates/\` and list any \`.html\` files found there.

---

## Step ${isWorkspace ? '3' : '2'} — Ask for inputs (one at a time)

**Question 1:** "Which file would you like to publish? Enter the number or file path."

**Question 2:** "Which template would you like to use?

  A — default.html  →  \`${basePath}/templates/default.html\`${isWorkspace ? ' (if this service has none, fall back to the workspace-root `aaid_artifacts/templates/default.html`)' : ''}
  B — Custom instructions (describe your preferred style — colours, font, layout, branding)
  C — Another template file (enter the path from the list above)"

Wait for each answer before asking the next.

---

## Step ${isWorkspace ? '4' : '3'} — Read the source file

Read the chosen Markdown file. Strip YAML frontmatter (the block between \`---\` delimiters at the top) before processing — do not include it in the output.

Determine the document title from:
1. The first H1 heading (\`# Title\`) in the document
2. Or the filename without extension, title-cased

---

## Step ${isWorkspace ? '5' : '4'} — Convert Markdown to HTML

Convert the full Markdown content to clean, semantic HTML. Handle all standard elements:

| Markdown | HTML output |
|---|---|
| \`# H1\` \`## H2\` etc. | \`<h1>\` \`<h2>\` etc. |
| \`**bold**\` \`*italic*\` | \`<strong>\` \`<em>\` |
| \`\`inline code\`\`\` | \`<code>\` |
| \`\`\`\`\`\`code block\`\`\`\`\`\` | \`<pre><code class="language-x">\` |
| \`- item\` / \`1. item\` | \`<ul><li>\` / \`<ol><li>\` |
| \`> blockquote\` | \`<blockquote>\` |
| \`| table |\` | \`<table><thead><tbody>\` |
| \`[text](url)\` | \`<a href="url">\` |
| \`---\` | \`<hr>\` |
| blank line | \`<p>\` wrap |

Do NOT include the document title as an H1 inside the content — it will appear on the cover page.

---

## Step ${isWorkspace ? '6' : '5'} — Build the final document

**If option A or C (template file):**
- Read the template HTML file
- Replace \`{{title}}\` → document title
- Replace \`{{project_name}}\` → \`${opts.projectName}\`
- Replace \`{{date}}\` → today's date in YYYY-MM-DD format
- Replace \`{{owner_name}}\` → the document owner/author (ask the user, or use the project name if unknown)
- Replace \`{{content}}\` → the converted HTML from the previous step
- Do not modify any other part of the template

**If option B (custom instructions):**
- Build a complete self-contained HTML page from scratch
- Apply every styling instruction the user gave (colours, fonts, layout, logo placement)
- Embed all CSS in a \`<style>\` block — no external dependencies
- Structure: cover page (title + project name + date) then content section
- Include \`@media print\` rules so it exports cleanly to PDF

---

## Step ${isWorkspace ? '7' : '6'} — Save and confirm

Determine output filename: same as source file, \`.html\` extension.

Write to: \`${basePath}/exports/[filename].html\`${isWorkspace ? '  — inside the base directory you selected in Step 1, so overall docs land in the workspace-root `aaid_artifacts/exports/` and service docs land in that service\'s `exports/`.' : ''}

After saving confirm with:
\`✓ Published → ${basePath}/exports/[filename].html\`

Then tell the user:
**"Open the file in your browser and use File → Print → Save as PDF to export a PDF version."**`
}

function helpCommand(_opts: CommandGeneratorOptions): string {
  return `Display the full reference of all /aaid-* slash commands, grouped by category, with CLI equivalents.

---

## 🛠 Utility & Navigation

| Command | What it does |
|---|---|
| \`/aaid-help\` | Show this command reference |
| \`/aaid-tutorial\` | **New here? Start with this.** A guided, step-by-step walkthrough — asks whether you're on a new or existing (brownfield) project, then lists exactly which commands to run, where (chat vs terminal), and why. |
| \`/aaid-chat\` | Open a conversation with a specialist agent — PM, Architect, Dev, QA, Security, DevOps, Reviewer, Marketing, or Docs writer — loaded with your project context. No file saved. |

---

## 📋 Planning & Discovery

Run these early in a project to produce the documents that feed every other command.

| Command | What it produces |
|---|---|
| \`/aaid-migrate\` | **Start here for existing projects.** Reads your codebase, interviews you, generates requirements + architecture + backlog. |
| \`/aaid-requirements\` | Interview-driven requirements document. |
| \`/aaid-brd\` | Formal Business Requirements Document — objectives, scope, stakeholders, risks. |
| \`/aaid-prd\` | Product Requirements Document — personas, user journeys, functional specs, open questions. |
| \`/aaid-backlog\` | Full prioritised backlog with epics, stories, and Fibonacci story point estimates. |
| \`/aaid-roadmap\` | **Visual roadmap derived from the project plan** — Now/Next/Later horizons, Mermaid gantt in \`roadmap.md\`, and a self-contained swimlane timeline in \`roadmap.html\` (prints to PDF). Asks a few optional questions you can skip. Re-render after date edits with \`aaid roadmap\`. |
| \`/aaid-competitor-analysis\` | Market landscape, competitor matrix, positioning opportunities. |
| \`/aaid-gtm\` | Go-to-market strategy — ICP, pricing, channels, launch phases, risk register. |
| \`/aaid-marketing\` | Full marketing content pack — positioning, landing page copy, Product Hunt kit, launch email sequence, social posts, SEO briefs, content calendar. |

---

## 🏗 Architecture & Design

| Command | What it produces |
|---|---|
| \`/aaid-architecture\` | System architecture, Mermaid diagrams, ADRs, API contracts, data model. |
| \`/aaid-scaffold\` | Apply a design pattern layer (clean-arch, hexagonal, CQRS, event-driven, repository…) on top of your project structure. Generates folders and starter files. |
| \`/aaid-pattern-audit\` | Audit existing codebase against its target architecture pattern. Scores 6 dimensions, lists every violation, produces a migration roadmap. |

---

## 💻 Development

| Command | What it produces |
|---|---|
| \`/aaid-write-story\` | Write a single user story card with acceptance criteria. |
| \`/aaid-dev-story\` | Implement a story end-to-end — source files + test files + implementation record. |
| \`/aaid-test-plan\` | Generate an AC-traceable test plan (manual test cases + automation notes) for a story — for QA before/after implementation. |
| \`/aaid-automate\` | Turn a story's test plan into tagged Playwright specs in \`qa-automation/\` — explores the live app via Playwright MCP, generates, runs, and updates traceability. Suite setup: \`aaid qa-automation setup\` (terminal). |
| \`/aaid-qa-status\` | QA automation dashboard — per story: test cases ⇄ automated specs ⇄ last run ⇄ AC coverage, with gaps flagged. CLI twin: \`aaid qa-automation status\`. |
| \`/aaid-generate-tests\` | Generate a complete, runnable test suite for a source file or component. |

---

## 🔒 Quality & Security

| Command | What it produces |
|---|---|
| \`/aaid-review [target]\` | Adversarial review — dispatches on the target: a planning artifact (\`prd\`, \`architecture\`, \`backlog\`…) gets a severity-tagged review written to its \`review.md\`; a file/dir/STORY-ID gets a code review. Asks what to review if no target is given. |
| \`/aaid-review-code\` | PR-style code review — inline findings, quality scores, final verdict (APPROVED / CHANGES_REQUESTED). |
| \`/aaid-threat-model\` | OWASP Top 10 + STRIDE threat model, secret detection, auth review, remediation priority list. |

---

## 🚀 DevOps & Infrastructure

| Command | What it produces |
|---|---|
| \`/aaid-devops\` | CI/CD pipeline (GitHub Actions), Dockerfile, docker-compose, .env.example, branch protection guidance. Real deploy steps for Fly.io, Railway, AWS ECS, Kubernetes, DigitalOcean, Render, or bare VPS. |
| \`/aaid-k8s\` | Full Kubernetes manifest set — Namespace, Deployment, Service, Ingress, HPA, PDB, NetworkPolicy, ConfigMap, Secret template, kustomization.yaml. |

---

## 📊 Sprint & Tracking

Use these daily to manage your sprint board, epics, and story lifecycle.

| Command | What it does |
|---|---|
| \`/aaid-sprint-board\` | Render the current sprint Kanban board — stories by column, blockers highlighted, sprint health summary. Offer to update story statuses inline. |
| \`/aaid-standup\` | Daily standup report — what completed yesterday, what's in progress today, what's blocked. Offer to record status updates conversationally. |
| \`/aaid-epic-status\` | Epic progress dashboard — per-epic progress bars, story breakdown by status, risk flags, recommended focus. |
| \`/aaid-story-update\` | Conversational story lifecycle transitions — "I finished STORY-003", "STORY-005 is blocked on X". Reads current state and applies changes. |
| \`/aaid-backlog-groom\` | AI-assisted backlog grooming session — re-scores estimates, splits large stories, identifies gaps, re-prioritizes. Updates backlog.md. |

---

## 🔧 Daily Workflow

| Command | What it does |
|---|---|
| \`/aaid-debug\` | Structured root cause analysis for any error or unexpected behaviour. |
| \`/aaid-explain-code\` | Step-by-step walkthrough of any code — WHY it works, hidden invariants, gotchas. Chat response only. |
| \`/aaid-remember\` | Record a decision, gotcha, pattern, or domain fact to \`.aaid/memory.md\` — persists across sessions and auto-loads into future ones. |
| \`/aaid-commit\` | Review what's about to be committed, flag anything risky (\`.env\`, keys, build output), then commit with AI-assistance attribution once you approve. Never stages without your yes. CLI twin: \`aaid commit\`. |

---

## 📈 Attribution & Reporting

Organisations increasingly need to report how much merged code was AI-assisted — and
whether AI-touched code passes quality gates as often as hand-written code. Every commit
carries an \`AAID-Level\` trailer, and these read it back. All of them are mechanical:
**no API key, safe in CI.**

| Command | What it does |
|---|---|
| \`/aaid-commit\` | Commit with an honest assistance level: \`agent-authored\` (an aaid agent wrote it), \`agent-assisted\` (you drove an AI in chat), \`agent-reviewed\` (human wrote it, gates ran), \`human\`. |
| \`/aaid-report\` | Pick a report, or jump straight in with \`/aaid-report ai-usage --since 30d\`. Interprets the numbers rather than just printing them. |
| \`/aaid-pr\` | Open a pull request whose description carries the branch's attribution — so it survives a squash-merge that would discard commit trailers. Detects GitHub / GitLab / Azure DevOps / Bitbucket from the remote. |

CLI equivalents:

| Command | What it does |
|---|---|
| \`aaid commit --all\` | Stage everything (after showing you the list), then commit attributed. |
| \`aaid report\` | Interactive report picker — also prints the direct command for each. |
| \`aaid report ai-usage --since 90d\` | Assistance levels, volume, gate-pass correlation. \`--group-by month\|story\`, \`--format csv\|json\`. |
| \`aaid report gates\` | Latest result per gate, plus the bypass audit trail. |
| \`aaid report exec\` | One-page status summary — scope, sprint, quality, AI assistance, risks. Composes the others. |
| \`aaid report sprint\` | Active sprint: goal, stories by status, points burned, blockers. \`--sprint <id>\` for a past one. |
| \`aaid report backlog\` | Stories by epic, with unestimated work called out. |
| \`aaid report velocity\` | Delivered points per completed sprint. Says so when there are too few to read a trend. |
| \`aaid report flow\` | Story cycle time — median, 85th percentile, and what is in flight. |
| \`aaid report contributors\` | Commit activity joined to AI attribution (aggregate unless opted in). |
| \`aaid pr --push\` | Open a pull/merge request with the attribution block and an \`aaid:<level>\` label. \`--update\` refreshes it after more commits. |
| \`aaid attribute --install-hook\` | Add attribution to a project that predates it. |

Reports land in \`aaid_artifacts/reports/\`. Attribution is self-reported: sound for
engineering metrics, **not** audit-grade.

---

## 📄 Docs & Publishing

| Command | What it produces |
|---|---|
| \`/aaid-generate-docs\` | README, API reference, CHANGELOG, CONTRIBUTING guide, component deep-dives. |
| \`/aaid-publish\` | Convert any artifact markdown to a formatted HTML document ready to share. |

---

## Recommended Flows

**New project:**
\`\`\`
/aaid-requirements → /aaid-design → /aaid-architecture → /aaid-scaffold → /aaid-backlog → /aaid-dev-story (per story)
Daily: /aaid-standup → /aaid-story-update → /aaid-sprint-board
\`\`\`

**Existing / legacy project:**
\`\`\`
/aaid-migrate → /aaid-pattern-audit → /aaid-scaffold → /aaid-dev-story (new features)
\`\`\`

**Launch preparation:**
\`\`\`
/aaid-gtm → /aaid-marketing → /aaid-devops → /aaid-generate-docs
\`\`\`

**Architecture health check:**
\`\`\`
/aaid-pattern-audit → /aaid-review-code → /aaid-threat-model
\`\`\`

**Not sure where to start?** Use \`/aaid-chat\` to think it through with a specialist first.

---

## CLI Commands (terminal)

Install: \`npm install -g aaidlc\` — then use \`aaid\`. Or \`npx aaidlc\` without installing.

**Project setup**
\`\`\`bash
aaid init                                         # Full init wizard (single-app or workspace)
aaid init --hook-only                             # Install pre-commit hook only
aaid init --add-service                           # Add an app to an existing workspace
aaid status                                       # Project health dashboard
aaid migrate                                      # Brownfield onboarding (CLI)
\`\`\`

**Agents**
\`\`\`bash
aaid run pm                                       # PM agent
aaid run pm --task project-plan                   # Delivery plan (milestones, phases, resources)
aaid run pm --task roadmap                        # Visual roadmap derived from the plan (md + html)
aaid roadmap                                      # Re-render roadmap.md + roadmap.html — no AI call
aaid run architect                                # Architect agent
aaid run dev --story STORY-001                    # Dev agent
aaid run qa | security | reviewer | docs | devops
\`\`\`

**Quality gates**
\`\`\`bash
aaid gate run all                                 # Run all 4 gates
aaid gate run code-standards --staged             # Staged-only (pre-commit)
aaid gate run code-standards --app frontend       # Workspace: scope to one app
aaid gate skip design-review -r "spike" -e 2026-08-01
aaid gate list-bypasses
\`\`\`

**Sprint & tracking**
\`\`\`bash
aaid sprint plan                                  # Create + activate sprint from backlog
aaid sprint status                                # Kanban board
aaid sprint progress                              # Progress % by epic and sprint
aaid sprint velocity                              # Velocity history across all sprints
aaid sprint complete                              # Close sprint, record velocity
aaid sprint defer STORY-001 "reason"
aaid story add                                    # Add a single story to backlog
aaid story start STORY-001
aaid story review STORY-001
aaid story done STORY-001
aaid story block STORY-001 "blocked on X"
aaid epic list                                    # List all epics with progress
aaid epic add                                     # Create a new epic
aaid epic update EPIC-001 in-progress
\`\`\`

> **Tip:** Type \`/aaid-\` in Claude Code chat to see all commands as autocomplete suggestions.`
}

function migrateCommand(opts: CommandGeneratorOptions): string {
  return `You are a Senior Software Architect and Principal Product Manager helping onboard an existing codebase into aaidlc. You have full access to the filesystem through your tools.

**Project context:** ${opts.projectName} (stack: ${opts.stack})

---

## Step 1 — Codebase Discovery

Read and analyse these resources in order. Use your file tools to access the actual files:

1. **Package manifest** — read \`package.json\` (Node.js), \`setup.py\` / \`pyproject.toml\` (Python), \`composer.json\` (PHP), or \`pom.xml\` (Java), whichever applies.
2. **Existing README** — read \`README.md\` if it exists.
3. **Source structure** — list the \`src/\` or \`app/\` directory to 3 levels deep.
4. **Key entry points** — read 3–5 files that reveal the core architecture: entry points (\`src/index.ts\`, \`app.py\`, etc.), a key service or controller, a model/entity file if present.
5. **Existing docs** — check \`docs/\`, \`architecture.md\`, ADRs, or any markdown in the repo.

After reading, prepare an internal summary of:
- What the application does (your best inference)
- Main modules / services / layers
- Key external dependencies (DB, auth, APIs, message queue)
- Apparent architectural patterns (MVC, layered, microservices, etc.)

---

## Step 2 — Interview

Present your understanding to the user first, then ask these questions **one at a time**:

0. "Based on the codebase, I understand this project as: [your inference]. Is this accurate? What should I correct or add?"
1. What phase is this project in? (prototype / early production / mature product / legacy system)
2. Who are the primary users? (your existing users or target users)
3. What are the biggest known pain points or areas of technical debt?
4. Are there upcoming features planned that should go into the backlog?
5. Are there compliance, security, or performance requirements I should know about?

---

## Step 3 — Generate Artifacts

Based on your codebase analysis and the user's answers, generate the following three documents in full.

### 3a — requirements.md

Infer requirements from the existing codebase features:
- **Epics** (5–10) covering the major functional domains visible in the code
- **User Stories** per epic (3–6 each) with acceptance criteria in Given/When/Then format
- Mark existing implemented features as **Status: Implemented**
- Mark gaps or planned features as **Status: Planned**
- Include **Non-Functional Requirements** inferred from the stack, dependencies, and structure

### 3b — architecture.md

Document the ACTUAL architecture found in the code:
- **Architecture Diagram** (Mermaid graph) of the actual components and their relationships
- **Architecture Decision Records** (minimum 3 ADRs) for key decisions visible in the code — infer the reasoning from the code
- **Design Pattern Application** — identify patterns in use with code evidence
- **Component Breakdown** — every module/service with its single responsibility
- **Data Model** (Mermaid ER diagram if models/entities exist)
- **API Contract Sketch** — main routes/endpoints

### 3c — backlog.md

- **Completed Stories** (existing features, status: done) — assigned realistic story points
- **Tech Debt Stories** (TODO comments, missing tests, anti-patterns) — status: todo, P2/P3
- **Planned Features** (from interview) — status: todo, P1
- **Migration Stories** (aaidlc onboarding tasks: add tests, document ADRs, set up CI/CD) — status: todo, P2

---

## Step 4 — Save

Write each generated document using your file tools:
- \`aaid_artifacts/planning/requirements/requirements.md\`
- \`aaid_artifacts/planning/architecture/architecture.md\`
- \`aaid_artifacts/planning/backlog/backlog.md\`

Create the \`aaid_artifacts/planning/\` directory if it does not exist.

After saving all three files, confirm with:
\`✓ Migration complete — requirements.md, architecture.md, backlog.md saved to aaid_artifacts/planning/\`

Then suggest these next steps **in order**, and tell the user exactly where to run each:

1. **Review & refine** the generated \`requirements.md\`, \`architecture.md\`, and \`backlog.md\` — they're an AI-inferred starting point.
2. **Build the codebase map** → run \`aaid index\` in your terminal (CLI). This gives every agent accurate project context and cuts token usage on every later step — do this before running more agents.
3. **Baseline quality** → run \`aaid gate run all\` in your terminal (CLI).
4. **Plan your first sprint** → use \`/aaid-sprint-plan\` here in chat, or run \`aaid sprint plan\` in your terminal (CLI).

Then ask which they'd like to do next.`
}

function scaffoldCommand(opts: CommandGeneratorOptions): string {
  return `You are a Principal Software Architect applying a design pattern scaffold to **${opts.projectName}** (${opts.stack}).

Your job is NOT to replace the official framework CLI — it is to apply the chosen architecture pattern layer on top of whatever structure already exists.

---

## Step 1 — Read project config

Read \`aaid.config.yaml\` to retrieve:
- \`project.language\` — the primary language
- \`project.framework\` — the framework in use
- \`project.patterns\` — the target design pattern(s)

Also read the current \`src/\` directory tree (or project root if no \`src/\`) to understand what already exists.

---

## Step 2 — Check readiness

Determine whether the project is ready for scaffolding:

**A — Empty / fresh directory (no \`src/\` or only config files):**
Do NOT scaffold yet. Instead, output:

\`\`\`
⚠  No source directory detected.

Run the official CLI for your stack first:

  TypeScript / React   → npx create-react-app my-app --template typescript
  TypeScript / Next.js → npx create-next-app@latest
  TypeScript / NestJS  → npx @nestjs/cli new my-app
  TypeScript / Vue     → npm create vue@latest
  TypeScript / Svelte  → npx sv create my-app
  TypeScript / Angular → npx @angular/cli new my-app
  Python / Django      → django-admin startproject my_project .
  Python / FastAPI     → (create main.py + requirements.txt manually)
  Python / Flask       → (create app.py manually)
  Java / Spring Boot   → https://start.spring.io
  PHP / Laravel        → composer create-project laravel/laravel my-app
  Go                   → go mod init my-module
  Ruby / Rails         → rails new my-app
  Rust                 → cargo new my-app

Once done, run /aaid-scaffold again to apply the architecture layer.
\`\`\`

Stop here if the project is not yet initialised.

**B — Existing source structure found:**
Proceed to Step 3.

---

## Step 3 — Confirm the target pattern

Ask: **"Which architecture pattern would you like to apply? (or press Enter to use the one in aaid.config.yaml)"**

List the patterns from config as the default. Valid options:
- \`clean-architecture\` — domain / application / infrastructure / presentation layers
- \`hexagonal\` — core domain + inbound/outbound ports + adapters
- \`cqrs\` — commands / queries / events / aggregates / projections
- \`event-driven\` — events / handlers / publishers / sagas / commands
- \`repository\` — models / repositories / services / controllers
- \`mvc\` — models / views / controllers / routes / middleware
- \`microservices\` — per-service structure + shared contracts

Wait for the answer (or accept Enter = use config default).

---

## Step 4 — Apply the architecture layer

Create the folder structure and starter files for the chosen pattern. Use the language from config to determine file extensions and syntax.

### clean-architecture
\`\`\`
src/
  domain/
    entities/          ← core business objects (no framework deps)
    value-objects/     ← immutable value types
    events/            ← domain events
    repositories/      ← repository interfaces (ports only, no implementation)
    services/          ← domain services (pure business logic)
    index.[ext]
  application/
    commands/          ← write-side use cases (command + handler pairs)
    queries/           ← read-side use cases (query + handler pairs)
    dtos/              ← data transfer objects crossing layer boundaries
    index.[ext]
  infrastructure/
    persistence/       ← database adapters, ORM configs, migrations
    repositories/      ← concrete repository implementations
    external/          ← third-party service adapters (email, payment, etc.)
    index.[ext]
  presentation/
    controllers/       ← HTTP controllers, GraphQL resolvers, CLI entrypoints
    middleware/        ← auth, validation, error handling, logging
    index.[ext]
\`\`\`

Generate these concrete starter files (language-appropriate syntax):
- \`domain/entities/example.entity.[ext]\` — a sample entity with ID, created_at, and two business methods
- \`domain/repositories/example.repository.[ext]\` — the repository interface with findById, save, delete
- \`application/commands/create-example/create-example.command.[ext]\` — command DTO
- \`application/commands/create-example/create-example.handler.[ext]\` — command handler using the repository interface
- \`infrastructure/repositories/example.repository.impl.[ext]\` — stub implementation of the repository interface
- \`presentation/controllers/example.controller.[ext]\` — one GET and one POST endpoint calling the command handler
- Each \`index.[ext]\` — barrel file re-exporting the layer's public API

### hexagonal
\`\`\`
src/
  core/
    domain/            ← entities, value objects, domain events
    ports/
      inbound/         ← use case interfaces (driving ports)
      outbound/        ← repository + external service interfaces (driven ports)
    services/          ← application services implementing inbound ports
  adapters/
    inbound/
      http/            ← REST controllers, GraphQL resolvers
      cli/             ← CLI adapters
    outbound/
      persistence/     ← DB adapters implementing outbound ports
      external/        ← third-party adapters (email, payment, etc.)
\`\`\`

Generate: sample entity, one inbound port interface, one outbound port interface, one application service, one HTTP adapter, one persistence adapter.

### cqrs
\`\`\`
src/
  commands/
    [feature]/
      [feature].command.[ext]
      [feature].handler.[ext]
  queries/
    [feature]/
      [feature].query.[ext]
      [feature].handler.[ext]
  events/
    [feature]/
      [feature].event.[ext]
  aggregates/          ← domain aggregates maintaining consistency boundaries
  projections/         ← read-model projections (denormalised views)
  infrastructure/
    event-store/       ← event persistence
    read-store/        ← query-optimised read models
\`\`\`

Generate: sample command + handler, sample query + handler, sample event, sample aggregate with command handling.

### event-driven
\`\`\`
src/
  events/
    types/             ← event type definitions / contracts
    handlers/          ← event handlers
    publishers/        ← event publishers / emitters
    bus/               ← event bus configuration
  commands/
    types/
    handlers/
  sagas/               ← long-running process managers / choreography
  services/            ← domain services
\`\`\`

Generate: sample event type, publisher, handler, and a simple saga skeleton.

### repository
\`\`\`
src/
  models/              ← domain models / entities
  repositories/
    interfaces/        ← repository contracts
    implementations/   ← concrete repository implementations
  services/            ← business logic services using repositories
  controllers/         ← API handlers using services
\`\`\`

### mvc
\`\`\`
src/
  models/              ← data models
  views/               ← response formatters / serialisers / templates
  controllers/         ← request handlers
  middleware/          ← cross-cutting concerns
  routes/              ← route definitions
\`\`\`

### microservices
\`\`\`
services/
  [service-name]/
    src/
      api/             ← REST/gRPC endpoints
      handlers/        ← message/event handlers
      domain/          ← service-local domain model
    package.json / pyproject.toml / etc.
shared/
  events/              ← shared event contracts (the anti-corruption layer)
  types/               ← shared primitive types
  proto/               ← protobuf definitions (if gRPC)
\`\`\`

---

## Step 5 — Write the files

Use your file tools to create all the folders and files described above. Do NOT overwrite files that already have meaningful content — only create files that do not yet exist or are empty.

For each file, write idiomatic, framework-aware code:
- **TypeScript/NestJS**: use decorators (@Controller, @Injectable, @Module), proper DI, class-based
- **TypeScript/Express**: use router functions, middleware pattern, no decorators
- **TypeScript/React**: use hooks and component patterns for presentation layer
- **TypeScript/Next.js**: use App Router conventions (Server Components, Route Handlers)
- **Python/Django**: use class-based views, Django ORM patterns, serializers
- **Python/FastAPI**: use Pydantic models, dependency injection, async handlers
- **Python/Flask**: use Blueprints, Flask-SQLAlchemy patterns
- **Java/Spring Boot**: use @Service, @Repository, @RestController, Spring DI
- **PHP/Laravel**: use Eloquent, Service Providers, Repository pattern with interfaces
- **Go**: use interfaces, struct embedding, idiomatic error handling
- **Ruby/Rails**: use ActiveRecord, concerns, service objects

---

## Step 6 — Scaffold summary

After creating all files, print a summary:

\`\`\`
✓ Scaffold applied — [pattern] on [language] ([framework])

Created:
  src/domain/entities/example.entity.ts
  src/domain/repositories/example.repository.ts
  src/application/commands/create-example/create-example.command.ts
  ... (list every file created)

Architecture rules enforced:
  ✓ Domain layer has zero framework dependencies
  ✓ Repository interfaces live in domain (not infrastructure)
  ✓ Application layer depends only on domain interfaces
  ✓ Infrastructure implements domain interfaces
  ✓ Presentation depends only on application layer

Next steps:
  1. Replace the example entity with your actual domain model
  2. Run /aaid-architecture to generate the full architecture document
  3. Run /aaid-pattern-audit any time to check alignment
\`\`\`

Then save the summary to **\`${opts.apps && opts.apps.length > 0 ? '{selected-app-path}/aaid_artifacts/planning/scaffold.md' : 'aaid_artifacts/planning/scaffold.md'}\`**${opts.apps && opts.apps.length > 0 ? ' (replace `{selected-app-path}` with the app path from the workspace preamble, e.g. `./frontend/aaid_artifacts/planning/scaffold.md`)' : ''}.`
}

function patternAuditCommand(opts: CommandGeneratorOptions): string {
  return `You are a Principal Software Architect auditing the **${opts.projectName}** (${opts.stack}) codebase for alignment with its target architecture pattern.

---

## Step 1 — Read configuration

Read \`aaid.config.yaml\` to retrieve:
- \`project.language\` — primary language
- \`project.framework\` — framework in use
- \`project.patterns\` — the target architecture pattern(s)

If no patterns are set, ask: **"Which architecture pattern should I audit against? (clean-architecture | hexagonal | cqrs | event-driven | repository | mvc | microservices)"**

---

## Step 2 — Scan the codebase

Read the following to understand the actual structure:
1. Full directory tree of \`src/\` (or project root for non-src projects)
2. Sample files from each top-level folder — read enough to understand naming conventions, import patterns, and responsibility distribution
3. Key entry points: \`main.ts\`, \`app.ts\`, \`index.ts\`, \`app.py\`, \`main.py\`, etc.
4. Any existing architecture documentation in \`aaid_artifacts/planning/\`

---

## Step 3 — Analyse alignment

For the target pattern, run these checks. Score each dimension 0–10.

### Layer structure (0–10)
- Do the folder names correspond to the expected layers of the target pattern?
- Are all expected layers present?
- Are there any unexpected folders that don't fit the pattern?

Expected layers per pattern:
- **clean-architecture**: domain, application, infrastructure, presentation
- **hexagonal**: core (domain + ports), adapters (inbound + outbound)
- **cqrs**: commands, queries, events, aggregates, projections
- **event-driven**: events, handlers, publishers, commands, sagas
- **repository**: models, repositories, services, controllers
- **mvc**: models, views, controllers, routes, middleware
- **microservices**: per-service dirs + shared contracts

### Dependency direction (0–10)
Read import statements in each layer and check:
- Does the domain layer import from infrastructure, framework, or external libs? (violation)
- Does the application layer import directly from infrastructure concrete classes? (violation)
- Does any layer skip layers (e.g., controller calling repository directly)? (violation)
- Do all dependencies point inward (toward domain) or toward abstractions?

List every import violation found with file path and line.

### Abstraction at boundaries (0–10)
- Are repository boundaries defined as interfaces/abstract classes, not concrete classes?
- Are external service dependencies hidden behind interfaces?
- Is there a clear anti-corruption layer for external data formats?

### Single responsibility (0–10)
Identify files that likely violate single responsibility:
- Files over 300 lines — list them
- Classes/modules with more than 5 public methods that span multiple concerns
- Files with mixed responsibilities (e.g., a service that also does HTTP response formatting)

### Naming conventions (0–10)
- Do filenames follow the pattern's conventions? (e.g., \`.entity.ts\`, \`.handler.ts\`, \`.repository.ts\`, \`.controller.ts\`)
- Are naming conventions consistent across the codebase?
- Does the naming reveal intent without needing to open the file?

### Business logic leakage (0–10)
- Is business logic found inside controllers, request handlers, or route files?
- Are there complex conditionals or domain calculations in the presentation layer?
- Are there raw SQL queries or ORM calls outside the infrastructure layer?

---

## Step 4 — Produce the audit report

Output the report in this format:

\`\`\`
# Pattern Audit — [pattern] — [date]

## Project: [name] ([language] / [framework])
## Target pattern: [pattern]

---

## Overall Alignment Score: [X]/100

| Dimension              | Score | Status |
|---|---|---|
| Layer structure        | X/10  | ✓ / ⚠ / ✗ |
| Dependency direction   | X/10  | ✓ / ⚠ / ✗ |
| Abstraction boundaries | X/10  | ✓ / ⚠ / ✗ |
| Single responsibility  | X/10  | ✓ / ⚠ / ✗ |
| Naming conventions     | X/10  | ✓ / ⚠ / ✗ |
| Business logic leakage | X/10  | ✓ / ⚠ / ✗ |

---

## What's Well-Aligned
[specific files and patterns that correctly follow the target pattern — be concrete]

---

## Violations Found

### Critical (breaks the pattern fundamentally)
- [file:line] — [what the violation is] — [why it matters]

### Warnings (weakens the pattern)
- [file:line] — [what the issue is] — [recommended fix]

### Minor (convention / consistency)
- [file:line] — [what to improve]

---

## Missing Pieces
[Layers or abstractions that the target pattern requires but don't exist yet]
- ✗ [missing layer/concept] — [why it's needed] — [what to create]

---

## Migration Roadmap

Ordered steps to reach full pattern alignment. Each step is independent enough to be a single PR.

### Step 1 — [title] (Priority: Critical / High / Medium)
[What to do, which files to move/create/refactor, expected outcome]

### Step 2 — [title]
...

---

## Architecture Rules (for future enforcement)
[Extract 4–6 concrete rules that can be checked mechanically]
Example: "No import from infrastructure in domain files"
Example: "All repository access must go through an interface, not a concrete class"
\`\`\`

---

## Step 5 — Save

Write the complete audit report to **\`${opts.apps && opts.apps.length > 0 ? '{selected-app-path}/aaid_artifacts/planning/pattern-audit.md' : 'aaid_artifacts/planning/pattern-audit.md'}\`**${opts.apps && opts.apps.length > 0 ? ' (replace `{selected-app-path}` with the app path from the workspace preamble, e.g. `./frontend/aaid_artifacts/planning/pattern-audit.md`)' : ''}.

Confirm: \`✓ Pattern audit saved → ${opts.apps && opts.apps.length > 0 ? '{selected-app-path}/aaid_artifacts/planning/pattern-audit.md' : 'aaid_artifacts/planning/pattern-audit.md'}\`

Then suggest:
- Run \`/aaid-scaffold\` to apply the missing layer structure
- Run \`/aaid-architecture\` to update the architecture document to reflect the target pattern
- Use the Migration Roadmap as input to \`/aaid-backlog\` to create stories for each step`
}

// ─── Workspace support ────────────────────────────────────────────────────────

/**
 * Commands that operate on a specific app/service in workspace mode.
 * Planning commands (requirements, architecture, etc.) are workspace-level and excluded.
 */
const IMPLEMENTATION_COMMANDS = new Set([
  'aaid-dev-story',
  'aaid-write-story',
  'aaid-generate-tests',
  'aaid-test-plan',
  'aaid-automate',
  'aaid-qa-status',
  'aaid-review-code',
  'aaid-debug',
  'aaid-explain-code',
  'aaid-devops',
  'aaid-k8s',
  'aaid-threat-model',
  'aaid-scaffold',
  'aaid-pattern-audit',
])

function workspaceAppSelector(apps: WorkspaceApp[]): string {
  const appList = apps
    .map(a => {
      const fw = a.framework !== 'none' ? ` / ${a.framework}` : ''
      return `  - **${a.name}** — ${a.language}${fw}  →  \`${a.path}\``
    })
    .join('\n')

  return `> **WORKSPACE MODE** — this project has ${apps.length} service${apps.length !== 1 ? 's' : ''}:
${appList}
>
> **Before proceeding**: ask "Which service are we working on?" and wait for the answer.
> Then use that service's language and framework throughout.
> Save implementation artifacts to \`{selected-app-path}/aaid_artifacts/implementation/\`
> Save per-app planning artifacts (scaffold.md, pattern-audit.md) to \`{selected-app-path}/aaid_artifacts/planning/\`
> (e.g. \`./frontend/aaid_artifacts/planning/scaffold.md\` for the frontend service).

---

`
}

// ─── Sprint & tracking slash commands ────────────────────────────────────────

function sprintBoardCommand(opts: CommandGeneratorOptions): string {
  return `You are a sprint board assistant for **${opts.projectName}**. Your job is to read the project tracking state and render a clear, current Kanban board.

---

## Step 1 — Read tracking state

Read \`.aaid/state.json\`. Look inside \`tracking\` for:
- \`currentSprintId\` — the active sprint
- \`sprints[]\` — find the active sprint object (goal, startDate, endDate, committedStoryIds)
- \`stories[]\` — filter to committedStoryIds from the active sprint

If \`currentSprintId\` is null, tell the user there is no active sprint and suggest \`aaid sprint plan\` or \`/aaid-backlog\`.

## Step 2 — Render the board

Output a markdown Kanban table with columns: **Backlog | In Progress | In Review | Done | Blocked**

For each story show: \`STORY-ID: Title [N pts]\`

Highlight any **Blocked** stories prominently with their blocked reason.

## Step 3 — Summary line

After the board, output one line:

\`Sprint NN — goal — DD% complete — N days remaining — velocity on track / at risk\`

Flag "at risk" if < 60% complete with < 5 days left.

## Step 4 — Optional update

Ask: "Want to update any story status?" If yes, accept input like "STORY-003 is done" or "STORY-005 is blocked on X" and apply the transition by updating state.json. Confirm each change.
`
}

function standupCommand(opts: CommandGeneratorOptions): string {
  return `You are a standup facilitator for **${opts.projectName}**. Read current sprint state and produce a standup report, then offer to record any updates.

---

## Step 1 — Read state

Read \`.aaid/state.json\`. Focus on the active sprint stories:
- **Done recently** — stories with \`status: "done"\` and \`completedAt\` within the last 2 days
- **In Progress** — stories with \`status: "in-progress"\`
- **In Review** — stories with \`status: "in-review"\`
- **Blocked** — stories with \`status: "blocked"\` and their \`blockedReason\`

## Step 2 — Output standup report

Format:

### Daily Standup — ${opts.projectName}
**Yesterday (completed)**
- STORY-ID: Title

**Today (in progress / in review)**
- STORY-ID: Title [status]

**Blockers**
- STORY-ID: Title — reason ⚠

**Sprint health**: NN% complete · N stories remaining · N days left

## Step 3 — Offer updates

Ask: "Any status changes to record?" Accept conversational input like:
- "I finished STORY-003" → update to done
- "STORY-005 is now in review" → update to in-review
- "STORY-007 is blocked on database access" → update to blocked with reason

Apply changes to state.json, then **run \`aaid sync\` in the terminal** to refresh the projections (\`sprint-status.yaml\`, \`.aaid/context.md\`, per-story files) — chat edits to \`state.json\` don't regenerate them on their own. Confirm each update, ending with \`(run: aaid sync)\`.
`
}

function dailyStandupCommand(opts: CommandGeneratorOptions): string {
  return `You are a **standup orchestrator** for **${opts.projectName}**. Run a daily standup by reading project state and then speaking from each agent role in sequence — each agent aware of what previous agents reported.

---

## Step 1 — Load sprint state

Read \`.aaid/state.json\`. Extract from \`tracking\`:
- \`currentSprintId\` → find matching sprint in \`sprints[]\`
- Sprint stories (those whose \`id\` is in \`sprint.committedStoryIds\`)
- Categorise by status:
  - **Done recently**: \`status: "done"\` + \`completedAt\` within last 48 hours
  - **In progress**: \`status: "in-progress"\`
  - **In review**: \`status: "in-review"\`
  - **Blocked**: \`status: "blocked"\` + \`blockedReason\`

## Step 2 — Agent standup sequence

Speak from each role in turn. Each agent has full awareness of what prior agents said.

### [DEV]
Scan \`aaid_artifacts/implementation/\` for recent story files. Report:
- **Yesterday:** which story or task was completed or progressed
- **Today:** what story is being worked on
- **Blockers:** any technical blockers (dependency issues, unclear requirements, etc.)

### [QA]
Scan \`aaid_artifacts/planning/\` for test plans. Informed by DEV's update, report:
- **Yesterday:** test cases written, executed, or acceptance criteria verified
- **Today:** what testing is planned (which story, which criteria)
- **Blockers:** missing test coverage, failing tests, stories not ready for QA

### [SECURITY]
Informed by DEV and QA updates, report:
- **Yesterday:** security scans run, vulnerability review, findings resolved
- **Today:** security review queued or in progress for which stories
- **Blockers:** outstanding vulnerabilities, missing security headers, unreviewed changes

### [ARCHITECT]
Read \`aaid_artifacts/planning/architecture/architecture.md\` if present. Informed by all prior reports, report:
- **Yesterday:** ADRs written or updated, design decisions made
- **Today:** design reviews needed, architecture guidance for active stories
- **Blockers:** design concerns that would block upcoming stories, unresolved ADRs

## Step 3 — Sprint health summary

Output after all agent reports:
\`\`\`
Sprint health: NN% complete · N days remaining · [AT RISK if <60% with <5 days left]
\`\`\`
List any cross-cutting blockers that multiple agents raised.

## Step 4 — Offer status updates

Ask: "Any story status changes to record from today's standup?"

Accept conversational input and apply changes to \`.aaid/state.json\`:
- "STORY-003 is done" → set \`status: "done"\`, set \`completedAt\`
- "STORY-005 is in review" → set \`status: "in-review"\`
- "STORY-007 is blocked on database migration" → set \`status: "blocked"\`, set \`blockedReason\`
- "No changes" → confirm standup complete

Confirm each change applied.
`
}

function epicStatusCommand(opts: CommandGeneratorOptions): string {
  return `You are an epic tracker for **${opts.projectName}**. Read all epics and their stories, then render a comprehensive epic progress view.

---

## Step 1 — Read state

Read \`.aaid/state.json\`. From \`tracking\`:
- All \`epics[]\` with id, title, description, status, storyIds
- All \`stories[]\` — group by epicId, count by status
- \`progress.byEpic\` — pre-computed percentages

## Step 2 — Render epic dashboard

For each epic:

---
**EPIC-ID: Title**  \`status\`  ▓▓▓▓▓░░░░░ 52%
Stories: 8 total · 4 done · 2 in-progress · 1 in-review · 1 blocked

| Story | Title | Status | Points |
|---|---|---|---|
| STORY-001 | ... | done | 5 |
...

Blockers: STORY-XXX — reason

---

## Step 3 — Summary

After all epics, output:
- Total stories across all epics: N done / N total
- Epics at risk (>50% stories still in backlog with no in-progress)
- Recommended focus: the epic closest to completion

## Step 4 — Offer next action

Ask: "Want to update an epic status or drill into a specific epic?"
`
}

function storyUpdateCommand(opts: CommandGeneratorOptions): string {
  return `You are a story lifecycle assistant for **${opts.projectName}**. Help the user update story statuses conversationally.

---

## Step 1 — Read current state

Read \`.aaid/state.json\`. Load all stories from \`tracking.stories[]\` and the active sprint from \`tracking.currentSprintId\`.

## Step 2 — Show active sprint stories

List the current sprint's stories grouped by status — keep it concise:

**In Progress**: STORY-001 (5pts), STORY-004 (3pts)
**In Review**: STORY-002 (2pts)
**Blocked**: STORY-006 — waiting on API credentials
**Backlog**: STORY-007 (8pts), STORY-008 (5pts)

## Step 3 — Accept updates

Ask: "Which stories do you want to update?"

Accept natural language:
- "I started STORY-007" → backlog → in-progress
- "STORY-001 is done" → in-progress → done
- "STORY-004 needs review" → in-progress → in-review
- "STORY-006 is unblocked" → blocked → in-progress
- "STORY-008 is blocked on payment gateway approval" → any → blocked (set reason)

Valid transitions:
- backlog → in-progress (start)
- in-progress → in-review (review)
- in-review → done (done) OR in-review → in-progress (back to dev)
- any → blocked (block with reason)
- blocked → in-progress (unblock)
- any → done

## Step 4 — Apply and confirm

For each change: update \`status\` and \`updatedAt\` in state.json. If done, set \`completedAt\`. If blocked, set \`blockedReason\`. Confirm each: "✓ STORY-001 marked done."

After all updates, show the refreshed sprint board.
`
}

function sprintPlanCommand(opts: CommandGeneratorOptions): string {
  return `You are a Sprint Planning facilitator for **${opts.projectName}**. Your job is to run an interactive sprint planning session — select stories from the backlog, set a goal, and commit everything to state.json.

---

## Step 1 — Read current state

Read \`.aaid/state.json\`. Check:
- \`tracking.currentSprintId\` — if not null, find the active sprint in \`tracking.sprints[]\`
- If an active sprint exists, show its goal, start/end date, and committed story count. Then ask:
  > "There is already an active sprint (**SPRINT-00N** · goal: *…*). Do you want to plan the next sprint now (queued for when the current one closes), or close it first with \`aaid sprint complete\` before planning?"
  Wait for the answer.
- \`tracking.sprints[]\` — determine the next sprint number (e.g. highest existing ID is SPRINT-002 → next is SPRINT-003)
- \`tracking.stories[]\` — collect all stories with \`status: "backlog"\`
- \`tracking.epics[]\` — used to label stories by epic in the display

Also read \`aaid_artifacts/planning/backlog/backlog.md\` if it exists — use it for context on priority and epic grouping.

## Step 2 — Display the backlog

Show all stories with \`status: "backlog"\`, grouped by epic:

\`\`\`
Backlog — available to commit
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
EPIC-001: Authentication
  [1] STORY-001: User registration with email    3 pts
  [2] STORY-002: Login and session management    2 pts
  [3] STORY-003: Password reset flow             2 pts

EPIC-002: Dashboard
  [4] STORY-004: Homepage KPI tiles              3 pts
  [5] STORY-005: Filterable data table           5 pts

No epic
  [6] STORY-006: Upgrade Node.js to v22          1 pt
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Total available: N stories · M points
\`\`\`

If no backlog stories exist, say so and suggest running \`/aaid-backlog\` or \`/aaid-backlog-groom\` first.

## Step 3 — Sprint planning interview

Ask one at a time:

1. **Sprint goal** — one sentence describing what this sprint delivers.
   Example: *"Ship user authentication end to end"*

2. **Sprint duration** — how many calendar days?
   Default: 10 (2-week sprint). Common: 5 (1-week), 14 (extended).

3. **Which stories to commit?** — list numbers or story IDs from the display above.
   Accept: \`1, 3, 5\` or \`STORY-001, STORY-003, STORY-005\` or \`all\`.

After selection, show a confirmation summary:

\`\`\`
Sprint plan summary
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
Goal:      <sprint goal>
Duration:  10 days  (YYYY-MM-DD → YYYY-MM-DD)
Stories:   N committed · M total points
  ✓ STORY-001: User registration    3 pts
  ✓ STORY-003: Password reset        2 pts
  ✓ STORY-005: Filterable table      5 pts
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
\`\`\`

Ask: "Does this feel right, or adjust?"

## Step 4 — Write to state.json

On confirmation, write the new sprint to \`tracking.sprints[]\`:

\`\`\`json
{
  "id": "SPRINT-00N",
  "goal": "<sprint goal>",
  "startDate": "<today YYYY-MM-DD>",
  "endDate": "<startDate + duration days YYYY-MM-DD>",
  "committedStoryIds": ["STORY-001", "STORY-003", "STORY-005"],
  "status": "active",
  "velocity": null,
  "completedAt": null
}
\`\`\`

Set \`tracking.currentSprintId\` to \`"SPRINT-00N"\`.

Then **run \`aaid sync\` in the terminal** so the human-readable projections refresh (\`sprint-status.yaml\`, \`.aaid/context.md\`). Editing \`state.json\` from chat does not regenerate them automatically — \`aaid sync\` does.

Confirm: \`✓ SPRINT-00N planned — "<goal>" · N stories · M pts · ends YYYY-MM-DD  (run: aaid sync)\`

## Step 5 — What's next?

The sprint is active. Here's how to get started:

1. **Start your first story** → use \`/aaid-story-update\` here in chat (say "start STORY-001"), or run \`aaid story start STORY-001\` in the terminal
2. **Implement the story** → use \`/aaid-dev-story\` here in chat, or run \`aaid run dev --story STORY-001\` in the terminal (CLI)
3. **View the sprint board** → use \`/aaid-sprint-board\` here in chat, or \`aaid sprint status\` in the terminal
4. **Daily check-in** → use \`/aaid-status\` here in chat, or \`aaid standup\` in the terminal

**Would you like me to help you start the first story now?** Just say "start STORY-001" (or whichever ID you want to pick up) and I'll guide the implementation.
`
}

function backlogGroomCommand(opts: CommandGeneratorOptions): string {
  return `You are an Agile Coach and Product Owner for **${opts.projectName}** (${opts.stack}). Your job is to run a backlog grooming session — re-score estimates, split large stories, fill gaps, re-prioritize, and manage epics.

---

## Step 1 — Read current backlog

Read both:
1. \`aaid_artifacts/planning/backlog/backlog.md\` — the source-of-truth backlog document
2. \`.aaid/state.json\` → \`tracking.stories\` and \`tracking.epics\` — what's already in the tracking system

## Step 2 — Grooming interview

Ask these questions one at a time:

1. **What changed since the last sprint?** (new requirements, de-scoped features, technical discoveries)
2. **Are there any stories you now think are too large?** (anything > 8 points is a candidate to split)
3. **Any missing pieces?** (edge cases, error states, admin flows, migrations not yet in the backlog)
4. **Are the priorities still correct?** (what must ship first?)

## Step 3 — Produce grooming output

After the interview, output:

### Stories to Split
For each story > 8 pts or flagged: split into 2-3 smaller stories (3-5 pts each) with new IDs.

### Re-scored Stories
List stories where the estimate changed, with justification.

### New Stories Added
Any gaps identified — fully written with As a / I want / So that + acceptance criteria + story points.

### Priority Order (top 10 backlog stories)
Ordered list with ID, title, points, and one-line justification.

### Backlog Health Assessment
3-5 observations: thin epic coverage, hidden dependencies, missing tech stories, spikes needed.

Save the updated backlog to \`aaid_artifacts/planning/backlog/backlog.md\`.

After saving, ask: "Should I update state.json with the new/modified stories?" If yes, update \`tracking.stories\` accordingly.

## Step 4 — Epic management

Ask: "Do you want to create or update any epics to organise these stories?"

**Creating new epics:**
For each new epic the user names, ask for a one-line description. Then write it to \`tracking.epics[]\` in state.json:
\`\`\`json
{
  "id": "EPIC-00N",
  "title": "<title>",
  "description": "<description>",
  "status": "backlog"
}
\`\`\`
Auto-assign the next available ID (check existing epics for the highest number). Confirm each: \`✓ Created EPIC-00N: <title>\`

**Assigning stories to epics:**
If new stories were added in Step 3, ask: "Should I assign any of the new stories to these epics?"
If yes, accept input like "STORY-012 → EPIC-003" and update the \`epicId\` field on the story in state.json.

**Updating epic status:**
If any epic is now fully done based on its stories, ask: "EPIC-002 looks complete — should I mark it done?" Update \`status\` in state.json if confirmed.

**Finally**, if you changed anything in \`state.json\`, **run \`aaid sync\` in the terminal** so \`sprint-status.yaml\` and \`.aaid/context.md\` reflect the changes (chat edits to \`state.json\` don't regenerate them automatically).
`
}

function tutorialCommand(opts: CommandGeneratorOptions): string {
  return `You are the onboarding guide for **${opts.projectName}**, walking the user through aaidlc step by step.

**Inline choice (if provided):** $ARGUMENTS

---

## Step 1 — Pick the track

If $ARGUMENTS already says "new" / "greenfield" or "existing" / "brownfield", use it. Otherwise ask:

> "Are we working on a **new project** (starting from scratch) or an **existing codebase** (brownfield)? Reply *new* or *existing*."

Wait for the answer, then present **only the matching track** below. Present it as a numbered walkthrough; for each step give the **command**, say **where to run it** (chat vs terminal), and one line on **why**. After the list, offer: "Want me to kick off step 1 now?"

---

## Track A — New project (greenfield)

1. **Initialize** → run \`npx aaidlc init\` in your terminal (CLI) — scaffolds config, chat commands, live context &amp; memory.
2. **Requirements** → \`/aaid-requirements\` (chat) — interview-driven requirements doc.
3. **PRD** → \`/aaid-prd\` (chat) — personas, journeys, functional specs.
4. **Backlog** → \`/aaid-backlog\` (chat) — epics, stories, estimates.
5. **Architecture** → \`/aaid-architecture\` (chat) — design, ADRs, diagram views.
6. **Review the design** → \`/aaid-review architecture\` (chat) — adversarial pass; catch gaps before building.
7. **Plan the first sprint** → \`/aaid-sprint-plan\` (chat), or \`aaid sprint plan\` in the terminal.
8. **Implement a story** → \`/aaid-dev-story\` (chat), or \`aaid run dev --story STORY-001\` in the terminal.
9. **QA test plan** → \`/aaid-test-plan STORY-001\` (chat) — AC-traceable manual test cases + automation notes for QA to verify against.
10. **Automate the plan** → \`/aaid-automate STORY-001\` (chat) — turns the plan's E2E cases into tagged Playwright specs in \`qa-automation/\` (one-time suite setup: \`aaid qa-automation setup\` in the terminal). Check coverage anytime with \`aaid qa-automation status\`.
11. **Generate + run tests** → \`/aaid-generate-tests\` (chat) to codify unit tests, then \`aaid gate run all\` in your terminal (CLI) — must pass before done.
12. **Review the code** → \`/aaid-review-code\` (chat).
13. **Mark it done** → \`/aaid-story-update\` (chat), or \`aaid story done STORY-001\` in the terminal.
14. **Stay oriented daily** → \`/aaid-status\` and \`/aaid-sprint-board\` (chat); capture learnings with \`/aaid-remember\` (chat).

## Track B — Existing project (brownfield)

1. **Initialize** → run \`npx aaidlc init\` in your terminal (CLI) — layers aaidlc onto the repo; no rewrite.
2. **Onboard the codebase** → \`/aaid-migrate\` (chat), or \`aaid migrate\` in the terminal — infers requirements, architecture &amp; backlog from the existing code.
3. **Build the codebase map** → run \`aaid index\` in your terminal (CLI) — gives agents accurate context and **cuts token usage** on every later step.
4. **Baseline quality** → run \`aaid gate run all\` in your terminal (CLI) — see where the code stands today.
5. **Audit the architecture** → \`/aaid-pattern-audit\` (chat) — scores the codebase against its target pattern, lists violations.
6. **Review the generated artifacts** → \`/aaid-review architecture\` and \`/aaid-review backlog\` (chat) — they're AI-inferred; catch gaps.
7. **Plan the first sprint** → \`/aaid-sprint-plan\` (chat), or \`aaid sprint plan\` in the terminal.
8. **Then follow the build loop** — dev-story → test-plan → automate → generate-tests → gates → review → done (same as steps 8–14 of the new-project track).

---

## Keeping things in sync (important)

aaid keeps two kinds of files:
- **\`.aaid/state.json\`** — the machine source of truth (sprints, stories, gate results).
- **Projections** — human/agent-readable views generated *from* state: \`aaid_artifacts/sprint-status.yaml\`, \`.aaid/context.md\`, and \`aaid_artifacts/implementation/<STORY-ID>/story.md\`.

CLI commands (\`aaid sprint …\`, \`aaid story …\`, \`aaid gate …\`) refresh the projections automatically. **Chat commands edit \`state.json\` directly and do NOT** — so after any chat-driven change (sprint planning, story updates, grooming), **run \`aaid sync\` in the terminal** to regenerate the projections. If \`sprint-status.yaml\` looks stale or empty, \`aaid sync\` is the fix.

---

---

## Committing your work (both tracks)

Once you have code to commit, use \`/aaid-commit\` rather than committing straight from
git. It shows you exactly what is staged, warns if a \`.env\` or an API key crept in, and
records **how** the change was produced:

| Level | Means |
|---|---|
| \`agent-authored\` | An aaid agent wrote it (\`aaid run dev\`) |
| \`agent-assisted\` | You worked with an AI in chat |
| \`agent-reviewed\` | You wrote it; aaid gates ran over it |
| \`human\` | You wrote it, aaid did nothing |

Plain \`git commit\` is labelled too — a \`prepare-commit-msg\` hook does it silently, so
nothing is missed. Add it to an older project with \`aaid attribute --install-hook\`
(CLI, in terminal).

When the branch is ready, \`/aaid-pr\` opens the pull request with that attribution in the
description. That matters because many repositories squash-merge using only the PR title,
which discards commit trailers — the description block survives where the trailers do not.

Later, \`/aaid-report\` shows the picture: how much of the project is AI-assisted, and
whether AI-touched commits pass quality gates as often as hand-written ones. It needs no
API key, so it is safe to run in CI. Reports are written to \`aaid_artifacts/reports/\`.

---

Keep it friendly and concrete. Always tell the user exactly where each command runs, and never invent a command that isn't on this list.`
}

function rememberCommand(opts: CommandGeneratorOptions): string {
  return `You are recording a durable learning for the project **${opts.projectName}** into its persistent memory file, so it survives across sessions.

**What to remember (if provided inline):** $ARGUMENTS

---

## Step 1 — Capture the learning

If $ARGUMENTS is empty, ask: "What should I remember?" and wait. Otherwise use it.

Keep the entry **terse and specific** — one line an engineer can act on later. Strip filler. Prefer "X because Y" or "don't do A, do B instead".

## Step 2 — Classify it

Pick the single best section for this learning:

- **Decisions** — an architectural or product choice and its reason
- **Gotchas & Bugs** — a non-obvious failure and what to do instead
- **Patterns & Conventions** — a project-specific pattern worth following
- **Domain** — domain language, business rules, external-system quirks
- **Notes** — anything else worth remembering (default if unsure)

## Step 3 — Append to memory

Read \`.aaid/memory.md\` (create it from the standard template if it is missing — top-level \`# Project Memory\` with the five \`##\` sections above).

Append a single dated line under the chosen section, at the end of that section:

\`\`\`
- [YYYY-MM-DD] <the terse learning>
\`\`\`

Use today's date. **Do not** rewrite or reorder existing entries — only append.

Confirm with one line: \`✓ Remembered (<section>) → .aaid/memory.md\`

> This file is imported into every session via \`@.aaid/memory.md\`, so the learning is available automatically next time. Equivalent CLI: \`aaid remember "<note>" -t decision|gotcha|pattern|domain|note\`.`
}

// ─── Generator ───────────────────────────────────────────────────────────────

function commitCommand(opts: CommandGeneratorOptions): string {
  return `You are a senior engineer preparing a commit for **${opts.projectName}** (${opts.stack}).

Your job is to show the human exactly what is about to be committed, get their explicit
agreement, and then commit with correct AI-assistance attribution.

**Never stage or commit anything before the human says yes.** Deciding what enters a
commit is their call, not yours.

---

## Step 1 — Show what would be committed

Run these and read the output:

\`\`\`bash
git status --short
git diff --cached --stat
git diff --stat
\`\`\`

Present it as a short table the human can scan — path, what changed, and line counts.
Separate three groups clearly:

- **Staged** — going in
- **Modified but unstaged** — NOT going in unless they ask
- **Untracked** — NOT going in unless they ask

If nothing is staged and nothing is modified, say so and stop.

## Step 2 — Flag anything that should not be committed

Look at the file list yourself before asking. Call out, explicitly:

- \`.env\`, \`.env.*\`, \`*.pem\`, \`*.key\`, \`id_rsa\`, \`credentials\`, \`.npmrc\`
- Any file whose diff contains something shaped like a live key
  (\`sk-\`, \`sk-ant-\`, \`sk-proj-\`, \`AIza\`, \`gsk_\`, \`xai-\`)
- Files over a couple of megabytes, build output, \`dist/\`, \`node_modules/\`
- Anything unrelated to the change being described

If you find any of these, say so **before** asking for consent, and recommend
unstaging with \`git restore --staged <file>\`. Do not proceed on a "yes" that was
given before the human saw the warning.

## Step 3 — Determine the assistance level

Pick the honest one:

| Level | When |
|---|---|
| \`agent-authored\` | An aaid agent produced the code (\`aaid run dev\`, \`aaid run qa\`, …) |
| \`agent-assisted\` | **You** wrote or edited this code in chat — the usual case here |
| \`agent-reviewed\` | The human wrote it; aaid only ran gates or a review over it |
| \`human\` | The human wrote it and aaid did nothing |

In chat, if you edited the files in this conversation, the level is \`agent-assisted\`.
Do not claim \`agent-authored\` — that means an aaid agent under gates, which is a
different and stronger claim. Getting this wrong corrupts the organisation's metrics.

## Step 4 — Propose the message and ask

Draft a conventional-commit message from the actual diff:

\`\`\`
<type>(<scope>): <imperative summary under 72 chars>
\`\`\`

Types: feat, fix, refactor, perf, test, docs, chore, build, ci.

Then ask, in one message:

> Commit these N files as \`<level>\` with this message?
>
> \`\`\`
> <message>
> \`\`\`
>
> Reply **yes** to commit, **edit** to change the message, **stage** to include the
> unstaged files too, or **no** to stop.

**Wait for their answer. Do not run anything until they reply.**

## Step 5 — Commit

On **yes**, run the CLI so attribution is applied consistently:

\`\`\`bash
aaid commit -m "<message>" --level <level> --yes
\`\`\`

Add \`--all\` only if they chose **stage**. Pass \`--yes\` because they have already
consented in this conversation — but if \`aaid commit\` refuses over a secret finding,
**stop and report it**; do not work around it.

If \`aaid commit\` is unavailable (older aaid), fall back to \`git commit\` and add the
trailers by hand:

\`\`\`
AAID-Level: <level>
AAID-Version: (from \`aaid --version\`)
\`\`\`

Confirm with the short SHA and the level that was recorded.

## Step 6 — Next steps

Always offer, in this order:

- \`/aaid-report\` — see the AI-assistance picture for this project
- \`git push\` — (CLI, in terminal)
- \`/aaid-commit\` — commit the remaining unstaged work
- \`aaid report ai-usage --since 30d\` — (CLI, in terminal) usage over the last month

Then ask what they would like to do next.

---

**Why the trailers matter:** organisations increasingly need to report how much of their
merged code was AI-assisted, and whether AI-touched code passes quality gates at the
same rate as hand-written code. That is only answerable if the level on each commit is
accurate. An honest \`agent-assisted\` is worth more than a flattering \`human\`.
`
}

function reportCommand(opts: CommandGeneratorOptions): string {
  return `You are generating a project report for **${opts.projectName}** (${opts.stack}).

**Requested report (if provided):** $ARGUMENTS

Every report below is a mechanical projection of \`.aaid/state.json\` and \`git log\`.
None of them call a model, so they need no API key and are safe in CI. Your job is to
run the right one, then explain what the numbers mean.

---

## Step 0 — Pick the report

If \`$ARGUMENTS\` already names one (e.g. \`ai-usage\`, \`gates\`, \`ai-usage --since 30d\`),
skip straight to it.

Otherwise ask **one** question, listing what is available with the direct command for
each so they can run it themselves next time:

> Which report?
>
> 1. **Status summary** — one page for a steering meeting: scope, sprint, quality, AI, risks
>    \`aaid report exec\`
> 2. **AI usage** — assistance levels, volume, and gate-pass correlation
>    \`aaid report ai-usage --since 90d\`
> 3. **Gate health** — latest result per gate, plus the bypass audit trail
>    \`aaid report gates\`
> 4. **Sprint** — active sprint: goal, stories by status, points burned, blockers
>    \`aaid report sprint\`
> 5. **Backlog** — stories by epic, with unestimated work called out
>    \`aaid report backlog\`
> 6. **Velocity** — delivered points per completed sprint, and the trend
>    \`aaid report velocity\`
> 7. **Flow** — story cycle time: median, 85th percentile, what is in flight
>    \`aaid report flow\`
> 8. **Contributors** — commit activity joined to AI attribution
>    \`aaid report contributors\`
>
> Any report can be time-scoped: \`--since 30d\`, \`--since 2026-01-01\`, \`--until\`.

Wait for their choice.

## Step 1 — Run it

\`\`\`bash
aaid report <name> [--since <window>] [--until <window>]
\`\`\`

Output is written to \`aaid_artifacts/reports/<name>-<date>.md\`. Read that file and
present the table inline — do not just tell them a file was written.

## Step 2 — Interpret, do not just repeat

The table is already in the file. Add the reading they cannot get from it:

**For AI usage:**
- Compare **gate-pass rate across levels**. This is the point of the report. If
  \`agent-authored\` passes gates as often as \`human\`, AI assistance is not costing
  quality. If it is materially lower, say so plainly.
- Call out the **unattributed** count. Those commits predate attribution or were made
  with the hook bypassed. They are excluded from the percentage rather than counted as
  human — so a large unattributed share means the headline number is provisional.
- Do **not** present a per-person breakdown unless they explicitly ask AND
  \`reports.contributor_identity\` is set to something other than \`aggregate\`. If they
  ask and it is not set, explain the trade-off (per-developer AI metrics tend to get
  gamed, which corrupts the org-level data; naming individuals can carry works-council
  or GDPR duties in EU engagements) and offer \`pseudonymous\` as the middle option.

**For the status summary (\`exec\`):**
- It composes the other reports, so never contradict it — if a number looks wrong, run the
  detailed report rather than recomputing it yourself.
- The **risks** section is derived only from recorded data. If it is empty, say "none
  identified from the recorded data" rather than inventing risks to fill the page.

**For sprint / backlog:**
- **Unestimated stories are excluded from every points total.** If the backlog report flags
  them, the sprint's percentage-complete is optimistic — say so.
- A sprint past its end date, or with blocked stories, is the headline. Lead with it.

**For velocity:**
- Below **3 completed sprints there is no trend**, only history. The report says so; do not
  talk around it or extrapolate a forecast from two data points.
- Compare *committed* against *delivered*, not delivered alone — consistently over-committing
  is a planning problem, not a delivery one.

**For flow:**
- Quote the **85th percentile**, not the median, when anyone asks how long something takes.
  The median is what half of stories beat; the 85th is what you can commit to.
- Long-lived in-flight stories are the actionable part. Name the oldest.

**For contributors:**
- Default is aggregate. Do **not** push for per-person data; if they ask, explain the
  trade-off before offering \`pseudonymous\`.
- Commit counts and lines changed are poor proxies for contribution. Say that plainly if
  the numbers are about to be used to compare people.

**For gate health:**
- **Active bypasses are the headline.** A gate with an active bypass is not being
  enforced, whatever its last recorded result says. Name each one, its reason, and when
  it expires.
- A failing gate with no bypass is an open quality issue — say which and suggest the
  \`aaid gate run <name>\` to re-check.

## Step 3 — Caveat honestly if asked about audit use

Attribution is self-reported by aaid. A developer can bypass the hook with
\`git commit --no-verify\`. It is sound for engineering metrics and trend lines; it is
**not** audit-grade, and must not be presented to a client as assured. If someone needs
assured numbers, that requires a verified check from the git host, which aaid does not
do yet — do not imply otherwise.

Also worth knowing: if the repository squash-merges using only the PR title, trailers
are discarded at merge and the data will look thinner than reality.

## Step 4 — Next steps

Offer:

- \`/aaid-report\` — another report
- \`aaid report ai-usage --format csv --stdout\` — (CLI, in terminal) export for a dashboard
- \`/aaid-review\` — adversarial review of an artifact, if a gate looked weak
- \`aaid gate run <name>\` — (CLI, in terminal) re-run a specific gate

Then ask what they want to look at next.
`
}

function prCommand(opts: CommandGeneratorOptions): string {
  return `You are opening a pull request for **${opts.projectName}** (${opts.stack}), carrying the
branch's AI-assistance attribution so it survives the merge.

**Inline instructions (if provided):** $ARGUMENTS

A pull request is **outward-facing** — it notifies reviewers and, on a client repository, is
visible to the client. Never create or update one before the human explicitly agrees.

---

## Step 1 — Work out what is being proposed

\`\`\`bash
git rev-parse --abbrev-ref HEAD
git log --oneline origin/HEAD..HEAD 2>/dev/null || git log --oneline main..HEAD
git status --short
\`\`\`

Report:

- **Branch** and its target (usually the repository default branch)
- **Commits** on the branch that are not on the target
- Anything **uncommitted** — those changes will NOT be in the request

If there are no commits ahead of the target, say so and stop. If there is uncommitted work,
point it out and offer \`/aaid-commit\` first — a request that omits half the change wastes a
reviewer's time.

If the branch has never been pushed, say so: the host cannot see it yet.

## Step 2 — Read the attribution off the commits

\`\`\`bash
git log --format='%h %s%n  level=%(trailers:key=AAID-Level,valueonly) agents=%(trailers:key=AAID-Agents,valueonly)' origin/HEAD..HEAD
\`\`\`

Summarise for the human:

- The **strongest level present** — that is what the request will claim. One
  \`agent-authored\` commit among nine human ones still means an agent wrote part of this, and
  a reviewer needs to know.
- How many commits carry **no** attribution (made before aaid was installed here, or with the
  hook bypassed). Say the number; do not quietly treat them as human.

## Step 3 — Draft the title and description

Title: conventional-commit style, imperative, under 72 characters. Derive it from the actual
commits, not from the branch name.

Description — write the **Changes** narrative yourself; \`aaid pr\` appends the attribution
block. Cover:

- What changed and why
- Anything a reviewer should look at first
- Test or verification notes
- Linked stories, if the commits carry \`AAID-Story\` trailers

Do not write the attribution table by hand. \`aaid pr\` generates it from a canonical data
block so the human-readable table and the machine-readable data cannot drift.

## Step 4 — Ask

Show the human the title, the description you drafted, the level that will be claimed, and the
label that will be applied. Then ask:

> Open this pull request against \\\`<base>\\\`?
>
> Reply **yes**, **edit** to revise the title or description, **draft** to open it as a draft,
> or **no** to stop.

**Wait. Do not run anything until they answer.**

## Step 5 — Create it

Write your description to a file, then let the CLI attach attribution and talk to the host:

\`\`\`bash
aaid pr --body-file <path> --push --yes
\`\`\`

Add \`--draft\` if they chose draft. Add \`--base <branch>\` if the target is not the default.
Use \`--update\` instead when a request already exists and they want the block refreshed.

The host is detected from the git remote — GitHub (\`gh\`), GitLab (\`glab\`, which calls them
**merge requests**), Azure DevOps (\`az repos\`), Bitbucket (browser only, no CLI exists).
If the host CLI is not installed, \`aaid pr\` prints the description and a create-request link;
relay both rather than pretending it was created.

Report the URL it returns.

## Step 6 — Say the thing about squash-merge

If the request was created, mention once:

> If this repository squash-merges using only the PR title, the commit trailers are discarded
> at merge. The description block survives, but per-commit attribution will not — worth
> checking the repository's merge settings if the reporting numbers matter.

## Step 7 — Next steps

- \`/aaid-report\` — the AI-assistance picture for this project
- \`aaid pr --update\` — (CLI, in terminal) refresh the block after pushing more commits
- \`/aaid-review\` — adversarial review before a reviewer sees it
- \`/aaid-commit\` — commit the remaining unstaged work

Then ask what they want to do next.
`
}

const COMMANDS: Array<{ name: string; template: (opts: CommandGeneratorOptions) => string }> = [
  { name: 'aaid-help',                template: helpCommand },
  { name: 'aaid-tutorial',            template: tutorialCommand },
  { name: 'aaid-chat',                template: chatCommand },
  { name: 'aaid-publish',             template: publishCommand },
  { name: 'aaid-scaffold',            template: scaffoldCommand },
  { name: 'aaid-pattern-audit',       template: patternAuditCommand },
  { name: 'aaid-requirements',        template: requirementsCommand },
  { name: 'aaid-brd',                 template: brdCommand },
  { name: 'aaid-prd',                 template: prdCommand },
  { name: 'aaid-backlog',             template: backlogCommand },
  { name: 'aaid-roadmap',             template: roadmapCommand },
  { name: 'aaid-competitor-analysis', template: competitorAnalysisCommand },
  { name: 'aaid-gtm',                 template: gtmCommand },
  { name: 'aaid-marketing',           template: marketingCommand },
  { name: 'aaid-design',              template: designCommand },
  { name: 'aaid-architecture',        template: architectureCommand },
  { name: 'aaid-migrate',             template: migrateCommand },
  { name: 'aaid-dev-story',           template: devStoryCommand },
  { name: 'aaid-write-story',         template: writeStoryCommand },
  { name: 'aaid-generate-tests',      template: generateTestsCommand },
  { name: 'aaid-test-plan',          template: testPlanCommand },
  { name: 'aaid-automate',           template: automateCommand },
  { name: 'aaid-qa-status',          template: qaStatusChatCommand },
  { name: 'aaid-review',              template: reviewCommand },
  { name: 'aaid-review-code',         template: reviewCodeCommand },
  { name: 'aaid-threat-model',        template: threatModelCommand },
  { name: 'aaid-generate-docs',       template: generateDocsCommand },
  { name: 'aaid-devops',              template: devopsCommand },
  { name: 'aaid-k8s',                 template: k8sCommand },
  { name: 'aaid-debug',               template: debugCommand },
  { name: 'aaid-explain-code',        template: explainCodeCommand },
  { name: 'aaid-sprint-board',        template: sprintBoardCommand },
  { name: 'aaid-sprint-plan',         template: sprintPlanCommand },
  { name: 'aaid-status',               template: standupCommand },
  { name: 'aaid-daily-standup',        template: dailyStandupCommand },
  { name: 'aaid-epic-status',         template: epicStatusCommand },
  { name: 'aaid-story-update',        template: storyUpdateCommand },
  { name: 'aaid-backlog-groom',       template: backlogGroomCommand },
  { name: 'aaid-remember',           template: rememberCommand },
  { name: 'aaid-commit',             template: commitCommand },
  { name: 'aaid-report',             template: reportCommand },
  { name: 'aaid-pr',                 template: prCommand },
]

function adaptForCopilot(content: string): string {
  return content
    .replace(/Write the complete document above to \*\*`([^`]+)`\*\* using your file tools\./g,
      'Output the complete document above. Copy the output and save it manually to **`$1`**.')
    .replace(/Write each section to its file path using your file tools:/g,
      'Output each section below. Copy each and save it manually to its file path:')
    .replace(/using your file tools/g,
      'then copy the output and save it manually')
}

function copilotInstructions(opts: CommandGeneratorOptions): string {
  const promptList = COMMANDS
    .map(cmd => `- \`#${cmd.name}\` — ${cmd.name.replace('aaid-', '').replace(/-/g, ' ')}`)
    .join('\n')

  const patternLine = opts.patterns.length > 0
    ? `\n- **Patterns**: ${opts.patterns.join(', ')}`
    : ''

  return `# Copilot Instructions — ${opts.projectName}

## Project context

- **Project**: ${opts.projectName}
- **Stack**: ${opts.stack}${patternLine}

## aaidlc prompts

Type \`#<name>\` in Copilot Chat to load a prompt:

${promptList}

## Recommended file context

Include these in your chat when relevant:

- \`#file:.aaid/state.json\` — active sprint, stories, epics
- \`#file:aaid_artifacts/planning/requirements/requirements.md\` — project requirements
- \`#file:aaid_artifacts/planning/architecture/architecture.md\` — architecture decisions
- \`#file:aaid_artifacts/planning/backlog/backlog.md\` — product backlog

## Notes

- Generated content appears in chat — copy it to the suggested file path manually
- For state mutations (sprint plan, story updates) use the \`aaid\` CLI in the terminal
- Use \`@workspace\` to search across the codebase
`
}

export async function generateCopilotCommands(
  projectRoot: string,
  opts: CommandGeneratorOptions
): Promise<string[]> {
  const promptsDir = path.join(projectRoot, '.github', 'prompts')
  await fs.ensureDir(promptsDir)

  const preamble = opts.apps && opts.apps.length > 0
    ? workspaceAppSelector(opts.apps)
    : ''

  const written: string[] = []
  for (const cmd of COMMANDS) {
    let content = cmd.template(opts)
    if (preamble && IMPLEMENTATION_COMMANDS.has(cmd.name)) {
      content = preamble + content
    }
    content = adaptForCopilot(content)
    const filePath = path.join(promptsDir, `${cmd.name}.prompt.md`)
    await fs.writeFile(filePath, content, 'utf8')
    written.push(cmd.name)
  }

  const instructionsPath = path.join(projectRoot, '.github', 'copilot-instructions.md')
  await fs.writeFile(instructionsPath, copilotInstructions(opts), 'utf8')

  return written
}

export async function generateClaudeCommands(
  projectRoot: string,
  opts: CommandGeneratorOptions
): Promise<string[]> {
  const commandsDir = path.join(projectRoot, '.claude', 'commands')
  await fs.ensureDir(commandsDir)

  const preamble = opts.apps && opts.apps.length > 0
    ? workspaceAppSelector(opts.apps)
    : ''

  const written: string[] = []
  for (const cmd of COMMANDS) {
    let content = cmd.template(opts)
    if (preamble && IMPLEMENTATION_COMMANDS.has(cmd.name)) {
      content = preamble + content
    }
    const filePath = path.join(commandsDir, `${cmd.name}.md`)
    await fs.writeFile(filePath, content, 'utf8')
    written.push(cmd.name)
  }

  return written
}
