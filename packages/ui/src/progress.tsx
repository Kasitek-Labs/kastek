'use client'

import * as React from 'react'
import * as ProgressPrimitive from '@radix-ui/react-progress'

import { cn } from './utils.js'

type ProgressProps = React.ComponentPropsWithoutRef<typeof ProgressPrimitive.Root>

function progressPercent(value?: number | null, max?: number | null) {
  const limit = max && Number.isFinite(max) && max > 0 ? max : 100
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(100, Math.max(0, (value / limit) * 100))
    : 0
}

const Progress = React.forwardRef<
  React.ElementRef<typeof ProgressPrimitive.Root>,
  ProgressProps
>(function Progress({ className, value, max, getValueLabel, children, ...props }, ref) {
  const indeterminate =
    value === undefined || value === null || !Number.isFinite(value)
  const percent = progressPercent(value, max)

  return (
    <ProgressPrimitive.Root
      ref={ref}
      data-slot="progress"
      data-indeterminate={indeterminate || undefined}
      data-size="md"
      className={cn('kt-progress kt-feedback-progress', className)}
      value={value}
      max={max}
      getValueLabel={getValueLabel}
      {...props}
    >
      {children ?? (
        <ProgressPrimitive.Indicator
          data-slot="progress-indicator"
          className="kt-progress-bar"
          style={indeterminate ? undefined : { width: `${percent}%` }}
        />
      )}
    </ProgressPrimitive.Root>
  )
})

Progress.displayName = 'Progress'

export { Progress }
