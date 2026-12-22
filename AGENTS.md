# AI assistant configuration

This file contains configuration and guidelines for AI assistants when working on this repository. It follows the [AGENTS.md](https://agents.md) convention and is read directly by GitHub Copilot; Claude Code reads it via the `@AGENTS.md` import in `CLAUDE.md`.

## Important notes

**GIT SAFETY:** NEVER force push to any branch. Force pushes can:

- Overwrite remote history and cause data loss.
- Accidentally commit files that should be in .gitignore.
- Invalidate pull requests and break collaboration.

Always use `git push` without `--force` or `--force-with-lease`. If you need to undo work, use `git revert` instead of `git push --force` or `git push --force-with-lease`.

## Documentation references

For detailed information about this project, refer to the following internal documentation.

- **Repository overview:** See `README.md` for a general project description.
- **Product requirements:** `docs/_planning/v1.0-product-requirements-doc.md` defines the goals, the requirement IDs (F, V, X, O, S and A) and the release phasing.
- **Design:** `docs/_planning/v1.0-design-doc.md` covers the architecture, data model, performance budget, tech stack, hosting and analytics.
- **GUI mockup:** `docs/_planning/v1.0-mockup/` holds the first-run, Overview and Frontmatter screens.
- **Any other related docs:** Refer to any other docs in the `docs/` folder for additional architecture context, if present.

## Repository overview

Markanda (Markdown Analytics Dashboard) is a local, browser-based dashboard that reads any folder of Markdown files and shows filterable statistics about it: note counts, frontmatter fields, tags, common words and phrases, links and activity over time. It is for people who keep large Markdown collections in Obsidian, VS Code, Logseq, Typora or a plain folder, and for docs-as-code maintainers.

### Key components

Markanda is a static single-page app with no backend, built with React and TypeScript and served from GitHub Pages at markanda.080f53.com. The latest version is the only supported one; there are no versioned releases. Anyone can clone the repository and build it to run offline from any static server.

- **Parser workers:** A pool of Web Workers reads files, parses frontmatter and Markdown, and returns one note record per file.
- **Index and filter engine:** The main thread merges the records into an in-memory index. One global filter, backed by bitsets behind a small query interface, drives every view.
- **Views:** Overview, Time, Frontmatter, Tags, Words, Links, Content, Hygiene and Notes tabs read the same filtered index.
- **Cache:** IndexedDB stores parsed records so an unchanged folder reopens quickly.
- **Analytics module:** `analytics.ts` is the only code that talks to Google, and only in the hosted build after the visitor consents.

### Architecture patterns

Never violate these rules.

- **Notes stay in the browser.** Note content, titles, paths, tags, frontmatter and words are never sent to any server or service. There is no backend and no upload path.
- **Read-only.** Request directory handles with `mode: 'read'`. No code path may write to the user's notes.
- **One analytics module.** Only `analytics.ts` may load or call Google, only in the hosted build, and only after consent. Events are typed as fixed labels, never note-derived text, and never carry the URL hash, which holds filter state.
- **Offline builds make no network requests.** Without `GA_MEASUREMENT_ID`, the build contains no gtag code or Google domain, and its Content Security Policy sets `connect-src 'none'`.
- **Content Security Policy.** It is a meta tag in `index.html` because GitHub Pages cannot send headers. Inline scripts stay banned.
- **Never render note data as HTML.** Titles, paths and frontmatter values are rendered as text.
- **Workers parse, the main thread indexes.** Workers never assign term ids, and note ids and resolved links are never persisted to the cache. Term ids survive only through the cache's `vocab` store.
- **Folder input and drag and drop are first-class.** Brave blocks the File System Access API by default, so the directory picker is an enhancement, not the primary path.
- **Chart only reliable created dates.** A created date is reliable only when it comes from frontmatter or a file name, never a file date (F9).

## Development workflow

Follow these guidelines to maintain code quality and project consistency.

### Issue creation guidelines

When creating a GitHub issue, provide clear descriptions of bugs or feature requests including steps to reproduce, expected vs. actual behavior, environment details, and relevant logs.

For features, describe the user need and reference the relevant requirement ID from the PRD (for example F9, V3 or A1) when one exists. Propose a solution.

Every issue must include a **Model** and **Review effort** annotation in the format described in [Model and effort selection](#model-and-effort-selection) below, so anyone picking up the issue knows the recommended reasoning capacity before starting work.

Never omit a section; write "N/A" explicitly when one doesn't apply.

### Model and effort selection

Every issue records a recommended **Model** and **Review effort** at creation time, using this format:

- "Model: Sonnet | Review effort: medium"
- "Model: Opus | Review effort: high"

Choose **Opus** with **high** effort for work that is security-critical (encryption, key rotation, participant removal/revocation), touches core distributed-systems correctness (event replication, conflict resolution, partition handling), or defines a core privacy/evidence guarantee (grounded AI answers, no query-correlated peer fetches). Choose **Sonnet** with **low** or **medium** effort for well-scoped implementation work, UI flows, and routine testing. Use your judgment for anything in between, and prefer the higher tier when in doubt for security- or privacy-sensitive work.

Before starting work on an issue, check the issue description for these annotations and use the recommended model and effort level before asking the AI to begin work. This ensures the AI has appropriate reasoning capacity and cost efficiency for the task scope.

### Commit practices

- Write clear, descriptive commit messages that start with an uppercase verb (for example, "Add authentication flow", "Fix stale cache invalidation", "Update README").
- Do not use Conventional Commits format (`docs(02): ...`, `feat: ...`). Verb-first is the only style used in this repository.
- Reference issue numbers when commits relate to a specific issue.
- Avoid auto-committing large or non-trivial changes; always give the reviewer the opportunity to inspect changes before committing.
- **AI co-authorship:** When an AI agent (Claude, GitHub Copilot, Qwen, Ollama, etc.) authors or co-authors a commit, include a co-author line with the agent name and model used. Use this pattern: `Co-Authored-By: [Agent Name] ([Model]) <[email used for attribution]>`. Use the official no-reply or attribution email for that agent identity when available. Examples:
  - `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`
  - `Co-Authored-By: OpenAI GPT-5.6 Sol <noreply@openai.com>`
  - `Co-Authored-By: GitHub Copilot (GPT-5.6 Terra) <223556219+Copilot@users.noreply.github.com>`
  - `Co-Authored-By: Qwen 3.5 9B <noreply@qwen.local>`
  - `Co-Authored-By: Meta Llama 3.2 3B <noreply@ollama.local>`

  This maintains clear attribution in git history and distinguishes AI-assisted work from human-only changes.

### Branch management

- Create feature branches from `main` using `feature/description` or `fix/description`.
- Keep branches focused on single features or bug fixes.

### Pull request creation guidelines

When creating a pull request, **read and follow the template in `.github/pull_request_template.md` exactly**. This is critical to ensure consistency.

PR titles follow the same verb-first convention as commit messages (for example, "Add authentication flow", "Fix stale cache invalidation") rather than Conventional Commits format, since GitHub uses the PR title as the default squash-merge commit message.

**Required process:**

1. Read the actual template file from `.github/pull_request_template.md` every time (do not rely on memory)
2. Include every section from the template in the PR body, in exact order
3. Include all checkboxes from every checklist section
4. Do not skip or omit sections

**For each checklist item:**

- Check `[x]` if completed
- Leave `[ ]` if not applicable or incomplete
- If truly not applicable, write "not applicable – [brief reason]" after the checkbox instead (e.g., "not applicable – docs only")
- Never omit checkbox items; always show the full checklist for visibility

**General guidelines:**

- Never abbreviate or paraphrase template sections
- Always include the full checklist with all items visible
- Fill out every section in the template

### Code standards

Follow idiomatic conventions for TypeScript and React with consistent indentation and naming.

- **Browsers:** Target Chromium first (Chrome, Edge, Brave). Firefox and Safari work through the folder input and drag and drop fallback.
- **Performance budget:** On 5,000 notes, a cold parse takes 10 seconds or less, a filter change updates every view in 200 ms or less, and memory stays under 500 MB. The design doc has the per-stage budget.
- **Accessibility:** Filters are keyboard operable, chart palettes are colour-blind safe, both light and dark themes work, and every chart has a text alternative and a data table toggle.
- **Languages:** The interface and privacy notice are English only for v1. Notes can be in any language, so word analysis uses `Intl.Segmenter`.

### UI changes

Automated accessibility checks pass on pages with real layout problems, so a UI change is not done until someone has looked at it running.

1. **Check current guidance first.** Before building a UI pattern such as a dialog, menu, tabs or a form layout, run `npx -y modern-web-guidance@latest search "<pattern>"` and follow the retrieved guide. Prefer native elements (`<dialog>`, `<details>`, `popover`) over scripted ones, and add no dependency or polyfill without review.
2. **Look at the whole page.** Before opening a pull request, screenshot every affected screen at full height, at 1280 px and 390 px wide, in the light and dark themes.
3. **Review the screenshots, not only the first screen.** Check that the most useful content and every close or confirm control is reachable without long scrolling, that nothing scrolls sideways at 390 px, that text lines on long-form pages such as the privacy page stay under about 80 characters (tab summaries and warning callouts use their full width), and that controls are at least 2.5 rem square.
4. **Run the checks.** Axe in both themes, keyboard-only use of the new controls, and the full e2e suite. Say in the pull request which of these you did not do.

## Privacy and security considerations

Treat privacy as a top constraint, not a feature to add later. Notes are sensitive, and the README promises that they never leave the user's machine.

### The no-server rule

There is no developer-operated backend, no account system and no upload of note content. Any feature that needs one is out of scope by definition, not a cost trade-off. The hosted build may send anonymous usage events to Google Analytics only after consent. Local and self-hosted builds ship without analytics code.

### Analytics events

Events and parameters come from the fixed union in `analytics.ts`. Never add a free-text parameter, and never send the URL hash, a query string, file or folder names, tag names, frontmatter keys or values, words, or search text. Keep the tests that enforce this: they fail the build if an event carries note-derived text.

### Dependencies

A Content Security Policy cannot stop top-level navigation, so the guarantee also rests on a short, pinned, reviewed dependency list. Do not add a dependency, remote font, service worker or third-party script without review.

## Writing style

Follow the [Microsoft Writing Style Guide](https://learn.microsoft.com/en-us/style-guide/welcome/) for documentation and code comments. Apply its plain-language principles to UI text, issue content, and pull request content when appropriate. When these repository-specific rules conflict with the guide, follow the repository-specific rules.

### Formatting rules

This section outlines the essential formatting standards, primarily for documentation.

#### Structure and spacing

Add empty newlines after all headings. Add empty newlines before all lists. Never stack headings; always include descriptive text between them that explains what follows. Add an empty newline at the end of the document. All files must end with a newline character.

Sections must not contain only an admonition, code block, image, table, or tab; always include descriptive text after the heading. Always add an empty newline after the opening of an admonition and before the closing of an admonition. Don't add empty newlines after steps in numbered lists.

#### Headings and capitalization

Never end headings with colons. Never end a sentence with a colon if what follows next is a heading. Don't use `Introduction` or `Overview` headings since it should be obvious that the body text immediately below the H1/title describes what the doc is about.

Use sentence-style capitalization for all headings and bold-style headings (only capitalize the first word and proper nouns).

#### Lists and formatting

Avoid excessive use of bulleted lists and numbered lists. For bulleted items with colons, use `:**` not `**:` (for example, `**Item:**`). Align all rows in Markdown tables for readability in source code.
