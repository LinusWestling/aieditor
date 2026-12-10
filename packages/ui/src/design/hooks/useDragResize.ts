import { type PointerEvent, useRef, useState } from 'react';

export function useDragResize({ initial, clamp, onCommit, direction = 'right' }: {
  initial: number | (() => number);
  clamp: (px: number) => number;
  onCommit: (px: number) => void;
  direction?: 'right' | 'up';
}) {
  const [size, setSize] = useState(initial);
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ id: number; origin: number; start: number; last: number } | null>(null);
  const coordinate = (event: PointerEvent) => direction === 'up' ? -event.clientY : event.clientX;
  const finish = (event: PointerEvent) => {
    if (drag.current?.id !== event.pointerId) return;
    const { last } = drag.current;
    drag.current = null;
    setDragging(false);
    onCommit(last);
  };
  const handleProps = {
    onPointerDown(event: PointerEvent<HTMLElement>) {
      if (drag.current || event.button !== 0) return;
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      drag.current = { id: event.pointerId, origin: coordinate(event), start: size, last: size };
      setDragging(true);
    },
    onPointerMove(event: PointerEvent) {
      const current = drag.current;
      if (!current || current.id !== event.pointerId) return;
      current.last = clamp(current.start + coordinate(event) - current.origin);
      setSize(current.last);
    },
    onPointerUp: finish, onPointerCancel: finish, onLostPointerCapture: finish,
  };
  return { size, setSize, dragging, handleProps };
}
