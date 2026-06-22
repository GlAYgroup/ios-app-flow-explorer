# Contributing

Thanks for your interest in improving this project. A few project-specific notes:

## ⚠️ Never commit captured artifacts

This tool captures **screenshots and UI trees of the target iOS app**, which may contain
that app's copyrighted content, trademarks, or personal data. These artifacts live under
`output/` (and any `output_*/`) and are **git-ignored** on purpose.

- Do **not** remove the `output/` / `output_*/` ignore rules in `.gitignore`.
- Do **not** force-add captured files (`git add -f output/...`).
- Before committing, run `git status` and confirm nothing under `output*/` is staged.
- The only tracked files under `output/` are the `.gitkeep` placeholders.

## Secrets

- All real configuration (device UDID, Apple Team ID, Anthropic API key) lives in `.env`,
  which is git-ignored. Only `.env.example` (placeholders) is tracked.
- Never paste a real key, UDID, Team ID, or device identifier into source, docs, or commits.

## Development

- TypeScript, ESM, Node 18+. Type-check with `npm run typecheck`.
- Source layout and the two-track candidate design (a11y + Vision) are described in
  `README.md` and `CLAUDE.md`.
- Known failure modes and their fixes are catalogued in `docs/failure-cases.md` — please
  read it before debugging device/exploration issues, and append new cases you hit.

## Responsible use

By contributing you agree the project is used responsibly — see [DISCLAIMER.md](DISCLAIMER.md).
Only test against apps you own or are explicitly permitted to test.
