import type { ButtonHTMLAttributes, ReactNode } from "react";
import { Avatar as SharedAvatar, AvatarFallback } from "@kasitek-labs/ui/avatar";
import { Button as SharedButton } from "@kasitek-labs/ui/button";
import { EmptyState as SharedEmptyState } from "@kasitek-labs/ui/feedback";

export function cx(...values: Array<string | false | null | undefined>): string {
  return values.filter(Boolean).join(" ");
}

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "quiet";

const SHARED_BUTTON_VARIANT: Record<
  ButtonVariant,
  "default" | "secondary" | "ghost" | "destructive"
> = {
  primary: "default",
  secondary: "secondary",
  ghost: "ghost",
  danger: "destructive",
  quiet: "ghost",
};

export type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "accent";

export function Button({
  variant = "secondary",
  size = "md",
  className,
  children,
  type = "button",
  asChild = false,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md";
  asChild?: boolean;
}) {
  return (
    <SharedButton
      type={type}
      variant={SHARED_BUTTON_VARIANT[variant]}
      size={size === "sm" ? "sm" : "default"}
      asChild={asChild}
      className={className}
      {...rest}
    >
      {children}
    </SharedButton>
  );
}

export function Avatar({ name, size = "md" }: { name: string; size?: "sm" | "md" }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <SharedAvatar aria-hidden="true" data-size={size}>
      <AvatarFallback>{initials}</AvatarFallback>
    </SharedAvatar>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  secondaryAction,
}: {
  icon?: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
  secondaryAction?: ReactNode;
}) {
  const actions =
    action || secondaryAction ? (
      <>
        {action}
        {secondaryAction}
      </>
    ) : undefined;
  return (
    <SharedEmptyState
      icon={icon}
      title={title}
      description={description}
      actions={actions}
    />
  );
}

export function StatusDot({ tone }: { tone: Tone }) {
  return <span className={cx("status-dot", `status-dot-${tone}`)} aria-hidden="true" />;
}
