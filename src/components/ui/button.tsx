import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const variants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-[14px] font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)] disabled:pointer-events-none disabled:opacity-40",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--accent-strong)] text-[var(--accent-fg)] hover:brightness-90",
        secondary:
          "bg-[var(--panel-3)] text-[var(--fg)] hover:brightness-115",
        ghost: "hover:bg-[var(--panel-2)] text-[var(--fg-muted)]",
        danger: "bg-[var(--danger)]/20 text-[var(--danger)] border border-[var(--danger)]/40",
        outline:
          "border border-[var(--border)] bg-transparent hover:bg-[var(--panel-2)]",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-9 rounded-md px-3 text-[13px] md:h-8",
        lg: "h-10 rounded-md px-6",
        icon: "h-9 w-9",
        /** The thing to do next on a ticket, and what goes under or beside it. */
        big: "min-h-[50px] px-5 py-2 text-[17px] font-bold",
        mid: "min-h-11 px-5 py-2 text-[16px] font-bold",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

/** The same look for a link. Merged, so a size's own font and padding win over the ones every button starts with. */
export const buttonVariants = (props?: Parameters<typeof variants>[0]) => cn(variants(props));

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof variants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={buttonVariants({ variant, size, className })}
      {...props}
    />
  ),
);
Button.displayName = "Button";