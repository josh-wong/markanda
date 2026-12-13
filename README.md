# Markanda

Markanda (Markdown Analytics Dashboard) is a local, browser-based dashboard that reads any folder of Markdown files and shows filterable statistics about it: note counts, frontmatter fields, tags, common words and phrases, links and activity over time. It works with Obsidian vaults, VS Code folders, Logseq graphs, docs repos and plain folders.

> [!NOTE]
>
> Markanda is in the planning stage. The v1.0 requirements, design and GUI mockup are in [`docs/_planning`](docs/_planning), and the app itself is not built yet.

## Privacy

Markanda is designed so that your notes never leave your browser. It parses them locally, has no backend and no accounts, and only reads your folder. The offline and self-hosted builds make no network requests after they load. The hosted site at markanda.080f53.com can count anonymous usage with Google Analytics, but only if you allow it, and it never collects note content. The source is public so you can check what you run.

## Documentation

The planning documents describe what Markanda will do and how it will be built.

- [Product requirements](docs/_planning/v1.0-product-requirements-doc.md) cover goals, requirements, analytics and release phasing.
- [Design](docs/_planning/v1.0-design-doc.md) covers the architecture, data model, performance budget and tech stack.
- [GUI mockup](docs/_planning/v1.0-mockup/README.md) shows the first-run, Overview and Frontmatter screens.

## Development

Install dependencies with `npm ci`, then use these scripts.

- `npm run dev` starts the Vite dev server.
- `npm run lint`, `npm run build` and `npm test` are the checks that CI runs.
- `npm run test:e2e` runs the Playwright tests in Chromium. Run `npx playwright install chromium` once first.
- `npm run bench:generate` writes synthetic folders of 1,000, 5,000 and 20,000 notes to `bench-output/`, which git ignores.
- `npm run bench:index` builds the note index from those folders and applies filters to it, and fails when either step is over the performance budget. CI runs it too.
- `npm run fixtures:generate-oversized` writes the over-2 MB fixture to `fixtures/edge-cases/`, which git also ignores.

Sample folders for each note dialect and for parser edge cases live in `fixtures/`.

## Contributing

Contributors and AI assistants follow [`AGENTS.md`](AGENTS.md) for commit, branch and pull request conventions. Open issues and pull requests with the templates in `.github`.

## License

Markanda is released under the [MIT License](LICENSE).
