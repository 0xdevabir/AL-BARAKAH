import { CARE_AREA_KEYS, type Triage } from '@albarakah/domain';
import { z } from 'zod';

/** The care-area catalogue and helpers live in @albarakah/domain so the apps can use them without zod. */
export const triageSchema = z.object({
  forWhom: z.enum(['SELF', 'OTHER']),
  age: z.number().int().min(0).max(120),
  sex: z.enum(['MALE', 'FEMALE', 'OTHER']),
  area: z.enum(CARE_AREA_KEYS),
  symptoms: z.array(z.string().trim().min(1).max(60)).max(12).default([]),
  duration: z.enum(['TODAY', 'DAYS', 'WEEK', 'LONGER']),
  severity: z.enum(['MILD', 'MODERATE', 'SEVERE']),
  redFlags: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
}) satisfies z.ZodType<Triage, unknown>;
