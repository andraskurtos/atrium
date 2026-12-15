# Restrict FSRS Mastery Updates to Active-Recall Activities

Only active-recall **Study Activities** — quizzes, flashcard deck completions, and Learn Harness sessions ending in a verification quiz — log reviews and update **FSRS** **Mastery**. Passive note reading, manual "I studied this" check-ins, and passive Learn Harness completions (previously seeded at 40% mastery) are explicitly excluded so **Mastery** reflects verified recall rather than illusion of competence.

## Considered Options

- **Allow self-rated 4-button FSRS check-ins on Notes and manual study**: Rejected because self-rating passive reading inflates **Mastery** and **Projected Mastery** before exams without testing recall.
- **Weighted passive credit (e.g., cap passive sessions at 40–60%)**: Rejected as unnecessary complexity that still weakens the meaning of **Mastery**; notes remain first-class reference material and a prerequisite check for launching Learn Harness sessions, but not a mastery signal.

## Consequences

- `RecordPassiveLearnCompletionAsync` is retired; a Learn Harness session only updates **FSRS** when its verification quiz completes.
- Flashcard decks feed **FSRS** at deck-completion granularity (`masteredCount / totalCards`) mapped onto the same 4-band score thresholds as quizzes (`<60%` Again, `60–79%` Hard, `80–94%` Good, `>=95%` Easy).
