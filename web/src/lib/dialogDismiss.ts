export interface RectBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export function isPointOutsideRect(
  clientX: number,
  clientY: number,
  rect: RectBounds,
): boolean {
  return (
    clientX < rect.left ||
    clientX > rect.right ||
    clientY < rect.top ||
    clientY > rect.bottom
  );
}

/**
 * Progressive fallback for browsers (e.g. Safari) without native <dialog closedby="any">.
 * Requires both pointerdown and pointerup outside the dialog's bounding box so text-selection
 * drags or clicks on dialog padding never dismiss the dialog accidentally.
 */
export function attachClosedByFallback(
  dialog: HTMLDialogElement,
  onClose: () => void,
): () => void {
  if (
    typeof HTMLDialogElement !== 'undefined' &&
    'closedBy' in HTMLDialogElement.prototype
  ) {
    return () => undefined;
  }

  let pressedOutside = false;

  const handlePointerDown = (event: PointerEvent) => {
    if (!dialog.open) return;
    pressedOutside = isPointOutsideRect(
      event.clientX,
      event.clientY,
      dialog.getBoundingClientRect(),
    );
  };

  const handlePointerUp = (event: PointerEvent) => {
    if (!dialog.open || !pressedOutside) {
      pressedOutside = false;
      return;
    }
    pressedOutside = false;
    if (
      isPointOutsideRect(
        event.clientX,
        event.clientY,
        dialog.getBoundingClientRect(),
      )
    ) {
      onClose();
    }
  };

  dialog.addEventListener('pointerdown', handlePointerDown);
  dialog.addEventListener('pointerup', handlePointerUp);

  return () => {
    dialog.removeEventListener('pointerdown', handlePointerDown);
    dialog.removeEventListener('pointerup', handlePointerUp);
  };
}
