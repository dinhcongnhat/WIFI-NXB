'use client';

import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';

/** Keep toolbar menus outside the header's horizontal scroll container. */
export default function CmsToolbarPopover({
  id, label, anchor, align = 'left', width, onClose, children,
}: {
  id: string;
  label: string;
  anchor: RefObject<HTMLButtonElement | null>;
  align?: 'left' | 'right';
  width: number;
  onClose: () => void;
  children: ReactNode;
}) {
  const menu = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [position, setPosition] = useState<CSSProperties>({ visibility: 'hidden' });

  useLayoutEffect(() => {
    function reposition() {
      const trigger = anchor.current;
      if (!trigger) return;
      const bounds = trigger.getBoundingClientRect();
      const availableWidth = Math.max(0, window.innerWidth - 16);
      const menuWidth = Math.min(width, availableWidth);
      const left = align === 'right' ? bounds.right - menuWidth : bounds.left;
      const top = Math.max(8, bounds.bottom + 6);
      setPosition({
        top,
        left: Math.max(8, Math.min(left, window.innerWidth - menuWidth - 8)),
        width: menuWidth,
        maxHeight: Math.max(0, window.innerHeight - top - 8),
      });
    }
    function dismiss(event: PointerEvent | FocusEvent) {
      const target = event.target as Node;
      if (!menu.current?.contains(target) && !anchor.current?.contains(target)) close.current();
    }
    function keydown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close.current();
      anchor.current?.focus({ preventScroll: true });
    }
    reposition();
    window.addEventListener('resize', reposition);
    window.addEventListener('scroll', reposition, true);
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', keydown);
    return () => {
      window.removeEventListener('resize', reposition);
      window.removeEventListener('scroll', reposition, true);
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', keydown);
    };
  }, [anchor, align, width]);

  useLayoutEffect(() => {
    if (position.visibility !== 'hidden') {
      menu.current?.querySelector<HTMLElement>('button, select, input')?.focus({ preventScroll: true });
    }
  }, [position.visibility]);

  return createPortal(
    <div ref={menu} id={id} role="dialog" aria-label={label} style={position}
      className="cms-toolbar-popover fixed z-[80] overflow-y-auto rounded-xl border border-slate-200 bg-white p-1.5 text-xs text-slate-700 shadow-xl">
      {children}
    </div>,
    document.body,
  );
}
