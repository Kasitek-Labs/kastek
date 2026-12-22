import { NavLink } from "react-router-dom";
import { cx } from "@/nexus-ui";

export function SettingsTabs({ serverId }: { serverId?: string }) {
  return (
    <div className="cloud-settings-tabs" role="navigation" aria-label="Settings sections">
      <NavLink to="/settings" end className={({ isActive }) => cx("cloud-settings-tab", isActive && "active")}>
        Workspace
      </NavLink>
      <NavLink to="/usage" className={({ isActive }) => cx("cloud-settings-tab", isActive && "active")}>Billing &amp; usage</NavLink>
      {serverId && <NavLink to={`/settings/connections/${serverId}/workspace/settings`}
        className={({ isActive }) => cx("cloud-settings-tab", isActive && "active")}>Server settings</NavLink>}
    </div>
  );
}
