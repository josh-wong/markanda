# Custom agents for Markanda

This directory contains project-specific Claude Code subagents for Markanda. Each agent encodes the build, test and lint commands, performance targets and privacy rules from `AGENTS.md` and the planning docs in `docs/_planning/`.

## Available agents

The following specialized agents help automate development workflows for this project.

### Build and quality assurance

These agents handle compilation, code quality checks, and automated testing workflows.

**builder:** Build specialist that compiles the project and builds it for different configurations. Handles build errors and dependency issues. Example usage: "Use builder to produce the offline build and check that it has no Google domain"

**lint-checker:** Code quality specialist that analyzes code for style violations and enforces coding standards. Example usage: "Use lint-checker to lint modified files"

**test-runner:** Testing specialist that runs unit, integration, and end-to-end tests. Example usage: "Use test-runner to run all unit tests"

### Debugging and performance

These agents specialize in diagnosing failures and optimizing performance.

**debugger:** Debugging specialist that diagnoses crashes, runtime errors, and integration failures using logs and stack traces. Example usage: "Use debugger to analyze this crash log"

**performance-profiler:** Performance specialist that profiles hot paths, startup time, and resource usage against the project's performance targets. Example usage: "Use performance-profiler to check performance on a generated 20,000-note folder"

### Privacy

Privacy is Markanda's primary promise, so one agent audits it.

**privacy-auditor:** Privacy and security compliance specialist that audits network requests, analytics events, the Content Security Policy and the privacy notice against the promise that notes never leave the browser. Example usage: "Use privacy-auditor to audit this PR before merge"

### GitHub workflow

These agents automate GitHub interactions while following project conventions and templates.

**github-issue-creator:** GitHub workflow specialist that creates well-formed issues following the project template at `.github/ISSUE_TEMPLATE/standard-issue-template.md`. Example usage: "Use github-issue-creator to file a bug for the Logseq property parser"

**pr-creator:** Pull request specialist that creates well-structured PRs with clear descriptions and testing notes, following the PR template. Example usage: "Use pr-creator to open a PR for the frontmatter explorer"

## How to use agents

Agents are invoked by referencing them in natural language requests to Claude Code. When you ask Claude to perform a task that matches an agent's specialty, you can explicitly request that agent or Claude may automatically delegate to the appropriate agent.

### Invoking agents explicitly

To explicitly use a specific agent, include the agent name in your request using the pattern "Use the [agent-name] to [task description]". Here are practical examples:

**Building and testing:**

- "Use the builder to build the offline version of the app"
- "Use the test-runner to run all unit tests and report failures"
- "Use the lint-checker to analyze code quality in the parser workers"

**Debugging and performance:**

- "Use the debugger to analyze why a scan stalls on a large folder"
- "Use the performance-profiler to check filter latency on 5,000 notes"

**GitHub workflows:**

- "Use the github-issue-creator to file a bug for the incorrect created date"
- "Use the pr-creator to open a pull request for the tag co-occurrence view"

### Automatic agent selection

Claude Code can automatically select the appropriate agent based on your request context. For example, asking "Can you run the tests?" may automatically invoke the test-runner agent. You can override this by explicitly naming a different agent if needed.

### Viewing available agents

To see all available agents in your session, use the `/agents` command. This displays project-specific agents from this directory, user-level agents from your home directory, and built-in system agents. Each agent listing shows its name, description, and configured tools.

## Agent design philosophy

These agents are meant to encode this project's specific, non-obvious constraints—the things a generic assistant would get wrong by default, not general good practice it already knows. When a command, target or rule changes in `AGENTS.md` or the design doc, update the matching agent.

## Customization

Each agent is defined in a Markdown file with YAML frontmatter followed by a system prompt. To customize an agent, edit the corresponding `.md` file to modify the system prompt or tool permissions. Changes take effect automatically without requiring a restart. For detailed information about agent configuration options, see the [Claude Code documentation](https://github.com/anthropics/claude-code) for the agent system.

## Contributing

When adding new agents to this directory, follow the existing naming convention using lowercase with hyphens. Use clear, descriptive names that indicate the agent's purpose. Document the agent's capabilities and provide example usage in this README. Specify appropriate tools and model in the YAML frontmatter based on the agent's complexity. Test thoroughly before committing to ensure the agent behaves as expected across different scenarios.
