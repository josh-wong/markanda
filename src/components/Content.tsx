import * as Plot from '@observablehq/plot';
import { useCallback } from 'react';
import { useAppStore } from '../appStore';
import { SHOWN_CODE_LANGUAGES, type CodeLanguageCount } from '../filtering/contentSummary';
import { formatCount } from '../formatting/formatNumbers';
import { useMatchedNotes } from '../useMatchedNotes';
import { Chart } from './Chart';
import type { ChartPalette } from './chartPalette';
import { LinkPanel, MoreRows, pluralize } from './LinkParts';

const MAX_COUNT_TICKS = 8;
const LANGUAGE_BAR_HEIGHT_PX = 22;
const LANGUAGE_CHART_PADDING_PX = 60;
const MIN_LANGUAGE_CHART_HEIGHT_PX = 240;

function describeCodeLanguages(codeLanguages: CodeLanguageCount[], codeBlockCount: number): string {
  const most = codeLanguages[0];
  if (!most) {
    return 'No matching note has a code block with a language.';
  }
  return `${most.language} is the most common, with ${pluralize(most.blockCount, 'block')}, of ${pluralize(codeBlockCount, 'code block')} with a language.`;
}

function CodeLanguagesChart({ codeLanguages, codeBlockCount }: { codeLanguages: CodeLanguageCount[]; codeBlockCount: number }) {
  const plotOptions = useCallback(
    (palette: ChartPalette): Plot.PlotOptions => ({
      marginLeft: 100,
      // Plot picks ticks like 0.1 for a handful of whole blocks, so never ask for more ticks than blocks.
      x: { label: 'Code blocks', grid: true, ticks: Math.min(codeLanguages[0]?.blockCount ?? 1, MAX_COUNT_TICKS) },
      y: { label: null },
      marks: [
        Plot.ruleX([0], { stroke: palette.grid }),
        Plot.barX(codeLanguages, { x: 'blockCount', y: 'language', sort: { y: '-x' }, fill: palette.series[0] }),
      ],
    }),
    [codeLanguages],
  );
  return (
    <Chart
      title="Code blocks by language"
      description={describeCodeLanguages(codeLanguages, codeBlockCount)}
      table={{
        columns: ['Language', 'Code blocks', 'Notes'],
        rows: codeLanguages.map(({ language, blockCount, noteCount }) => [language, blockCount, noteCount]),
      }}
      plotOptions={plotOptions}
      heightPx={Math.max(LANGUAGE_CHART_PADDING_PX + LANGUAGE_BAR_HEIGHT_PX * codeLanguages.length, MIN_LANGUAGE_CHART_HEIGHT_PX)}
    />
  );
}

/** Tasks, code blocks by language, images, tables and headings in the filtered notes (V7). */
export function Content() {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const matched = useMatchedNotes();
  const summary = filterEngine.aggregate('contentSummary', matched);

  if (matched.ids.size === 0) {
    return <p>No notes match the filter.</p>;
  }
  const taskCount = summary.openTaskCount + summary.doneTaskCount;
  const headingCount = summary.headingCounts.reduce((sum, count) => sum + count, 0);
  const hasStructure = summary.imageCount + summary.tableCount + headingCount > 0;
  return (
    <>
      <LinkPanel
        id="tasks-title"
        title="Tasks"
        hint="Checklist items in the matching notes. Code blocks are not read for tasks."
      >
        {taskCount === 0 ? (
          <p>No matching note has a task.</p>
        ) : (
          <table className="link-table">
            <caption className="visually-hidden">Open and done tasks</caption>
            <thead>
              <tr>
                <th scope="col">Status</th>
                <th scope="col" className="numeric-cell">Tasks</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Open</th>
                <td className="numeric-cell">{formatCount(summary.openTaskCount)}</td>
              </tr>
              <tr>
                <th scope="row">Done</th>
                <td className="numeric-cell">{formatCount(summary.doneTaskCount)}</td>
              </tr>
            </tbody>
          </table>
        )}
        {taskCount > 0 && <p className="hint">Across {pluralize(summary.noteWithTaskCount, 'note')}.</p>}
      </LinkPanel>
      {summary.codeLanguages.length > 0 ? (
        <CodeLanguagesChart codeLanguages={summary.codeLanguages} codeBlockCount={summary.codeBlockCount} />
      ) : (
        <LinkPanel id="code-languages-title" title="Code blocks by language" hint="Fenced code blocks that name a language.">
          <p>{describeCodeLanguages(summary.codeLanguages, summary.codeBlockCount)}</p>
        </LinkPanel>
      )}
      <MoreRows total={summary.languageCount} shown={summary.codeLanguages.length} limit={SHOWN_CODE_LANGUAGES} />
      <LinkPanel
        id="structure-title"
        title="Images, tables and headings"
        hint="Counted in the matching notes."
      >
        {hasStructure ? (
          <table className="link-table">
            <caption className="visually-hidden">Images, tables and headings</caption>
            <thead>
              <tr>
                <th scope="col">Item</th>
                <th scope="col" className="numeric-cell">Count</th>
                <th scope="col" className="numeric-cell">Notes</th>
              </tr>
            </thead>
            <tbody>
              {summary.imageCount > 0 && (
                <tr>
                  <th scope="row">Images</th>
                  <td className="numeric-cell">{formatCount(summary.imageCount)}</td>
                  <td className="numeric-cell">{formatCount(summary.noteWithImageCount)}</td>
                </tr>
              )}
              {summary.tableCount > 0 && (
                <tr>
                  <th scope="row">Tables</th>
                  <td className="numeric-cell">{formatCount(summary.tableCount)}</td>
                  <td className="numeric-cell">{formatCount(summary.noteWithTableCount)}</td>
                </tr>
              )}
              {headingCount > 0 && (
                <tr>
                  <th scope="row">Headings</th>
                  <td className="numeric-cell" colSpan={2}>{formatCount(headingCount)}</td>
                </tr>
              )}
              {summary.headingCounts.map((count, levelIndex) =>
                count > 0 ? (
                  <tr key={levelIndex}>
                    <th scope="row" className="heading-level-row">Heading level {levelIndex + 1}</th>
                    <td className="numeric-cell" colSpan={2}>{formatCount(count)}</td>
                  </tr>
                ) : null,
              )}
            </tbody>
          </table>
        ) : (
          <p>No matching note has an image, a table or a heading.</p>
        )}
      </LinkPanel>
    </>
  );
}
