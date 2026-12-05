<!-- BEGIN:nextjs-agent-rules -->
# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` before writing any code. Heed deprecation notices.
<!-- END:nextjs-agent-rules -->

## GitHub Sync & Verification Workflow

- Remote repository: `origin` -> `https://github.com/Sontack/srcrm.git`, production branch: `main`.
- Always inspect `git status` before committing. Never commit `.env`, `.env.local`, `node_modules`, `.next`, `.vercel`, `build`, `coverage`, or any API keys/credentials.
- Before pushing to `origin main`, run and verify `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build`, fixing any issues first.
- Preserve Git history: never use `git push --force` or overwrite repository history. After verification passes, commit and push changes to `origin main` so GitHub Actions and Vercel production deployment (`https://srcrm-ten.vercel.app/dashboard`) update automatically.

