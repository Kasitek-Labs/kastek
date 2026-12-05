"use client";

import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import {
  getAgencyAssignmentsQueryKey,
  getAgencyClientSummaryQueryKey,
  useGetAgencyAssignments,
  useRemoveAgencyAssignment,
  useSaveAgencyAssignment,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/hooks/use-toast";

export default function AgencyClientTeam() {
  const params = useParams();
  const businessId = params.id ?? "";
  const queryClient = useQueryClient();
  const assignments = useGetAgencyAssignments(businessId, { enabled: !!businessId });
  const saveAssignment = useSaveAgencyAssignment();
  const removeAssignment = useRemoveAgencyAssignment();
  const [identityId, setIdentityId] = useState("");
  const [role, setRole] = useState("producer");

  async function addAssignment() {
    if (!identityId) return;
    try {
      await saveAssignment.mutateAsync({ id: businessId, identityId, role });
      await queryClient.invalidateQueries({ queryKey: getAgencyAssignmentsQueryKey(businessId) });
      setIdentityId("");
      setRole("producer");
      toast({ title: "Team updated" });
    } catch (reason) {
      toast({ title: "Could not update team", description: reason instanceof Error ? reason.message : undefined });
    }
  }

  async function remove(assignmentIdentityId: string) {
    try {
      await removeAssignment.mutateAsync({ id: businessId, identityId: assignmentIdentityId });
      await queryClient.invalidateQueries({ queryKey: getAgencyAssignmentsQueryKey(businessId) });
      await queryClient.invalidateQueries({ queryKey: getAgencyClientSummaryQueryKey(businessId) });
      toast({ title: "Assignment removed" });
    } catch (reason) {
      toast({ title: "Could not remove assignment", description: reason instanceof Error ? reason.message : undefined });
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-border bg-card p-4">
        <div className="grid min-w-48 flex-1 gap-2">
          <label htmlFor="assignment-member" className="text-sm font-medium">Agency member</label>
          <select id="assignment-member" value={identityId} onChange={(event) => setIdentityId(event.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
            <option value="">Select a member</option>
            {assignments.data?.members.map((member) => <option key={member.id} value={member.id}>{member.displayName || member.email}</option>)}
          </select>
        </div>
        <div className="grid gap-2">
          <label htmlFor="assignment-role" className="text-sm font-medium">Role</label>
          <select id="assignment-role" value={role} onChange={(event) => setRole(event.target.value)} className="h-10 rounded-md border border-input bg-card px-3 text-sm">
            <option value="lead">Lead</option>
            <option value="strategist">Strategist</option>
            <option value="producer">Producer</option>
          </select>
        </div>
        <Button type="button" onClick={() => void addAssignment()} disabled={!identityId || saveAssignment.isPending}>Assign</Button>
      </div>
      {assignments.data?.assignments.length ? (
        <div className="divide-y divide-border border-y border-border">
          {assignments.data.assignments.map((assignment) => (
            <div key={assignment.identityId} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div><p className="font-medium">{assignment.displayName || assignment.email}</p><p className="mt-1 text-sm text-muted-foreground capitalize">{assignment.role}</p></div>
              <Button type="button" variant="ghost" size="sm" onClick={() => void remove(assignment.identityId)}>Remove</Button>
            </div>
          ))}
        </div>
      ) : <p className="rounded-lg border border-border bg-card p-5 text-sm text-muted-foreground">No agency members assigned.</p>}
    </div>
  );
}
