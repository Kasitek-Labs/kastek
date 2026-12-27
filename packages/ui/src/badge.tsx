import { useDesignPilotKit } from './pilot-kit.js'
import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from './utils.js'

const badgeVariants = cva(
  'inline-flex items-center justify-center rounded-full border px-2 py-0.5 text-xs font-medium w-fit whitespace-nowrap shrink-0 [&>svg]:size-3 gap-1 [&>svg]:pointer-events-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive transition-[color,box-shadow] overflow-hidden',
  {
    variants: {
      variant: {
        default:
          'border-transparent bg-primary text-primary-foreground [a&]:hover:bg-primary/90',
        secondary:
          'border-transparent bg-secondary text-secondary-foreground [a&]:hover:bg-secondary/90',
        destructive:
          'border-transparent bg-destructive text-white [a&]:hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/60',
        outline:
          'text-foreground [a&]:hover:bg-accent [a&]:hover:text-accent-foreground',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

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

function kitBadgeClassName(variant: BadgeVariant, className?: string) {
  return cn(
    'kt-badge',
    `kt-badge-${variant}`,
    'gap-1 [&>svg]:size-3 [&>svg]:pointer-events-none',
    variant === 'default' && 'bg-[var(--kt-ink)] text-[var(--kt-bg)]',
    variant === 'outline' &&
      'border-[1px_solid_var(--kt-line)] bg-transparent text-[var(--kt-ink)]',
    className,
  )
}

function Badge({
  className,
  variant,
  asChild = false,
  ...props
}: BadgeProps) {
  const kit = useDesignPilotKit()
  const resolvedVariant: BadgeVariant = variant ?? 'default'
  const Comp = asChild ? Slot : 'span'

  if (kit) {
    return (
      <Comp
        {...props}
        data-slot="badge"
        data-variant={resolvedVariant}
        data-tone={badgeTones[resolvedVariant] ?? 'neutral'}
        className={kitBadgeClassName(resolvedVariant, className)}
      />
    )
  }

  return (
    <Comp
      {...props}
      data-slot="badge"
      data-variant={resolvedVariant}
      className={cn(badgeVariants({ variant }), className)}
    />
  )
}

export { Badge, badgeVariants }
