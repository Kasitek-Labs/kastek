import * as React from "react";

import { useDesignPilotKit } from "./pilot-kit.js";
import { cn } from "./utils.js";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.Textarea
        {...props}
        data-slot="textarea"
        className={cn("field-sizing-content min-h-16", className)}
      />
    );
  }
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "border-input placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive dark:bg-input/30 flex field-sizing-content min-h-16 w-full rounded-md border bg-transparent px-3 py-2 text-base shadow-xs transition-[color,box-shadow] outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
        className,
      )}
      {...props}
    />
  );
}

export { Textarea };
