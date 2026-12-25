import * as React from "react"
import { cn } from "../lib/utils"

/** A light passes over it from left to right. `skeleton` is in the app's globals.css. */
function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden
      className={cn("skeleton rounded-md bg-slate-100 dark:bg-slate-800", className)}
      {...props}
    />
  )
}

export { Skeleton }
