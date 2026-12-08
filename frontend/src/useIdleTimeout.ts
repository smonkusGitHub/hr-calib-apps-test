import { useCallback, useEffect, useRef, useState } from "react";

export const DEFAULT_IDLE_MINUTES = 30;
export const IDLE_WARNING_SECONDS = 60;

// Input that proves someone is at the screen. Meeting-room displays are shared, so a
// forgotten session must end on its own (SSO guide: idle timeout).
const ACTIVITY_EVENTS = ["pointerdown", "pointermove", "keydown", "touchstart", "wheel"] as const;

/**
 * Counts down from the last user input. Once `warningSeconds` remain, `secondsLeft` is set and
 * further input is ignored: only `stay()` keeps the session, so a stray mouse wiggle cannot hide
 * the warning. At zero, `onTimeout` runs once.
 */
export function useIdleTimeout({ minutes, enabled, onTimeout, warningSeconds = IDLE_WARNING_SECONDS }: {
  minutes: number; enabled: boolean; onTimeout: () => void; warningSeconds?: number;
}) {
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const lastActivity = useRef(Date.now());
  const warning = useRef(false);
  const onTimeoutRef = useRef(onTimeout);
  onTimeoutRef.current = onTimeout;

  const stay = useCallback(() => {
    lastActivity.current = Date.now();
    warning.current = false;
    setSecondsLeft(null);
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const limit = minutes * 60_000;
    let fired = false;
    stay();

    const check = () => {
      if (fired) return;
      // Compare clock times rather than counting ticks: background tabs throttle timers.
      const remaining = limit - (Date.now() - lastActivity.current);
      if (remaining <= 0) {
        fired = true;
        setSecondsLeft(0);
        onTimeoutRef.current();
      } else if (remaining <= warningSeconds * 1000) {
        warning.current = true;
        setSecondsLeft(Math.ceil(remaining / 1000));
      }
    };
    const onActivity = () => { if (!warning.current) lastActivity.current = Date.now(); };
    const onVisibility = () => {
      if (document.visibilityState !== "visible") return;
      // A screen woken after a long absence must not count as activity.
      check();
      onActivity();
    };

    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, onActivity, { passive: true });
    document.addEventListener("visibilitychange", onVisibility);
    const timer = window.setInterval(check, 1000);
    return () => {
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, onActivity);
      document.removeEventListener("visibilitychange", onVisibility);
      window.clearInterval(timer);
    };
  }, [enabled, minutes, warningSeconds, stay]);

  return { secondsLeft, stay };
}
