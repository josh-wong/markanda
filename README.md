# Markanda

Markanda (Markdown Analytics Dashboard) is a local, browser-based dashboard that reads any folder of Markdown files and shows filterable statistics about it: note counts, frontmatter fields, tags, common words and phrases, links and activity over time. It works with Obsidian vaults, VS Code folders, Logseq graphs, docs repos and plain folders.

> [!NOTE]
>
> Markanda is in the planning stage. The v1.0 requirements, design and GUI mockup are in [`docs/_planning`](docs/_planning), and the app itself is not built yet.

## Privacy

Markanda is designed so that your notes never leave your browser. It parses them locally, has no backend and no accounts, and only reads your folder. A copy you build yourself makes no network requests after it loads, and its Content Security Policy blocks them. The hosted site at markanda.080f53.com can count anonymous usage with Google Analytics, but only if you allow it, and it never collects note content. The [source is public](https://github.com/josh-wong/markanda) so you can check what you run, or [run Markanda locally](#run-markanda-locally) instead of using the hosted site.

## Run Markanda locally

You can build Markanda from this repository and run it on your own machine. A local build includes no analytics code and cannot connect to any server. You need [Node.js](https://nodejs.org/) 22.12 or later and Git.

1. Clone the repository with `git clone https://github.com/josh-wong/markanda.git`, then go into the `markanda` folder.
2. Install dependencies with `npm ci`.
3. Build the app with `npm run build`.
4. Serve the build with `npm run preview`, then open the address it prints, usually `http://localhost:4173`.

The build in `dist/` is a static site, so any static web server can host it instead of `npm run preview`, at a domain root or in a subfolder. Opening `dist/index.html` directly from disk doesn't work, because browsers don't run module scripts and Web Workers from `file://` URLs.

The hosted site always runs the latest version from the `main` branch. To update a local copy, pull the latest changes, then build and serve it again.

## Documentation

The planning documents describe what Markanda will do and how it will be built.

- [Product requirements](docs/_planning/v1.0-product-requirements-doc.md) cover goals, requirements, analytics and release phasing.
- [Design](docs/_planning/v1.0-design-doc.md) covers the architecture, data model, performance budget and tech stack.
- [GUI mockup](docs/_planning/v1.0-mockup/README.md) shows the first-run, Overview and Frontmatter screens.

## Development

Install dependencies with `npm ci`, then use these scripts.

- `npm run dev` starts the Vite dev server.
- `npm run lint`, `npm run build` and `npm test` are the checks that CI runs. `npm test` runs the unit tests in Node.
- `npm run test:components` renders React components in Chromium and tests them through the page, for screen states that the end-to-end tests cannot reach easily. Component test files end in `.component.test.tsx`. CI runs them too. Run `npx playwright install chromium` once first.
- `npm run test:e2e` runs the Playwright tests in Chromium. Run `npx playwright install chromium` once first. The analytics tests also build the hosted variant and download Google's gtag.js script, so they need network access. Their collection requests are answered locally and never reach Google.
- `npm run bench:generate` writes synthetic folders of 1,000, 5,000 and 20,000 notes to `bench-output/`, which git ignores.
- `npm run bench:index` builds the note index from those folders and applies filters to it, and fails when either step is over the performance budget. CI runs it too.
- `npm run fixtures:generate-oversized` writes the over-2 MB fixture to `fixtures/edge-cases/`, which git also ignores.

Sample folders for each note dialect and for parser edge cases live in `fixtures/`.

The build reads `GA_MEASUREMENT_ID` to choose its variant. When it is unset, the build is the local variant, whose Content Security Policy sets `connect-src 'none'`. When it is set, the build is the hosted variant, whose policy also allows Google's analytics domains. The policy is added only by `npm run build`, so `npm run dev` runs without one; use `npm run preview` to check a change under the real policy.

The Deploy to GitHub Pages workflow publishes the hosted variant to markanda.080f53.com after Build and test passes on `main`. It deploys only while the repository variable `PAGES_DEPLOY_ENABLED` is `true`, and it fails unless the repository variable `GA_MEASUREMENT_ID` is set.

### Google Analytics settings

`src/analytics.ts` is the only code that talks to Google. It loads gtag.js only after the visitor allows analytics, sets a fixed page location and title so the URL hash is never sent, and sends only the events and labels listed in its `EVENT_LABELS` table. Some protections can only be set in Google Analytics itself, so set these by hand on the GA4 property before launch:

- **Data retention:** In **Admin > Data collection and modification > Data retention**, set event data retention to 14 months.
- **Google signals:** In **Admin > Data collection and modification > Data collection**, leave Google signals data collection off.
- **Enhanced measurement:** In **Admin > Data collection and modification > Data streams**, open the web stream and turn enhanced measurement off. Its history-change page views would send the real URL, hash included, and its outbound-click and site-search events can carry URLs and search text.
- **Custom dimensions:** In **Admin > Data display > Custom definitions**, register each event parameter as an event-scoped custom dimension: `method`, `notes`, `scan`, `dialect`, `tab`, `type`, `source`, `active`, `feature` and `problem`.

Then set the property's measurement ID as the `GA_MEASUREMENT_ID` repository variable.

## Contributing

Contributors and AI assistants follow [`AGENTS.md`](AGENTS.md) for commit, branch and pull request conventions. Open issues and pull requests with the templates in `.github`.

## License

Markanda is released under the [MIT License](LICENSE).
