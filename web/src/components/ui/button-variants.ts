import { cva } from "class-variance-authority";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 text-center font-semibold disabled:cursor-not-allowed [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        primary:
          "bg-primary text-primary-foreground disabled:bg-border disabled:text-foreground aria-disabled:bg-border aria-disabled:text-foreground",
        outline:
          "border border-input text-foreground disabled:border-border disabled:text-muted-foreground",
        ghost: "text-foreground disabled:text-muted-foreground",
        muted: "bg-muted text-foreground disabled:text-muted-foreground",
      },
      size: {
        small: "min-h-11 rounded-field px-4",
        medium: "min-h-13 rounded-button px-5 wide:min-h-12",
        large: "min-h-15 rounded-button px-5 text-lg wide:min-h-14",
        icon: "size-11 rounded-field",
      },
    },
    defaultVariants: { variant: "primary", size: "medium" },
  },
);
