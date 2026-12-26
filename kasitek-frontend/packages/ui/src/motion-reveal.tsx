"use client";

import { motion, MotionConfig } from "framer-motion";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

import { useDesignPilotKit } from "./pilot-kit.js";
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

const LEGACY_DURATION = 0.4;
const LEGACY_EASE: [number, number, number, number] = [0.16, 1, 0.3, 1];
// Mirrors --kt-motion-base (160ms) and --kt-motion-ease from the design tokens.
const DESIGN_DURATION = 0.16;
const DESIGN_EASE: [number, number, number, number] = [0.2, 0.8, 0.2, 1];

/** Shared entrance motion for route content. Product adapters bind reduced-motion preferences. */
export function MotionReveal({
  children,
  className,
  delay = 0,
  hoverLift = false,
  reducedMotion = "user",
  duration,
  ease,
  ...props
}: MotionRevealProps) {
  const kit = useDesignPilotKit();
  const resolvedDuration = duration ?? (kit ? DESIGN_DURATION : LEGACY_DURATION);
  const resolvedEase = ease ?? (kit ? DESIGN_EASE : LEGACY_EASE);

  return (
    <MotionConfig reducedMotion={reducedMotion}>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay, duration: resolvedDuration, ease: resolvedEase }}
        whileHover={hoverLift ? { y: -2 } : undefined}
        className={cn(kit && "kt-feedback-motion", className)}
        data-kt-pilot-feedback={kit ? "motion" : undefined}
        {...props}
      >
        {children}
      </motion.div>
    </MotionConfig>
  );
}
