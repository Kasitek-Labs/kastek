import * as React from "react";
import * as CheckboxPrimitive from "@radix-ui/react-checkbox";
import { PiCheck as CheckIcon } from "react-icons/pi";

import { cn } from "./utils.js";

function Checkbox({
  className,
  asChild,
  children,
  ...props
}: React.ComponentProps<typeof CheckboxPrimitive.Root>) {
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn("peer kt-form-checkbox", className)}
      asChild={asChild}
      {...props}
    >
      {asChild && children !== undefined ? (
        children
      ) : (
        <CheckboxPrimitive.Indicator
          data-slot="checkbox-indicator"
          className="grid place-content-center text-current transition-none"
        >
          <CheckIcon aria-hidden="true" className="size-3.5" />
        </CheckboxPrimitive.Indicator>
      )}
    </CheckboxPrimitive.Root>
  );
}

export { Checkbox };
