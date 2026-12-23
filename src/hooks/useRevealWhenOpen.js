import { useEffect } from 'react';

// For lists that open under their own button (select, date, time). Near the
// bottom of a sheet most of the list opened out of view, and a keyboard still up
// from the previous field covered what was left.
// containerRef: the element holding the button and, last, the open list.
export function useRevealWhenOpen(isOpen, containerRef) {
  useEffect(() => {
    if (!isOpen) return undefined;
    const keyboardUp = document.body.classList.contains('keyboard-open');
    // A tap on a button doesn't take the focus on iOS, so the keyboard stays.
    if (document.activeElement?.matches?.('input, textarea')) document.activeElement.blur();
    // The sheet grows back once the keyboard has gone: measure after that.
    const timer = setTimeout(() => {
      containerRef.current?.lastElementChild?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, keyboardUp ? 350 : 60);
    return () => clearTimeout(timer);
  }, [isOpen, containerRef]);
}
