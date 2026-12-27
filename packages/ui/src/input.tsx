import * as React from "react";

import { useDesignKit } from "./pilot-kit.js";

function Input({ className, type, ...props }: React.ComponentProps<"input">) {
  const kit = useDesignKit();
  return (
    <kit.Input
      type={type}
      {...props}
      data-slot="input"
      className={className}
    />
  );
}

export { Input };
