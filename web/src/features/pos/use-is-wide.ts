import { useSyncExternalStore } from "react";

const query = "(min-width: 900px)";

function subscribe(listener: () => void) {
  const wide = window.matchMedia(query);
  wide.addEventListener("change", listener);
  return () => wide.removeEventListener("change", listener);
}

export const useIsWide = () =>
  useSyncExternalStore(subscribe, () => window.matchMedia(query).matches);
