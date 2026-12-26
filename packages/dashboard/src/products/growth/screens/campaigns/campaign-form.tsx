import * as React from "react";

import { Button } from "@kasitek-labs/ui/button";
import { Input } from "@kasitek-labs/ui/input";
import { Label } from "@kasitek-labs/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@kasitek-labs/ui/select";
import { Textarea } from "@kasitek-labs/ui/textarea";

import type { Campaign } from "@/shared/data/types";
import {
  campaignAudiences,
  campaignTemplates,
  DEFAULT_SCHEDULE_VALUE,
} from "./campaign-data";

export type CampaignScheduleMode = "draft" | "later" | "now";

export type CampaignFormResult = {
  name: string;
  description: string;
  templateName: string;
  audience: string;
  connectionLabel: string;
  scheduleMode: CampaignScheduleMode;
  scheduledAt: string | null;
};

export function CampaignForm({
  campaign,
  activeOrgName,
  initialTemplate,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  campaign?: Campaign;
  activeOrgName: string;
  initialTemplate?: string;
  submitLabel: string;
  onSubmit: (result: CampaignFormResult) => void;
  onCancel: () => void;
}) {
  const [name, setName] = React.useState(campaign?.name ?? "");
  const [description, setDescription] = React.useState(campaign?.description ?? "");
  const [templateName, setTemplateName] = React.useState(
    campaign?.templateName ?? initialTemplate ?? campaignTemplates[0],
  );
  const [audience, setAudience] = React.useState(campaign?.audience ?? campaignAudiences[0]);
  const [connectionLabel] = React.useState(campaign?.connectionLabel ?? activeOrgName);
  const [scheduleMode, setScheduleMode] = React.useState<CampaignScheduleMode>("draft");
  const [scheduledAt, setScheduledAt] = React.useState(DEFAULT_SCHEDULE_VALUE);
  const [errors, setErrors] = React.useState<{ name?: string; scheduledAt?: string }>({});

  const editing = Boolean(campaign);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextErrors: typeof errors = {};
    if (!name.trim()) nextErrors.name = "Campaign name is required.";
    if (!editing && scheduleMode === "later" && !scheduledAt) {
      nextErrors.scheduledAt = "Choose a date and time.";
    }
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    onSubmit({
      name: name.trim(),
      description: description.trim(),
      templateName,
      audience,
      connectionLabel,
      scheduleMode: editing ? "draft" : scheduleMode,
      scheduledAt:
        !editing && scheduleMode === "later" && scheduledAt
          ? new Date(scheduledAt).toISOString()
          : null,
    });
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="campaign-name">Campaign name</Label>
        <Input
          id="campaign-name"
          value={name}
          onChange={(event) => {
            setName(event.target.value);
            if (errors.name) setErrors((current) => ({ ...current, name: undefined }));
          }}
          placeholder="April content digest"
          autoFocus
          aria-invalid={Boolean(errors.name)}
        />
        {errors.name ? <p className="text-[11px] text-destructive">{errors.name}</p> : null}
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="campaign-description">Description</Label>
        <Textarea
          id="campaign-description"
          value={description}
          onChange={(event) => setDescription(event.target.value)}
          placeholder="What is this campaign for?"
          className="min-h-20"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Template</Label>
          <Select value={templateName} onValueChange={setTemplateName}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {campaignTemplates.map((template) => (
                <SelectItem key={template} value={template}>
                  {template}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label>Audience</Label>
          <Select value={audience} onValueChange={setAudience}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {campaignAudiences.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Connection</Label>
          <Select value={connectionLabel} disabled>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={connectionLabel}>{connectionLabel} · WhatsApp</SelectItem>
            </SelectContent>
          </Select>
        </div>

        {!editing ? (
          <div className="space-y-1.5">
            <Label>When to send</Label>
            <Select
              value={scheduleMode}
              onValueChange={(value) => setScheduleMode(value as CampaignScheduleMode)}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="draft">Save as draft</SelectItem>
                <SelectItem value="later">Schedule for later</SelectItem>
                <SelectItem value="now">Send now</SelectItem>
              </SelectContent>
            </Select>
          </div>
        ) : null}
      </div>

      {!editing && scheduleMode === "later" ? (
        <div className="space-y-1.5">
          <Label htmlFor="campaign-schedule">Schedule</Label>
          <Input
            id="campaign-schedule"
            type="datetime-local"
            value={scheduledAt}
            onChange={(event) => {
              setScheduledAt(event.target.value);
              if (errors.scheduledAt) {
                setErrors((current) => ({ ...current, scheduledAt: undefined }));
              }
            }}
            aria-invalid={Boolean(errors.scheduledAt)}
          />
          {errors.scheduledAt ? (
            <p className="text-[11px] text-destructive">{errors.scheduledAt}</p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button type="submit">{submitLabel}</Button>
      </div>
    </form>
  );
}
