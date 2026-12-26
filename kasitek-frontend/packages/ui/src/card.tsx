import { useDesignPilotKit } from './pilot-kit.js'
import * as React from 'react'

import { cn } from './utils.js'

function Card({ className, children, ...props }: React.ComponentProps<'div'>) {
  const kit = useDesignPilotKit()
  if (kit) {
    return (
      <kit.Card
        data-slot="card"
        className={cn('v-card kt-surface-card flex flex-col', className)}
        {...props}
      >
        {children}
      </kit.Card>
    )
  }
  return (
    <div
      data-slot="card"
      className={cn(
        'v-card bg-card text-card-foreground flex flex-col gap-6 rounded-xl border shadow-card',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  const kit = useDesignPilotKit()
  return (
    <div
      data-slot="card-header"
      className={cn(
        '@container/card-header grid auto-rows-min grid-rows-[auto_auto] items-start gap-2 has-data-[slot=card-action]:grid-cols-[1fr_auto] [.border-b]:pb-6',
        !kit && 'px-[var(--density-card-padding)]',
        className,
      )}
      {...props}
    />
  )
}

function CardTitle({ className, ...props }: React.ComponentProps<'div'>) {
  const kit = useDesignPilotKit()
  return (
    <div
      data-slot="card-title"
      data-size={kit ? 'sm' : undefined}
      className={cn(kit ? 'kt-heading' : 'leading-none font-semibold', className)}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: React.ComponentProps<'div'>) {
  const kit = useDesignPilotKit()
  return (
    <div
      data-slot="card-description"
      className={cn(!kit && 'text-muted-foreground text-sm', className)}
      {...props}
    />
  )
}

function CardAction({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-action"
      className={cn(
        'col-start-2 row-span-2 row-start-1 self-start justify-self-end',
        className,
      )}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  const kit = useDesignPilotKit()
  return (
    <div
      data-slot="card-content"
      className={cn(!kit && 'px-[var(--density-card-padding)]', className)}
      {...props}
    />
  )
}

function CardFooter({ className, ...props }: React.ComponentProps<'div'>) {
  const kit = useDesignPilotKit()
  return (
    <div
      data-slot="card-footer"
      className={cn(
        'flex items-center [.border-t]:pt-6',
        !kit && 'px-[var(--density-card-padding)]',
        className,
      )}
      {...props}
    />
  )
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
}
