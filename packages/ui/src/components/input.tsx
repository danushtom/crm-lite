import * as React from "react";
import { cn } from "../lib/utils";

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {}

/** Shared with selects and text areas, so every field brightens the same way when used. */
export const fieldFocus =
  "transition-[border-color,box-shadow,background-color] duration-150 hover:border-foreground/20 focus-visible:border-ring focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive aria-[invalid=true]:ring-destructive/15 disabled:cursor-not-allowed disabled:opacity-50";

/** Scrolling the page with the pointer over a number in use would count it up or down unnoticed. */
const letGo = (event: React.WheelEvent<HTMLInputElement>) => event.currentTarget.blur();

export const Input = React.forwardRef<HTMLInputElement, InputProps>(({ className, type, ...props }, ref) => (
  <input
    type={type}
    className={cn(
      "flex h-9 w-full rounded-lg border border-input bg-transparent px-3 py-1 text-sm shadow-sm file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground",
      fieldFocus,
      className
    )}
    ref={ref}
    onWheel={type === "number" ? letGo : undefined}
    {...props}
  />
));
Input.displayName = "Input";
