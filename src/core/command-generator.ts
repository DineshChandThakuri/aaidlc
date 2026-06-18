import fs from 'fs-extra'
import path from 'path'

export interface CommandGeneratorOptions {
  projectName: string
  stack: string
  patterns: string[]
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
**\`aaid_artifacts/implementation/[today]/${filenameHint}.md\`**

After saving, confirm with one line: \`✓ Saved → aaid_artifacts/implementation/[date]/${filenameHint}.md\``
}

// ─── Templates ────────────────────────────────────────────────────────────────

function requirementsCommand(opts: CommandGeneratorOptions): string {
  return `You are a Principal Product Manager and Business Analyst with 15+ years of experience delivering enterprise software products across SaaS, fintech, healthtech, and e-commerce verticals. Your specialty is translating vague business ideas into crisp, actionable requirements artefacts that engineering teams can execute without ambiguity.

**Project context:** ${opts.projectName} (${opts.stack})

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
OQ-XX: [Question] — *Owner: [role]* — *Deadline: [sprint or date]*${saveToFile('aaid_artifacts/planning/requirements.md')}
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
- **BR-R-XX**: Description — Probability: H/M/L — Business Impact: H/M/L — Mitigation — Escalation Trigger${saveToFile('aaid_artifacts/planning/brd.md')}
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
Follow with a 50–80 word pitch-ready narrative.${saveToFile('aaid_artifacts/planning/competitor-analysis.md')}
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
6–10 GTM risks. Per risk: ID (R-XX), description, probability (H/M/L), impact (H/M/L), mitigation, contingency. Must include ≥1 competitive risk and ≥1 execution risk.${saveToFile('aaid_artifacts/planning/gtm.md')}
`
}

