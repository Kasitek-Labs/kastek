import { useDesignKit } from "./pilot-kit.js";
import * as React from "react";

import { cn } from "./utils.js";

function PageHeader({ className, ...props }: React.ComponentProps<"header">) {
  return (
    <header
      data-slot="page-header"
      className={cn("kt-page-header", className)}
      {...props}
    />
  );
}

function PageHeaderContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="page-header-content"
      className={cn("kt-page-header-main", className)}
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
  const kit = useDesignKit();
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

function PageHeaderDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="page-header-description"
      className={cn("kt-page-header-description", className)}
      {...props}
    />
  );
}

function PageHeaderActions({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="page-header-actions"
      className={cn("kt-page-header-actions", className)}
      {...props}
    />
  );
}

export { PageHeader, PageHeaderActions, PageHeaderContent, PageHeaderDescription, PageHeaderTitle };
