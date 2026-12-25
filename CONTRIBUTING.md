# Contributing to aaidlc

Thanks for helping improve aaidlc. Bug reports, docs fixes, new commands and new agents are all welcome.

## Before you start

- **Small fixes** (typos, docs, obvious bugs): open a pull request directly.
- **Larger changes** (new commands, agents, gates, providers, or changes to generated files): open an issue first so we can agree on the approach before you spend time on it.
- **Security issues**: don't open a public issue. Report them privately through [GitHub security advisories](https://github.com/DineshChandThakuri/aaidlc/security/advisories/new).

## Development setup

You need Node.js 22 or newer and npm.

```bash
# 1. Fork the repo on GitHub, then clone your fork
git clone https://github.com/<your-username>/aaidlc.git
cd aaidlc

# 2. Install dependencies and build
npm ci
npm run build

# 3. Run the tests
npm test
```

To try your changes as the real `aaid` command:

```bash
npm link              # makes `aaid` point at your local build
aaid --version
# …test in a sample project, then:
npm unlink -g aaidlc
```

Or run the built CLI directly without linking: `node dist/cli/index.js <command>`, for example `node dist/cli/index.js --version`. Rebuild with `npm run build` after each change.

## Project layout

| Path | What lives there |
|---|---|
| `src/cli/` | CLI entry point and one file per `aaid` command |
| `src/core/` | Shared logic: config, AI providers, slash-command generation, artifacts |
| `src/agents/` | Role agents (PM, architect, designer, …) and their strategies |
| `src/skills/` | Skill definitions used by the agents |
| `src/gates/` | Quality gates (security scan, review, UX, …) |
| `src/standards/` | Coding standards per stack |
| `src/__tests__/` | Jest tests |
| `templates/` | Files copied into user projects |
| `docs/` | Documentation shipped with the npm package |

## Making a change

1. Create a branch in your fork: `git checkout -b fix/short-description`
2. Make your change, with tests for any behaviour change.
3. Check everything passes:
   ```bash
   npm run build   # must compile with zero TypeScript errors
   npm test        # all tests must pass
   npm run lint    # don't add new lint errors
   ```
4. If users will notice the change, update `README.md` and add a line under an "Unreleased" heading in `CHANGELOG.md`.
5. Push to your fork and open a pull request against `main`. Fill in the PR template.

CI runs the build and tests on Node 22 and 24 for every pull request. A maintainer reviews and merges once CI is green.

## Commit messages

Use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add /aaid-retro command
fix: handle missing aaid.config.yaml in init
docs: clarify Copilot setup
test: cover polyrepo source resolution
chore: bump dependencies
```

Keep each pull request focused on one change. Several small PRs are easier to review than one large one.

## Changing generated slash commands

The `/aaid-*` commands that users see are generated from `src/core/command-generator.ts`. If you change a command:

- Check both outputs: Claude Code (`.claude/commands/`) and GitHub Copilot (`aaid init --copilot`, `.github/prompts/`).
- Run `aaid init` in a sample project and try the command in the chat tool before opening the PR.

## Never commit secrets

Don't commit API keys, `.env` files or real customer data, including in tests. Use obviously fake values such as `sk-ant-api03-test…`.

## License

By contributing, you agree that your contributions are licensed under the [MIT License](LICENSE).
