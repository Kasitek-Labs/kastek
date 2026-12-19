"use client";

import { motion, MotionConfig } from "framer-motion";
import type { ComponentPropsWithoutRef, ReactNode } from "react";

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

/** Shared entrance motion for route content. Product adapters bind reduced-motion preferences. */
export function MotionReveal({
  children,
  className,
  delay = 0,
  hoverLift = false,
  reducedMotion = "user",
  duration = 0.4,
  ease = [0.16, 1, 0.3, 1],
  ...props
}: MotionRevealProps) {
  return (
    <MotionConfig reducedMotion={reducedMotion}>
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay, duration, ease }}
        whileHover={hoverLift ? { y: -2 } : undefined}
        className={cn(className)}
        {...props}
      >
        {children}
      </motion.div>
    </MotionConfig>
  );
}
