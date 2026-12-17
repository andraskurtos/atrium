import { useEffect, useRef, type RefObject, type SyntheticEvent } from 'react';
import { attachClosedByFallback } from '../lib/dialogDismiss.ts';

export interface UseNativeDialogOptions {
  isOpen: boolean;
  onClose: () => void;
  /** Runs after the native dialog has been opened with showModal(). */
  onOpen?: () => void;
  /** Runs on the native close event before the open-state guard on onClose. */
  onCloseEvent?: () => void;
}

export interface NativeDialogProps {
  closedby: 'any';
  onCancel: (event: SyntheticEvent<HTMLDialogElement>) => void;
  onClose: () => void;
}

export interface UseNativeDialogResult {
  dialogRef: RefObject<HTMLDialogElement | null>;
  dialogProps: NativeDialogProps;
}

/**
 * Owns the native <dialog> lifecycle: showModal/close sync with the open flag,
 * the closedby attribute, Escape/cancel handling through the caller's close
 * callback, close-event sync back to React state and the closed-by fallback for
 * browsers without native closedby support.
 */
export function useNativeDialog({
  isOpen,
  onClose,
  onOpen,
  onCloseEvent,
}: UseNativeDialogOptions): UseNativeDialogResult {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const isOpenRef = useRef(isOpen);
  isOpenRef.current = isOpen;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;
  const onCloseEventRef = useRef(onCloseEvent);
  onCloseEventRef.current = onCloseEvent;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
      onOpenRef.current?.();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || !isOpen) return;
    return attachClosedByFallback(dialog, () => {
      onCloseRef.current();
    });
  }, [isOpen]);

  const dialogProps: NativeDialogProps = {
    closedby: 'any',
    onCancel: (event) => {
      event.preventDefault();
      onCloseRef.current();
    },
    onClose: () => {
      onCloseEventRef.current?.();
      if (isOpenRef.current) onCloseRef.current();
    },
  };

  return { dialogRef, dialogProps };
}
