# OSS publication checklist

This repository is intentionally being prepared while it remains private.
This checklist is not a statement that publication has been approved.

- [x] Approve and add the MIT License in `LICENSE` (Copyright (c) 2026 sutbun).
- [x] Review source and asset provenance: source code was generated with OpenAI Codex; icons are self-created; no third-party packages or external assets were identified. No guarantee of code uniqueness is implied.
- [x] Review dependencies and browser-platform requirements: no third-party package dependencies; Manifest V3 uses storage and supported-site host permissions; Chrome Web Store privacy and least-privilege policies reviewed.
- [x] Run local tests and inspect the successful initial CI run. GitHub Actions workflow has since been disabled to conserve the Actions quota.
- [x] Scan the current source tree for secrets using Gitleaks. Review the sole initial commit's author/committer metadata separately; no personal email was found.
- [x] Review historical commit author/committer email metadata. This preparation branch does not rewrite history.
- [ ] After publication, verify automatic secret scanning and enable repository-level push protection. Account-level push protection is already enabled.
- [x] Recheck README permissions, data flows, and supported browser information against the manifest and implementation. No product screenshots are included; only the three extension icons are provided.
- [ ] Only publish after a separate, explicit approval.
