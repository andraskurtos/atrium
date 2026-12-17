import { useState, type FormEvent } from 'react';
import { CALENDAR_COLOR_PALETTE } from '../calendar/calendarClient';
import { useNativeDialog } from '../../shared/hooks/useNativeDialog';
import { useSubmitAction } from '../../shared/hooks/useSubmitAction';
import { DialogHeader } from '../../shared/components/DialogHeader';
import { FormField } from '../../shared/components/FormField';
import { FormFooter } from '../../shared/components/FormFooter';
import { FormGrid } from '../../shared/components/FormGrid';
import type {
  UniversityCourse,
  UniversityCourseStatus,
} from '../../types/atrium';
import type { CreateCourseInput, UpdateCourseInput } from './universityClient';

interface CourseFormModalProps {
  course: UniversityCourse | null;
  semesters: string[];
  defaultSemester: string;
  defaultColor: string;
  onCreateCourse: (input: CreateCourseInput) => Promise<UniversityCourse>;
  onUpdateCourse: (
    courseId: string,
    input: UpdateCourseInput,
  ) => Promise<UniversityCourse>;
  onClose: () => void;
  onSaved: (result: { course: UniversityCourse; created: boolean }) => void;
}

export function CourseFormModal({
  course,
  semesters,
  defaultSemester,
  defaultColor,
  onCreateCourse,
  onUpdateCourse,
  onClose,
  onSaved,
}: CourseFormModalProps) {
  const { dialogRef, dialogProps } = useNativeDialog({
    isOpen: true,
    onClose,
  });

  const [courseName, setCourseName] = useState(course ? course.name : '');
  const [courseCode, setCourseCode] = useState(course ? course.code ?? '' : '');
  const [courseSemester, setCourseSemester] = useState(
    course ? course.semester ?? '' : defaultSemester,
  );
  const [courseInstructor, setCourseInstructor] = useState(
    course ? course.instructor ?? '' : '',
  );
  const [courseCredits, setCourseCredits] = useState(
    course && course.credits !== null ? String(course.credits) : '',
  );
  const [courseTargetMastery, setCourseTargetMastery] = useState(
    course &&
      course.targetMasteryPercent !== undefined &&
      course.targetMasteryPercent !== null
      ? String(course.targetMasteryPercent)
      : '',
  );
  const [courseColor, setCourseColor] = useState<string>(
    course ? course.color : defaultColor,
  );
  const [courseStatus, setCourseStatus] = useState<UniversityCourseStatus>(
    course ? course.status : 'active',
  );
  const [courseDescription, setCourseDescription] = useState(
    course ? course.description ?? '' : '',
  );
  const { saving, error, setError, clearError, run } = useSubmitAction();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearError();
    const trimmedName = courseName.trim();
    if (!trimmedName) {
      setError('Course name is required.');
      return;
    }

    let parsedCredits: number | null = null;
    if (courseCredits.trim()) {
      const val = Number(courseCredits.trim());
      if (!Number.isFinite(val) || val < 0 || val > 100) {
        setError('Credits must be a number between 0 and 100.');
        return;
      }
      parsedCredits = val;
    }

    let parsedTargetMastery: number | null = null;
    if (courseTargetMastery.trim()) {
      const parsed = Number.parseInt(courseTargetMastery.trim(), 10);
      if (
        !Number.isFinite(parsed) ||
        String(parsed) !== courseTargetMastery.trim() ||
        parsed < 0 ||
        parsed > 100
      ) {
        setError(
          'Target mastery must be a whole percentage from 0 to 100.',
        );
        return;
      }
      parsedTargetMastery = parsed;
    }

    const basePayload = {
      name: trimmedName,
      code: courseCode.trim() || null,
      semester: courseSemester.trim() || null,
      instructor: courseInstructor.trim() || null,
      credits: parsedCredits,
      color: courseColor,
      status: courseStatus,
      description: courseDescription.trim() || null,
      targetMasteryPercent: parsedTargetMastery,
    };

    await run(async () => {
      if (course) {
        const updated = await onUpdateCourse(course.id, {
          ...basePayload,
          clearTargetMasteryPercent:
            parsedTargetMastery === null &&
            course.targetMasteryPercent !== null &&
            course.targetMasteryPercent !== undefined,
        });
        onSaved({ course: updated, created: false });
      } else {
        const created = await onCreateCourse(basePayload);
        onSaved({ course: created, created: true });
      }
    }, 'Could not save course.');
  };

  return (
    <dialog
      ref={dialogRef}
      className="atrium-dialog"
      aria-labelledby="uni-course-dialog-title"
      {...dialogProps}
    >
      <DialogHeader
        titleId="uni-course-dialog-title"
        kicker="University Course"
        title={course ? 'Edit course' : 'New course'}
        onClose={onClose}
        closeLabel="Close dialog"
        closeButtonClassName="btn btn-ghost btn-icon"
      />

      <form className="uni-form" onSubmit={handleSubmit}>
        <FormField
          htmlFor="uni-course-name"
          label="Course name *"
          rootAs="label"
          className="field-group"
        >
          <input
            id="uni-course-name"
            type="text"
            className="input-control"
            value={courseName}
            onChange={(e) => setCourseName(e.target.value)}
            placeholder="e.g. Algorithms & Data Structures"
            maxLength={140}
            required
          />
        </FormField>

        <FormGrid className="uni-form-grid-2">
          <FormField
            htmlFor="uni-course-code"
            label="Course code (optional)"
            rootAs="label"
            className="field-group"
          >
            <input
              id="uni-course-code"
              type="text"
              className="input-control"
              value={courseCode}
              onChange={(e) => setCourseCode(e.target.value)}
              placeholder="e.g. CS-201"
              maxLength={32}
            />
          </FormField>

          <FormField
            htmlFor="uni-course-semester"
            label="Semester / Term (optional)"
            rootAs="label"
            className="field-group"
          >
            <input
              id="uni-course-semester"
              type="text"
              list="uni-semester-suggestions"
              className="input-control"
              value={courseSemester}
              onChange={(e) => setCourseSemester(e.target.value)}
              placeholder="e.g. 2026/27 Fall"
              maxLength={64}
            />
            <datalist id="uni-semester-suggestions">
              {semesters.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </FormField>
        </FormGrid>

        <FormGrid columns={3} className="uni-form-grid-3">
          <FormField
            htmlFor="uni-course-instructor"
            label="Instructor (optional)"
            rootAs="label"
            className="field-group"
          >
            <input
              id="uni-course-instructor"
              type="text"
              className="input-control"
              value={courseInstructor}
              onChange={(e) => setCourseInstructor(e.target.value)}
              placeholder="Prof. Name"
              maxLength={120}
            />
          </FormField>

          <FormField
            htmlFor="uni-course-credits"
            label="Credits (optional)"
            rootAs="label"
            className="field-group"
          >
            <input
              id="uni-course-credits"
              type="number"
              step="0.5"
              min="0"
              max="100"
              className="input-control mono-num"
              value={courseCredits}
              onChange={(e) => setCourseCredits(e.target.value)}
              placeholder="5"
            />
          </FormField>

          <FormField
            htmlFor="uni-course-status"
            label="Status"
            rootAs="label"
            className="field-group"
          >
            <select
              id="uni-course-status"
              className="input-control"
              value={courseStatus}
              onChange={(e) =>
                setCourseStatus(e.target.value as UniversityCourseStatus)
              }
            >
              <option value="active">Active</option>
              <option value="completed">Completed</option>
              <option value="archived">Archived</option>
            </select>
          </FormField>
        </FormGrid>

        <FormField
          htmlFor="uni-course-target-mastery"
          label="Target mastery % (optional, defaults to 80%)"
          rootAs="label"
          className="field-group"
        >
          <input
            id="uni-course-target-mastery"
            type="number"
            min="0"
            max="100"
            step="1"
            className="input-control mono-num"
            value={courseTargetMastery}
            onChange={(e) => setCourseTargetMastery(e.target.value)}
            placeholder="80"
          />
        </FormField>

        <FormField label="Color" labelAs="span" bare className="field-group">
          <div className="uni-color-swatches">
            {CALENDAR_COLOR_PALETTE.map((hex) => (
              <button
                key={hex}
                type="button"
                className={`uni-color-swatch ${
                  courseColor.toLowerCase() === hex ? 'is-selected' : ''
                }`}
                style={{ backgroundColor: hex }}
                aria-label={`Select color ${hex}`}
                aria-pressed={courseColor.toLowerCase() === hex}
                onClick={() => setCourseColor(hex)}
              />
            ))}
          </div>
        </FormField>

        <FormField
          htmlFor="uni-course-description"
          label="Description (optional)"
          rootAs="label"
          className="field-group"
        >
          <textarea
            id="uni-course-description"
            className="input-control uni-textarea"
            rows={3}
            value={courseDescription}
            onChange={(e) => setCourseDescription(e.target.value)}
            placeholder="Course notes, grading policy, syllabus overview, links…"
          />
        </FormField>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <FormFooter
          className="uni-dialog-footer"
          submitLabel={course ? 'Save changes' : 'Create course'}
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
