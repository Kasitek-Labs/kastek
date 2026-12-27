"use client";

import { motion, MotionConfig } from "framer-motion";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { useSharedDesignContext } from "./pilot-kit.js";
import { cn } from "./utils.js";

export type MotionRevealReducedMotion = "always" | "never" | "user";

export type MotionRevealProps = Omit<ComponentPropsWithoutRef<typeof motion.div>, "children"> & {
  children: ReactNode;
  delay?: number;
  hoverLift?: boolean;
  reducedMotion?: MotionRevealReducedMotion;
  duration?: number;
  ease?: [number, number, number, number];
};

// Mirrors --kt-motion-base (160ms) and --kt-motion-ease from the design tokens.
const DESIGN_DURATION = 0.16;
const DESIGN_EASE: [number, number, number, number] = [0.2, 0.8, 0.2, 1];

/** Shared entrance motion for route content. Provider reduced-motion preferences win by default. */
export function MotionReveal({
  children,
  className,
  delay = 0,
  hoverLift = false,
  reducedMotion,
  duration,
  ease,
  ...props
}: MotionRevealProps) {
  const shared = useSharedDesignContext();
  const providerReducedMotion = shared?.effectiveAppearance.motion === "reduce";
  const resolvedDuration = duration ?? DESIGN_DURATION;
  const resolvedEase = ease ?? DESIGN_EASE;
  const resolvedReducedMotion =
    reducedMotion ?? (providerReducedMotion ? "always" : "user");

  return (
    <MotionConfig reducedMotion={resolvedReducedMotion}>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay, duration: resolvedDuration, ease: resolvedEase }}
        whileHover={hoverLift ? { y: -2 } : undefined}
        className={cn("kt-feedback-motion", className)}
        {...props}
      >
        {children}
      </motion.div>
    </MotionConfig>
  );
}
