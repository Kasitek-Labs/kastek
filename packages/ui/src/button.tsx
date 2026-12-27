import { useDesignPilotKit } from './pilot-kit.js'
import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'

import { cn } from './utils.js'

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-all duration-[150ms] disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 shrink-0 [&_svg]:shrink-0 outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:ring-destructive/20 dark:aria-invalid:ring-destructive/40 aria-invalid:border-destructive",
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive:
          'bg-destructive text-white hover:bg-destructive/90 focus-visible:ring-destructive/20 dark:focus-visible:ring-destructive/40 dark:bg-destructive/60',
        outline:
          'border bg-background shadow-xs hover:bg-accent hover:text-accent-foreground dark:bg-input/30 dark:border-input dark:hover:bg-input/50',
        secondary:
          'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost:
          'hover:bg-accent hover:text-accent-foreground dark:hover:bg-accent/50',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2 has-[>svg]:px-3',
        sm: 'h-8 rounded-md gap-1.5 px-3 has-[>svg]:px-2.5',
        lg: 'h-10 rounded-md px-6 has-[>svg]:px-4',
        icon: 'size-9',
        'icon-sm': 'size-8',
        'icon-lg': 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean
  loading?: boolean
  loadingLabel?: React.ReactNode
}

function kitButtonClassName(
  variant: ButtonProps['variant'],
  size: ButtonProps['size'],
  className?: string,
) {
  const variantClass =
    variant === 'destructive'
      ? 'kt-danger'
      : variant === 'ghost'
        ? 'kt-ghost'
        : variant === 'outline' || variant === 'secondary'
          ? 'kt-secondary'
          : variant === 'link'
            ? 'kt-ghost'
            : 'kt-primary'
  const sizeClass =
    size === 'sm' || size === 'icon-sm'
      ? 'kt-sm'
      : size === 'lg' || size === 'icon-lg'
        ? 'kt-lg'
        : undefined
  const icon = size?.startsWith('icon') ?? false
  const variantModifier =
    variant === 'outline'
      ? 'kt-outline bg-transparent'
      : variant === 'link'
        ? 'kt-link bg-transparent border-transparent text-[var(--kt-accent)] underline-offset-4 hover:bg-transparent hover:underline hover:text-[var(--kt-accent)]'
        : undefined
  return cn(
    'kt-btn',
    variantClass,
    sizeClass,
    icon && 'kt-icon size-[var(--kt-control)]',
    variantModifier,
    className,
  )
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
    const kit = useDesignPilotKit()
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
      <span
        aria-hidden="true"
        className={
          kit
            ? 'kt-spinner'
            : 'inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent motion-reduce:animate-none'
        }
      />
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
    const sharedProps = {
      ...rest,
      'data-slot': 'button',
      'data-size': size ?? 'default',
      'data-variant': variant ?? 'default',
      className: kit
        ? kitButtonClassName(variant, size, className)
        : cn(buttonVariants({ variant, size, className })),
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