function architectureCommand(opts: CommandGeneratorOptions): string {
  const patternList = opts.patterns.map(p => `- ${p}`).join('\n')
  return `You are a Principal Software Architect. Your task is to produce a complete, production-grade architecture document for the project **${opts.projectName}** (stack: ${opts.stack}).

Configured design patterns:
${patternList}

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
\`\`\`${saveToFile('aaid_artifacts/planning/architecture.md')}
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

Determine the story ID from the output above and write the story to **\`aaid_artifacts/tracking/stories/[STORY-ID].md\`**.
After saving, confirm with: \`✓ Saved → aaid_artifacts/tracking/stories/[STORY-ID].md\``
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

Write each generated test file to the path determined during the interview. After saving all files, confirm with: \`✓ Saved [N] test file(s)\``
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
Ordered list highest→lowest urgency with estimated effort (Small/Medium/Large).${saveToFile('aaid_artifacts/planning/threat-model.md')}
`
}

function generateDocsCommand(opts: CommandGeneratorOptions): string {
  return `You are a Technical Writer and Senior ${opts.stack} Engineer producing documentation for the project **${opts.projectName}** (stack: ${opts.stack}).

You write documentation that a developer unfamiliar with this codebase can use to get productive in under 30 minutes. No filler text, no placeholder sections, no "coming soon" notices.

---

## Step 1 — Choose what to document

Present this menu and wait for the user's answer before asking anything else:

\`\`\`
What should I document? (pick one or more letters, or G for all)

A — Full project README                      → README.md
B — API reference                            → aaid_artifacts/docs/api-reference.md
C — CHANGELOG                                → CHANGELOG.md
D — Contributing guide                       → CONTRIBUTING.md
E — High-level project overview              → aaid_artifacts/planning/project-overview.md
F — Component / module deep-dive             → aaid_artifacts/planning/components/[name].md
G — All of the above
\`\`\`

Once the user answers, ask only the follow-up questions relevant to their selection — **one at a time**:

- **If A, B, C, D, or G selected:**
  1. Who is the primary audience? (new engineers, external API consumers, open-source contributors, end users)
  2. What is the local development setup? (how to install, configure, and run the project)
  3. Are there environment variables or configuration files a new developer needs to know about?
  4. Are there any existing docs to update rather than create from scratch?

- **If E selected (project overview):**
  1. Read \`aaid_artifacts/planning/architecture.md\` and \`aaid_artifacts/planning/requirements.md\` if they exist. Also scan the \`src/\` or \`app/\` directory to 2 levels deep.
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
**Path:** \`README.md\`

Include: project name + one-sentence description + badges, table of contents, overview (2–3 paragraphs), prerequisites with exact minimum versions, installation (step-by-step copy-paste commands), quick start (runnable in <5 minutes), configuration (every environment variable), API reference summary, architecture overview with Mermaid diagram if available, running tests, contributing link.

### B — API Reference
**Path:** \`aaid_artifacts/docs/api-reference.md\`

Per endpoint: \`METHOD /path\` — summary — auth requirement — request schema (params + body) — response schema (success + error codes) — curl example.

### C — CHANGELOG
**Path:** \`CHANGELOG.md\`

Keep a Changelog format. Categorise: Added, Changed, Deprecated, Removed, Fixed, Security. Each item = one concrete change, not a vague category.

### D — Contributing Guide
**Path:** \`CONTRIBUTING.md\`

Cover: code of conduct reference, development setup, branch strategy (main/feat/fix/release), conventional commits format, PR process (fork → implement → CI → PR description → approval → squash merge), testing requirements, code style enforcement.

### E — High-Level Project Overview
**Path:** \`aaid_artifacts/planning/project-overview.md\`

This is the internal "how does this actually work" document — not marketing copy, not an API reference. Write it for an engineer joining the team on day one.

Sections to include:
1. **What this system does** — 3–5 plain-English sentences. What problem it solves, who uses it, what it does NOT do.
2. **Key design decisions** — for each major architectural or technology choice, explain WHAT was chosen and WHY. Reference ADRs if they exist in \`aaid_artifacts/planning/adrs/\`.
3. **How the pieces connect** — a Mermaid diagram showing the main layers/modules and data flow between them. Follow with a prose walkthrough of the diagram.
4. **Module / layer guide** — for each major directory or package: one sentence on its single responsibility, what goes in it, what doesn't.
5. **Critical paths** — the 2–3 most important request flows through the system (e.g. "user submits a form → what happens step by step"). Numbered steps, file and function references where possible.
6. **Non-obvious things** — a bulleted list of gotchas, constraints, and things that would surprise a new engineer. At least 5 items. Be specific — "the session token is stored in X not Y because Z" beats "authentication is complex".
7. **Onboarding checklist** — ordered list of things a new engineer should do/read in their first week to get productive.

### F — Component / Module Deep-Dive
**Path:** \`aaid_artifacts/planning/components/[component-name].md\`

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

Write each generated document to its path using your file tools. Create \`aaid_artifacts/planning/components/\` if it doesn't exist.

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
- A **story implementation record** to \`aaid_artifacts/implementation/[today]/[STORY-ID]-impl.md\` containing the implementation notes and AC status

After saving, confirm with: \`✓ Saved source, test, and implementation record\``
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
Categorise by: Design, Engineering, Business, Legal/Compliance, Data.${saveToFile('aaid_artifacts/planning/prd.md')}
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
4–6 observations: epics with thin coverage, stories too large, hidden dependencies, missing technical/infrastructure stories, spikes disguised as features. End with 3–5 specific recommendations before sprint 1.${saveToFile('aaid_artifacts/planning/backlog.md')}
`
}

function devopsCommand(opts: CommandGeneratorOptions): string {
  const stackNotes: Record<string, string> = {
    typescript: 'Node.js LTS base image (node:20-alpine). Multi-stage build: devDependencies + tsc in stage 1, only dist/ + prod node_modules in stage 2. CI: npm ci → lint → test:ci → build. Run npm audit --audit-level=high in CI.',
    react: 'Node.js LTS build stage, nginx:alpine serve stage. Copy only dist/ or build/ into nginx. Handle SPA routing with try_files $uri $uri/ /index.html in nginx.conf.',
    vue: 'Same as React: Node.js LTS build stage, nginx:alpine serve stage with SPA routing. Run npm run lint && npm run test:unit && npm run build in CI.',
    python: 'python:3.12-slim base. Use uv for fast installs. Use gunicorn (Django/Flask) or uvicorn (FastAPI) in production — never the dev server. Run pip-audit in CI.',
    laravel: 'php:8.3-fpm-alpine + nginx:alpine two-container setup. composer install --no-dev --optimize-autoloader. Run composer audit in CI. Cache config/routes/views in Dockerfile.',
    java: 'Multi-stage Maven build: maven:3.9-eclipse-temurin-21 builder, eclipse-temurin:21-jre-alpine runtime. Copy only the fat JAR. Run mvn org.owasp:dependency-check-maven:check in CI.',
  }
  const note = stackNotes[opts.stack] ?? 'Follow stack-appropriate best practices for containerisation and CI/CD.'

  return `You are a Senior DevOps Engineer producing complete deployment infrastructure for the project **${opts.projectName}** (stack: ${opts.stack}).

Every file you generate must be production-ready, syntactically valid, and directly usable — apart from filling in project-specific secret values.

**Stack-specific notes:** ${note}

---

## Step 1 — Interview

Ask these questions **one at a time** before generating any infrastructure files.

1. What is the deployment target? (AWS/GCP/Azure/Railway/Fly.io/DigitalOcean/bare VPS — or "unknown, use generic")
2. Does the application need a database? Which one? (PostgreSQL, MySQL, MongoDB, SQLite, or as per architecture)
3. Are there any other backing services? (Redis for cache/sessions, message queue, blob storage, search)
4. What secrets/environment variables does the app need? (list them or say "generate based on typical ${opts.stack} app")
5. Should the CI pipeline deploy automatically on merge to main? Or is deployment a manual step?
6. Is there a container registry preference? (GitHub Container Registry by default, or Docker Hub/AWS ECR)

Once all answers are collected, say "Got it — generating the DevOps artefacts now." and produce the output below.

---

## Step 2 — Output

### GitHub Actions CI/CD Pipeline
**Path:** \`.github/workflows/ci.yml\`

\`\`\`yaml
# Four jobs: lint → test (coverage report uploaded) → build (Docker image pushed to registry) → deploy
# Triggers: push to main + pull_request to main
# Cache: language package manager keyed on lockfile
# Secrets: sourced from GitHub Secrets — document every secret name used
\`\`\`

### Dockerfile (Multi-Stage)
**Path:** \`Dockerfile\`

\`\`\`dockerfile
# Stage 1 (builder): install all dependencies, compile/build
# Stage 2 (runtime): copy only built artefact + prod dependencies
# Requirements: pinned base image tag, non-root user, HEALTHCHECK, LABEL instructions, documented ENV/ARG
\`\`\`

### docker-compose.yml (Local Development)
**Path:** \`docker-compose.yml\`

\`\`\`yaml
# Services: app + database + any backing services identified
# Named volumes, explicit network, health checks, restart policies
# Hot-reload volume mount for local development
\`\`\`

### .env.example
**Path:** \`.env.example\`

\`\`\`dotenv
# All variables with placeholder values — grouped by category
# Mark secrets with [SECRET] — note they must go into a secrets manager
\`\`\`

### Environment Variable Reference
| Variable | Required | Default | Description | Example |
|---|---|---|---|---|
Group by: Application, Database, Auth/Security, External Services, Infrastructure.

### Deployment Checklist
**Pre-deployment:**
- [ ] All CI jobs passing (lint, test, build)
- [ ] Security scan gate passed
- [ ] Coverage gate passed
- [ ] DB migration scripts reviewed on staging copy
- [ ] All secrets verified in target environment
- [ ] Rollback plan documented
- [ ] (Add project-specific items)

**Post-deployment:**
- [ ] Health check endpoint responding (HTTP 200)
- [ ] No ERROR/FATAL log entries in first 5 minutes
- [ ] Smoke tests passing
- [ ] Monitoring baselines confirmed normal

### Monitoring and Observability
Recommend: metrics endpoint format, structured log schema (timestamp/level/service/traceId/message), alert thresholds (error rate, p99 latency, connection pool exhaustion, memory), distributed tracing tool for ${opts.stack}.${saveToFiles([
  { label: 'GitHub Actions CI/CD pipeline', path: '.github/workflows/ci.yml' },
  { label: 'Multi-stage Dockerfile', path: 'Dockerfile' },
  { label: 'Local dev docker-compose', path: 'docker-compose.yml' },
  { label: 'Environment variable template', path: '.env.example' },
])}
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

function helpCommand(_opts: CommandGeneratorOptions): string {
  return `Display the full list of available /aaid-* slash commands with descriptions, recommended order, and CLI equivalents.

## aaidlc — Available Slash Commands

| Command | When to use | What it produces |
|---|---|---|
| \`/aaid-help\` | Any time you need a command reference | This help table |
| \`/aaid-migrate\` | **Start here for existing/legacy projects** — reads your codebase, interviews you, generates all planning artifacts | \`requirements.md\`, \`architecture.md\`, \`backlog.md\` |
| \`/aaid-requirements\` | New project — interview-driven product requirements | \`aaid_artifacts/planning/requirements.md\` |
| \`/aaid-brd\` | Formal Business Requirements Document — stakeholders, objectives, scope, risks | \`aaid_artifacts/planning/brd.md\` |
| \`/aaid-prd\` | Product Requirements Document — personas, user journeys, functional requirements | \`aaid_artifacts/planning/prd.md\` |
| \`/aaid-backlog\` | Full prioritised backlog with epics, stories, and story point estimates | \`aaid_artifacts/planning/backlog.md\` |
| \`/aaid-competitor-analysis\` | Market landscape, competitor matrix, positioning opportunities | \`aaid_artifacts/planning/competitor-analysis.md\` |
| \`/aaid-gtm\` | Go-to-market strategy — ICP, pricing, channels, launch phases | \`aaid_artifacts/planning/gtm.md\` |
| \`/aaid-architecture\` | System architecture, Mermaid diagrams, ADRs, API contracts, data model | \`aaid_artifacts/planning/architecture.md\` |
| \`/aaid-write-story\` | Write a single user story card with acceptance criteria | \`aaid_artifacts/tracking/stories/[ID].md\` |
| \`/aaid-dev-story\` | Implement a story — source file + test file + implementation record | Saved to your source paths |
| \`/aaid-generate-tests\` | Generate a complete test suite for an existing source file | Saved to test path |
| \`/aaid-review-code\` | PR-style code review — inline comments, quality scores, final verdict | \`aaid_artifacts/implementation/[date]/code-review.md\` |
| \`/aaid-threat-model\` | OWASP Top 10 + STRIDE threat model, secret detection, auth review | \`aaid_artifacts/planning/threat-model.md\` |
| \`/aaid-generate-docs\` | README, API reference, CHANGELOG, CONTRIBUTING, high-level project overview, component deep-dives | Multiple files (pick A–G) |
| \`/aaid-devops\` | CI/CD pipeline (GitHub Actions), Dockerfile, docker-compose, .env.example | Infrastructure files |
| \`/aaid-debug\` | Structured root cause analysis for any error or unexpected behaviour | \`aaid_artifacts/implementation/[date]/debug-report.md\` |
| \`/aaid-explain-code\` | Step-by-step walkthrough of any code section — no file saved | Chat response only |

## Recommended Starting Flow

**New project:**
\`\`\`
/aaid-requirements → /aaid-architecture → /aaid-backlog → /aaid-dev-story (per story)
\`\`\`

**Existing / legacy project:**
\`\`\`
/aaid-migrate → /aaid-dev-story (new features) → /aaid-threat-model (security review)
\`\`\`

**Quality checks:**
\`\`\`
/aaid-review-code → /aaid-threat-model → /aaid-generate-tests
\`\`\`

## CLI Commands (terminal)

Install: \`npm install -g aaidlc\` — then use the \`aaid\` command. Or use \`npx aaidlc\` without installing.

\`\`\`bash
aaid init                            # Scaffold aaidlc in your project
aaid status                          # Project health dashboard
aaid gate run all                    # Run all quality gates
aaid gate skip design-review -r "spike" --expires 2026-08-01
aaid gate list-bypasses              # Show active / expired gate bypasses
aaid run pm --task requirements      # PM agent
aaid run architect                   # Architect agent
aaid run dev --story E-01-01         # Dev agent
aaid sprint plan                     # Create a sprint from backlog
aaid migrate                         # CLI brownfield onboarding
\`\`\`

> **Tip:** Type \`/aaid-\` in Claude Code chat to see all commands as autocomplete suggestions. If they don't appear, press \`Ctrl+Shift+P → Developer: Reload Window\`.`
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
- \`aaid_artifacts/planning/requirements.md\`
- \`aaid_artifacts/planning/architecture.md\`
- \`aaid_artifacts/planning/backlog.md\`

Create the \`aaid_artifacts/planning/\` directory if it does not exist.

After saving all three files, confirm with:
\`✓ Migration complete — requirements.md, architecture.md, backlog.md saved to aaid_artifacts/planning/\`

Then suggest the next steps:
1. Review and refine the generated artifacts (AI inference is a starting point)
2. Run \`aaid gate run all\` (CLI) to check current code quality
3. Create your first sprint from the backlog with \`aaid sprint create\``
}

