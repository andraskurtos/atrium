import type { UserCalendar } from './calendar';

export type UniversityActivityType =
  | 'lecture'
  | 'practice'
  | 'laboratory'
  | 'homework_assignment'
  | 'semester_assignment'
  | 'midterm'
  | 'exam';

export type UniversityCourseStatus = 'active' | 'completed' | 'archived';

export type UniversityAttendanceStatus =
  | 'pending'
  | 'attended'
  | 'missed'
  | 'excused';

export type AttendanceSummaryStatus =
  | 'not_applicable'
  | 'not_configured'
  | 'no_data'
  | 'met'
  | 'on_track'
  | 'at_risk'
  | 'impossible';

export interface AttendanceSummary {
  supportsAttendance: boolean;
  hasRequirement: boolean;
  attendedCount: number;
  missedCount: number;
  excusedCount: number;
  pendingCount: number;
  totalItemsCount: number;
  effectiveTotalCount: number;
  minAttendanceCount: number | null;
  minAttendancePercent: number | null;
  plannedTotalCount: number | null;
  requiredCount: number | null;
  remainingRequired: number | null;
  remainingOpportunities: number | null;
  maxAllowedMissesLeft: number | null;
  currentRatePercent: number | null;
  recordedRatePercent: number | null;
  status: AttendanceSummaryStatus;
}

export interface GradeScaleBand {
  label: string;
  minPercent: number;
  isPassing: boolean;
}

export type SignatureCheckStatus = 'passed' | 'failed' | 'pending' | 'at_risk';

export interface SignatureCheckItem {
  kind: 'attendance' | 'grade';
  label: string;
  activityId: string;
  itemId: string | null;
  status: SignatureCheckStatus;
  detail: string;
}

export type SignatureStatus =
  | 'earned'
  | 'in_progress'
  | 'at_risk'
  | 'failed'
  | 'not_configured';

export interface SignatureSummary {
  status: SignatureStatus;
  passedCount: number;
  failedCount: number;
  pendingCount: number;
  totalCount: number;
  checks: SignatureCheckItem[];
}

export type TargetGradeStatus =
  | 'not_set'
  | 'achieved'
  | 'achievable'
  | 'impossible'
  | 'no_equation';

export interface CourseGradeSummary {
  hasEquation: boolean;
  equation: string | null;
  equationError: string | null;
  gradeScale: GradeScaleBand[];
  currentPercent: number | null;
  projectedPercent: number | null;
  maxPossiblePercent: number | null;
  currentGrade: GradeScaleBand | null;
  projectedGrade: GradeScaleBand | null;
  maxPossibleGrade: GradeScaleBand | null;
  gradedItemCount: number;
  totalTrackedItemCount: number;
  targetGradeLabel: string | null;
  targetMinPercent: number | null;
  targetStatus: TargetGradeStatus;
  minimumRequiredAveragePercent: number | null;
  remainingUngradedLabels: string[];
  signature: SignatureSummary;
}

export interface UniversityActivityItem {
  id: string;
  activityId: string;
  courseId: string;
  calendarEventId: string | null;
  title: string;
  theme: string | null;
  notes: string | null;
  sequenceNumber: number | null;
  attendanceStatus: UniversityAttendanceStatus;
  startAt: string | null;
  endAt: string | null;
  isAllDay: boolean;
  location: string | null;
  metadataJson: string | null;
  createdAt: string;
  updatedAt: string;
  linkedNoteId?: string | null;
  artifactCount?: number;
  gradePercent?: number | null;
  gradeScore?: number | null;
  gradeMaxScore?: number | null;
  effectiveGradePercent?: number | null;
  passingGradePercent?: number | null;
  effectivePassingGradePercent?: number;
  gradePassed?: boolean | null;
  requiredForSignature?: boolean | null;
  effectiveRequiredForSignature?: boolean;
  isCompleted?: boolean;
  effectiveIsCompleted?: boolean;
}

export interface UniversityCourseActivity {
  id: string;
  courseId: string;
  activityType: UniversityActivityType;
  title: string | null;
  description: string | null;
  defaultLocation: string | null;
  minAttendanceCount: number | null;
  minAttendancePercent: number | null;
  plannedTotalCount: number | null;
  sortOrder: number;
  metadataJson: string | null;
  attendance: AttendanceSummary;
  items: UniversityActivityItem[];
  createdAt: string;
  updatedAt: string;
  requiredForSignature?: boolean;
  defaultPassingGradePercent?: number | null;
}

export interface UniversityCourse {
  id: string;
  name: string;
  code: string | null;
  semester: string | null;
  description: string | null;
  instructor: string | null;
  credits: number | null;
  color: string;
  status: UniversityCourseStatus;
  metadataJson: string | null;
  activities: UniversityCourseActivity[];
  createdAt: string;
  updatedAt: string;
  noteCount?: number;
  artifactCount?: number;
  finalGradeEquation?: string | null;
  gradeScale?: GradeScaleBand[] | null;
  targetGradeLabel?: string | null;
  gradeSummary?: CourseGradeSummary | null;
  targetMasteryPercent?: number | null;
}

export interface UniversityWorkspace {
  calendar: UserCalendar;
  semesters: string[];
  courses: UniversityCourse[];
}

export interface UpcomingDeadline {
  itemId: string;
  activityId: string;
  courseId: string;
  courseName: string;
  courseCode: string | null;
  courseColor: string;
  activityType: UniversityActivityType;
  title: string;
  theme: string | null;
  dueAt: string;
  isAllDay: boolean;
  isCompleted: boolean;
  effectiveIsCompleted: boolean;
  effectiveGradePercent: number | null;
}
