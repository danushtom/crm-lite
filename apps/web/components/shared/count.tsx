"use client";

import { cn } from "@dracara/ui";
import { useEffect, useRef, useState } from "react";

const DURATION = 450;

/**
 * A number that runs to its new value, so a change is noticed.
 *
 * In a tab nobody looks at, browsers stop drawing; it then simply shows the value, rather than
 * being caught halfway. The same goes for people who asked their system for less movement.
 */
export function CountUp({ value, format = String }: { value: number; format?: (value: number) => string }) {
  const [shown, setShown] = useState(value);
  const from = useRef(value);

  useEffect(() => {
    const start = from.current;
    const still =
      start === value || document.hidden || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still) {
      from.current = value;
      setShown(value);
      return;
    }
    const began = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      const part = Math.min(1, (now - began) / DURATION);
      const eased = 1 - (1 - part) ** 3;
      from.current = start + (value - start) * eased;
      setShown(part === 1 ? value : from.current);
      if (part < 1) frame = requestAnimationFrame(step);
    });
    // Whatever happens to the frames, the right number is there in the end.
    const end = setTimeout(() => {
      from.current = value;
      setShown(value);
    }, DURATION + 100);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(end);
    };
  }, [value]);

  return <>{format(shown)}</>;
}

/** A small count, as beside a heading. It pops when it changes. */
export function Pop({ value, className }: { value: number | string; className?: string }) {
  return (
    <span key={value} className={cn("inline-block tabular-nums animate-in zoom-in-50 fade-in duration-200", className)}>
      {value}
    </span>
  );
}
