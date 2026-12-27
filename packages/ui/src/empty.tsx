import { useDesignPilotKit } from "./pilot-kit.js";
import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "./utils.js";

function Empty({ className, ...props }: React.ComponentProps<"div">) {
  const kit = useDesignPilotKit();
  return (
    <div
      data-slot="empty"
      className={cn(
        kit
          ? "kt-empty-state flex-1 justify-center text-balance rounded-lg border-dashed"
          : "flex min-w-0 flex-1 flex-col items-center justify-center gap-6 text-balance rounded-lg border-dashed p-6 text-center md:p-12",
        className,
      )}
      {...props}
    />
  );
}

function EmptyHeader({ className, ...props }: React.ComponentProps<"div">) {
  const kit = useDesignPilotKit();
  return (
    <div
      data-slot="empty-header"
      className={cn(
        kit
          ? "kt-empty-header"
          : "flex max-w-sm flex-col items-center gap-2 text-center",
        className,
      )}
      {...props}
    />
  );
}

const emptyMediaVariants = cva(
  "mb-2 flex shrink-0 items-center justify-center [&_svg]:pointer-events-none [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        icon: "flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground [&_svg:not([class*='size-'])]:size-6",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function EmptyMedia({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<"div"> & VariantProps<typeof emptyMediaVariants>) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <div
        data-slot="empty-icon"
        data-variant={variant}
        className={cn(
          variant === "icon"
            ? "kt-empty-icon [&_svg]:pointer-events-none [&_svg]:shrink-0"
            : "kt-empty-media [&_svg]:pointer-events-none [&_svg]:shrink-0",
          className,
        )}
        {...props}
      />
    );
  }
  return (
    <div
      data-slot="empty-icon"
      data-variant={variant}
      className={cn(emptyMediaVariants({ variant, className }))}
      {...props}
    />
  );
}

function EmptyTitle({ className, ...props }: React.ComponentProps<"h3">) {
  const kit = useDesignPilotKit();
  return (
    <h3
      data-slot="empty-title"
      className={cn(
        kit ? "kt-empty-title" : "text-lg font-medium tracking-tight",
        className,
      )}
      {...props}
    />
  );
}

function EmptyDescription({ className, ...props }: React.ComponentProps<"p">) {
  const kit = useDesignPilotKit();
  return (
    <p
      data-slot="empty-description"
      className={cn(
        kit
          ? "kt-empty-desc"
          : "text-sm/relaxed text-muted-foreground [&>a]:underline [&>a]:underline-offset-4 [&>a:hover]:text-primary",
        className,
      )}
      {...props}
    />
  );
}

function EmptyContent({ className, ...props }: React.ComponentProps<"div">) {
  const kit = useDesignPilotKit();
  return (
    <div
      data-slot="empty-content"
      className={cn(
        kit
          ? "kt-empty-actions"
          : "flex w-full min-w-0 max-w-sm flex-col items-center gap-4 text-balance text-sm",
        className,
      )}
      {...props}
    />
  );
}

export {
  Empty,
  EmptyHeader,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
  EmptyMedia,
};
