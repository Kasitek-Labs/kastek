"use client";

import * as React from "react";

import { cn } from "./utils.js";

export interface DisclosureProps
  extends Omit<React.ComponentPropsWithoutRef<"details">, "children"> {
  /** Summary label or compound summary content for the disclosure trigger. */
  summary: React.ReactNode;
  /** Additional classes applied to the native summary element. */
  summaryClassName?: string;
  /** Additional attributes forwarded to the native summary element. */
  summaryProps?: Omit<React.ComponentPropsWithoutRef<"summary">, "children">;
  children?: React.ReactNode;
}

/**
 * Semantic disclosure wrapper over native `<details>/<summary>`.
 *
 * The browser keeps keyboard toggling (Enter/Space), `open` state, nested
 * disclosures, focusability and summary accessible names. This adapter adds
 * shared `kt-*` styling hooks without replacing the semantic elements with a
 * scripted accordion or discarding arbitrary disclosure content.
 */
export const Disclosure = React.forwardRef<HTMLDetailsElement, DisclosureProps>(
  function Disclosure(
    { summary, summaryClassName, summaryProps, className, children, ...props },
    ref,
  ) {
    const { className: summaryPropsClassName, ...restSummaryProps } =
      summaryProps ?? {};
    return (
      <details
        ref={ref}
        data-slot="disclosure"
        className={cn("kt-disclosure", className)}
        {...props}
      >
        <summary
          data-slot="disclosure-summary"
          {...restSummaryProps}
          className={cn(
            "kt-disclosure-summary",
            summaryPropsClassName,
            summaryClassName,
          )}
        >
          {summary}
        </summary>
        {children}
      </details>
    );
  },
);
