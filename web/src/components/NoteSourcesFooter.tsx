import {
  formatCitationHoverMeta,
  type IndexedNoteCitation,
  type ParsedNoteCitation,
} from '../lib/noteCitations';

interface NoteSourcesFooterProps {
  citations: IndexedNoteCitation[];
  onOpenCitation: (citation: ParsedNoteCitation) => void;
}

export function NoteSourcesFooter({
  citations,
  onOpenCitation,
}: NoteSourcesFooterProps) {
  if (citations.length === 0) return null;

  return (
    <section className="note-sources-footer" aria-label="Sources">
      <h3 className="note-sources-heading kicker">Sources</h3>
      <ol className="note-sources-list">
        {citations.map((item) => {
          const { citation } = item;
          const meta = formatCitationHoverMeta(citation);
          const icon =
            citation.kind === 'pdf'
              ? '📄'
              : citation.kind === 'web'
                ? '🌐'
                : '📝';

          const content = (
            <>
              <span className={`note-sources-num mono-num is-${citation.kind}`}>
                {item.index}
              </span>
              <span className="note-sources-icon" aria-hidden="true">
                {icon}
              </span>
              <span className="note-sources-body">
                <span className="note-sources-main">
                  <span className="note-sources-label">{item.label}</span>
                  {meta.locationBadge && (
                    <span className="note-sources-badge mono-num">
                      {meta.locationBadge}
                    </span>
                  )}
                </span>
                {citation.quote && (
                  <span className="note-sources-quote">“{citation.quote}”</span>
                )}
              </span>
            </>
          );

          return (
            <li key={item.key} className="note-sources-item">
              {citation.kind === 'web' ? (
                <a
                  href={citation.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="note-sources-link is-web"
                >
                  {content}
                </a>
              ) : (
                <button
                  type="button"
                  className={`note-sources-link is-${citation.kind}`}
                  onClick={() => onOpenCitation(citation)}
                >
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
