# Adopt FSRS-5 as the Unified Mastery and Review Scheduler

Atrium previously tracked topic mastery with a simplified SM-2 interval rule paired with an ad-hoc overdue exponential decay (`exp(-0.04 * overdueDays)`). We are replacing both with pure-C# **FSRS-5** (19 default weights) on `TopicMasteryState`, using FSRS retrievability (0–100%) as the single source of truth for **Mastery**, persisting an append-only `FsrsReviewLog`, and pulling **Exam Scope** items into the review queue whenever their **Projected Mastery** on the exam date falls below the **Exam** target (default 80%).

## Considered Options

- **Keep SM-2 + separate Confidence score**: Rejected because maintaining two parallel scores (objective Mastery + subjective Confidence) and a custom decay curve duplicates state and drifts from evidence-based memory modeling.
- **External FSRS NuGet library**: Rejected to avoid third-party lock-in for a small, closed-form algorithm that is straightforward to implement and unit-test directly in C#.

## Consequences

- Existing `TopicMasteryState` rows migrate non-destructively by seeding initial FSRS stability from `IntervalDays` and difficulty from `EaseFactor` while preserving `NextReviewAt`.
- `KnowledgeConcept` in the Personal Knowledge Graph remains outside this migration and keeps its existing decay helper for now.
