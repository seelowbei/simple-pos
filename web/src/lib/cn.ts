import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

const merge = extendTailwindMerge({
  extend: { theme: { radius: ["tile", "button", "field"] } },
});

export function cn(...classes: ClassValue[]) {
  return merge(clsx(classes));
}
