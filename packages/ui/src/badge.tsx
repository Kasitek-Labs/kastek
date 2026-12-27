import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from './utils.js'

const badgeVariants = cva('kt-badge', {
  variants: {
    variant: {
      default:
        'kt-badge-default gap-1 [&>svg]:size-3 [&>svg]:pointer-events-none bg-[var(--kt-ink)] text-[var(--kt-bg)]',
      secondary:
        'kt-badge-secondary gap-1 [&>svg]:size-3 [&>svg]:pointer-events-none',
      destructive:
        'kt-badge-destructive gap-1 [&>svg]:size-3 [&>svg]:pointer-events-none',
      outline:
        'kt-badge-outline gap-1 [&>svg]:size-3 [&>svg]:pointer-events-none border-[1px_solid_var(--kt-line)] bg-transparent text-[var(--kt-ink)]',
    },
  },
  defaultVariants: {
    variant: 'default',
  },
})

export interface BadgeProps
  extends React.ComponentProps<'span'>,
    VariantProps<typeof badgeVariants> {
  asChild?: boolean
}

type BadgeVariant = NonNullable<BadgeProps['variant']>

const badgeTones: Record<BadgeVariant, 'neutral' | 'danger'> = {
  default: 'neutral',
  secondary: 'neutral',
  destructive: 'danger',
  outline: 'neutral',
}

function Badge({
  className,
  variant,
  asChild = false,
  ...props
}: BadgeProps) {
  const resolvedVariant: BadgeVariant = variant ?? 'default'
  const Comp = asChild ? Slot : 'span'

  return (
    <Comp
      {...props}
      data-slot="badge"
      data-variant={resolvedVariant}
      data-tone={badgeTones[resolvedVariant] ?? 'neutral'}
      className={cn(badgeVariants({ variant: resolvedVariant }), className)}
    />
  )
}

export { Badge, badgeVariants }
