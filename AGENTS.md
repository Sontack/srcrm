<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## GitHub Sync & Verification Workflow

- Remote repository: `origin` -> `https://github.com/Sontack/srcrm.git`, production branch: `main`.
- Git hooks are enabled via `git config core.hooksPath .githooks` (`.githooks/pre-commit` blocks `.env*`/secret/build files; `.githooks/pre-push` blocks non-fast-forward/force pushes and enforces `lint`, `typecheck`, `test`, and `build` before any push).
- Always inspect `git status` before committing. Never commit `.env`, `.env.local`, `node_modules`, `.next`, `.vercel`, `build`, `coverage`, or any API keys/credentials.
- When code changes are complete, run `npm run sync` (or `scripts/github-sync.ps1`) — or run `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`, fix any failures, then commit and push to `origin main` without `--force` so GitHub Actions and Vercel production deployment (`https://srcrm-ten.vercel.app/dashboard`) update automatically.

