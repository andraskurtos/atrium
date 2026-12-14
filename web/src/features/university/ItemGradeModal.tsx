import { useEffect, useRef, useState, type FormEvent } from 'react';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import {
  DEFAULT_PASSING_GRADE_PERCENT,
  formatGradeNumber,
  getActivityDisplayTitle,
  type UpdateItemGradeInput,
} from './universityClient';
import type {
  UniversityActivityItem,
  UniversityCourseActivity,
} from '../../types/atrium';
import { CloseIcon } from '../../shared/components/Icons';

interface ItemGradeModalProps {
  open: boolean;
  item: UniversityActivityItem | null;
  activity: UniversityCourseActivity | null;
  onClose: () => void;
  onSave: (itemId: string, input: UpdateItemGradeInput) => Promise<void>;
}

export function ItemGradeModal({
  open,
  item,
  activity,
  onClose,
  onSave,
}: ItemGradeModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [mode, setMode] = useState<'percent' | 'score'>('percent');
  const [gradePercent, setGradePercent] = useState('');
  const [gradeScore, setGradeScore] = useState('');
  const [gradeMaxScore, setGradeMaxScore] = useState('');
  const [passingGrade, setPassingGrade] = useState('');
  const [signatureMode, setSignatureMode] = useState<'inherit' | 'yes' | 'no'>(
    'inherit',
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !item) return;
    if (
      item.gradeScore !== undefined &&
      item.gradeScore !== null &&
      item.gradeMaxScore !== undefined &&
      item.gradeMaxScore !== null
    ) {
      setMode('score');
      setGradeScore(String(item.gradeScore));
      setGradeMaxScore(String(item.gradeMaxScore));
      setGradePercent('');
    } else {
      setMode('percent');
      setGradePercent(
        item.gradePercent !== undefined && item.gradePercent !== null
          ? String(item.gradePercent)
          : '',
      );
      setGradeScore('');
      setGradeMaxScore('');
    }
    setPassingGrade(
      item.passingGradePercent !== undefined && item.passingGradePercent !== null
        ? String(item.passingGradePercent)
        : '',
    );
    setSignatureMode(
      item.requiredForSignature === true
        ? 'yes'
        : item.requiredForSignature === false
          ? 'no'
          : 'inherit',
    );
    setError(null);
  }, [open, item]);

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
  }, [open, item, activity]);

  if (!item || !activity) return null;

  const inheritedPassing =
    activity.defaultPassingGradePercent ?? DEFAULT_PASSING_GRADE_PERCENT;
  const inheritedSignature = activity.requiredForSignature ?? activity.activityType !== 'exam';

  const previewPercent = (() => {
    if (mode === 'score') {
      const s = Number(gradeScore);
      const m = Number(gradeMaxScore);
      if (gradeScore.trim() && gradeMaxScore.trim() && Number.isFinite(s) && Number.isFinite(m) && m > 0) {
        return Math.round((s / m) * 10000) / 100;
      }
      return null;
    }
    const p = Number(gradePercent);
    if (gradePercent.trim() && Number.isFinite(p)) {
      return Math.round(p * 100) / 100;
    }
    return null;
  })();

  const effectivePassing = passingGrade.trim()
    ? Number(passingGrade)
    : inheritedPassing;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const payload: UpdateItemGradeInput = {};

    if (mode === 'percent') {
      if (!gradePercent.trim()) {
        payload.clearGrade = true;
      } else {
        const p = Number(gradePercent);
        if (!Number.isFinite(p) || p < 0 || p > 1000) {
          setError('Percentage must be between 0 and 1000.');
          return;
        }
        payload.gradePercent = p;
      }
    } else {
      if (!gradeScore.trim() && !gradeMaxScore.trim()) {
        payload.clearGrade = true;
      } else {
        const s = Number(gradeScore);
        const m = Number(gradeMaxScore);
        if (!gradeScore.trim() || !gradeMaxScore.trim() || !Number.isFinite(s) || !Number.isFinite(m)) {
          setError('Enter both score and max score.');
          return;
        }
        if (s < 0 || s > 999999.99 || m <= 0 || m > 999999.99) {
          setError('Score must be 0–999999.99 and max score must be > 0 and ≤ 999999.99.');
          return;
        }
        payload.gradeScore = s;
        payload.gradeMaxScore = m;
      }
    }

    if (!passingGrade.trim()) {
      payload.clearPassingGrade = true;
    } else {
      const pg = Number(passingGrade);
      if (!Number.isFinite(pg) || pg < 0 || pg > 100) {
        setError('Passing grade must be between 0 and 100%.');
        return;
      }
      payload.passingGradePercent = pg;
    }

    if (signatureMode === 'inherit') {
      payload.clearSignatureOverride = true;
    } else {
      payload.requiredForSignature = signatureMode === 'yes';
    }

    setSaving(true);
    try {
      await onSave(item.id, payload);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save grade.');
    } finally {
      setSaving(false);
    }
  };

  const handleClearGrade = async () => {
    setSaving(true);
    setError(null);
    try {
      await onSave(item.id, { clearGrade: true });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to clear grade.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog"
      onClose={onClose}
      aria-labelledby="uni-item-grade-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
    >
      <div className="dialog-header">
        <div>
          <p className="kicker">{getActivityDisplayTitle(activity)}</p>
          <h2 id="uni-item-grade-dialog-title" className="dialog-title">
            Grade: {item.title}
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
        <div
          className="uni-grade-mode-toggle"
          role="group"
          aria-label="Grade input mode"
        >
          <button
            type="button"
            className={`uni-seg-btn ${mode === 'percent' ? 'is-active' : ''}`}
            aria-pressed={mode === 'percent'}
            onClick={() => setMode('percent')}
          >
            Percentage (%)
          </button>
          <button
            type="button"
            className={`uni-seg-btn ${mode === 'score' ? 'is-active' : ''}`}
            aria-pressed={mode === 'score'}
            onClick={() => setMode('score')}
          >
            Score / Max
          </button>
        </div>

        {mode === 'percent' ? (
          <label className="field-group">
            <span className="field-label">Grade (%)</span>
            <input
              type="number"
              min="0"
              max="1000"
              step="any"
              className="input-control mono-num"
              value={gradePercent}
              onChange={(e) => setGradePercent(e.target.value)}
              placeholder="e.g. 78.5"
              autoFocus
            />
          </label>
        ) : (
          <div className="uni-form-grid-2">
            <label className="field-group">
              <span className="field-label">Score</span>
              <input
                type="number"
                min="0"
                max="999999.99"
                step="any"
                className="input-control mono-num"
                value={gradeScore}
                onChange={(e) => setGradeScore(e.target.value)}
                placeholder="e.g. 18"
                autoFocus
              />
            </label>
            <label className="field-group">
              <span className="field-label">Max score</span>
              <input
                type="number"
                min="0.01"
                max="999999.99"
                step="any"
                className="input-control mono-num"
                value={gradeMaxScore}
                onChange={(e) => setGradeMaxScore(e.target.value)}
                placeholder="e.g. 25"
              />
            </label>
          </div>
        )}

        {previewPercent !== null && Number.isFinite(effectivePassing) && (
          <div
            className={`uni-grade-callout ${
              previewPercent >= effectivePassing ? 'is-ok' : 'is-danger'
            }`}
          >
            <strong className="mono-num">
              {formatGradeNumber(previewPercent)}%
            </strong>{' '}
            —{' '}
            {previewPercent >= effectivePassing
              ? `Passed (min ${formatGradeNumber(effectivePassing)}%)`
              : `Below passing grade (min ${formatGradeNumber(effectivePassing)}%)`}
          </div>
        )}

        <div className="uni-form-grid-2">
          <label className="field-group">
            <span className="field-label">
              Passing grade % (default {formatGradeNumber(inheritedPassing)}%)
            </span>
            <input
              type="number"
              min="0"
              max="100"
              step="any"
              className="input-control mono-num"
              value={passingGrade}
              onChange={(e) => setPassingGrade(e.target.value)}
              placeholder={String(inheritedPassing)}
            />
          </label>

          <label className="field-group">
            <span className="field-label">Required for signature</span>
            <select
              className="input-control"
              value={signatureMode}
              onChange={(e) =>
                setSignatureMode(e.target.value as 'inherit' | 'yes' | 'no')
              }
            >
              <option value="inherit">
                Default ({inheritedSignature ? 'Required' : 'Not required'})
              </option>
              <option value="yes">Required</option>
              <option value="no">Not required</option>
            </select>
          </label>
        </div>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <div className="uni-dialog-footer">
          {item.effectiveGradePercent !== null &&
            item.effectiveGradePercent !== undefined && (
              <button
                type="button"
                className="btn btn-ghost uni-danger-text"
                disabled={saving}
                onClick={() => void handleClearGrade()}
              >
                Clear grade
              </button>
            )}
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving…' : 'Save grade'}
          </button>
        </div>
      </form>
    </dialog>
  );
}
