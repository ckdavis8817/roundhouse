-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "Role" AS ENUM ('PROVIDER', 'GROUP_LEAD', 'BILLER', 'ADMIN');

-- CreateEnum
CREATE TYPE "Specialty" AS ENUM ('HOSPITALIST', 'CARDIOLOGY', 'NEPHROLOGY', 'SURGERY', 'BEHAVIORAL_HEALTH');

-- CreateEnum
CREATE TYPE "EncounterStatus" AS ENUM ('ACTIVE', 'DISCHARGED');

-- CreateEnum
CREATE TYPE "ChargeStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'FLAGGED_QUERY', 'VERIFIED', 'EXPORTED_TO_PMS');

-- CreateEnum
CREATE TYPE "VisitType" AS ENUM ('INITIAL', 'SUBSEQUENT', 'DISCHARGE', 'SAMEDAY');

-- CreateEnum
CREATE TYPE "JobStatus" AS ENUM ('PENDING', 'PROCESSING', 'NEEDS_REVIEW', 'DONE', 'FAILED');

-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('STICKER', 'WRISTBAND', 'FACE_SHEET');

-- CreateEnum
CREATE TYPE "CodeKind" AS ENUM ('ICD10', 'CPT');

-- CreateEnum
CREATE TYPE "LineSource" AS ENUM ('AI', 'PROVIDER', 'COPY', 'AUDIT');

