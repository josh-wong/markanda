import type { ReactNode } from 'react';
import { useAppStore } from '../appStore';
import { SHOWN_BROKEN_LINKS, SHOWN_LINK_ROWS } from '../filtering/linkSummary';
import { formatCount } from '../formatting/formatNumbers';
import { useMatchedNotes } from '../useMatchedNotes';

function NoteButton({ path, title }: { path: string; title: string }) {
  const setOpenNotePath = useAppStore((state) => state.setOpenNotePath);
  return (
    <button type="button" className="link-button" title={path} onClick={() => setOpenNotePath(path)}>
      {title}
    </button>
  );
}

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${formatCount(count)} ${count === 1 ? singular : plural}`;
}

/** Says how many rows a list left out; renders nothing when all of them are shown. */
export function MoreRows({ total, shown }: { total: number; shown: number }) {
  return total > shown ? <p className="hint">and {formatCount(total - shown)} more, first {SHOWN_LINK_ROWS} shown</p> : null;
}

function LinkPanel({ id, title, hint, children }: { id: string; title: string; hint: string; children: ReactNode }) {
  return (
    <section className="panel" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <p className="hint">{hint}</p>
      {children}
    </section>
  );
}

/** Backlinks, orphans, broken links and external domains for the filtered notes (V6). */
export function Links() {
  const filterEngine = useAppStore((state) => state.scan.filterEngine);
  const scanStatus = useAppStore((state) => state.scan.status);
  const matched = useMatchedNotes();
  const summary = filterEngine.aggregate('linkSummary', matched);

  if (matched.ids.size === 0) {
    return <p>No notes match the filter.</p>;
  }
  const hasAnyLink = summary.resolvedLinkCount + summary.brokenLinkCount + summary.externalLinkCount > 0;
  return (
    <>
      <section className="panel" aria-labelledby="link-totals-title">
        <h2 id="link-totals-title">Links in the current filter</h2>
        <p className="hint">
          {pluralize(summary.resolvedLinkCount, 'link')} between notes, {formatCount(summary.brokenLinkCount)} broken,{' '}
          {pluralize(summary.externalLinkCount, 'external link')} and {pluralize(summary.orphanCount, 'orphan note')} across{' '}
          {pluralize(matched.ids.size, 'note')}.
          {scanStatus === 'scanning' && ' The scan is still running, so backlinks, orphans and broken links are incomplete until it finishes.'}
        </p>
        {!hasAnyLink && <p>No matching note has a link.</p>}
      </section>
      <LinkPanel
        id="most-linked-title"
        title="Most linked notes"
        hint="Notes ranked by how many notes link to them, from anywhere in the folder."
      >
        {summary.mostLinked.length === 0 ? (
          <p>No matching note has a backlink.</p>
        ) : (
          <table className="link-table">
            <caption className="visually-hidden">Notes with the most backlinks</caption>
            <thead>
              <tr>
                <th scope="col">Note</th>
                <th scope="col" className="numeric-cell">Backlinks</th>
              </tr>
            </thead>
            <tbody>
              {summary.mostLinked.map((note) => (
                <tr key={note.path}>
                  <th scope="row" className="value-name"><NoteButton path={note.path} title={note.title} /></th>
                  <td className="numeric-cell">{formatCount(note.backlinkCount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <MoreRows total={summary.linkedNoteCount} shown={summary.mostLinked.length} />
      </LinkPanel>
      <LinkPanel
        id="orphans-title"
        title="Orphans"
        hint="Notes that no note links to and that link to no note."
      >
        {summary.orphans.length === 0 ? (
          <p>No matching note is an orphan.</p>
        ) : (
          <ul className="link-list">
            {summary.orphans.map((note) => (
              <li key={note.path} className="value-name"><NoteButton path={note.path} title={note.title} /></li>
            ))}
          </ul>
        )}
        <MoreRows total={summary.orphanCount} shown={summary.orphans.length} />
      </LinkPanel>
      <LinkPanel
        id="broken-links-title"
        title="Broken links"
        hint="Links whose target matches no note. Images and other files that are not Markdown notes are not checked."
      >
        {summary.brokenLinks.length === 0 ? (
          <p>No matching note has a broken link.</p>
        ) : (
          <table className="link-table">
            <caption className="visually-hidden">Links that point at no note</caption>
            <thead>
              <tr>
                <th scope="col">Note</th>
                <th scope="col">Target</th>
              </tr>
            </thead>
            <tbody>
              {summary.brokenLinks.map(({ fromPath, fromTitle, target, kind }) => (
                <tr key={`${fromPath}\0${kind}\0${target}`}>
                  <th scope="row" className="value-name"><NoteButton path={fromPath} title={fromTitle} /></th>
                  <td className="value-name" title={target}>{target}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {summary.brokenLinkCount > summary.brokenLinks.length && (
          <p className="hint">and {formatCount(summary.brokenLinkCount - summary.brokenLinks.length)} more, first {SHOWN_BROKEN_LINKS} shown</p>
        )}
      </LinkPanel>
      <LinkPanel
        id="external-domains-title"
        title="External domains"
        hint="Websites the matching notes link to. Only the domain is shown."
      >
        {summary.externalDomains.length === 0 ? (
          <p>No matching note links to a website.</p>
        ) : (
          <table className="link-table">
            <caption className="visually-hidden">Most linked external domains</caption>
            <thead>
              <tr>
                <th scope="col">Domain</th>
                <th scope="col" className="numeric-cell">Links</th>
                <th scope="col" className="numeric-cell">Notes</th>
              </tr>
            </thead>
            <tbody>
              {summary.externalDomains.map(({ domain, linkCount, noteCount }) => (
                <tr key={domain}>
                  <th scope="row" className="value-name" title={domain}>{domain}</th>
                  <td className="numeric-cell">{formatCount(linkCount)}</td>
                  <td className="numeric-cell">{formatCount(noteCount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <MoreRows total={summary.externalDomainCount} shown={summary.externalDomains.length} />
      </LinkPanel>
    </>
  );
}
