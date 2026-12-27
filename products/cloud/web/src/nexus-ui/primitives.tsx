import {
  useState,
  type ButtonHTMLAttributes,
  type ReactNode,
} from "react";
import { Avatar as SharedAvatar, AvatarFallback } from "@kasitek-labs/ui/avatar";
import { Button as SharedButton } from "@kasitek-labs/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@kasitek-labs/ui/dialog";
import { EmptyState as SharedEmptyState } from "@kasitek-labs/ui/feedback";
import { Field as SharedField, PasswordField as SharedPasswordField } from "@kasitek-labs/ui/fields";
import { Eye, EyeOff, X } from "@kasitek-labs/ui/icons";
import { useDesignPilotKit } from "@kasitek-labs/ui/pilot-kit";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@kasitek-labs/ui/sheet";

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

export function Button({
  variant = "secondary",
  size = "md",
  className,
  children,
  type = "button",
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: "sm" | "md";
}) {
  return (
    <SharedButton
      type={type}
      variant={SHARED_BUTTON_VARIANT[variant]}
      size={size === "sm" ? "sm" : "default"}
      className={cx("btn", `btn-${variant}`, size === "sm" && "btn-sm", className)}
      {...rest}
    >
      {children}
    </SharedButton>
  );
}

export type Tone = "neutral" | "success" | "warning" | "danger" | "info" | "accent";

function designTone(tone: Tone): "neutral" | "success" | "warning" | "danger" | "info" {
  return tone === "accent" ? "info" : tone;
}

export function Badge({
  tone = "neutral",
  children,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}) {
  const kit = useDesignPilotKit();
  const classes = cx("badge", `badge-${tone}`, className);
  if (kit) {
    return (
      <kit.Badge tone={designTone(tone)} className={classes}>
        {children}
      </kit.Badge>
    );
  }
  return (
    <span className={classes} data-tone={designTone(tone)}>
      {children}
    </span>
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
    <SharedAvatar
      className={cx("avatar", size === "sm" && "avatar-sm")}
      aria-hidden="true"
    >
      <AvatarFallback>{initials}</AvatarFallback>
    </SharedAvatar>
  );
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
  footer,
  size = "md",
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  if (!open) return null;
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        {...(description ? {} : { "aria-describedby": undefined })}
        style={{
          maxWidth:
            size === "sm"
              ? "min(440px, calc(100vw - 32px))"
              : size === "lg"
                ? "min(800px, calc(100vw - 32px))"
                : "min(600px, calc(100vw - 32px))",
        }}
        className={cx("nexus-dialog dialog", `dialog-${size}`)}
      >
        <div className="dialog-head">
          <div>
            <DialogTitle>{title}</DialogTitle>
            {description ? (
              <DialogDescription className="muted">{description}</DialogDescription>
            ) : null}
          </div>
          <DialogClose asChild>
            <button
              type="button"
              className="icon-btn"
              aria-label="Close dialog"
            >
              <X size={18} />
            </button>
          </DialogClose>
        </div>
        <div className="dialog-body">{children}</div>
        {footer ? <DialogFooter className="dialog-foot">{footer}</DialogFooter> : null}
      </DialogContent>
    </Dialog>
  );
}

export function Drawer({
  open,
  title,
  onClose,
  children,
  width = "normal",
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
  width?: "normal" | "wide";
}) {
  if (!open) return null;
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <SheetContent
        side="right"
        aria-describedby={undefined}
        style={{
          width: width === "wide" ? "min(600px, 94vw)" : "min(460px, 94vw)",
          maxWidth: "94vw",
        }}
        className={cx("nexus-drawer drawer", width === "wide" && "drawer-wide")}
      >
        <SheetHeader className="drawer-head">
          <SheetTitle>{title}</SheetTitle>
        </SheetHeader>
        <div className="drawer-body">{children}</div>
      </SheetContent>
    </Sheet>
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
      className="empty-state"
      icon={icon}
      title={title}
      description={description}
      actions={actions}
    />
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  optional,
}: {
  label: string;
  hint?: string;
  error?: string;
  optional?: boolean;
  children: ReactNode;
}) {
  return (
    <SharedField
      className="field"
      labelClassName="field-label"
      label={
        <>
          {label}
          {optional ? <span className="field-optional">Optional</span> : null}
        </>
      }
      hint={hint}
      error={error}
    >
      {children}
    </SharedField>
  );
}

export function PasswordField({
  id,
  value,
  onChange,
  autoComplete = "current-password",
  placeholder,
  label = "Password",
  error,
  hint,
  optional,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete?: string;
  placeholder?: string;
  label?: string;
  error?: string;
  hint?: string;
  optional?: boolean;
}) {
  const kit = useDesignPilotKit();
  const [visible, setVisible] = useState(false);
  if (kit) {
    return (
      <SharedPasswordField
        id={id}
        label={optional ? `${label} (optional)` : label}
        hint={hint}
        error={error}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        autoComplete={autoComplete}
        placeholder={placeholder}
        className="field-input"
      />
    );
  }
  const visibilityLabel = visible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`;
  return (
    <SharedField
      className="field"
      labelClassName="field-label"
      label={
        <>
          {label}
          {optional ? <span className="field-optional">Optional</span> : null}
        </>
      }
      hint={hint}
      error={error}
    >
      <div className="password-input">
        <input
          id={id}
          type={visible ? "text" : "password"}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
        />
        <button
          type="button"
          className="password-visibility"
          onClick={() => setVisible((current) => !current)}
          aria-label={visibilityLabel}
          aria-pressed={visible}
          title={visibilityLabel}
        >
          {visible ? <EyeOff size={15} /> : <Eye size={15} />}
        </button>
      </div>
    </SharedField>
  );
}

export function StatusDot({ tone }: { tone: Tone }) {
  return <span className={cx("status-dot", `status-dot-${tone}`)} aria-hidden="true" />;
}
