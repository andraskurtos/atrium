import {
  alertLeadTimeOptionsFor,
  normalizeAlertLeadTime,
} from './calendarAlertHelpers';

interface EventAlertFieldProps {
  idPrefix: string;
  alert: boolean;
  onAlertChange: (checked: boolean) => void;
  leadTime: number;
  onLeadTimeChange: (minutes: number) => void;
  isAllDay: boolean;
  inheritedOnly: boolean;
}

export function EventAlertField({
  idPrefix,
  alert,
  onAlertChange,
  leadTime,
  onLeadTimeChange,
  isAllDay,
  inheritedOnly,
}: EventAlertFieldProps) {
  return (
    <div className="calendar-alert-row">
      <label className="calendar-alert-toggle">
        <input
          id={`${idPrefix}-event-alert`}
          type="checkbox"
          checked={alert}
          disabled={inheritedOnly}
          onChange={(e) => onAlertChange(e.target.checked)}
        />
        <span>Alert me</span>
      </label>
      <label className="calendar-alert-lead">
        <span className="meta-text">
          {isAllDay ? 'Remind at window start' : 'Lead time'}
        </span>
        <select
          id={`${idPrefix}-event-alert-lead`}
          className="input"
          value={leadTime}
          disabled={inheritedOnly || !alert || isAllDay}
          onChange={(e) => onLeadTimeChange(normalizeAlertLeadTime(Number(e.target.value)))}
          aria-label="Alert lead time"
        >
          {alertLeadTimeOptionsFor(leadTime).map((option) => (
            <option key={option.minutes} value={option.minutes}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      {inheritedOnly && (
        <span className="meta-text calendar-alert-hint">
          Alert applies to the whole series.
        </span>
      )}
    </div>
  );
}
