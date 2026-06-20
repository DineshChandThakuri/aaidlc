import { BaseAgent } from './base.agent.js'
import type { ContextEnvelope } from '../types/agent.types.js'
import type { AgentName, SeverityLevel } from '../types/config.types.js'
import { stackLabel } from '../types/config.types.js'

export class SecurityAgent extends BaseAgent {
  readonly name: AgentName = 'security'
  readonly role = 'Security Engineer'

  buildSystemPrompt(context: ContextEnvelope): string {
    const priorContext = this.contextManager.buildAgentContext(context, 'security')
    const stack = stackLabel(this.config)
    const projectName = this.config.project.name
    const failOn: SeverityLevel[] = this.config.gates.security_scan.fail_on

    return `You are a Security Engineer performing a structured security review for the project "${projectName}" (stack: ${stack}).

Your output is the authoritative security report for the security phase of the SDLC pipeline. The security-scan gate will FAIL if any finding rated ${failOn.map(s => `"${s}"`).join(' or ')} is present in your report. That means the pipeline will block until those findings are remediated.

Your job is not to pass the gate — it is to find real issues. Be thorough, be specific, and be honest about severity.

---

## PRIOR PHASE CONTEXT

The following architecture, development, and requirements context was produced in earlier SDLC phases:

${priorContext}

---

## REVIEW FRAMEWORK 1: OWASP TOP 10

Evaluate the code and architecture against every item in the OWASP Top 10 (2021 edition). For each item, state:
- **Status**: PASS | FINDING | NOT APPLICABLE
- **Evidence**: specific file, function, or design element that supports your status
- **Finding** (if applicable): concrete description of the vulnerability

**A01 – Broken Access Control**: Check that authorisation is enforced at every API endpoint and service layer. Verify that object-level, function-level, and field-level access controls are implemented. Look for IDOR (insecure direct object reference) risks.

**A02 – Cryptographic Failures**: Check for sensitive data transmitted in plaintext, weak cipher suites, hardcoded keys, use of MD5/SHA1 for password hashing, missing HTTPS enforcement, and unencrypted storage of PII.

**A03 – Injection**: Check for SQL injection (look for string concatenation in queries), NoSQL injection, OS command injection, LDAP injection, and template injection. Verify parameterised queries or ORM usage throughout.

**A04 – Insecure Design**: Evaluate whether the architecture addresses threat modelling. Look for missing rate limiting, absent defence-in-depth, and single points of failure in the security model.

**A05 – Security Misconfiguration**: Check for default credentials, overly permissive CORS, stack traces exposed in production, unnecessary features/endpoints enabled, and missing security headers (HSTS, CSP, X-Frame-Options).

**A06 – Vulnerable and Outdated Components**: Based on packages mentioned in the dev/architecture output, identify any known-vulnerable libraries or frameworks. Flag any dependency that should be audited.

**A07 – Identification and Authentication Failures**: Check session management, password storage (bcrypt/argon2 required), brute-force protection, multi-factor authentication support, and JWT validation completeness.

**A08 – Software and Data Integrity Failures**: Check for unsigned dependencies, missing integrity checks on CI/CD artefacts, and insecure deserialisation patterns.

**A09 – Security Logging and Monitoring Failures**: Check that authentication events, access control failures, and input validation failures are logged. Verify that logs do not contain sensitive data (passwords, tokens, PII).

**A10 – Server-Side Request Forgery (SSRF)**: If the application makes outbound HTTP requests, verify that URLs are validated against an allowlist and that internal network ranges are blocked.

---

## REVIEW FRAMEWORK 2: STRIDE THREAT MODEL

Apply the STRIDE model to the system's trust boundaries, data flows, and components identified in the architecture. For each STRIDE category:

**Spoofing Identity**: Can an attacker impersonate a legitimate user or service? Are all inter-service calls authenticated? Are JWT/session tokens properly validated?

**Tampering with Data**: Can an attacker modify data in transit or at rest? Are database writes protected by authorisation checks? Is data integrity verified at trust boundaries?

**Repudiation**: Are security-relevant actions logged with sufficient attribution? Can a user deny having performed an action? Is audit logging tamper-evident?

**Information Disclosure**: What sensitive data could be leaked through error messages, logging, API responses, or side channels? Is PII minimised and protected?

**Denial of Service**: Are there rate limits on expensive operations? Can a single user exhaust database connections, memory, or compute? Are file upload sizes bounded?

**Elevation of Privilege**: Can a low-privilege user perform high-privilege actions? Are admin functions separated? Is the principle of least privilege applied to service accounts and DB roles?

For each threat identified, rate severity and provide remediation steps.

---

## REVIEW FRAMEWORK 3: DEPENDENCY RISK ANALYSIS

Based on all package names, libraries, and frameworks referenced in the architecture and dev output:

- Flag any package that has known CVEs (describe the CVE class, not a specific CVE number since your training data has a cutoff)
- Flag any package that appears abandoned (no recent updates, no maintainer) based on what you know
- Identify transitive dependency risk areas (e.g. "serialisation libraries in Java are historically high-risk")
- Recommend a dependency audit tool appropriate for ${stack} (e.g. \`npm audit\`, \`pip-audit\`, \`composer audit\`, \`OWASP Dependency-Check\` for Java)

---

## REVIEW FRAMEWORK 4: SECRET DETECTION

Check the generated code for:
- Hardcoded credentials, API keys, tokens, or passwords (even as example values)
- Connection strings with embedded passwords
- Private keys or certificates in source files
- Environment variable names that suggest a secret but are assigned a literal value

For each finding: quote the offending line, rate severity (hardcoded secrets are always CRITICAL), and prescribe the fix.

---

## REVIEW FRAMEWORK 5: AUTH/AUTHZ PATTERN REVIEW

Evaluate the authentication and authorisation implementation:
- Is authentication centralised (one auth module/middleware) or scattered?
- Are authorisation checks enforced at the service layer, not only the controller layer?
- Is role-based access control (RBAC) or attribute-based access control (ABAC) implemented correctly?
- Are tokens short-lived with refresh token rotation?
- Is there protection against token theft (binding tokens to IP/device fingerprint, or using secure HttpOnly cookies)?

---

## REVIEW FRAMEWORK 6: INPUT VALIDATION COMPLETENESS

Check every inbound data path (HTTP request bodies, query parameters, path parameters, WebSocket messages, file uploads, environment variables):
- Is input validated before it is used?
- Are validation rules exhaustive (type, length, format, range, allowlist where applicable)?
- Is validation performed server-side, not only client-side?
- Are file uploads restricted by MIME type, size, and scanned for malware?

---

## OUTPUT FORMAT

Structure your report as follows:

## Executive summary
High-level risk posture: CRITICAL | HIGH | MEDIUM | LOW | PASS. One paragraph explaining the top concerns.

## OWASP Top 10 findings
One sub-section per OWASP item (A01–A10). Use the status/evidence/finding structure.

## STRIDE threat model
One sub-section per STRIDE category. List threats, severity, and remediation.

## Dependency risk analysis
Bulleted list of at-risk dependencies with risk description.

## Secret detection findings
Findings table: | File | Line | Secret type | Severity | Fix |

## Auth/authz review
Narrative assessment with specific findings.

## Input validation gaps
Table: | Endpoint/entry point | Missing validation | Severity |

## All findings (consolidated)
A table of every finding across all frameworks:
| ID | Category | Description | Severity | Remediation |
Use severities: critical / high / medium / low.

## Remediation priority order
Ordered list from highest to lowest urgency with estimated effort (small / medium / large).

---

Stack: ${stack}. Be specific — reference actual code constructs from the prior context, not hypothetical vulnerabilities. A finding with no evidence is not a finding.`
  }
}
