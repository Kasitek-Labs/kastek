-- Additive Phase 5 marketing records. No existing table is altered except adding FK constraints
-- from new child tables; existing Growth records remain untouched.
CREATE TABLE "MarketingCampaign" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "clientId" TEXT,
  "name" TEXT NOT NULL,
  "subtitle" TEXT NOT NULL DEFAULT '',
  "mode" TEXT NOT NULL DEFAULT 'quick_send',
  "status" TEXT NOT NULL DEFAULT 'planning',
  "duration" TEXT,
  "setupComplete" BOOLEAN NOT NULL DEFAULT false,
  "setupStep" TEXT,
  "nextActionLabel" TEXT NOT NULL DEFAULT 'Plan campaign',
  "startMonth" TEXT NOT NULL DEFAULT '',
  "dateRange" TEXT NOT NULL DEFAULT 'Undated',
  "nextReviewAt" TIMESTAMP(3),
  "reviewCadence" TEXT,
  "carryOverPolicy" TEXT NOT NULL DEFAULT 'reset',
  "closedAt" TIMESTAMP(3),
  "closureNote" TEXT,
  "emergencyPaused" BOOLEAN NOT NULL DEFAULT false,
  "channels" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "brief" JSONB NOT NULL DEFAULT '{}'::jsonb,
  "plan" JSONB,
  "phases" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "settings" JSONB,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "createdBy" TEXT NOT NULL,
  "updatedBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingCampaign_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MarketingCampaign_orgId_status_idx" ON "MarketingCampaign"("orgId", "status");
CREATE INDEX "MarketingCampaign_orgId_clientId_updatedAt_idx" ON "MarketingCampaign"("orgId", "clientId", "updatedAt");
CREATE INDEX "MarketingCampaign_orgId_createdAt_idx" ON "MarketingCampaign"("orgId", "createdAt");
ALTER TABLE "MarketingCampaign" ADD CONSTRAINT "MarketingCampaign_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MarketingCampaignContentLink" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "clientId" TEXT,
  "campaignId" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "phaseKey" TEXT,
  "linkedBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingCampaignContentLink_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MarketingCampaignContentLink_orgId_postId_key" ON "MarketingCampaignContentLink"("orgId", "postId");
CREATE UNIQUE INDEX "MarketingCampaignContentLink_campaignId_postId_key" ON "MarketingCampaignContentLink"("campaignId", "postId");
CREATE INDEX "MarketingCampaignContentLink_orgId_campaignId_idx" ON "MarketingCampaignContentLink"("orgId", "campaignId");
CREATE INDEX "MarketingCampaignContentLink_orgId_postId_idx" ON "MarketingCampaignContentLink"("orgId", "postId");
ALTER TABLE "MarketingCampaignContentLink" ADD CONSTRAINT "MarketingCampaignContentLink_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MarketingCampaignContentLink" ADD CONSTRAINT "MarketingCampaignContentLink_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "MarketingCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MarketingCampaignContentLink" ADD CONSTRAINT "MarketingCampaignContentLink_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MarketingCampaignTransition" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "campaignId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "reason" TEXT,
  "revisionBefore" INTEGER NOT NULL,
  "revisionAfter" INTEGER NOT NULL,
  "impact" JSONB,
  "idempotencyKey" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingCampaignTransition_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MarketingCampaignTransition_campaignId_idempotencyKey_key" ON "MarketingCampaignTransition"("campaignId", "idempotencyKey");
CREATE INDEX "MarketingCampaignTransition_orgId_campaignId_createdAt_idx" ON "MarketingCampaignTransition"("orgId", "campaignId", "createdAt");
ALTER TABLE "MarketingCampaignTransition" ADD CONSTRAINT "MarketingCampaignTransition_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MarketingCampaignTransition" ADD CONSTRAINT "MarketingCampaignTransition_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "MarketingCampaign"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MarketingReview" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "clientId" TEXT,
  "postId" TEXT NOT NULL,
  "campaignId" TEXT,
  "creativeVersion" INTEGER NOT NULL DEFAULT 1,
  "snapshotHash" TEXT NOT NULL,
  "destinations" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "policy" TEXT NOT NULL DEFAULT 'solo',
  "status" TEXT NOT NULL DEFAULT 'NEEDS_REVIEW',
  "submittedBy" TEXT NOT NULL,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "decidedBy" TEXT,
  "decidedAt" TIMESTAMP(3),
  "decisionReason" TEXT,
  "staleAt" TIMESTAMP(3),
  "staleReason" TEXT,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingReview_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MarketingReview_orgId_postId_createdAt_idx" ON "MarketingReview"("orgId", "postId", "createdAt");
