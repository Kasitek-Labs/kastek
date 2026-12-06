"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "@/lib/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@/lib/zod-resolver";
import { selectAgencyWorkspace, tenantFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Input } from "@kasitek-labs/ui/input";
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { AuthShell } from "@/components/auth-shell";
import { PasswordField } from "@/components/password-field";
import { useTenantContext } from "@/lib/tenant-context-provider";

const acceptAdminInviteSchema = z
  .object({
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string().min(8, "Confirm your password"),
    name: z.string().optional(),
  })
  .refine((values) => values.password === values.confirmPassword, {
    path: ["confirmPassword"],
    message: "Passwords do not match",
  });

export default function AdminSetupScreen() {
  const router = useRouter();
  const { refresh } = useAuth();
  const { logoUrl, refresh: refreshTenantContext } = useTenantContext();
  const searchParams = useSearchParams();
  const token = useMemo(() => searchParams.get("token") ?? "", [searchParams]);
  const [isLoadingInvite, setIsLoadingInvite] = useState(true);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteEmail, setInviteEmail] = useState<string | null>(null);
  const [workspaceDisplayName, setWorkspaceDisplayName] = useState<string | null>(null);
  const [workspaceSlug, setWorkspaceSlug] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);

  const form = useForm<z.infer<typeof acceptAdminInviteSchema>>({
    resolver: zodResolver(acceptAdminInviteSchema),
    defaultValues: {
      password: "",
      confirmPassword: "",
      name: "",
    },
  });

  useEffect(() => {
    let active = true;

    if (!token) {
      setInviteError("Invite token is missing");
      setIsLoadingInvite(false);
      return;
    }

    void tenantFetch<{
      invite: {
        email: string;
        name?: string | null;
        workspaceDisplayName: string;
        workspaceSlug: string;
        isValid: boolean;
      };
    }>(`/api/auth/admin-invite?token=${encodeURIComponent(token)}`, {
      method: "GET",
    })
      .then((payload) => {
        if (!active) return;

        if (!payload.invite.isValid) {
          setInviteError("This invite is no longer valid");
          return;
        }

        setInviteEmail(payload.invite.email);
        setWorkspaceDisplayName(payload.invite.workspaceDisplayName);
        setWorkspaceSlug(payload.invite.workspaceSlug);
        form.setValue("name", payload.invite.name ?? "");
      })
      .catch((error) => {
        if (active) {
          setInviteError(error instanceof Error ? error.message : "Unable to load invite");
        }
      })
      .finally(() => {
        if (active) {
          setIsLoadingInvite(false);
        }
      });

    return () => {
      active = false;
    };
  }, [form, token]);

  const onSubmit = async (values: z.infer<typeof acceptAdminInviteSchema>) => {
    if (!token) {
      form.setError("root", { message: "Invite token is missing" });
      return;
    }

    try {
      const result = await tenantFetch<{
        user?: { workspaceSlug?: string };
      }>("/api/auth/accept-admin-invite", {
        method: "POST",
        body: JSON.stringify({
          token,
          password: values.password,
          name: values.name,
        }),
      });
      const slug = result.user?.workspaceSlug ?? workspaceSlug;
      if (slug) selectAgencyWorkspace(slug);
      await refresh();
      await refreshTenantContext();
      setSuccess(true);
      setTimeout(() => router.replace("/"), 900);
    } catch (error) {
      form.setError("root", {
        message: error instanceof Error ? error.message : "Unable to finish setup",
      });
    }
  };

  return (
    <AuthShell
      brandName={workspaceDisplayName ?? "Workspace"}
      logoUrl={logoUrl}
      homeHref="/login"
      homeLabel="Sign in"
    >
      <h1 className="auth-card-title">Set up your account</h1>
      <p className="auth-card-description">Create your workspace password.</p>

      <div className="mt-7">
        {isLoadingInvite ? (
          <div className="space-y-3" aria-hidden="true">
            <div className="h-11 animate-pulse rounded-md bg-[#171a220d]" />
            <div className="h-11 animate-pulse rounded-md bg-[#171a220d]" />
            <div className="h-11 animate-pulse rounded-md bg-[#171a220d]" />
          </div>
        ) : inviteError ? (
          <div className="rounded-lg border border-[#a83c3433] bg-[#a83c340f] px-4 py-5 text-center text-sm text-[#81352e]">
            {inviteError}
          </div>
        ) : success ? (
          <div className="rounded-lg border border-[#171a221f] bg-[#f8f6ef] px-4 py-5 text-center text-sm text-[#171a22]">
            Password created. Redirecting to your workspace.
          </div>
        ) : (
          <Form {...form}>
            <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
              {inviteEmail ? (
                <div className="rounded-lg border border-[#171a221f] bg-[#f8f6ef] px-4 py-3 text-sm">
                  <div className="font-medium text-[#171a22]">{inviteEmail}</div>
                  <div className="text-[#626874]">Workspace sign-in email</div>
                </div>
              ) : null}
              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel className="auth-label">Name</FormLabel>
                    <FormControl>
                      <Input className="auth-input" autoComplete="name" placeholder="Jane Doe" {...field} />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="password"
                render={({ field, fieldState }) => (
                  <PasswordField
                    id="password"
                    label="Password"
                    value={field.value}
                    onChange={field.onChange}
                    autoComplete="new-password"
                    placeholder="At least 8 characters"
                    error={fieldState.error?.message}
                    disabled={form.formState.isSubmitting}
                  />
                )}
              />
              <FormField
                control={form.control}
                name="confirmPassword"
                render={({ field, fieldState }) => (
                  <PasswordField
                    id="confirm-password"
                    label="Confirm password"
                    value={field.value}
                    onChange={field.onChange}
                    autoComplete="new-password"
                    placeholder="Repeat your password"
                    error={fieldState.error?.message}
                    disabled={form.formState.isSubmitting}
                  />
                )}
              />
              {form.formState.errors.root ? (
                <p className="auth-error">{form.formState.errors.root.message}</p>
              ) : null}
              <button
                type="submit"
                className="auth-primary"
                disabled={form.formState.isSubmitting}
              >
                {form.formState.isSubmitting ? "Saving..." : "Complete setup"}
              </button>
            </form>
          </Form>
        )}
      </div>
    </AuthShell>
  );
}
