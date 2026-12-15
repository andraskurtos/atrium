# Atrium

Personal academic assistant covering daily planning, calendar, notes, university coursework, structured learning, and AI-assisted study.

## Language

### Spaced Repetition & Study

**Study Target**:
A course activity item (such as a lecture, practice, or lab) or a learning topic whose recall and **Mastery** are scheduled by **FSRS**.
_Avoid_: Card, review item, confidence item

**Mastery**:
The single tracked, active-recall-verified measure of how well a learner knows a **Study Target** (0–100%), modeled directly by **FSRS** retrievability.
_Avoid_: Confidence

**Projected Mastery**:
The **FSRS** retrievability predicted for a **Study Target** on a future **Exam** date, used to pull items into the review queue ahead of time when it falls below the **Exam** target.
_Avoid_: Forecast score, exam readiness (for a single target)

**Study Activity**:
An active-recall learning action performed against a **Study Target** or **Exam** — specifically a quiz, a flashcard deck review, or a Learn Harness session ending in a verification quiz — that logs a review in **FSRS**. Passive note reading and manual check-ins are excluded.
_Avoid_: Confidence check-in, practice event

**FSRS**:
The Free Spaced Repetition Scheduler algorithm used to model memory stability, difficulty, and retrievability over time for every **Study Target**.
_Avoid_: SM-2

**Exam**:
A dated midterm or final exam in a course that sets a target **Mastery** threshold (default 80%) across an **Exam Scope** to reach before the exam date.
_Avoid_: Test

**Exam Scope**:
The set of **Study Targets** covered by an **Exam**, defaulting to sessions since the previous midterm for midterms and all preceding course sessions for final exams, customizable by the student.
_Avoid_: Exam window, syllabus range

**Deadline**:
A dated non-exam deliverable — such as a homework or semester assignment — surfaced in upcoming reminders and dashboard priorities without entering the **FSRS** review cycle.
_Avoid_: Review item, study target
