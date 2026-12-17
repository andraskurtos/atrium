import { useState } from 'react';
import {
  DEFAULT_HUNGARIAN_GRADE_SCALE,
  formatGradeNumber,
  type UpdateCourseGradingInput,
} from './universityClient';
import type {
  CourseGradeSummary,
  SignatureStatus,
  UniversityCourse,
} from '../../types/atrium';
import { errorMessage } from '../../shared/lib/errorMessage';

interface CourseGradingCardProps {
  course: UniversityCourse;
  onConfigureGrading: () => void;
  onQuickUpdateTarget: (
    courseId: string,
    input: UpdateCourseGradingInput,
  ) => Promise<void>;
}

function getSignatureBadgeMeta(status: SignatureStatus): {
  label: string;
  toneClass: string;
} {
  switch (status) {
    case 'earned':
      return { label: 'Earned', toneClass: 'is-ok' };
    case 'failed':
      return { label: 'Failed', toneClass: 'is-danger' };
    case 'at_risk':
      return { label: 'At risk', toneClass: 'is-warn' };
    case 'in_progress':
      return { label: 'In progress', toneClass: 'is-accent' };
    default:
      return { label: 'No requirements', toneClass: '' };
  }
}

export function CourseGradingCard({
  course,
  onConfigureGrading,
  onQuickUpdateTarget,
}: CourseGradingCardProps) {
  const [signatureExpanded, setSignatureExpanded] = useState(false);
  const [updatingTarget, setUpdatingTarget] = useState(false);
  const [targetError, setTargetError] = useState<string | null>(null);

  const summary: CourseGradeSummary | null = course.gradeSummary ?? null;
  const scale =
    summary?.gradeScale && summary.gradeScale.length > 0
      ? summary.gradeScale
      : [...DEFAULT_HUNGARIAN_GRADE_SCALE];
  const signature = summary?.signature;
  const sigBadge = getSignatureBadgeMeta(signature?.status ?? 'not_configured');

  const currentPct = summary?.currentPercent ?? null;
  const projectedPct = summary?.projectedPercent ?? null;
  const maxPct = summary?.maxPossiblePercent ?? null;
  const targetMin = summary?.targetMinPercent ?? null;

  const progressBarPct =
    currentPct !== null ? Math.max(0, Math.min(100, currentPct)) : 0;
  const targetMarkerPct =
    targetMin !== null ? Math.max(0, Math.min(100, targetMin)) : null;

  const handleSelectTarget = async (label: string | null) => {
    if (updatingTarget) return;
    setUpdatingTarget(true);
    setTargetError(null);
    try {
      await onQuickUpdateTarget(
        course.id,
        label
          ? { targetGradeLabel: label }
          : { clearTargetGrade: true },
      );
    } catch (err) {
      setTargetError(
        errorMessage(err, 'Could not update target grade.'),
      );
    } finally {
      setUpdatingTarget(false);
    }
  };

  const remainingListPreview = (() => {
    const labels = summary?.remainingUngradedLabels ?? [];
    if (labels.length === 0) return '';
    if (labels.length <= 3) return labels.join(', ');
    return `${labels.slice(0, 3).join(', ')} +${labels.length - 3} more`;
  })();

  return (
    <section
      className="card uni-grading-card"
      aria-labelledby="uni-grading-heading"
    >
      <div className="uni-grading-head">
        <div>
          <p className="kicker">Grades &amp; Signature</p>
          <h2 id="uni-grading-heading" className="card-title">
            Course Progress
          </h2>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-compact"
          onClick={onConfigureGrading}
        >
          Configure grading
        </button>
      </div>

      <div className="uni-grading-grid">
        {/* Grade Progress Column */}
        <div className="card-soft uni-grading-panel">
          <div className="uni-grading-panel-top">
            <div className="uni-grade-headline">
              {summary?.currentGrade ? (
                <span
                  className={`uni-grade-badge ${
                    summary.currentGrade.isPassing ? 'is-ok' : 'is-danger'
                  }`}
                  title={`Current grade: ${summary.currentGrade.label}`}
                >
                  {summary.currentGrade.label}
                </span>
              ) : (
                <span className="uni-grade-badge is-empty">—</span>
              )}
              <div>
                <div className="uni-grade-pct-row">
                  <strong className="mono-num uni-grade-pct-value">
                    {currentPct !== null ? `${formatGradeNumber(currentPct)}%` : 'No grades yet'}
                  </strong>
                  {summary?.hasEquation ? (
                    <span className="pill-neutral">Earned</span>
                  ) : currentPct !== null ? (
                    <span className="pill-neutral">Simple avg</span>
                  ) : null}
                </div>
                <p className="meta-text mono-num">
                  {summary
                    ? `${summary.gradedItemCount}/${summary.totalTrackedItemCount} graded`
                    : '0 graded'}
                  {projectedPct !== null &&
                  summary?.hasEquation &&
                  projectedPct !== currentPct
                    ? ` · Pace ${formatGradeNumber(projectedPct)}% (${summary.projectedGrade?.label ?? '—'})`
                    : ''}
                  {maxPct !== null && summary?.hasEquation
                    ? ` · Max ${formatGradeNumber(maxPct)}%`
                    : ''}
                </p>
              </div>
            </div>
          </div>

          {/* Progress bar with optional target marker */}
          <div className="uni-grade-bar-wrap">
            <div
              className="uni-progress-track uni-grade-progress-track"
              role="progressbar"
              aria-valuenow={Math.round(progressBarPct)}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label="Current course grade percentage"
            >
              <div
                className={`uni-progress-fill ${
                  summary?.currentGrade?.isPassing === false
                    ? 'is-danger'
                    : summary?.targetStatus === 'achieved'
                      ? 'is-ok'
                      : 'is-accent'
                }`}
                style={{ width: `${progressBarPct}%` }}
              />
              {targetMarkerPct !== null && (
                <span
                  className="uni-target-marker"
                  style={{ left: `${targetMarkerPct}%` }}
                  title={`Target: ${summary?.targetGradeLabel} (${formatGradeNumber(targetMin!)}%)`}
                />
              )}
            </div>
          </div>

          {/* Equation status */}
          {summary?.equationError ? (
            <p className="uni-grade-callout is-danger" role="alert">
              Equation error: {summary.equationError}
            </p>
          ) : summary?.hasEquation && summary.equation ? (
            <p className="meta-text uni-equation-preview">
              Formula: <code>{summary.equation}</code>
            </p>
          ) : (
            <p className="meta-text">
              No final grade equation set yet.{' '}
              <button
                type="button"
                className="uni-inline-link"
                onClick={onConfigureGrading}
              >
                Set equation
              </button>{' '}
              to calculate weighted grades &amp; target minimums.
            </p>
          )}

          {/* Target Grade Selector & Minimum Required Callout */}
          <div className="uni-target-section">
            <div className="uni-target-row">
              <span className="meta-text">
                <strong>Target grade:</strong>
              </span>
              <div
                className="uni-target-pills"
                role="group"
                aria-label="Select target grade"
              >
                {scale.map((band) => {
                  const isActive =
                    summary?.targetGradeLabel?.toLowerCase() ===
                    band.label.toLowerCase();
                  return (
                    <button
                      key={band.label}
                      type="button"
                      className={`uni-target-pill ${isActive ? 'is-active' : ''}`}
                      disabled={updatingTarget}
                      aria-pressed={isActive}
                      title={`${band.label} (min ${formatGradeNumber(band.minPercent)}%)`}
                      onClick={() =>
                        void handleSelectTarget(isActive ? null : band.label)
                      }
                    >
                      <span>{band.label}</span>
                      <span className="mono-num uni-target-pill-pct">
                        {formatGradeNumber(band.minPercent)}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {summary?.targetGradeLabel && (
              <div
                className={`uni-grade-callout ${
                  summary.targetStatus === 'achieved'
                    ? 'is-ok'
                    : summary.targetStatus === 'impossible'
                      ? 'is-danger'
                      : summary.targetStatus === 'achievable'
                        ? 'is-accent'
                        : ''
                }`}
              >
                {summary.targetStatus === 'achieved' ? (
                  <span>
                    Target grade <strong>{summary.targetGradeLabel}</strong> (
                    {formatGradeNumber(summary.targetMinPercent ?? 0)}%) achieved!
                  </span>
                ) : summary.targetStatus === 'impossible' ? (
                  <span>
                    Target grade <strong>{summary.targetGradeLabel}</strong> (
                    {formatGradeNumber(summary.targetMinPercent ?? 0)}%) is no
                    longer reachable
                    {maxPct !== null
                      ? ` (max possible: ${formatGradeNumber(maxPct)}%)`
                      : ''}
                    .
                  </span>
                ) : summary.targetStatus === 'achievable' &&
                  summary.minimumRequiredAveragePercent !== null ? (
                  <span>
                    Need at least{' '}
                    <strong className="mono-num">
                      {formatGradeNumber(summary.minimumRequiredAveragePercent)}%
                    </strong>{' '}
                    {summary.remainingUngradedLabels.length === 1
                      ? `on ${summary.remainingUngradedLabels[0]}`
                      : `average across ${summary.remainingUngradedLabels.length} remaining items${
                          remainingListPreview ? ` (${remainingListPreview})` : ''
                        }`}{' '}
                    to hit grade <strong>{summary.targetGradeLabel}</strong> (
                    {formatGradeNumber(summary.targetMinPercent ?? 0)}%).
                  </span>
                ) : (
                  <span>
                    Set a final grade equation to calculate the minimum score
                    needed for grade <strong>{summary.targetGradeLabel}</strong>.
                  </span>
                )}
              </div>
            )}
            {targetError && (
              <p className="form-error" role="alert">
                {targetError}
              </p>
            )}
          </div>
        </div>

        {/* Signature Requirement Column */}
        <div className="card-soft uni-grading-panel">
          <div className="uni-grading-panel-top">
            <div>
              <div className="uni-signature-title-row">
                <strong className="row-title">Signature Requirement</strong>
                <span className={`uni-status-pill ${sigBadge.toneClass}`}>
                  {sigBadge.label}
                </span>
              </div>
              <p className="meta-text mono-num">
                {signature && signature.totalCount > 0
                  ? `${signature.passedCount}/${signature.totalCount} passed${
                      signature.failedCount > 0
                        ? ` · ${signature.failedCount} failed`
                        : ''
                    }${
                      signature.pendingCount > 0
                        ? ` · ${signature.pendingCount} pending`
                        : ''
                    }`
                  : 'Tracks all required attendance & graded items (except Final Exam by default).'}
              </p>
            </div>
            {signature && signature.checks.length > 4 && (
              <button
                type="button"
                className="btn btn-ghost btn-compact"
                aria-expanded={signatureExpanded}
                onClick={() => setSignatureExpanded((v) => !v)}
              >
                {signatureExpanded ? 'Hide' : 'Details'}
              </button>
            )}
          </div>

          {signature && signature.checks.length > 0 && (
            <div className="uni-signature-checks">
              {(signatureExpanded
                ? signature.checks
                : signature.checks.slice(0, 4)
              ).map((check, idx) => (
                <div
                  key={`${check.kind}-${check.activityId}-${check.itemId ?? idx}`}
                  className={`uni-signature-check-row is-${check.status}`}
                >
                  <span
                    className={`uni-sig-dot is-${check.status}`}
                    aria-hidden="true"
                  />
                  <span className="uni-sig-label">{check.label}</span>
                  <span className="meta-text mono-num uni-sig-detail">
                    {check.detail}
                  </span>
                </div>
              ))}
              {!signatureExpanded && signature.checks.length > 4 && (
                <button
                  type="button"
                  className="uni-inline-link meta-text"
                  onClick={() => setSignatureExpanded(true)}
                >
                  Show all {signature.checks.length} signature requirements…
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
