import { useState } from "react";
import { cn } from "../lib/cn.ts";

type ItemImageProps = {
  name: string;
  src: string | null;
  /** Sets the size, such as `size-18`. */
  className?: string;
};

export function ItemImage({ name, src, className }: ItemImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const box = cn("size-13 shrink-0 rounded-field", className);

  if (src && src !== failedSrc) {
    return (
      <img src={src} alt="" className={cn(box, "object-cover")} onError={() => setFailedSrc(src)} />
    );
  }
  return (
    <span
      aria-hidden
      className={cn(box, "@container flex items-center justify-center bg-border text-foreground")}
    >
      <span className="text-[38cqw] leading-none font-semibold">
        {[...name.trim()][0]?.toUpperCase()}
      </span>
    </span>
  );
}