-- CreateEnum
CREATE TYPE "SuggestionStatus" AS ENUM ('OPEN', 'ACCEPTED', 'DISMISSED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('BLOCK', 'WARN', 'REVENUE', 'INFO');

-- CreateEnum
CREATE TYPE "QueryStatus" AS ENUM ('OPEN', 'ANSWERED');

-- CreateTable
CREATE TABLE "Practice" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "npi" TEXT NOT NULL,
    "taxId" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'America/New_York',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Practice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CallGroup" (
    "id" TEXT NOT NULL,
    "practiceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "CallGroup_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "practiceId" TEXT NOT NULL,
    "callGroupId" TEXT,
    "email" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "credential" TEXT,
    "role" "Role" NOT NULL,
    "specialty" "Specialty",
    "npi" TEXT,
    "passwordHash" TEXT NOT NULL,
    "failedLogins" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Facility" (
    "id" TEXT NOT NULL,
    "practiceId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "shortName" TEXT NOT NULL,
    "aliases" TEXT[],
    "npi" TEXT NOT NULL,
    "address" TEXT NOT NULL,
    "city" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "zip" TEXT NOT NULL,

    CONSTRAINT "Facility_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Patient" (
    "id" TEXT NOT NULL,
    "practiceId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "nameKey" TEXT NOT NULL,
    "dob" DATE NOT NULL,
    "gender" TEXT,
    "allergies" TEXT[],
    "primaryCarrier" TEXT,
    "primarySubscriberId" TEXT,
    "primaryGroupId" TEXT,
    "secondaryCarrier" TEXT,
    "secondarySubscriberId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Patient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PatientIdentifier" (
    "id" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "facilityId" TEXT NOT NULL,
    "mrn" TEXT NOT NULL,

    CONSTRAINT "PatientIdentifier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Encounter" (
    "id" TEXT NOT NULL,
    "practiceId" TEXT NOT NULL,
    "patientId" TEXT NOT NULL,
    "facilityId" TEXT NOT NULL,
    "attendingId" TEXT NOT NULL,
    "room" TEXT,
    "admitDate" DATE NOT NULL,
    "dischargedAt" TIMESTAMP(3),
    "status" "EncounterStatus" NOT NULL DEFAULT 'ACTIVE',
    "problems" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Encounter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FaceSheetAsset" (
    "id" TEXT NOT NULL,
    "clientKey" TEXT NOT NULL,
    "practiceId" TEXT NOT NULL,
    "uploadedById" TEXT NOT NULL,
    "facilityId" TEXT,
    "kind" "AssetKind" NOT NULL,
    "status" "JobStatus" NOT NULL DEFAULT 'PENDING',
    "extracted" JSONB,
    "issue" TEXT,
    "matchNote" TEXT,
    "candidateId" TEXT,
    "patientId" TEXT,
    "encounterId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "FaceSheetAsset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AssetPage" (
    "id" TEXT NOT NULL,
    "assetId" TEXT NOT NULL,
    "pageIndex" INTEGER NOT NULL,
    "mime" TEXT NOT NULL,
    "cipher" BYTEA NOT NULL,

    CONSTRAINT "AssetPage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CodeDictionary" (
    "code" TEXT NOT NULL,
    "kind" "CodeKind" NOT NULL,
    "label" TEXT NOT NULL,
    "synonyms" TEXT[],
    "searchText" TEXT NOT NULL,
    "specialties" "Specialty"[],
    "family" TEXT,
    "specificityHint" TEXT,
    "category" TEXT,
    "feeCents" INTEGER NOT NULL DEFAULT 0,
    "globalDays" INTEGER,
    "acuity" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "CodeDictionary_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "ProviderFavorite" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "code" TEXT NOT NULL,

    CONSTRAINT "ProviderFavorite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Charge" (
    "id" TEXT NOT NULL,
    "practiceId" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "dos" DATE NOT NULL,
    "status" "ChargeStatus" NOT NULL DEFAULT 'DRAFT',
    "visitType" "VisitType" NOT NULL,
    "transcript" TEXT,
    "soap" JSONB,
    "facts" JSONB,
    "scribeStatus" "JobStatus",
    "scribeError" TEXT,
    "aiEngine" TEXT,
    "proposal" JSONB,
    "copiedFromId" TEXT,
    "evolvedAt" TIMESTAMP(3),
    "fromRadar" BOOLEAN NOT NULL DEFAULT false,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "submittedAt" TIMESTAMP(3),
    "verifiedAt" TIMESTAMP(3),
    "exportedAt" TIMESTAMP(3),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "exportBatchId" TEXT,

    CONSTRAINT "Charge_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ChargeLineItem" (
    "id" TEXT NOT NULL,
    "chargeId" TEXT NOT NULL,
    "kind" "CodeKind" NOT NULL,
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "modifiers" TEXT[],
    "units" INTEGER NOT NULL DEFAULT 1,
    "position" INTEGER NOT NULL,
    "feeCents" INTEGER NOT NULL DEFAULT 0,
    "source" "LineSource" NOT NULL,
    "evidence" TEXT,

    CONSTRAINT "ChargeLineItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditSuggestion" (
    "id" TEXT NOT NULL,
    "chargeId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "rule" TEXT NOT NULL,
    "severity" "Severity" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "evidence" TEXT[],
    "currentCode" TEXT,
    "suggestedCode" TEXT,
    "suggestedModifier" TEXT,
    "deltaCents" INTEGER NOT NULL DEFAULT 0,
    "status" "SuggestionStatus" NOT NULL DEFAULT 'OPEN',
    "reason" TEXT,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditSuggestion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BillerQuery" (
    "id" TEXT NOT NULL,
    "chargeId" TEXT NOT NULL,
    "askedById" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "code" TEXT,
    "question" TEXT NOT NULL,
    "answer" TEXT,
    "status" "QueryStatus" NOT NULL DEFAULT 'OPEN',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "answeredAt" TIMESTAMP(3),

    CONSTRAINT "BillerQuery_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Handoff" (
    "id" TEXT NOT NULL,
    "practiceId" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "note" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "returnedAt" TIMESTAMP(3),

    CONSTRAINT "Handoff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "HandoffItem" (
    "id" TEXT NOT NULL,
    "handoffId" TEXT NOT NULL,
    "encounterId" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,

    CONSTRAINT "HandoffItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExportBatch" (
    "id" TEXT NOT NULL,
    "practiceId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExportBatch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PushSubscription" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,

    CONSTRAINT "PushSubscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "seq" BIGINT NOT NULL DEFAULT 0,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "practiceId" TEXT,
    "userId" TEXT,
    "role" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT,
    "entityId" TEXT,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "ip" TEXT,
    "prevHash" TEXT NOT NULL DEFAULT '',
    "hash" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "Patient_practiceId_nameKey_dob_idx" ON "Patient"("practiceId", "nameKey", "dob");

-- CreateIndex
CREATE INDEX "Patient_practiceId_dob_idx" ON "Patient"("practiceId", "dob");

-- CreateIndex
CREATE UNIQUE INDEX "PatientIdentifier_facilityId_mrn_key" ON "PatientIdentifier"("facilityId", "mrn");

-- CreateIndex
CREATE INDEX "Encounter_practiceId_status_attendingId_idx" ON "Encounter"("practiceId", "status", "attendingId");

-- CreateIndex
CREATE UNIQUE INDEX "FaceSheetAsset_clientKey_key" ON "FaceSheetAsset"("clientKey");

-- CreateIndex
CREATE INDEX "FaceSheetAsset_uploadedById_createdAt_idx" ON "FaceSheetAsset"("uploadedById", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "AssetPage_assetId_pageIndex_key" ON "AssetPage"("assetId", "pageIndex");

-- CreateIndex
CREATE UNIQUE INDEX "ProviderFavorite_userId_code_key" ON "ProviderFavorite"("userId", "code");

-- CreateIndex
CREATE INDEX "Charge_practiceId_status_dos_idx" ON "Charge"("practiceId", "status", "dos");

-- CreateIndex
CREATE UNIQUE INDEX "Charge_encounterId_providerId_dos_key" ON "Charge"("encounterId", "providerId", "dos");

-- CreateIndex
CREATE UNIQUE INDEX "ChargeLineItem_chargeId_code_key" ON "ChargeLineItem"("chargeId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "AuditSuggestion_chargeId_fingerprint_key" ON "AuditSuggestion"("chargeId", "fingerprint");

-- CreateIndex
CREATE INDEX "BillerQuery_providerId_status_idx" ON "BillerQuery"("providerId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "PushSubscription_endpoint_key" ON "PushSubscription"("endpoint");

-- CreateIndex
CREATE UNIQUE INDEX "AuditLog_seq_key" ON "AuditLog"("seq");

-- CreateIndex
CREATE INDEX "AuditLog_practiceId_seq_idx" ON "AuditLog"("practiceId", "seq");

-- CreateIndex
CREATE INDEX "AuditLog_entityId_idx" ON "AuditLog"("entityId");

-- AddForeignKey
ALTER TABLE "CallGroup" ADD CONSTRAINT "CallGroup_practiceId_fkey" FOREIGN KEY ("practiceId") REFERENCES "Practice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_practiceId_fkey" FOREIGN KEY ("practiceId") REFERENCES "Practice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_callGroupId_fkey" FOREIGN KEY ("callGroupId") REFERENCES "CallGroup"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Facility" ADD CONSTRAINT "Facility_practiceId_fkey" FOREIGN KEY ("practiceId") REFERENCES "Practice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Patient" ADD CONSTRAINT "Patient_practiceId_fkey" FOREIGN KEY ("practiceId") REFERENCES "Practice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PatientIdentifier" ADD CONSTRAINT "PatientIdentifier_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PatientIdentifier" ADD CONSTRAINT "PatientIdentifier_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "Facility"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Encounter" ADD CONSTRAINT "Encounter_practiceId_fkey" FOREIGN KEY ("practiceId") REFERENCES "Practice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Encounter" ADD CONSTRAINT "Encounter_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Encounter" ADD CONSTRAINT "Encounter_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "Facility"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Encounter" ADD CONSTRAINT "Encounter_attendingId_fkey" FOREIGN KEY ("attendingId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceSheetAsset" ADD CONSTRAINT "FaceSheetAsset_practiceId_fkey" FOREIGN KEY ("practiceId") REFERENCES "Practice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceSheetAsset" ADD CONSTRAINT "FaceSheetAsset_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceSheetAsset" ADD CONSTRAINT "FaceSheetAsset_facilityId_fkey" FOREIGN KEY ("facilityId") REFERENCES "Facility"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceSheetAsset" ADD CONSTRAINT "FaceSheetAsset_patientId_fkey" FOREIGN KEY ("patientId") REFERENCES "Patient"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FaceSheetAsset" ADD CONSTRAINT "FaceSheetAsset_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "Encounter"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AssetPage" ADD CONSTRAINT "AssetPage_assetId_fkey" FOREIGN KEY ("assetId") REFERENCES "FaceSheetAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProviderFavorite" ADD CONSTRAINT "ProviderFavorite_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_practiceId_fkey" FOREIGN KEY ("practiceId") REFERENCES "Practice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "Encounter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Charge" ADD CONSTRAINT "Charge_exportBatchId_fkey" FOREIGN KEY ("exportBatchId") REFERENCES "ExportBatch"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ChargeLineItem" ADD CONSTRAINT "ChargeLineItem_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "Charge"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditSuggestion" ADD CONSTRAINT "AuditSuggestion_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "Charge"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillerQuery" ADD CONSTRAINT "BillerQuery_chargeId_fkey" FOREIGN KEY ("chargeId") REFERENCES "Charge"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillerQuery" ADD CONSTRAINT "BillerQuery_askedById_fkey" FOREIGN KEY ("askedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BillerQuery" ADD CONSTRAINT "BillerQuery_providerId_fkey" FOREIGN KEY ("providerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Handoff" ADD CONSTRAINT "Handoff_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Handoff" ADD CONSTRAINT "Handoff_toId_fkey" FOREIGN KEY ("toId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HandoffItem" ADD CONSTRAINT "HandoffItem_handoffId_fkey" FOREIGN KEY ("handoffId") REFERENCES "Handoff"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "HandoffItem" ADD CONSTRAINT "HandoffItem_encounterId_fkey" FOREIGN KEY ("encounterId") REFERENCES "Encounter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportBatch" ADD CONSTRAINT "ExportBatch_practiceId_fkey" FOREIGN KEY ("practiceId") REFERENCES "Practice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ExportBatch" ADD CONSTRAINT "ExportBatch_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PushSubscription" ADD CONSTRAINT "PushSubscription_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

