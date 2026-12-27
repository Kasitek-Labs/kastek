import * as React from "react";

import { useDesignKit } from "./pilot-kit.js";
import { cn } from "./utils.js";

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  const kit = useDesignKit();
  return (
    <kit.Textarea
      {...props}
      data-slot="textarea"
      className={cn("field-sizing-content min-h-16", className)}
    />
  );
}

export { Textarea };
