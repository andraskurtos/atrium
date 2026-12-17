import type { ReactNode } from 'react';
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
} from '../../shared/components/Icons';

export interface CalendarMonthNavProps {
  onPrevMonth: () => void;
  onNextMonth: () => void;
  iconButtonClassName?: string;
  prevButtonId?: string;
  nextButtonId?: string;
  leading?: ReactNode;
  between?: ReactNode;
  trailing?: ReactNode;
}

export function CalendarMonthNav({
  onPrevMonth,
  onNextMonth,
  iconButtonClassName = 'btn btn-ghost btn-icon-sm',
  prevButtonId,
  nextButtonId,
  leading,
  between,
  trailing,
}: CalendarMonthNavProps) {
  return (
    <>
      {leading}
      <button
        id={prevButtonId}
        type="button"
        className={iconButtonClassName}
        aria-label="Previous month"
        onClick={onPrevMonth}
      >
        <ChevronLeftIcon />
      </button>
      {between}
      <button
        id={nextButtonId}
        type="button"
        className={iconButtonClassName}
        aria-label="Next month"
        onClick={onNextMonth}
      >
        <ChevronRightIcon />
      </button>
      {trailing}
    </>
  );
}

export interface CalendarExpandedHeaderProps {
  titleId: string;
  kicker: ReactNode;
  title: ReactNode;
  closeLabel: string;
  onClose: () => void;
  onPrevMonth: () => void;
  onNextMonth: () => void;
  onToday?: () => void;
  mark?: ReactNode;
  leadingActions?: ReactNode;
  todayPlacement?: 'start' | 'between-nav';
  headerClassName?: string;
  titleGroupClassName?: string;
  actionsClassName?: string;
  iconButtonClassName?: string;
  todayButtonClassName?: string;
  closeButtonId?: string;
}

/**
 * Shared expanded-calendar dialog header: kicker/title group, month navigation,
 * Today shortcut and close control. Callers keep their own native <dialog>
 * element and lifecycle hook.
 */
export function CalendarExpandedHeader({
  titleId,
  kicker,
  title,
  closeLabel,
  onClose,
  onPrevMonth,
  onNextMonth,
  onToday,
  mark,
  leadingActions,
  todayPlacement = 'start',
  headerClassName = 'dialog-header',
  titleGroupClassName,
  actionsClassName = 'dialog-header-actions',
  iconButtonClassName = 'btn btn-ghost btn-icon-sm',
  todayButtonClassName = 'btn btn-secondary btn-compact',
  closeButtonId,
}: CalendarExpandedHeaderProps) {
  const todayButton = onToday ? (
    <button
      type="button"
      className={todayButtonClassName}
      onClick={onToday}
    >
      Today
    </button>
  ) : null;

  return (
    <div className={headerClassName}>
      <div className={titleGroupClassName}>
        {mark}
        <div>
          <p className="kicker">{kicker}</p>
          <h2 id={titleId} className="dialog-title">
            {title}
          </h2>
        </div>
      </div>
      <div className={actionsClassName}>
        {leadingActions}
        <CalendarMonthNav
          onPrevMonth={onPrevMonth}
          onNextMonth={onNextMonth}
          iconButtonClassName={iconButtonClassName}
          leading={todayPlacement === 'start' ? todayButton : undefined}
          between={todayPlacement === 'between-nav' ? todayButton : undefined}
          trailing={
            <button
              id={closeButtonId}
              type="button"
              className={iconButtonClassName}
              onClick={onClose}
              aria-label={closeLabel}
            >
              <CloseIcon />
            </button>
          }
        />
      </div>
    </div>
  );
}
