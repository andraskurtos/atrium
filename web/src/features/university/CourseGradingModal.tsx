import { useEffect, useRef, useState, type FormEvent } from 'react';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import {
  DEFAULT_HUNGARIAN_GRADE_SCALE,
  formatGradeNumber,
  getActivityDisplayTitle,
  type UpdateCourseGradingInput,
} from './universityClient';
import type { GradeScaleBand, UniversityCourse } from '../../types/atrium';
import { CloseIcon, PlusIcon } from '../../shared/components/Icons';

interface CourseGradingModalProps {
  open: boolean;
  course: UniversityCourse | null;
  onClose: () => void;
  onSave: (courseId: string, input: UpdateCourseGradingInput) => Promise<void>;
}

interface EditableBand {
  id: string;
  label: string;
  minPercent: string;
  isPassing: boolean;
}

function toEditableBands(bands: readonly GradeScaleBand[]): EditableBand[] {
  return bands.map((b, idx) => ({
    id: `band-${idx}-${b.label}`,
    label: b.label,
    minPercent: String(b.minPercent),
    isPassing: b.isPassing,
  }));
}

export function CourseGradingModal({
  open,
  course,
  onClose,
  onSave,
}: CourseGradingModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [equation, setEquation] = useState('');
  const [bands, setBands] = useState<EditableBand[]>(() =>
    toEditableBands(DEFAULT_HUNGARIAN_GRADE_SCALE),
  );
  const [targetGradeLabel, setTargetGradeLabel] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !course) return;
    setEquation(course.finalGradeEquation ?? '');
    const currentScale =
      course.gradeScale && course.gradeScale.length > 0
        ? course.gradeScale
        : course.gradeSummary?.gradeScale &&
            course.gradeSummary.gradeScale.length > 0
          ? course.gradeSummary.gradeScale
          : DEFAULT_HUNGARIAN_GRADE_SCALE;
    setBands(toEditableBands(currentScale));
    setTargetGradeLabel(course.targetGradeLabel ?? '');
    setError(null);
  }, [open, course]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    return attachClosedByFallback(dialog, () => onCloseRef.current());
  }, [open, course]);

  if (!course) return null;

  const formatActivityToken = (raw: string): string => {
    const trimmed = raw.trim();
    const needsQuotes =
      /[^a-zA-Z0-9_ ]/.test(trimmed) ||
      /^(best|worst|drop)\s+\d/i.test(trimmed);
    return needsQuotes ? `"${trimmed.replace(/"/g, '')}"` : trimmed.toLowerCase();
  };

  const activityTokens = course.activities.map((a) => ({
    id: a.id,
    display: getActivityDisplayTitle(a),
    token: a.title?.trim()
      ? formatActivityToken(a.title)
      : a.activityType === 'laboratory'
        ? 'labs'
        : a.activityType === 'homework_assignment'
          ? 'homework'
          : a.activityType === 'semester_assignment'
            ? 'semester assignment'
            : a.activityType === 'exam'
              ? 'final exam'
              : a.activityType,
  }));

  const insertToken = (snippet: string) => {
    setEquation((prev) => {
      const trimmed = prev.trimEnd();
      if (!trimmed) return snippet;
      const needsSpace = !trimmed.endsWith('(') && !trimmed.endsWith(' ');
      return `${trimmed}${needsSpace ? ' ' : ''}${snippet}`;
    });
  };

  const handleAddBand = () => {
    const maxMin = bands.reduce((acc, b) => {
      const n = Number(b.minPercent);
      return Number.isFinite(n) && n > acc ? n : acc;
    }, 0);
    const nextMin = Math.min(100, maxMin + 10);
    setBands((prev) => [
      ...prev,
      {
        id: `band-${Date.now()}-${prev.length}`,
        label: `Grade ${prev.length + 1}`,
        minPercent: String(nextMin),
        isPassing: nextMin >= 40,
      },
    ]);
  };

  const handleResetHungarian = () => {
    setBands(toEditableBands(DEFAULT_HUNGARIAN_GRADE_SCALE));
    if (
      targetGradeLabel &&
      !DEFAULT_HUNGARIAN_GRADE_SCALE.some(
        (b) => b.label.toLowerCase() === targetGradeLabel.toLowerCase(),
      )
    ) {
      setTargetGradeLabel('');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (bands.length === 0) {
      setError('Add at least one grade to the grade scale.');
      return;
    }

    const parsedScale: GradeScaleBand[] = [];
    for (const band of bands) {
      const label = band.label.trim();
      if (!label) {
        setError('Every grade in the scale must have a name.');
        return;
      }
      const minNum = Number(band.minPercent);
      if (!Number.isFinite(minNum) || minNum < 0 || minNum > 1000) {
        setError(`Invalid minimum percentage for "${label}".`);
        return;
      }
      parsedScale.push({
        label,
        minPercent: minNum,
        isPassing: band.isPassing,
      });
    }

    const trimmedEq = equation.trim();
    const rawTarget = targetGradeLabel.trim();
    const matchedTarget = rawTarget
      ? parsedScale.find(
          (b) => b.label.toLowerCase() === rawTarget.toLowerCase(),
        )?.label ?? ''
      : '';

    setSaving(true);
    try {
      await onSave(course.id, {
        finalGradeEquation: trimmedEq || null,
        clearEquation: !trimmedEq,
        gradeScale: parsedScale,
        targetGradeLabel: matchedTarget || null,
        clearTargetGrade: !matchedTarget,
      });
      onClose();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to save grading settings.',
      );
    } finally {
      setSaving(false);
    }
  };

  const sortedPreview = [...bands]
    .map((b) => ({ ...b, num: Number(b.minPercent) }))
    .sort((a, b) => (Number.isFinite(a.num) ? a.num : 0) - (Number.isFinite(b.num) ? b.num : 0));

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog uni-grading-dialog"
      onClose={onClose}
      aria-labelledby="uni-grading-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-header">
        <div>
          <p className="kicker">{course.code ?? course.name}</p>
          <h2 id="uni-grading-dialog-title" className="dialog-title">
            Course Grading &amp; Scale
          </h2>
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-icon"
          aria-label="Close dialog"
          onClick={onClose}
        >
          <CloseIcon />
        </button>
      </div>

      <form className="uni-form" onSubmit={handleSubmit}>
        <fieldset className="uni-fieldset">
          <legend className="kicker">Final Grade Equation</legend>
          <label className="field-group">
            <span className="field-label">Formula</span>
            <input
              type="text"
              className="input-control mono-num"
              value={equation}
              onChange={(e) => setEquation(e.target.value)}
              placeholder="e.g. sum(best 3 of 5 labs)*0.2 + 0.4*midterm + 0.4*final exam"
              maxLength={1000}
            />
          </label>
          <p className="meta-text">
            Supports <code>+ - * /</code>, percentages (<code>20%</code>),{' '}
            <code>sum(...)</code>, <code>avg(...)</code>, <code>min(...)</code>,{' '}
            <code>max(...)</code>, <code>clamp(x, 0, 100)</code>,{' '}
            <code>best 3 of 5 labs</code>, <code>drop 1 homework</code>.
          </p>

          {activityTokens.length > 0 && (
            <div className="uni-equation-chips">
              <span className="meta-text">Insert activity:</span>
              {activityTokens.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className="btn btn-ghost btn-xs mono-num"
                  onClick={() => insertToken(t.token)}
                >
                  {t.token}
                </button>
              ))}
            </div>
          )}

          <div className="uni-equation-chips">
            <span className="meta-text">Helpers:</span>
            <button
              type="button"
              className="btn btn-ghost btn-xs mono-num"
              onClick={() => insertToken('avg(best 3 of 5 labs)')}
            >
              avg(best 3 of 5 labs)
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-xs mono-num"
              onClick={() => insertToken('sum(best 3 of 5 labs)*0.2')}
            >
              sum(best 3 of 5 labs)*0.2
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-xs mono-num"
              onClick={() => insertToken('0.5*midterm + 0.5*final exam')}
            >
              50/50 midterm + exam
            </button>
          </div>
        </fieldset>

        <fieldset className="uni-fieldset">
          <div className="uni-scale-legend-row">
            <legend className="kicker">Grade Scale</legend>
            <div className="uni-scale-actions">
              <button
                type="button"
                className="btn btn-ghost btn-xs"
                onClick={handleResetHungarian}
              >
                Hungarian 1–5
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-xs"
                onClick={handleAddBand}
              >
                <PlusIcon />
                <span>Add grade</span>
              </button>
            </div>
          </div>

          <div className="uni-scale-list">
            {bands.map((band, index) => {
              const sortedIdx = sortedPreview.findIndex((b) => b.id === band.id);
              const nextBand =
                sortedIdx >= 0 && sortedIdx + 1 < sortedPreview.length
                  ? sortedPreview[sortedIdx + 1]
                  : null;
              const rangeLabel =
                nextBand && Number.isFinite(nextBand.num)
                  ? `< ${formatGradeNumber(nextBand.num)}%`
                  : '+';

              return (
                <div key={band.id} className="uni-scale-row">
                  <input
                    type="text"
                    className="input-control uni-scale-label-input"
                    value={band.label}
                    aria-label={`Grade name ${index + 1}`}
                    placeholder="Grade name"
                    maxLength={64}
                    onChange={(e) => {
                      const nextLabel = e.target.value;
                      if (
                        targetGradeLabel &&
                        targetGradeLabel.toLowerCase() ===
                          band.label.toLowerCase()
                      ) {
                        setTargetGradeLabel(nextLabel);
                      }
                      setBands((prev) =>
                        prev.map((b) =>
                          b.id === band.id ? { ...b, label: nextLabel } : b,
                        ),
                      );
                    }}
                  />
                  <div className="uni-scale-min-wrap">
                    <input
                      type="number"
                      min="0"
                      max="1000"
                      step="any"
                      className="input-control mono-num uni-scale-min-input"
                      value={band.minPercent}
                      aria-label={`Minimum percent for ${band.label}`}
                      onChange={(e) =>
                        setBands((prev) =>
                          prev.map((b) =>
                            b.id === band.id
                              ? { ...b, minPercent: e.target.value }
                              : b,
                          ),
                        )
                      }
                    />
                    <span className="meta-text mono-num">% {rangeLabel}</span>
                  </div>
                  <label className="uni-checkbox-label uni-scale-pass-toggle">
                    <input
                      type="checkbox"
                      checked={band.isPassing}
                      onChange={(e) =>
                        setBands((prev) =>
                          prev.map((b) =>
                            b.id === band.id
                              ? { ...b, isPassing: e.target.checked }
                              : b,
                          ),
                        )
                      }
                    />
                    <span>Pass</span>
                  </label>
                  <button
                    type="button"
                    className="btn btn-ghost btn-xs uni-danger-text"
                    disabled={bands.length <= 1}
                    aria-label={`Remove grade ${band.label}`}
                    onClick={() => {
                      if (
                        targetGradeLabel &&
                        targetGradeLabel.toLowerCase() ===
                          band.label.toLowerCase()
                      ) {
                        setTargetGradeLabel('');
                      }
                      setBands((prev) => prev.filter((b) => b.id !== band.id));
                    }}
                  >
                    ×
                  </button>
                </div>
              );
            })}
          </div>
        </fieldset>

        <label className="field-group">
          <span className="field-label">Target grade (optional)</span>
          <select
            className="input-control"
            value={targetGradeLabel}
            onChange={(e) => setTargetGradeLabel(e.target.value)}
          >
            <option value="">No target set</option>
            {sortedPreview.map((b) => (
              <option key={b.id} value={b.label}>
                {b.label} (min {b.minPercent}%)
              </option>
            ))}
          </select>
        </label>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <div className="uni-dialog-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
          >
            Cancel
          </button>
          <button
            type="submit"
            className="btn btn-primary"
            disabled={saving}
          >
            {saving ? 'Saving…' : 'Save grading'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
