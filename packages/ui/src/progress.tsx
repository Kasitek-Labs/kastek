'use client'

import * as React from 'react'
import * as ProgressPrimitive from '@radix-ui/react-progress'

import { useDesignPilotKit } from './pilot-kit.js'
import { cn } from './utils.js'

type ProgressProps = React.ComponentProps<typeof ProgressPrimitive.Root>

function progressPercent(value?: number | null, max?: number | null) {
  const limit = max && Number.isFinite(max) && max > 0 ? max : 100
  return value && Number.isFinite(value) ? Math.min(100, Math.max(0, value / limit * 100)) : 0
}

function Progress({ className, value, max, getValueLabel, children, ...props }: ProgressProps) {
  const kit = useDesignPilotKit()
  const hasCustomSemantics =
    props.ref != null || props.asChild ||
    getValueLabel !== undefined ||
    props['aria-labelledby'] !== undefined ||
    props['aria-valuetext'] !== undefined ||
    children !== undefined

  if (kit?.Progress && !hasCustomSemantics) {
    return (
      <kit.Progress
        {...props}
        label={props['aria-label']?.trim() || 'Progress'}
        hideLabel
        data-slot="progress"
        className={className}
        value={value ?? undefined}
        max={max ?? undefined}
      />
    )
  }

  return (
    <ProgressPrimitive.Root
      data-slot="progress"
      className={cn(
        kit
          ? 'kt-feedback-progress bg-primary/20 relative h-2 w-full overflow-hidden rounded-full'
          : 'bg-primary/20 relative h-2 w-full overflow-hidden rounded-full',
        className,
      )}
      value={value}
      max={max}
      getValueLabel={getValueLabel}
      {...props}
    >
      {children ?? (
        <ProgressPrimitive.Indicator
          data-slot="progress-indicator"
          className={cn(
            'bg-primary h-full w-full flex-1 transition-all',
            kit &&
              'transition-[background-color,transform] duration-[var(--kt-motion-base)] ease-[var(--kt-motion-ease)]',
          )}
          style={{ transform: `translateX(-${100 - progressPercent(value, max)}%)` }}
        />
      )}
    </ProgressPrimitive.Root>
  )
}

export { Progress }
