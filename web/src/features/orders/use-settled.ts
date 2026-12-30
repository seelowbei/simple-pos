import { useEffect, useState } from "react";

const DELAY_MS = 300;

/** The value once it has stopped changing. Takes text, because a new object is a change every time. */
export function useSettled(text: string) {
  const [settled, setSettled] = useState(text);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(text), DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);
  return settled;
}
