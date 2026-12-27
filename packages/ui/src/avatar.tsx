'use client'

import { useDesignPilotKit } from './pilot-kit.js'
import * as React from 'react'
import * as AvatarPrimitive from '@radix-ui/react-avatar'

import { cn } from './utils.js'

function Avatar({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Root>) {
  const kit = useDesignPilotKit()
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn(
        kit ? 'kt-avatar relative' : 'relative flex size-8 shrink-0 overflow-hidden rounded-full',
        className,
      )}
      {...props}
    />
  )
}

function AvatarImage({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  const kit = useDesignPilotKit()
  return (
    <AvatarPrimitive.Image
      data-slot="avatar-image"
      className={cn(!kit && 'aspect-square size-full', className)}
      {...props}
    />
  )
}

function AvatarFallback({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Fallback>) {
  const kit = useDesignPilotKit()
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(
        kit
          ? 'kt-avatar-fallback'
          : 'bg-muted flex size-full items-center justify-center rounded-full',
        className,
      )}
      {...props}
    />
  )
}

export { Avatar, AvatarImage, AvatarFallback }
