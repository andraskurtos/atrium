import type { LearnSessionDetail } from '../../types/atrium';

export interface LearnStudyPlanDrawerProps {
  session: LearnSessionDetail;
  activePageIndex: number;
  onSelectPage: (pageIndex: number) => void;
  onClose: () => void;
}

/**
 * Collapsible Study Plan outline drawer shown above the Learn workspace split.
 */
export function LearnStudyPlanDrawer({
  session,
  activePageIndex,
  onSelectPage,
  onClose,
}: LearnStudyPlanDrawerProps) {
  return (
    <aside className="learn-plan-drawer" aria-label="Study Plan">
      <div className="learn-plan-drawer-header">
        <h2 className="kicker">Study Plan Outline</h2>
        <button
          type="button"
          className="btn btn-ghost btn-xs"
          onClick={onClose}
        >
          Hide
        </button>
      </div>
      <ol className="learn-plan-drawer-list">
        {session.pages.map((p) => {
          const isCurrent = p.pageIndex === activePageIndex;
          const isPublished = Boolean(p.markdownContent);
          return (
            <li key={p.id}>
              <button
                type="button"
                className={`learn-plan-item ${isCurrent ? 'is-current' : ''} is-${p.status}`}
                onClick={() => onSelectPage(p.pageIndex)}
              >
                <span className="learn-plan-item-status" aria-hidden="true">
                  {p.status === 'completed'
                    ? '✓'
                    : isCurrent
                      ? '●'
                      : isPublished
                        ? '◐'
                        : '○'}
                </span>
                <div className="learn-plan-item-body">
                  <div className="learn-plan-item-title">
                    <span className="mono-num">P{p.pageIndex + 1}.</span>{' '}
                    {p.title}
                  </div>
                  <div className="learn-plan-item-obj muted">{p.objective}</div>
                  {p.prerequisitePageIndices.length > 0 && (
                    <div className="learn-plan-prereqs">
                      Requires:{' '}
                      {p.prerequisitePageIndices
                        .map((i) => `P${i + 1}`)
                        .join(', ')}
                    </div>
                  )}
                </div>
              </button>
            </li>
          );
        })}
      </ol>
    </aside>
  );
}
