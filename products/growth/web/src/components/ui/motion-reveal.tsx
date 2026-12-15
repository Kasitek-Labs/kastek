"use client";

import { MotionReveal as SharedMotionReveal, type MotionRevealProps } from "@kasitek-labs/ui/motion-reveal";
import { useAppearance } from "@/lib/appearance";

export function MotionReveal(props: MotionRevealProps) {
  const preferences = useAppearance();
  return (
    <SharedMotionReveal
      {...props}
      reducedMotion={preferences.interface.reduceMotion ? "always" : "user"}
    />
  );
}
