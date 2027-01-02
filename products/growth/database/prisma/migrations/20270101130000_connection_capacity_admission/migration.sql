CREATE TABLE "ConnectionCapacityAdmission" (
    "id" text NOT NULL,
    "orgId" text NOT NULL,
    "expiresAt" timestamp NOT NULL,
    "createdAt" timestamp NOT NULL DEFAULT NOW(),
    CONSTRAINT "ConnectionCapacityAdmission_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ConnectionCapacityAdmission_orgId_expiresAt_idx"
    ON "ConnectionCapacityAdmission"("orgId", "expiresAt");
