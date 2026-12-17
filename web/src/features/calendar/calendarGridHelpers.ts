export type WeekStartsOn = 'monday' | 'sunday';

export interface DayCell {
  dateKey: string;
  dayNumber: number;
  inCurrentMonth: boolean;
}

export interface MonthView {
  year: number;
  month: number;
}

export const WEEKDAYS_MON = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
export const WEEKDAYS_SUN = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function weekdaysFor(weekStartsOn: WeekStartsOn): string[] {
  return weekStartsOn === 'monday' ? WEEKDAYS_MON : WEEKDAYS_SUN;
}

/**
 * Builds the 42-cell (six-week) month grid for a month view. Leading cells
 * fill from the previous month and trailing cells fill from the next month,
 * so month height stays consistent across 4/5/6-week months.
 */
export function buildMonthGrid(
  viewYear: number,
  viewMonth: number,
  weekStartsOn: WeekStartsOn,
): DayCell[] {
  const firstOfMonth = new Date(viewYear, viewMonth, 1);
  const rawDay = firstOfMonth.getDay();
  const startWeekday = weekStartsOn === 'monday' ? (rawDay + 6) % 7 : rawDay;
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const daysInPrevMonth = new Date(viewYear, viewMonth, 0).getDate();

  const cells: DayCell[] = [];

  for (let i = startWeekday - 1; i >= 0; i -= 1) {
    const day = daysInPrevMonth - i;
    cells.push({
      dateKey: toLocalDateKey(new Date(viewYear, viewMonth - 1, day)),
      dayNumber: day,
      inCurrentMonth: false,
    });
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push({
      dateKey: toLocalDateKey(new Date(viewYear, viewMonth, day)),
      dayNumber: day,
      inCurrentMonth: true,
    });
  }

  let nextDay = 1;
  while (cells.length < 42) {
    cells.push({
      dateKey: toLocalDateKey(new Date(viewYear, viewMonth + 1, nextDay)),
      dayNumber: nextDay,
      inCurrentMonth: false,
    });
    nextDay += 1;
  }

  return cells;
}

/** Shifts a month view by delta months without mutating the input. */
export function shiftMonth(view: MonthView, delta: number): MonthView {
  const next = new Date(view.year, view.month + delta, 1);
  return { year: next.getFullYear(), month: next.getMonth() };
}
