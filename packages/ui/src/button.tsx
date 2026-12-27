import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from './utils.js'

const buttonVariants = cva('kt-btn', {
  variants: {
    variant: {
      default: 'kt-primary',
      destructive: 'kt-danger',
      outline: 'kt-secondary kt-outline bg-transparent',
      secondary: 'kt-secondary',
      ghost: 'kt-ghost',
      link: 'kt-ghost kt-link bg-transparent border-transparent text-[var(--kt-accent)] underline-offset-4 hover:bg-transparent hover:underline hover:text-[var(--kt-accent)]',
    },
    size: {
      default: '',
      sm: 'kt-sm',
      lg: 'kt-lg',
      icon: '',
      'icon-sm': 'kt-sm',
      'icon-lg': 'kt-lg',
    },
  },
  defaultVariants: {
    variant: 'default',
    size: 'default',
  },
})

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  loading?: boolean
  loadingLabel?: React.ReactNode
}

function blockableClick<T extends HTMLElement>(
  blocked: boolean,
  handler: React.MouseEventHandler<T> | undefined,
): React.MouseEventHandler<T> {
  return (event) => {
    if (blocked) {
      event.preventDefault()
      event.stopPropagation()
      return
    }
    handler?.(event)
  }
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      asChild = false,
      loading = false,
      loadingLabel,
      children,
      disabled,
      type,
      onClick,
      ...props
    },
    ref,
  ) => {
    const {
      'aria-busy': ariaBusy,
      'aria-disabled': ariaDisabled,
      ...rest
    } = props

    const blocked = Boolean(disabled || loading)
    const busy = loading ? true : ariaBusy
    const childIsButton =
      asChild && React.isValidElement(children) && children.type === 'button'
    const nativeButton = !asChild || childIsButton

    const spinner = (
      <span aria-hidden="true" className="kt-spinner" />
    )
    const loadingContent = (
      <>
        {spinner}
        {loadingLabel ?? 'Loading...'}
      </>
    )

    let slotChild: React.ReactNode = children
    if (asChild && React.isValidElement(children)) {
      const childProps = children.props as {
        onClick?: React.MouseEventHandler<HTMLElement>
      }
      const patch: Record<string, unknown> = {}
      if (loading) patch.children = loadingContent
      if (!childIsButton) {
        patch.onClick = blockableClick(blocked, childProps.onClick)
      }
      slotChild = React.cloneElement(
        children as React.ReactElement<Record<string, unknown>>,
        patch,
      )
    }

    const content = loading ? loadingContent : children
    const icon = size?.startsWith('icon') ?? false
    const sharedProps = {
      ...rest,
      'data-slot': 'button',
      'data-size': size ?? 'default',
      'data-variant': variant ?? 'default',
      className: cn(
        buttonVariants({ variant, size }),
        icon && 'kt-icon size-[var(--kt-control)]',
        className,
      ),
      'aria-busy': busy,
    }
    const Comp = asChild ? Slot : 'button'

    if (nativeButton) {
      return (
        <Comp
          {...sharedProps}
          ref={ref}
          type={type ?? 'submit'}
          disabled={blocked}
          onClick={onClick}
          aria-disabled={ariaDisabled}
        >
          {asChild ? slotChild : content}
        </Comp>
      )
    }

    return (
      <Comp
        {...sharedProps}
        ref={ref}
        aria-disabled={blocked ? true : ariaDisabled}
        onClick={blockableClick(blocked, onClick)}
      >
        {slotChild}
      </Comp>
    )
  },
)
Button.displayName = 'Button'

export { Button, buttonVariants }
