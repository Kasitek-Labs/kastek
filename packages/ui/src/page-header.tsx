import { useDesignPilotKit } from "./pilot-kit.js";
import * as React from "react";

import { cn } from "./utils.js";

function PageHeader({ className, ...props }: React.ComponentProps<"header">) {
  const kit = useDesignPilotKit();
  return (
    <header
      data-slot="page-header"
      className={cn(kit ? "kt-page-header" : "flex flex-wrap items-center gap-3", className)}
      {...props}
    />
  );
}

function PageHeaderContent({ className, ...props }: React.ComponentProps<"div">) {
  const kit = useDesignPilotKit();
  return (
    <div
      data-slot="page-header-content"
      className={cn(kit ? "kt-page-header-main" : "min-w-0 flex-1", className)}
      {...props}
    />
  );
}

type PageHeaderTitleLevel = 1 | 2 | 3 | 4 | 5 | 6;

type PageHeaderTitleProps = Omit<React.ComponentProps<"h1">, "children"> & {
  children?: React.ReactNode;
  level?: PageHeaderTitleLevel;
};

function PageHeaderTitle({
  className,
  level = 1,
  ...props
}: PageHeaderTitleProps) {
  const kit = useDesignPilotKit();
  if (kit) {
    return (
      <kit.Heading
        level={level}
        size="display"
        data-slot="page-header-title"
        className={cn("kt-page-header-title", className)}
        {...props}
      />
    );
  }
  const HeadingTag = `h${level}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
  return (
    <HeadingTag
      data-slot="page-header-title"
      className={cn(
        "text-xl leading-7 font-semibold tracking-[-0.025em] text-ink-1",
        className,
      )}
      {...props}
    />
  );
}

function PageHeaderDescription({ className, ...props }: React.ComponentProps<"p">) {
  const kit = useDesignPilotKit();
  return (
    <p
      data-slot="page-header-description"
      className={cn(kit ? "kt-page-header-description" : "mt-0.5 text-[13px] text-ink-2", className)}
      {...props}
    />
  );
}

function PageHeaderActions({ className, ...props }: React.ComponentProps<"div">) {
  const kit = useDesignPilotKit();
  return (
    <div
      data-slot="page-header-actions"
      className={cn(
        kit
          ? "kt-page-header-actions"
          : "flex w-full flex-wrap items-center gap-2 [&_svg]:size-4 [&_svg]:stroke-[1.5] sm:ml-auto sm:w-auto",
        className,
      )}
      {...props}
    />
  );
}

export { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderDescription, PageHeaderTitle };
