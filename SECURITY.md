# Security Policy

Atrium is a private, self-hosted personal operating space that holds sensitive personal notes, schedules, academic records, and encrypted third-party AI/voice API keys. Security and data isolation are core priorities.

---

## Supported Versions

Because Atrium is actively developed and self-hosted directly from `main`, security fixes are applied to the latest `main` branch (and corresponding Docker build):

| Version / Branch | Supported |
| :--- | :--- |
| `main` (latest) | :white_check_mark: Yes |
| Older commits / builds | :x: No — please upgrade via `./scripts/update.sh` |

---

## Reporting a Vulnerability

**Please do NOT open a public GitHub issue, discussion, or pull request for security vulnerabilities.**

Instead, report vulnerabilities privately through **GitHub Private Vulnerability Reporting**:

1. Open a private security advisory at:
   **https://github.com/andraskurtos/atrium/security/advisories/new**
2. Include as much detail as possible to help reproduce and assess the issue:
   - Affected endpoint, component, MCP tool, or container (`api/`, `web/`, `plot-runner/`, `docker-compose.yml`)
   - Step-by-step reproduction instructions or proof-of-concept
   - Impact assessment (e.g., cross-user data exposure, PAT scope bypass, SSRF, XSS/sandbox escape)
   - Any suggested remediation if you have one

### What to Expect

- **Acknowledgement:** We aim to acknowledge private reports within **3 business days**.
- **Triage & Fix:** Confirmed vulnerabilities are prioritized based on severity. We will coordinate with you on the fix and disclosure timing via the private advisory thread.
- **Credit:** With your permission, we will credit you in the advisory / release notes once the fix is published.

---

## Security Scope

We are especially interested in reports involving:

- **Authentication & session security:** JWT validation, `atrium_refresh` cookie rotation/revocation, CSRF protection (`X-Atrium-CSRF`), invite redemption, or Owner vs. Member privilege escalation.
- **Agent PAT & privacy boundaries:** Scope bypasses (`AuthConstants.AllowedScopes`) or leaks of private notes/folders/attachments (`allowAgentRead = false`) via REST endpoints or `/mcp`.
- **Cross-user / household isolation:** Reading or mutating another user's private records (outside intentional household-shared canonical ingredients, shared read-only recipes, or opted-in Owner AI/voice sharing).
- **Secret protection:** Plaintext leakage of encrypted AI provider, web-search, or voice API keys (`SecretProtector`).
- **SSRF & external fetch isolation:** Bypassing private-network/redirect restrictions in `SafeHttpFetcher`.
- **Sandbox & content sanitization:** Escaping the `plot-runner` Python AST/subprocess/container sandbox, or XSS via Markdown rendering, `atrium://` URLs, static SVG sanitization (`svgSanitizer.ts`), or sandboxed Atelier HTML explainers.

### Out of Scope

- Vulnerabilities that require root/shell access to the self-hosted server or direct access to `.env` / PostgreSQL credentials.
- Misconfigured reverse proxies or self-hosted deployments run with weak user-chosen passwords or intentionally disabled HTTPS on public networks.
- Automated scanner output without a concrete, reproducible impact.

---

## Hardening Tips for Self-Hosters

- Always deploy with a strong `ATRIUM_JWT_SECRET` (`>= 32` random characters; generated automatically by `./scripts/setup-server.sh`) and keep `.env` at `chmod 600`.
- Keep PostgreSQL (`5433`) bound to `127.0.0.1` and serve Atrium over HTTPS (Caddy, Tailscale Serve, Cloudflare Tunnel, or a reverse proxy).
- Keep the `plot-runner` container on its internal-only Docker network (`internal_plot`) with read-only rootfs and dropped capabilities intact.
- Use least-privilege `atr_` Personal Access Token scopes for external AI agents and keep sensitive folders marked private (`allowAgentRead = false`).
