import { useSyncExternalStore } from "react";

function everySecond(listener: () => void) {
  const timer = setInterval(listener, 1000);
  return () => clearInterval(timer);
}

export const useMinutesLeft = (until: string | null) =>
  useSyncExternalStore(everySecond, () =>
    until === null ? null : Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 60_000)),
  );
