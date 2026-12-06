"use client";

import { useState } from "react";
import { useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { UserMinus, UserPlus } from "lucide-react";
import {
  getAgencyAssignmentsQueryKey,
  getAgencyClientSummaryQueryKey,
  useGetAgencyAssignments,
  useListWorkspaceStaff,
  useRemoveAgencyAssignment,
  useSaveAgencyAssignment,
} from "@workspace/api-client-react";
import { Badge } from "@kasitek-labs/ui/badge";
import { Button } from "@kasitek-labs/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@kasitek-labs/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@kasitek-labs/ui/alert-dialog";
import { Skeleton } from "@kasitek-labs/ui/skeleton";
import { toast } from "@/hooks/use-toast";
import { EmptyPanel, InitialsAvatar, PageHeader, PageSection, WorkspacePage } from "@/components/engagement-ui";

type Assignment = {
  identityId: string;
  role: string;
  displayName: string | null;
  email: string;
  createdAt: string;
};

export default function AgencyClientTeam() {
  const params = useParams();
  const businessId = params.id ?? "";
  const queryClient = useQueryClient();
  const assignments = useGetAgencyAssignments(businessId, { enabled: !!businessId });
  const staff = useListWorkspaceStaff();
  const saveAssignment = useSaveAgencyAssignment();
  const removeAssignment = useRemoveAgencyAssignment();
  const [assignOpen, setAssignOpen] = useState(false);
  const [identityId, setIdentityId] = useState("");
  const [role, setRole] = useState("producer");
  const [assignError, setAssignError] = useState("");
  const [removeTarget, setRemoveTarget] = useState<Assignment | null>(null);

  function openAssign() {
    setIdentityId("");
    setRole("producer");
    setAssignError("");
    setAssignOpen(true);
  }

  async function addAssignment() {
    if (!identityId) {
      setAssignError("Choose an agency member.");
      return;
    }
    setAssignError("");
    try {
      await saveAssignment.mutateAsync({ id: businessId, identityId, role });
      await queryClient.invalidateQueries({ queryKey: getAgencyAssignmentsQueryKey(businessId) });
      await queryClient.invalidateQueries({ queryKey: getAgencyClientSummaryQueryKey(businessId) });
      setAssignOpen(false);
      toast({ title: "Team updated" });
    } catch (reason) {
      setAssignError(reason instanceof Error ? reason.message : "Could not update the team.");
    }
  }

  async function remove() {
    if (!removeTarget) return;
    try {
      await removeAssignment.mutateAsync({ id: businessId, identityId: removeTarget.identityId });
      await queryClient.invalidateQueries({ queryKey: getAgencyAssignmentsQueryKey(businessId) });
      await queryClient.invalidateQueries({ queryKey: getAgencyClientSummaryQueryKey(businessId) });
      setRemoveTarget(null);
      toast({ title: "Assignment removed" });
    } catch (reason) {
      toast({
        title: "Could not remove assignment",
        description: reason instanceof Error ? reason.message : undefined,
      });
    }
  }

  return (
    <WorkspacePage>
      <PageHeader
        title="Team"
        description="Agency members and workspace staff for this client."
        action={
          <Button type="button" onClick={openAssign}>
            <UserPlus />
            Assign member
          </Button>
        }
      />

      <PageSection
        title="Agency team"
        description="People from your agency assigned to this client."
      >
        {assignments.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : assignments.data?.assignments.length ? (
          <div className="divide-y divide-border border-y border-border">
            {assignments.data.assignments.map((assignment) => (
              <div key={assignment.identityId} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <InitialsAvatar name={assignment.displayName || assignment.email} />
                  <div className="min-w-0">
                    <p className="truncate font-medium">{assignment.displayName || assignment.email}</p>
                    <p className="truncate text-sm text-muted-foreground">{assignment.email}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge variant="outline" className="capitalize">{assignment.role}</Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove ${assignment.displayName || assignment.email}`}
                    onClick={() => setRemoveTarget(assignment)}
                  >
                    <UserMinus />
                    Remove
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyPanel
            title="No one assigned yet"
            description="Assign an agency member to this client."
            action={<Button type="button" variant="outline" onClick={openAssign}>Assign member</Button>}
          />
        )}
      </PageSection>

      <PageSection
        title="Workspace staff"
        description="People who can sign in to the client workspace."
      >
        {staff.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : staff.data?.length ? (
          <div className="divide-y divide-border border-y border-border">
            {staff.data.map((member) => (
              <div key={member.id} className="flex flex-wrap items-center justify-between gap-3 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  <InitialsAvatar name={member.name || member.email} />
                  <div className="min-w-0">
                    <p className="truncate font-medium">{member.name || member.email}</p>
                    <p className="truncate text-sm text-muted-foreground">{member.email}</p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {member.roles.map((item) => (
                    <Badge key={item} variant="outline" className="capitalize">{item.replaceAll("_", " ")}</Badge>
                  ))}
                  <Badge variant={member.status === "active" ? "secondary" : "outline"} className="capitalize">
                    {member.status}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="border-y border-border py-6 text-sm text-muted-foreground">No workspace staff yet.</p>
        )}
      </PageSection>

      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Assign member</DialogTitle>
            <DialogDescription>Add an agency member to this client's team.</DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void addAssignment();
            }}
          >
            <div className="grid gap-2">
              <label htmlFor="assignment-member" className="text-sm font-medium">Agency member</label>
              <select
                id="assignment-member"
                value={identityId}
                onChange={(event) => setIdentityId(event.target.value)}
                className="h-10 rounded-md border border-input bg-card px-3 text-sm"
              >
                <option value="">Select a member</option>
                {assignments.data?.members.map((member) => (
                  <option key={member.id} value={member.id}>{member.displayName || member.email}</option>
                ))}
              </select>
            </div>
            <div className="grid gap-2">
              <label htmlFor="assignment-role" className="text-sm font-medium">Role</label>
              <select
                id="assignment-role"
                value={role}
                onChange={(event) => setRole(event.target.value)}
                className="h-10 rounded-md border border-input bg-card px-3 text-sm"
              >
                <option value="lead">Lead</option>
                <option value="strategist">Strategist</option>
                <option value="producer">Producer</option>
              </select>
            </div>
            {assignError ? <p role="alert" className="text-sm text-destructive">{assignError}</p> : null}
            <DialogFooter className="border-t border-border pt-4">
              <Button type="button" variant="outline" onClick={() => setAssignOpen(false)}>Cancel</Button>
              <Button type="submit" loading={saveAssignment.isPending} loadingLabel="Assigning...">Assign member</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={removeTarget !== null} onOpenChange={(open) => { if (!open) setRemoveTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove assignment?</AlertDialogTitle>
            <AlertDialogDescription>
              {removeTarget?.displayName || removeTarget?.email || "This member"} will no longer be assigned to this client. Their agency membership stays the same.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => void remove()}
              disabled={removeAssignment.isPending}
            >
              {removeAssignment.isPending ? "Removing..." : "Remove"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </WorkspacePage>
  );
}
