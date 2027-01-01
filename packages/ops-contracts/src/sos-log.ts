import { z } from "zod"

import { SAFETY_INCIDENT_TYPES } from "./enums"

const optionalText = (max: number) => z.string().trim().max(max).optional()

/** Ops logs an SOS for a driver who phones. Either a driver with an account, or whatever name and number they gave. */
export const safetyIncidentLogSchema = z
  .strictObject({
    /** Made once per form, so a double tap files one emergency. */
    client_request_id: z.uuid(),
    /** From the driver search. */
    driver_profile_id: z.number().int().positive().optional(),
    driver_name: optionalText(120),
    driver_phone: optionalText(40),
    type: z.enum(SAFETY_INCIDENT_TYPES),
    description: optionalText(2000),
    /** Where they say they are. */
    reported_place: optionalText(300),
    /** Ops saw that this driver already has an open report and wants another. */
    confirmed: z.boolean().default(false),
  })
  .refine((v) => v.driver_profile_id || v.driver_name || v.driver_phone, {
    message: "Find the driver, or add a name or phone number",
    path: ["driver_name"],
  })
export type SafetyIncidentLogInput = z.input<typeof safetyIncidentLogSchema>

/** A driver in the SOS form's search: enough to pick the right one, nothing more. */
export type SosDriverMatchDto = { driver_profile_id: number; name: string | null; phone: string | null; /** Show it first. */ open_incident_id: number | null }

/** With nobody on it, every ops phone rings again, then every ops admin is alerted. */
export const SOS_ESCALATION_STAGES = ["staff", "admins"] as const
export type SosEscalationStage = (typeof SOS_ESCALATION_STAGES)[number]
export const SOS_ESCALATION_SECONDS: Record<SosEscalationStage, number> = { staff: 180, admins: 600 }

/** The delayed message sent for each stage. */
export const sosEscalationMessageSchema = z.strictObject({
  incidentId: z.number().int().positive(),
  stage: z.enum(SOS_ESCALATION_STAGES),
})
export type SosEscalationMessage = z.infer<typeof sosEscalationMessageSchema>
