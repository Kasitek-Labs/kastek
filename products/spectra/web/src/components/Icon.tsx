import type { CSSProperties } from "react";
import { icons, type IconName } from "../icons";

export function Icon({
  name,
  size,
  className,
  style,
}: {
  name: IconName | string;
  size?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const markup = icons[name] ?? icons.File;
  return (
    <span
      className={`icon ${className ?? ""}`}
      style={size ? { width: size, height: size, ...style } : style}
      aria-hidden="true"
      dangerouslySetInnerHTML={{ __html: markup }}
    />
  );
}
