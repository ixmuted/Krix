# Security Policy

## Reporting a Vulnerability

Please do **not** open a public GitHub issue for security vulnerabilities.

Report security issues privately via GitHub Security Advisories:
https://github.com/ixmuted/Krix/security/advisories/new

Include reproduction steps, affected routes or files, and potential impact. We will acknowledge reports promptly and coordinate a fix before disclosure.

## Built-In Protections

- **Production boot validation:** Krix refuses to boot in production with weak, reused, or placeholder secrets (`MCP_API_KEY`, `SESSION_SECRET`, `AUDIT_HASH_SECRET`, `KEY_ENCRYPTION_SECRET`) or a non-HTTPS `PUBLIC_BASE_URL`.
- **Encrypted secrets at rest:** Stored provider credentials and sandbox environment variables are encrypted with AES-256-GCM + HKDF-SHA-512 and redacted from tool output.
- **Process & web isolation:** Sandboxes execute under per-user unprivileged Linux UIDs with OOM child-sacrifice scoring, server-secret env scrubbing, IMDS SSRF blocking, site-wide CSP, `Sec-Fetch-Site` + same-origin CSRF checks, exploit-probe throttling, and prototype-pollution guards.
