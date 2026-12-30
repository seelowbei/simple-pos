import { useSyncExternalStore } from "react";

const query = "(min-width: 900px)";

function subscribe(listener: () => void) {
  const wide = window.matchMedia(query);
  wide.addEventListener("change", listener);
  return () => wide.removeEventListener("change", listener);
}

/** Whether the items and the current sale fit next to each other. */
export const useIsWide = () =>
  useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