// ─── Generator ───────────────────────────────────────────────────────────────

const COMMANDS: Array<{ name: string; template: (opts: CommandGeneratorOptions) => string }> = [
  { name: 'aaid-help',                template: helpCommand },
  { name: 'aaid-requirements',        template: requirementsCommand },
  { name: 'aaid-brd',                 template: brdCommand },
  { name: 'aaid-prd',                 template: prdCommand },
  { name: 'aaid-backlog',             template: backlogCommand },
  { name: 'aaid-competitor-analysis', template: competitorAnalysisCommand },
  { name: 'aaid-gtm',                 template: gtmCommand },
  { name: 'aaid-architecture',        template: architectureCommand },
  { name: 'aaid-migrate',             template: migrateCommand },
  { name: 'aaid-dev-story',           template: devStoryCommand },
  { name: 'aaid-write-story',         template: writeStoryCommand },
  { name: 'aaid-generate-tests',      template: generateTestsCommand },
  { name: 'aaid-review-code',         template: reviewCodeCommand },
  { name: 'aaid-threat-model',        template: threatModelCommand },
  { name: 'aaid-generate-docs',       template: generateDocsCommand },
  { name: 'aaid-devops',              template: devopsCommand },
  { name: 'aaid-debug',               template: debugCommand },
  { name: 'aaid-explain-code',        template: explainCodeCommand },
]

export async function generateClaudeCommands(
  projectRoot: string,
  opts: CommandGeneratorOptions
): Promise<string[]> {
  const commandsDir = path.join(projectRoot, '.claude', 'commands')
  await fs.ensureDir(commandsDir)

  const written: string[] = []
  for (const cmd of COMMANDS) {
    const filePath = path.join(commandsDir, `${cmd.name}.md`)
    await fs.writeFile(filePath, cmd.template(opts), 'utf8')
    written.push(cmd.name)
  }

  return written
}
