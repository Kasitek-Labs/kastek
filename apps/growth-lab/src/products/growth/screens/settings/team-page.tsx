import * as React from "react";
import { useNavigate, useSearchParams } from "react-router";
import { toast } from "sonner";

import { TeamScreen, type TeamMemberItem } from "@kasitek-labs/ui/screens/settings";

import { growthTeam, type TeamMember } from "../../data/growth-data";

/**
 * Lab Team adapter: seeded demo members simulated against the shared
 * @kasitek-labs/ui TeamScreen (the same screen production renders
 * through its org membership APIs).
 */
export function TeamPage() {
  const navigate = useNavigate();
  const [members, setMembers] = React.useState<TeamMember[]>(growthTeam);
  const [searchParams, setSearchParams] = useSearchParams();

  React.useEffect(() => {
    if (searchParams.get("invite") !== "1") return;
    setSearchParams({}, { replace: true });
  }, [searchParams, setSearchParams]);

  const shared: TeamMemberItem[] = members.map((member) => ({
    id: member.id,
    name: member.name,
    email: member.email,
    role: member.role,
    status: member.status,
    detail: `Last active: ${member.lastActive}`,
  }));

  return (
    <TeamScreen
      members={shared}
      roles={["Owner", "Admin", "Member"]}
      showNameField
      backHref="/workspace/settings"
      onNavigateItem={(href) => navigate(href)}
      onInvite={({ name, email, role }) => {
        if (!name?.trim() || !email.trim()) return;
        const member: TeamMember = {
          id: `team_${Date.now()}`,
          name: name.trim(),
          email: email.trim(),
          role: role as TeamMember["role"],
          status: "Invited",
          lastActive: "—",
        };
        setMembers((current) => [...current, member]);
        toast.success("Invitation sent.");
      }}
      onRoleChange={(item, role) => {
        setMembers((current) =>
          current.map((member) => (member.id === item.id ? { ...member, role: role as TeamMember["role"] } : member)),
        );
        toast.success("Role updated.");
      }}
      onRemove={(item) => {
        setMembers((current) => current.filter((member) => member.id !== item.id));
        toast.success("Team member removed.");
      }}
    />
  );
}
