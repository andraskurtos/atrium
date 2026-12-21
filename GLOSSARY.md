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

### Learning Workspace & Chat

**Learn Session**:
A guided, source-grounded tutoring session that moves from goal intake through diagnostic, teaching, and verification, ending in a verification quiz that counts as a **Study Activity**.

**Page**:
One unit of textbook content in a **Learn Session**, published by the tutor during the teaching stage.
_Avoid_: Lesson, slide

**Study Plan**:
The ordered, prerequisite-linked list of **Pages** that structures a **Learn Session**.
_Avoid_: Roadmap, outline

**Tutor Q&A**:
The page-anchored chat inside a **Learn Session**, displayed in the **Sidecar** by default and scoped to the active **Page** unless the learner switches to all messages.
_Avoid_: Tutor sidebar, learn chat

**Sidecar**:
The docked chat panel that shares the screen with the current workspace; on mobile it is the only chat presentation and fills the viewport.
_Avoid_: Split chat, dock

**Spotlight**:
The floating chat window overlaid on the current workspace; unavailable on mobile.
_Avoid_: Float mode, floating window

**Studio**:
The full-focus chat workspace with the saved conversation history rail.
_Avoid_: Fullscreen chat, full-focus mode

### Push Notifications

**Notification**:
An OS-level alert surfaced outside the app, delivered either as a Web Push to an installed PWA or as a local **Desktop Notification** in the Tauri app.
_Avoid_: Toast, in-app alert

**Desktop Notification**:
A **Notification** surfaced by the operating system from the Tauri desktop app's client-side scheduler (and, when connected, server-produced events pulled on sync) rather than a remote push service.
_Avoid_: Local push, native push

**Notification Trigger**:
One of six conditions that cause a **Notification**: an **Exam** behind its **Projected Mastery** target, a non-empty study-next queue, a scheduled email digest containing new mail, a newly created agent proposal, a **Calendar Alert** falling due, or an upcoming **Deadline** within its horizon.
_Avoid_: Notification type, reminder rule

**Notification Schedule**:
The per-user recurring-reminder cadence — a repeat interval (in hours) within a daily local-time window — that governs the recurring **Notification Trigger**s.
_Avoid_: Notification time, reminder frequency

**Calendar Alert**:
A per-event (or per-recurring-series) flag with a lead time that opts a calendar event into a reminder **Notification** before it starts.
_Avoid_: Event reminder, event notification

**Push Subscription**:
A per-device registration (delivery endpoint and encryption keys) tied to a user, used to deliver **Notification**s to that device.
_Avoid_: Device token, registration

### Offline & Device Clients

**Vault**:
A user-visible folder of plain Markdown files on a device holding **Note**s; the files can be edited outside Atrium and such edits are detected by the client.
_Avoid_: Offline folder, local store

**Standalone Mode**:
The Tauri app configuration with no Atrium server configured: all data stays on the device and sync, email, agentic automations, and other server-only integrations are disabled.
_Avoid_: Offline mode, local-only app

**Standalone Mode**:
An Atrium client mode in which the Tauri app runs entirely without an Atrium server, keeping all data on the device and calling external AI providers directly with user-supplied keys.
_Avoid_: Offline mode, local mode

**Connected Mode**:
An Atrium client mode in which the Tauri app signs in to an Atrium server, which stays the sync hub and version authority.
_Avoid_: Synced mode, cloud mode