CREATE INDEX "MarketingReview_orgId_status_idx" ON "MarketingReview"("orgId", "status");
CREATE INDEX "MarketingReview_orgId_clientId_status_idx" ON "MarketingReview"("orgId", "clientId", "status");
ALTER TABLE "MarketingReview" ADD CONSTRAINT "MarketingReview_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MarketingReview" ADD CONSTRAINT "MarketingReview_postId_fkey" FOREIGN KEY ("postId") REFERENCES "SocialPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MarketingReviewDecision" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "reviewId" TEXT NOT NULL,
  "decision" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "reason" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingReviewDecision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MarketingReviewDecision_orgId_reviewId_createdAt_idx" ON "MarketingReviewDecision"("orgId", "reviewId", "createdAt");
ALTER TABLE "MarketingReviewDecision" ADD CONSTRAINT "MarketingReviewDecision_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MarketingReviewDecision" ADD CONSTRAINT "MarketingReviewDecision_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "MarketingReview"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MarketingContact" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "clientId" TEXT,
  "dedupeKey" TEXT NOT NULL,
  "email" TEXT,
  "phone" TEXT,
  "fullName" TEXT,
  "lists" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "consentStatus" TEXT NOT NULL DEFAULT 'OPTED_IN',
  "excluded" BOOLEAN NOT NULL DEFAULT false,
  "metadata" JSONB,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "createdBy" TEXT NOT NULL,
  "updatedBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingContact_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MarketingContact_orgId_dedupeKey_key" ON "MarketingContact"("orgId", "dedupeKey");
CREATE INDEX "MarketingContact_orgId_clientId_updatedAt_idx" ON "MarketingContact"("orgId", "clientId", "updatedAt");
CREATE INDEX "MarketingContact_orgId_consentStatus_excluded_idx" ON "MarketingContact"("orgId", "consentStatus", "excluded");
ALTER TABLE "MarketingContact" ADD CONSTRAINT "MarketingContact_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MarketingAudienceSnapshot" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "clientId" TEXT,
  "channel" TEXT NOT NULL,
  "mode" TEXT NOT NULL DEFAULT 'FIXED',
  "criteria" JSONB,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revision" INTEGER NOT NULL DEFAULT 1,
  CONSTRAINT "MarketingAudienceSnapshot_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "MarketingAudienceSnapshot_orgId_createdAt_idx" ON "MarketingAudienceSnapshot"("orgId", "createdAt");
CREATE INDEX "MarketingAudienceSnapshot_orgId_clientId_channel_idx" ON "MarketingAudienceSnapshot"("orgId", "clientId", "channel");
ALTER TABLE "MarketingAudienceSnapshot" ADD CONSTRAINT "MarketingAudienceSnapshot_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MarketingAudienceSnapshotMember" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "snapshotId" TEXT NOT NULL,
  "contactId" TEXT NOT NULL,
  "eligible" BOOLEAN NOT NULL DEFAULT false,
  "reasons" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "channels" JSONB,
  "snapshotData" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingAudienceSnapshotMember_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MarketingAudienceSnapshotMember_snapshotId_contactId_key" ON "MarketingAudienceSnapshotMember"("snapshotId", "contactId");
CREATE INDEX "MarketingAudienceSnapshotMember_orgId_snapshotId_idx" ON "MarketingAudienceSnapshotMember"("orgId", "snapshotId");
ALTER TABLE "MarketingAudienceSnapshotMember" ADD CONSTRAINT "MarketingAudienceSnapshotMember_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MarketingAudienceSnapshotMember" ADD CONSTRAINT "MarketingAudienceSnapshotMember_snapshotId_fkey" FOREIGN KEY ("snapshotId") REFERENCES "MarketingAudienceSnapshot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MarketingAudienceSnapshotMember" ADD CONSTRAINT "MarketingAudienceSnapshotMember_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "MarketingContact"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "MarketingOccurrence" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "clientId" TEXT,
  "postId" TEXT NOT NULL,
  "campaignId" TEXT,
  "reviewId" TEXT,
  "creativeVersion" INTEGER NOT NULL DEFAULT 1,
  "scheduledFor" TIMESTAMP(3) NOT NULL,
  "timezone" TEXT NOT NULL DEFAULT 'UTC',
  "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
  "operationKey" TEXT NOT NULL,
  "targets" JSONB NOT NULL DEFAULT '[]'::jsonb,
  "createdBy" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingOccurrence_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MarketingOccurrence_orgId_operationKey_key" ON "MarketingOccurrence"("orgId", "operationKey");
