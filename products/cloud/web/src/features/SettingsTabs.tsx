import { NavLink } from "react-router-dom";
import { cx } from "@/components/ui";

export function SettingsTabs() {
  return (
    <div className="cloud-settings-tabs" role="navigation" aria-label="Settings sections">
      <NavLink to="/settings" end className={({ isActive }) => cx("cloud-settings-tab", isActive && "active")}>
        General
      </NavLink>
      <NavLink to="/settings/connections" className={({ isActive }) => cx("cloud-settings-tab", isActive && "active")}>
        Connections
      </NavLink>
    </div>
  );
}
