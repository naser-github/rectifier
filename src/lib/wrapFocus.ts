const TABBABLE =
  'button:not([disabled]), input:not([disabled]), select, textarea, a[href], [tabindex]:not([tabindex="-1"])';

/** Keeps Tab and Shift+Tab inside the panel by wrapping at both ends. */
export const wrapFocus = (panel: HTMLElement, event: KeyboardEvent): void => {
  const tabbable = [...panel.querySelectorAll<HTMLElement>(TABBABLE)];
  const active = document.activeElement;
  const isAhead = (element: HTMLElement): boolean =>
    active !== null &&
    panel.contains(active) &&
    active !== panel &&
    element !== active &&
    (active.compareDocumentPosition(element) &
      (event.shiftKey
        ? Node.DOCUMENT_POSITION_PRECEDING
        : Node.DOCUMENT_POSITION_FOLLOWING)) !==
      0;

  if (tabbable.some(isAhead)) return;
  event.preventDefault();
  tabbable.at(event.shiftKey ? -1 : 0)?.focus();
};