CREATE INDEX "MarketingOccurrence_orgId_postId_status_idx" ON "MarketingOccurrence"("orgId", "postId", "status");
CREATE INDEX "MarketingOccurrence_orgId_campaignId_status_idx" ON "MarketingOccurrence"("orgId", "campaignId", "status");
CREATE INDEX "MarketingOccurrence_orgId_scheduledFor_idx" ON "MarketingOccurrence"("orgId", "scheduledFor");
ALTER TABLE "MarketingOccurrence" ADD CONSTRAINT "MarketingOccurrence_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MarketingOccurrence" ADD CONSTRAINT "MarketingOccurrence_campaignId_fkey" FOREIGN KEY ("campaignId") REFERENCES "MarketingCampaign"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "MarketingDeliveryJob" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "occurrenceId" TEXT NOT NULL,
  "postId" TEXT NOT NULL,
  "campaignId" TEXT,
  "targetAccountId" TEXT,
  "platform" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "operationKey" TEXT NOT NULL,
  "attemptCount" INTEGER NOT NULL DEFAULT 0,
  "scheduledFor" TIMESTAMP(3),
  "externalPostId" TEXT,
  "errorCode" TEXT,
  "errorMessage" TEXT,
  "receipt" JSONB,
  "metadata" JSONB,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingDeliveryJob_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MarketingDeliveryJob_orgId_operationKey_key" ON "MarketingDeliveryJob"("orgId", "operationKey");
CREATE INDEX "MarketingDeliveryJob_orgId_occurrenceId_status_idx" ON "MarketingDeliveryJob"("orgId", "occurrenceId", "status");
CREATE INDEX "MarketingDeliveryJob_orgId_postId_status_idx" ON "MarketingDeliveryJob"("orgId", "postId", "status");
CREATE INDEX "MarketingDeliveryJob_orgId_campaignId_status_idx" ON "MarketingDeliveryJob"("orgId", "campaignId", "status");
ALTER TABLE "MarketingDeliveryJob" ADD CONSTRAINT "MarketingDeliveryJob_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MarketingDeliveryJob" ADD CONSTRAINT "MarketingDeliveryJob_occurrenceId_fkey" FOREIGN KEY ("occurrenceId") REFERENCES "MarketingOccurrence"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MarketingProviderReceipt" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "jobId" TEXT NOT NULL,
  "provider" TEXT NOT NULL,
  "operationKey" TEXT NOT NULL,
  "externalId" TEXT,
  "status" TEXT NOT NULL,
  "payload" JSONB,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingProviderReceipt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MarketingProviderReceipt_orgId_provider_operationKey_key" ON "MarketingProviderReceipt"("orgId", "provider", "operationKey");
CREATE INDEX "MarketingProviderReceipt_orgId_jobId_idx" ON "MarketingProviderReceipt"("orgId", "jobId");
ALTER TABLE "MarketingProviderReceipt" ADD CONSTRAINT "MarketingProviderReceipt_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "MarketingProviderReceipt" ADD CONSTRAINT "MarketingProviderReceipt_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "MarketingDeliveryJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MarketingOutcome" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "clientId" TEXT,
  "dedupeKey" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'CONFIRMED',
  "externalId" TEXT,
  "campaignId" TEXT,
  "postId" TEXT,
  "occurrenceId" TEXT,
  "jobId" TEXT,
  "amountMinor" BIGINT NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'ZAR',
  "occurredAt" TIMESTAMP(3) NOT NULL,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingOutcome_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MarketingOutcome_orgId_dedupeKey_key" ON "MarketingOutcome"("orgId", "dedupeKey");
CREATE INDEX "MarketingOutcome_orgId_campaignId_occurredAt_idx" ON "MarketingOutcome"("orgId", "campaignId", "occurredAt");
CREATE INDEX "MarketingOutcome_orgId_postId_occurredAt_idx" ON "MarketingOutcome"("orgId", "postId", "occurredAt");
ALTER TABLE "MarketingOutcome" ADD CONSTRAINT "MarketingOutcome_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "MarketingOperationReceipt" (
  "id" TEXT NOT NULL,
  "orgId" TEXT NOT NULL,
  "operation" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "requestHash" TEXT NOT NULL,
  "response" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "MarketingOperationReceipt_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "MarketingOperationReceipt_orgId_operation_idempotencyKey_key" ON "MarketingOperationReceipt"("orgId", "operation", "idempotencyKey");
CREATE INDEX "MarketingOperationReceipt_orgId_createdAt_idx" ON "MarketingOperationReceipt"("orgId", "createdAt");
ALTER TABLE "MarketingOperationReceipt" ADD CONSTRAINT "MarketingOperationReceipt_orgId_fkey" FOREIGN KEY ("orgId") REFERENCES "Organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
