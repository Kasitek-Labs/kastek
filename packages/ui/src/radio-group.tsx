import * as React from "react";
import * as RadioGroupPrimitive from "@radix-ui/react-radio-group";
import { PiCircleFill as CircleIcon } from "react-icons/pi";

import { useDesignPilotKit } from "./pilot-kit.js";
import { cn } from "./utils.js";

function RadioGroup({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Root>) {
  const kit = useDesignPilotKit();
  return (
    <RadioGroupPrimitive.Root
      data-slot="radio-group"
      className={cn(kit ? "kt-form-radio-group" : "grid gap-2", className)}
      {...props}
    />
  );
}

function RadioGroupItem({
  className,
  ...props
}: React.ComponentProps<typeof RadioGroupPrimitive.Item>) {
  const kit = useDesignPilotKit();
  return (
    <RadioGroupPrimitive.Item
      data-slot="radio-group-item"
      className={cn(
        kit
          ? "kt-form-radio-item"
          : "border-input text-primary focus-visible:border-ring focus-visible:ring-ring/50 aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive aspect-square size-4 shrink-0 rounded-full border shadow-xs transition-shadow outline-none focus-visible:ring-[3px] disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      {...props}
    >
      <RadioGroupPrimitive.Indicator
        data-slot="radio-group-indicator"
        className={
          kit
            ? "kt-form-radio-indicator"
            : "relative flex size-full items-center justify-center"
        }
      >
        <CircleIcon
          aria-hidden="true"
          className={kit ? "kt-form-radio-dot" : "size-2 fill-current text-current"}
        />
      </RadioGroupPrimitive.Indicator>
    </RadioGroupPrimitive.Item>
  );
}

export { RadioGroup, RadioGroupItem };
