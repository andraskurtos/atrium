import { useMemo, type ReactNode } from 'react';
import {
  buildMonthGrid,
  weekdaysFor,
  type DayCell,
  type WeekStartsOn,
} from './calendarGridHelpers';

export interface CalendarMonthGridCellState {
  isToday: boolean;
  isSelected: boolean;
}

export interface CalendarMonthGridProps<TEntry> {
  variant: 'compact' | 'expanded';
  viewYear: number;
  viewMonth: number;
  weekStartsOn?: WeekStartsOn;
  todayKey: string;
  selectedDateKey: string;
  entriesByDateKey?: ReadonlyMap<string, readonly TEntry[]>;
  onSelectDate: (dateKey: string) => void;
  gridAriaLabel?: string;
  getCellAriaLabel?: (cell: DayCell, entries: readonly TEntry[]) => string;
  selectedWhenToday?: boolean;
  renderCellContent: (
    cell: DayCell,
    entries: readonly TEntry[],
    state: CalendarMonthGridCellState,
  ) => ReactNode;
}

const EMPTY_ENTRIES: readonly never[] = [];

export function CalendarMonthGrid<TEntry>({
  variant,
  viewYear,
  viewMonth,
  weekStartsOn = 'monday',
  todayKey,
  selectedDateKey,
  entriesByDateKey,
  onSelectDate,
  gridAriaLabel,
  getCellAriaLabel,
  selectedWhenToday = true,
  renderCellContent,
}: CalendarMonthGridProps<TEntry>) {
  const cells = useMemo(
    () => buildMonthGrid(viewYear, viewMonth, weekStartsOn),
    [viewYear, viewMonth, weekStartsOn],
  );
  const weekdays = weekdaysFor(weekStartsOn);
  const isCompact = variant === 'compact';

  return (
    <>
      <div className="calendar-weekdays" aria-hidden="true">
        {weekdays.map((day) => (
          <span key={day} className="calendar-weekday">
            {day}
          </span>
        ))}
      </div>
      <div
        className={isCompact ? 'calendar-grid' : 'calendar-modal-grid'}
        role={isCompact ? 'grid' : undefined}
        aria-label={isCompact ? gridAriaLabel : undefined}
      >
        {cells.map((cell) => {
          const entries =
            entriesByDateKey?.get(cell.dateKey) ?? EMPTY_ENTRIES;
          const isToday = cell.dateKey === todayKey;
          const isSelected = cell.dateKey === selectedDateKey;
          const showSelected = isSelected && (selectedWhenToday || !isToday);
          const className = [
            isCompact ? 'calendar-day' : 'calendar-modal-cell',
            isCompact ? 'mono-num' : '',
            !cell.inCurrentMonth ? 'is-outside' : '',
            isToday ? 'is-today' : '',
            showSelected ? 'is-selected' : '',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <button
              key={cell.dateKey}
              type="button"
              className={className}
              onClick={() => onSelectDate(cell.dateKey)}
              aria-label={
                isCompact ? getCellAriaLabel?.(cell, entries) : undefined
              }
              aria-pressed={isCompact ? isSelected : undefined}
            >
              {renderCellContent(cell, entries, { isToday, isSelected })}
            </button>
          );
        })}
      </div>
    </>
  );
}
