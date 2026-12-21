import { computeChecklistProgress } from './bentoDashboardHelpers';

interface TodayProgressRingProps {
  completed: number;
  total: number;
}

export function TodayProgressRing({ completed, total }: TodayProgressRingProps) {
  const radius = 16;
  const metrics = computeChecklistProgress(completed, total, radius);
  const isComplete = metrics.total > 0 && metrics.completed === metrics.total;

  return (
    <div
      className={`today-progress-ring${isComplete ? ' is-complete' : ''}`}
      role="progressbar"
      aria-label={`Checklist progress: ${metrics.completed} of ${metrics.total} completed`}
      aria-valuemin={0}
      aria-valuemax={metrics.total}
      aria-valuenow={metrics.completed}
      title={`${metrics.completed} of ${metrics.total} tasks done (${metrics.percent}%)`}
    >
      <svg className="today-progress-ring-svg" viewBox="0 0 40 40" aria-hidden="true">
        <circle
          className="today-progress-ring-track"
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          strokeWidth="3.2"
        />
        <circle
          className="today-progress-ring-fill"
          cx="20"
          cy="20"
          r={radius}
          fill="none"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeDasharray={metrics.circumference}
          strokeDashoffset={metrics.dashOffset}
          transform="rotate(-90 20 20)"
        />
      </svg>
      <span className="today-progress-ring-label mono-num">{metrics.label}</span>
    </div>
  );
}
