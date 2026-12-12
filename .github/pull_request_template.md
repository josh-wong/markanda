## Summary

<!-- Brief description of what this PR accomplishes, starting with "This PR ..." -->

## Related issues or PRs

<!-- Use a closing keyword so GitHub links the issue under Development and auto-syncs assignee/labels, for example: Resolves #123, Fixes #123, Closes #123. For a non-closing reference, use "Relates to #456". If a related issue or PR doesn't exist, write "N/A". -->
-

## Changes made

<!-- List specific changes with bullet points -->
-
-
-

## Technical implementation

<!-- Describe architectural decisions, patterns used, etc. -->
- **Approach:**
- **Key files modified:**
- **Dependencies added/removed:**
- **Design patterns used:**

## Testing performed

<!-- Retain every checklist item. Mark completed items with [x]. Leave incomplete items unchecked. If an item doesn't apply, leave it unchecked and append "not applicable – [brief reason]". Keep checklist items consecutive with no blank lines between them. Use exactly one blank line between the final checklist item and the next heading. -->
- [ ] Code compiles without errors or warnings
- [ ] Tested core functionality works as expected
- [ ] Tested edge cases and error handling
- [ ] Unit tests added or updated (if applicable)
- [ ] Tested the offline build with no network connection
- [ ] Tested in light mode
- [ ] Tested in dark mode
- [ ] Tested with keyboard-only navigation
- [ ] Tested with a screen reader
- [ ] Tested folder opening in Brave (picker blocked), if the change touches ingestion

## Privacy and security considerations

<!-- Mark applicable items with [x]. Add PR-specific notes below any relevant item. -->
- [ ] No new data leaves the system without updating any relevant user-facing disclosure
- [ ] No new network calls, telemetry, analytics SDK, or crash reporter added without review
- [ ] Error messages and logs don't leak sensitive data
- [ ] No note content, titles, paths, tags, or frontmatter values leave the browser
- [ ] Analytics events still use only the fixed labels in `analytics.ts`, and never carry the URL hash
- [ ] The offline build still contains no Google domain or gtag code, and its Content Security Policy still sets `connect-src 'none'`

## Code quality

<!-- Verify these items -->
- [ ] Code follows project conventions and patterns
- [ ] Added appropriate comments for non-obvious logic only
- [ ] No hardcoded strings that should be localized (if the project supports multiple locales)
- [ ] Proper error handling implemented
- [ ] No debugging code or print statements left in
- [ ] Removed unused imports and variables

## Breaking changes

<!-- Does this PR change the persisted cache schema, the URL hash filter state, or an export format? -->
- [ ] No breaking changes
- [ ] IndexedDB cache schema version change (describe migration below)
- [ ] URL hash filter state or CSV/JSON export format change (describe backward-compatibility handling below)

## Additional context

<!-- Any extra information for reviewers, screenshots, performance notes, etc. -->
