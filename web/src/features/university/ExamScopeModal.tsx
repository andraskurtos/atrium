import { useEffect, useRef, useState } from 'react';
import {
  getExamScopeConfig,
  updateExamScopeConfig,
} from '../learning/learningClient';
import { attachClosedByFallback } from '../../shared/lib/dialogDismiss';
import type { ExamScopeConfig } from '../../types/learning';

interface ExamScopeModalProps {
  examItemId: string | null;
  onClose: () => void;
  onSaved: () => void;
}

export function ExamScopeModal({
  examItemId,
  onClose,
  onSaved,
}: ExamScopeModalProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [config, setConfig] = useState<ExamScopeConfig | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [useCustomScope, setUseCustomScope] = useState(false);
  const [targetInput, setTargetInput] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (examItemId) {
      if (!dialog.open) {
        dialog.showModal();
      }
      const detach = attachClosedByFallback(dialog, onClose);
      return detach;
    }

    if (dialog.open) {
      dialog.close();
    }
    return undefined;
  }, [examItemId, onClose]);

  useEffect(() => {
    if (!examItemId) {
      setConfig(null);
      setError(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(null);

    void getExamScopeConfig(examItemId)
      .then((data) => {
        if (cancelled) return;
        setConfig(data);
        setSelectedIds(new Set(data.resolvedScopeItemIds));
        setUseCustomScope(data.hasCustomScope);
        setTargetInput(
          data.examTargetMasteryPercent !== null
            ? String(data.examTargetMasteryPercent)
            : '',
        );
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : 'Failed to load exam scope.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [examItemId]);

  if (!examItemId) {
    return null;
  }

  function toggleItem(itemId: string) {
    setUseCustomScope(true);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  }

  function handleResetDefaultScope() {
    if (!config) return;
    setUseCustomScope(false);
    setSelectedIds(
      new Set(
        config.availableItems
          .filter((item) => item.isInDefaultScope)
          .map((item) => item.itemId),
      ),
    );
  }

  async function handleSave() {
    if (!examItemId || !config) return;
    setSaving(true);
    setError(null);

    const trimmedTarget = targetInput.trim();
    let parsedTarget: number | null = null;
    if (trimmedTarget !== '') {
      const num = Number.parseInt(trimmedTarget, 10);
      if (!Number.isFinite(num) || num < 1 || num > 100) {
        setError('Target mastery must be a whole number between 1 and 100.');
        setSaving(false);
        return;
      }
      parsedTarget = num;
    }

    try {
      const updated = await updateExamScopeConfig(examItemId, {
        resetScopeToDefault: !useCustomScope,
        scopeItemIds: useCustomScope ? Array.from(selectedIds) : null,
        clearTargetMasteryPercent: parsedTarget === null,
        targetMasteryPercent: parsedTarget,
      });
      setConfig(updated);
      onSaved();
      onClose();
    } catch (err: unknown) {
      setError(
        err instanceof Error ? err.message : 'Failed to save exam scope.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="modal-dialog uni-exam-scope-dialog"
      closedby="any"
      onClose={onClose}
    >
      <div className="modal-header">
        <div>
          <h2 className="modal-title">
            {config ? `Exam Scope · ${config.examTitle}` : 'Exam Scope'}
          </h2>
          {config && (
            <p className="meta-text">
              {config.examActivityType === 'exam'
                ? 'Final exam defaults to all preceding course sessions.'
                : 'Midterm defaults to sessions since the previous midterm.'}
            </p>
          )}
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-compact"
          onClick={onClose}
          aria-label="Close exam scope dialog"
        >
          ✕
        </button>
      </div>

      <div className="modal-body uni-exam-scope-body">
        {loading && <p className="meta-text">Loading exam scope…</p>}
        {error && <p className="form-error">{error}</p>}

        {config && !loading && (
          <>
            <div className="uni-exam-scope-summary">
              <div className="uni-exam-scope-stat">
                <span className="meta-text">Current Mastery</span>
                <strong className="mono-num">
                  {config.currentAverageMasteryPercent !== null
                    ? `${Math.round(config.currentAverageMasteryPercent)}%`
                    : '—'}
                </strong>
              </div>
              <div className="uni-exam-scope-stat">
                <span className="meta-text">Projected on Exam Day</span>
                <strong className="mono-num">
                  {config.projectedAverageMasteryPercent !== null
                    ? `${Math.round(config.projectedAverageMasteryPercent)}%`
                    : '—'}
                </strong>
              </div>
              <div className="uni-exam-scope-stat">
                <span className="meta-text">Target</span>
                <strong className="mono-num">
                  {config.effectiveTargetMasteryPercent}%
                </strong>
              </div>
            </div>

            <div className="form-field">
              <label htmlFor="exam-scope-target-input" className="field-label">
                Exam Target Mastery % (optional override)
              </label>
              <div className="uni-exam-scope-target-row">
                <input
                  id="exam-scope-target-input"
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  className="text-input"
                  placeholder={`Inherit course target (${config.courseTargetMasteryPercent}%)`}
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                />
                {targetInput.trim() !== '' && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-compact"
                    onClick={() => setTargetInput('')}
                  >
                    Inherit ({config.courseTargetMasteryPercent}%)
                  </button>
                )}
              </div>
            </div>

            <div className="uni-exam-scope-list-head">
              <span className="field-label">
                Covered Sessions ({selectedIds.size} of{' '}
                {config.availableItems.length})
              </span>
              {useCustomScope && (
                <button
                  type="button"
                  className="btn btn-ghost btn-compact"
                  onClick={handleResetDefaultScope}
                >
                  Reset to Default Scope
                </button>
              )}
            </div>

            {config.availableItems.length === 0 ? (
              <p className="meta-text">
                No lecture, practice, or laboratory sessions in this course yet.
              </p>
            ) : (
              <div className="uni-exam-scope-checklist">
                {config.availableItems.map((item) => {
                  const checked = selectedIds.has(item.itemId);
                  return (
                    <label
                      key={item.itemId}
                      className="uni-exam-scope-check-row"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleItem(item.itemId)}
                      />
                      <span className="uni-exam-scope-check-title">
                        {item.title}
                      </span>
                      <span className="pill-neutral">{item.activityType}</span>
                    </label>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      <div className="modal-footer">
        <button
          type="button"
          className="btn btn-ghost"
          onClick={onClose}
          disabled={saving}
        >
          Cancel
        </button>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void handleSave()}
          disabled={saving || loading || !config}
        >
          {saving ? 'Saving…' : 'Save Exam Scope'}
        </button>
      </div>
    </dialog>
  );
}
