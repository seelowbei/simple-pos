import { ChevronRight } from "lucide-react";
import { useId } from "react";

type DemoButtonProps = {
  title: string;
  description: string;
  image: string;
  opening: boolean;
  busy: boolean;
  onClick: () => void;
};

export function DemoButton({ title, description, image, opening, busy, onClick }: DemoButtonProps) {
  const id = useId();
  return (
    <button
      type="button"
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-description`}
      aria-busy={busy || undefined}
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : onClick}
      className="flex min-h-24 w-full items-center gap-3.5 rounded-tile border border-input bg-background p-3 text-left aria-disabled:cursor-wait!"
    >
      <img src={image} alt="" className="size-18 shrink-0 rounded-field" />
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span id={`${id}-title`} className="text-lg leading-snug font-semibold">
          {opening ? "Opening the demo…" : title}
        </span>
        <span id={`${id}-description`} className="text-sm text-muted-foreground">
          {description}
        </span>
      </span>
      <ChevronRight aria-hidden className="size-5 shrink-0" />
    </button>
  );
}
