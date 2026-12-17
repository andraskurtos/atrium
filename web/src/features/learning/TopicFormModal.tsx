import { useState, type FormEvent } from 'react';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import { DialogHeader } from '../../shared/components/DialogHeader';
import { FormField } from '../../shared/components/FormField';
import { FormFooter } from '../../shared/components/FormFooter';
import { FormGrid } from '../../shared/components/FormGrid';
import type {
  LearningCurriculumDetail,
  LearningTopic,
  LearningTopicStatus,
  TopicExternalLink,
} from '../../types/atrium';
import {
  createLearningTopic,
  updateLearningTopic,
} from './learningClient';
import { sanitizeExternalUrl } from './learningHelpers';

interface TopicFormModalProps {
  curriculum: LearningCurriculumDetail | null;
  topic: LearningTopic | null;
  targetModuleId: string;
  onClose: () => void;
  onSaved: (result: {
    title: string;
    created: boolean;
  }) => void | Promise<void>;
}

export function TopicFormModal({
  curriculum,
  topic,
  targetModuleId: initialTargetModuleId,
  onClose,
  onSaved,
}: TopicFormModalProps) {
  const { dialogRef, dialogProps } = useNativeDialog({
    isOpen: true,
    onClose,
  });

  const initialModule = curriculum?.modules.find(
    (m) => m.id === initialTargetModuleId,
  );
  const [topicTargetModuleId, setTopicTargetModuleId] = useState(
    initialTargetModuleId,
  );
  const [topicTitle, setTopicTitle] = useState(topic ? topic.title : '');
  const [topicDescription, setTopicDescription] = useState(
    topic ? topic.description ?? '' : '',
  );
  const [topicSortOrder, setTopicSortOrder] = useState(
    topic
      ? String(topic.sortOrder)
      : String((initialModule?.topics.length ?? 0) + 1),
  );
  const [topicStatus, setTopicStatus] = useState<LearningTopicStatus>(
    topic ? topic.status : 'not_started',
  );
  const [topicTargetMastery, setTopicTargetMastery] = useState(
    topic ? String(topic.targetMasteryPercent) : '80',
  );
  const [topicPrerequisiteIds, setTopicPrerequisiteIds] = useState<string[]>(
    topic ? topic.prerequisiteTopicIds ?? [] : [],
  );
  const [topicLinks, setTopicLinks] = useState<TopicExternalLink[]>(
    topic
      ? (topic.externalLinks ?? []).map((link) => ({
          title: link.title,
          url: link.url,
        }))
      : [],
  );
  const { saving, error, setError, clearError, run } = useSubmitAction();

  const allCurriculumTopics =
    curriculum?.modules.flatMap((m) => m.topics) ?? [];

  const handleTogglePrerequisite = (topicId: string) => {
    setTopicPrerequisiteIds((prev) =>
      prev.includes(topicId)
        ? prev.filter((id) => id !== topicId)
        : [...prev, topicId],
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!curriculum) return;
    clearError();

    const trimmedTitle = topicTitle.trim();
    if (!trimmedTitle) {
      setError('Topic title is required.');
      return;
    }

    let parsedOrder: number | null = null;
    if (topicSortOrder.trim()) {
      const n = Number.parseInt(topicSortOrder.trim(), 10);
      if (!Number.isFinite(n) || n < 0 || n > 10_000) {
        setError('Order must be an integer between 0 and 10000.');
        return;
      }
      parsedOrder = n;
    }

    const parsedTarget = Number.parseInt(topicTargetMastery.trim() || '80', 10);
    if (!Number.isFinite(parsedTarget) || parsedTarget < 0 || parsedTarget > 100) {
      setError('Target mastery must be between 0 and 100%.');
      return;
    }

    const cleanedLinks: TopicExternalLink[] = [];
    for (const row of topicLinks) {
      const rawUrl = row.url.trim();
      const rawTitle = row.title.trim();
      if (!rawUrl && !rawTitle) continue;
      const safeUrl = sanitizeExternalUrl(rawUrl);
      if (!safeUrl) {
        setError('External links must use a valid http:// or https:// URL.');
        return;
      }
      cleanedLinks.push({
        title: rawTitle || new URL(safeUrl).hostname,
        url: safeUrl,
      });
    }

    await run(async () => {
      if (topic) {
        await updateLearningTopic(topic.id, {
          title: trimmedTitle,
          description: topicDescription.trim() || null,
          sortOrder: parsedOrder,
          status: topicStatus,
          targetMasteryPercent: parsedTarget,
          prerequisiteTopicIds: topicPrerequisiteIds,
          externalLinks: cleanedLinks,
          moduleId:
            topicTargetModuleId !== topic.moduleId
              ? topicTargetModuleId
              : undefined,
        });
        await onSaved({ title: trimmedTitle, created: false });
      } else {
        await createLearningTopic(topicTargetModuleId, {
          title: trimmedTitle,
          description: topicDescription.trim() || null,
          sortOrder: parsedOrder,
          status: topicStatus,
          targetMasteryPercent: parsedTarget,
          prerequisiteTopicIds: topicPrerequisiteIds,
          externalLinks: cleanedLinks,
        });
        await onSaved({ title: trimmedTitle, created: true });
      }
    }, 'Could not save topic.');
  };

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog"
      aria-labelledby="learn-topic-dialog-title"
      {...dialogProps}
    >
      <DialogHeader
        titleId="learn-topic-dialog-title"
        kicker="Learning Topic"
        title={topic ? 'Edit topic' : 'Add topic'}
        onClose={onClose}
        closeLabel="Close dialog"
      />

      <form className="uni-form" onSubmit={handleSubmit}>
        <FormField
          htmlFor="learn-topic-title"
          label="Topic Title *"
          rootAs="label"
          className="field-group"
        >
          <input
            id="learn-topic-title"
            type="text"
            className="input-control"
            value={topicTitle}
            onChange={(e) => setTopicTitle(e.target.value)}
            placeholder="e.g. Raft Leader Election"
            required
          />
        </FormField>

        <FormGrid>
          <FormField
            htmlFor="learn-topic-status"
            label="Status"
            rootAs="label"
            className="field-group"
          >
            <select
              id="learn-topic-status"
              className="input-control"
              value={topicStatus}
              onChange={(e) =>
                setTopicStatus(e.target.value as LearningTopicStatus)
              }
            >
              <option value="not_started">Not Started</option>
              <option value="learning">Learning</option>
              <option value="mastered">Mastered</option>
            </select>
          </FormField>

          <FormField
            htmlFor="learn-topic-target-mastery"
            label="Target Mastery %"
            rootAs="label"
            className="field-group"
          >
            <input
              id="learn-topic-target-mastery"
              type="number"
              min="0"
              max="100"
              className="input-control mono-num"
              value={topicTargetMastery}
              onChange={(e) => setTopicTargetMastery(e.target.value)}
            />
          </FormField>
        </FormGrid>

        <FormGrid>
          <FormField
            htmlFor="learn-topic-sort-order"
            label="Sort Order"
            rootAs="label"
            className="field-group"
          >
            <input
              id="learn-topic-sort-order"
              type="number"
              min="0"
              max="10000"
              className="input-control mono-num"
              value={topicSortOrder}
              onChange={(e) => setTopicSortOrder(e.target.value)}
            />
          </FormField>

          {topic && curriculum && (
            <FormField
              htmlFor="learn-topic-module"
              label="Module"
              rootAs="label"
              className="field-group"
            >
              <select
                id="learn-topic-module"
                className="input-control"
                value={topicTargetModuleId}
                onChange={(e) => setTopicTargetModuleId(e.target.value)}
              >
                {curriculum.modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
            </FormField>
          )}
        </FormGrid>

        <FormField
          htmlFor="learn-topic-description"
          label="Description (optional)"
          rootAs="label"
          className="field-group"
        >
          <textarea
            id="learn-topic-description"
            className="input-control uni-textarea"
            rows={2}
            value={topicDescription}
            onChange={(e) => setTopicDescription(e.target.value)}
            placeholder="Core ideas, exercises, or mastery criteria…"
          />
        </FormField>

        {allCurriculumTopics.some((t) => t.id !== topic?.id) && (
          <FormField
            label="Prerequisites"
            labelAs="span"
            bare
            className="field-group"
          >
            <div className="learn-prereq-checklist">
              {allCurriculumTopics
                .filter((t) => t.id !== topic?.id)
                .map((candidate) => (
                  <label
                    key={candidate.id}
                    className="learn-prereq-checkbox"
                  >
                    <input
                      type="checkbox"
                      checked={topicPrerequisiteIds.includes(candidate.id)}
                      onChange={() => handleTogglePrerequisite(candidate.id)}
                    />
                    <span>{candidate.title}</span>
                  </label>
                ))}
            </div>
          </FormField>
        )}

        <FormField
          label="External Links"
          labelAs="span"
          bare
          className="field-group"
          labelRowClassName="learn-links-modal-head"
          action={
            <button
              type="button"
              className="btn btn-ghost btn-xs"
              onClick={() =>
                setTopicLinks((prev) => [...prev, { title: '', url: '' }])
              }
            >
              + Add link
            </button>
          }
        >
          {topicLinks.length > 0 && (
            <div className="stack-xs">
              {topicLinks.map((row, idx) => (
                <div key={idx} className="learn-link-editor-row">
                  <input
                    type="text"
                    className="input-control"
                    placeholder="Label"
                    value={row.title}
                    onChange={(e) =>
                      setTopicLinks((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, title: e.target.value } : item,
                        ),
                      )
                    }
                  />
                  <input
                    type="url"
                    className="input-control"
                    placeholder="https://…"
                    value={row.url}
                    onChange={(e) =>
                      setTopicLinks((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, url: e.target.value } : item,
                        ),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon-sm uni-danger-text"
                    aria-label="Remove link"
                    onClick={() =>
                      setTopicLinks((prev) =>
                        prev.filter((_, i) => i !== idx),
                      )
                    }
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          )}
        </FormField>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <FormFooter
          className="uni-dialog-footer"
          submitLabel={topic ? 'Save changes' : 'Add topic'}
          savingLabel="Saving…"
          saving={saving}
        >
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onClose}
          >
            Cancel
          </button>
        </FormFooter>
      </form>
    </dialog>
  );
}
