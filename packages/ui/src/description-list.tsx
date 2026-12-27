"use client";

import * as React from "react";

import { cn } from "./utils.js";

export type DescriptionListProps = React.ComponentPropsWithoutRef<"dl">;

/** Semantic `<dl>` with a responsive label/value grid and flexible content slots. */
export const DescriptionList = React.forwardRef<
  HTMLDListElement,
  DescriptionListProps
>(function DescriptionList({ className, ...props }, ref) {
  return (
    <dl
      ref={ref}
      data-slot="description-list"
      className={cn("kt-description-list", className)}
      {...props}
    />
  );
});

export const DescriptionTerm = React.forwardRef<
  HTMLElement,
  React.ComponentPropsWithoutRef<"dt">
>(function DescriptionTerm({ className, ...props }, ref) {
  return (
    <dt
      ref={ref}
      data-slot="description-term"
      className={cn("kt-description-term", className)}
      {...props}
    />
  );
});

export const DescriptionDetails = React.forwardRef<
  HTMLElement,
  React.ComponentPropsWithoutRef<"dd">
>(function DescriptionDetails({ className, ...props }, ref) {
  return (
    <dd
      ref={ref}
      data-slot="description-details"
      className={cn("kt-description-details", className)}
      {...props}
    />
  );
});

export interface DescriptionListItemProps
  extends Omit<React.ComponentPropsWithoutRef<"div">, "children"> {
  /** Label rendered in the item term. */
  term: React.ReactNode;
  /** Additional classes applied to the term element. */
  termClassName?: string;
  /** Additional classes applied to the details element. */
  detailsClassName?: string;
  children?: React.ReactNode;
}

/** Grid cell pairing one semantic term with arbitrary compound details content. */
export const DescriptionListItem = React.forwardRef<
  HTMLDivElement,
  DescriptionListItemProps
>(function DescriptionListItem(
  { term, termClassName, detailsClassName, className, children, ...props },
  ref,
) {
  return (
    <div
      ref={ref}
      data-slot="description-list-item"
      className={cn("kt-description-list-item", className)}
      {...props}
    >
      <DescriptionTerm className={termClassName}>{term}</DescriptionTerm>
      <DescriptionDetails className={detailsClassName}>
        {children}
      </DescriptionDetails>
    </div>
  );
});
