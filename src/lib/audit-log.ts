import type { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "./db";

export type Actor = { id: string; practiceId: string; role: string; ip: string | null };
export type AuditAction =
  | "LOGIN" | "LOGIN_FAILED" | "LOGOUT" | "SESSION_TIMEOUT"
  | "VIEW_CENSUS" | "VIEW_PATIENT" | "VIEW_PHOTO" | "VIEW_SUPERBILLS" | "VIEW_CHARGE" | "VIEW_AUDIT_LOG"
  | "PHOTO_CAPTURED" | "PHOTO_READ" | "PHOTO_RESOLVED" | "PATIENT_CREATED" | "PATIENT_MATCHED"
  | "CHARGE_STARTED" | "CHARGE_COPIED" | "DICTATION_SAVED" | "DICTATION_READ" | "CHARGE_EDITED" | "CHARGE_SUBMITTED" | "CHARGE_RECALLED" | "PATIENT_DISCHARGED"
  | "AI_CODES_ACCEPTED" | "SUGGESTION_ACCEPTED" | "SUGGESTION_DISMISSED"
  | "HANDOFF_SENT" | "HANDOFF_RETURNED"
  | "QUERY_SENT" | "QUERY_ANSWERED" | "CHARGE_VERIFIED" | "CHARGE_UNVERIFIED" | "EXPORT_CREATED" | "EXPORT_DOWNLOADED" | "USER_CHANGED";

/**
 * Pass the transaction of the change being logged, so a change and its log entry land together or not at all.
 * Keep names, dates of birth and dictation text out of `detail`: IDs and codes only.
 */
export async function log(tx: Tx | typeof db, who: Partial<Actor> | null, action: AuditAction, entity?: string, entityId?: string | null, detail: Prisma.InputJsonObject = {}) {
  await tx.auditLog.create({ data: { practiceId: who?.practiceId, userId: who?.id, role: who?.role, ip: who?.ip, action, entity, entityId, detail } });
}
