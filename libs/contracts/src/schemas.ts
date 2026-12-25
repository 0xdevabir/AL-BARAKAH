import { z } from 'zod';
import { triageSchema } from './triage.js';

/** Accepts 01XXXXXXXXX, 8801XXXXXXXXX or +8801XXXXXXXXX; normalises to +8801XXXXXXXXX. */
export const phoneSchema = z.string().trim()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .pipe(z.string().regex(/^(\+?88)?01[3-9]\d{8}$/, 'Enter a valid Bangladeshi mobile number'))
  .transform((v) => `+88${v.slice(-11)}`);

/** Not trimmed: spaces are allowed in a password and must not be silently dropped. */
export const passwordSchema = z.string()
  .min(8, 'Use at least 8 characters')
  .max(128, 'Use at most 128 characters');

/** A code is texted only to verify a number the first time, or to reset a forgotten password. */
export const otpRequestSchema = z.object({
  phone: phoneSchema,
  purpose: z.enum(['register', 'reset']),
});
export const loginSchema = z.object({ phone: phoneSchema, password: z.string().min(1).max(128) });
export const registerSchema = z.object({
  phone: phoneSchema,
  code: z.string().regex(/^\d{6}$/),
  password: passwordSchema,
  name: z.string().trim().min(1).max(80).optional(),
});
export const passwordResetSchema = z.object({
  phone: phoneSchema,
  code: z.string().regex(/^\d{6}$/),
  password: passwordSchema,
});

/** Lower-case email used for the optional email OTP login path. */
export const emailSchema = z.string().trim().toLowerCase().max(120).pipe(z.email('Enter a valid email address'));

/** Email login still requires a Bangladeshi mobile — phone is mandatory on every account. */
export const emailOtpRequestSchema = z.object({
  email: emailSchema,
  phone: phoneSchema,
});
export const emailOtpVerifySchema = z.object({
  email: emailSchema,
  phone: phoneSchema,
  code: z.string().regex(/^\d{6}$/),
  name: z.string().trim().min(1).max(80).optional(),
});
export const totpCodeSchema = z.object({ code: z.string().regex(/^\d{6}$/) });

export const addressSchema = z.object({
  label: z.string().trim().min(1).max(40),
  line: z.string().trim().min(3).max(200),
  zoneId: z.string().min(1),
  phone: phoneSchema,
  notes: z.string().trim().max(200).optional(),
  /** Map pin. Both or neither, and only inside Bangladesh. */
  lat: z.number().min(20.3).max(26.8).optional(),
  lng: z.number().min(88).max(92.8).optional(),
}).refine((a) => (a.lat === undefined) === (a.lng === undefined), { message: 'Drop a pin on the map', path: ['lat'] });

/** A rider's GPS fix, sent every few seconds while on shift. */
export const riderLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  heading: z.number().min(0).max(360).nullable().optional(),
  speed: z.number().min(0).max(100).nullable().optional(),
  accuracy: z.number().min(0).max(10_000).nullable().optional(),
});

export const placeOrderSchema = z.object({
  idempotencyKey: z.string().min(8).max(64),
  addressId: z.string().min(1),
  type: z.enum(['NORMAL', 'EMERGENCY']),
  slotStart: z.iso.datetime().optional(),
  paymentMethod: z.enum(['COD', 'BKASH']),
  prescriptionKey: z.string().max(200).optional(),
  /** A completed consultation of this customer whose e-prescription covers the Rx medicines. */
  consultationId: z.string().min(1).max(40).optional(),
  notes: z.string().trim().max(300).optional(),
  /** May be empty when a prescription is uploaded: the pharmacy then fills the order from the prescription. */
  items: z.array(z.object({ medicineId: z.string().min(1), qty: z.number().int().min(1).max(50), unit: z.enum(['PACK', 'PIECE']).default('PACK') })).max(50).default([]),
}).refine((o) => o.type === 'EMERGENCY' || !!o.slotStart, { message: 'Choose a delivery time', path: ['slotStart'] })
  .refine((o) => o.items.length > 0 || !!o.prescriptionKey, { message: 'Add medicines or upload a prescription', path: ['items'] });

/** The pharmacy fills a prescription-only order (or corrects one) before confirming it. */
export const adminOrderItemsSchema = z.object({
  items: z.array(z.object({ medicineId: z.string().min(1), qty: z.number().int().min(1).max(50), unit: z.enum(['PACK', 'PIECE']).default('PACK') })).min(1).max(50),
  note: z.string().trim().max(300).optional(),
});

/** A customer asks the pharmacy to stock a medicine it doesn't have. */
export const medicineRequestSchema = z.object({
  medicineId: z.string().min(1).max(40).optional(),
  name: z.string().trim().min(2).max(160),
  qty: z.number().int().min(1).max(100).default(1),
  note: z.string().trim().max(300).optional(),
});
export const medicineRequestStatusSchema = z.object({ status: z.enum(['OPEN', 'SOURCING', 'FULFILLED', 'CLOSED']) });

export const expenseSchema = z.object({
  category: z.string().trim().min(1).max(60),
  amountPoisha: z.number().int().min(1).max(10_000_000_000),
  note: z.string().trim().max(300).optional(),
  spentAt: z.iso.date(),
});

export const medicineSchema = z.object({
  name: z.string().trim().min(1).max(160),
  genericName: z.string().trim().min(1).max(200),
  manufacturer: z.string().trim().max(160).default(''),
  form: z.string().trim().min(1).max(60),
  strength: z.string().trim().max(80).default(''),
  packSize: z.string().trim().max(80).default(''),
  pricePoisha: z.number().int().min(0).max(100_000_000),
  isRx: z.boolean().default(false),
  isActive: z.boolean().default(true),
  categoryId: z.string().min(1),
  description: z.string().trim().max(2000).default(''),
  imageUrl: z.string().trim().max(500).default(''),
  reorderLevel: z.number().int().min(0).max(100_000).default(10),
  /** Extra days the pharmacy needs to source a rare medicine; pushes delivery back and rules out emergency. */
  sourcingDays: z.number().int().min(0).max(2).default(0),
});
export const batchSchema = z.object({
  batchNo: z.string().trim().min(1).max(40),
  expiresAt: z.iso.date(),
  qty: z.number().int().min(1).max(1_000_000),
});
export const zoneSchema = z.object({
  name: z.string().trim().min(1).max(80),
  deliveryFeePoisha: z.number().int().min(0).max(10_000_000),
  isActive: z.boolean().default(true),
});
  export const settingsSchema = z.object({
   emergencyFeePoisha: z.number().int().min(0),
   riderPayoutPoisha: z.number().int().min(0),
   riderEmergencyBonusPoisha: z.number().int().min(0),
   doctorBookingFeePoisha: z.number().int().min(0),
   requireRxUpload: z.boolean(),
   leadHours: z.number().int().min(0).max(72),
   openHour: z.number().int().min(0).max(23),
   closeHour: z.number().int().min(1).max(24),
   slotHours: z.number().int().min(1).max(6),
   daysAhead: z.number().int().min(0).max(14),
   emergencyStartHour: z.number().int().min(0).max(23),
   emergencyEndHour: z.number().int().min(1).max(24),
   emergencyMinutes: z.number().int().min(15).max(240),
   /** Highest Android versionCode the store should accept. 0 = update checks off. */
   androidLatestVersionCode: z.number().int().min(0).default(0),
   androidLatestVersionName: z.string().max(40).default(''),
   /** Empty = use STORE_URL/download/barakabari.apk */
   androidApkUrl: z.string().max(500).default(''),
   androidForceUpdate: z.boolean().default(false),
   androidUpdateNotes: z.string().max(500).default(''),
   /** Where riders pick orders up. Shown on every delivery map. */
   pharmacyLat: z.number().min(20.3).max(26.8).default(23.7808),
   pharmacyLng: z.number().min(88).max(92.8).default(90.4067),
   pharmacyAddress: z.string().max(200).default(''),
   /** Phone numbers shown on every store page for urgent help. */
   hotlines: z.array(z.string().trim().regex(/^\+?[0-9 -]{3,20}$/, 'Enter a phone number')).max(4).default([]),
   instantConsultFeePoisha: z.number().int().min(0).max(10_000_000).default(30000),
   /** Minutes an on-duty intern has to accept an instant consultation before it is flagged. */
   instantResponseMinutes: z.number().int().min(1).max(60).default(10),
   /** The platform's share of each consultation fee, in whole percent. */
   doctorCommissionPct: z.number().int().min(0).max(100).default(20),
   /** A patient may cancel or move a confirmed booking until this many hours before it starts. */
   consultCancelHours: z.number().int().min(0).max(72).default(2),
 }).refine((s) => s.openHour < s.closeHour, { message: 'Opening must be before closing', path: ['closeHour'] })
   .refine((s) => s.emergencyStartHour < s.emergencyEndHour, { message: 'Emergency start must be before its end', path: ['emergencyEndHour'] });
 export type Settings = z.infer<typeof settingsSchema>;

export const orderStatusSchema = z.enum(['PLACED', 'CONFIRMED', 'PACKED', 'ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'FAILED']);
export const adminTransitionSchema = z.object({
  to: orderStatusSchema,
  riderId: z.string().optional(),
  note: z.string().trim().max(300).optional(),
});
export const riderTransitionSchema = z.object({
  to: z.enum(['OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED']),
  note: z.string().trim().max(300).optional(),
  /** The customer's 4-digit handover code, required to mark an order delivered. */
  code: z.string().regex(/^\d{4}$/).optional(),
});
export const riderOnlineSchema = z.object({ online: z.boolean() });
/** A rider accepts an assigned job or hands it back to the pharmacy. */
export const riderRespondSchema = z.object({
  accept: z.boolean(),
  reason: z.string().trim().max(300).optional(),
}).refine((r) => r.accept || !!r.reason, { message: 'Say why you are declining', path: ['reason'] });
export const rateOrderSchema = z.object({
  rating: z.number().int().min(1).max(5),
  feedback: z.string().trim().max(500).optional(),
});
export const staffSchema = z.object({
  phone: phoneSchema,
  name: z.string().trim().min(1).max(80),
  role: z.enum(['ADMIN', 'RIDER']),
});
export const staffActiveSchema = z.object({ isActive: z.boolean() });
export const consultationChannelSchema = z.enum(['GOOGLE_MEET', 'WHATSAPP']);
/** Interns (MBBS, on duty) take instant video calls; specialists take booked slots. */
export const doctorTierSchema = z.enum(['SPECIALIST', 'INTERN']);
export const doctorDutySchema = z.object({ onDuty: z.boolean() });
/**
 * A patient asks for a doctor now. The triage picks the kind of doctor; every live doctor of that kind is
 * alerted and the first to pick it up takes the call. Kiosks also name the person being seen.
 */
export const instantConsultSchema = z.object({
  reason: z.string().trim().min(3).max(500),
  patientPhone: phoneSchema.optional(),
  triage: triageSchema.optional(),
  patientName: z.string().trim().min(2).max(80).optional(),
  memberId: z.string().trim().min(1).max(40).optional(),
  /** The picture taken before the questions, from POST visit-photos/upload-url. */
  photoKey: z.string().min(1).max(200).optional(),
});
export const visitPhotoSchema = z.object({ contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']) });
/** A doctor takes or turns down a paid consultation. */
export const consultationRespondSchema = z.object({
  accept: z.boolean(),
  reason: z.string().trim().max(300).optional(),
});
export const doctorSchema = z.object({
  phone: phoneSchema,
  name: z.string().trim().min(1).max(80),
  bmdcNo: z.string().trim().min(1).max(30),
  specialty: z.string().trim().min(1).max(80),
  bio: z.string().trim().max(1000).default(''),
  feePoisha: z.number().int().min(0).optional(),
  tier: doctorTierSchema.default('SPECIALIST'),
  channels: z.array(consultationChannelSchema).min(1),
  meetLink: z.url().startsWith('https://').optional(),
  whatsapp: phoneSchema.optional(),
}).refine((d) => !d.channels.includes('WHATSAPP') || !!d.whatsapp, { message: 'Add a WhatsApp number', path: ['whatsapp'] });
export const availabilitySchema = z.object({
  windows: z.array(z.object({
    weekday: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
    slotMinutes: z.number().int().min(10).max(120),
  }).refine((w) => w.startMinute < w.endMinute, { message: 'Start must be before end' })).max(50),
});
/** Specialists keep 2-4 hours a day for patients, on every day they consult. */
export const SPECIALIST_DAILY_MINUTES = { min: 120, max: 240 } as const;
export function dailyMinutes(windows: { weekday: number; startMinute: number; endMinute: number }[]): Map<number, number> {
  const m = new Map<number, number>();
  for (const w of windows) m.set(w.weekday, (m.get(w.weekday) ?? 0) + (w.endMinute - w.startMinute));
  return m;
}
export const bookConsultationSchema = z.object({
  doctorId: z.string().min(1),
  startsAt: z.iso.datetime(),
  channel: consultationChannelSchema,
  reason: z.string().trim().max(500).optional(),
  patientPhone: phoneSchema.optional(),
});
export const prescriptionItemSchema = z.object({
  medicine: z.string().trim().min(1).max(160),
  /** Set when the doctor picked the medicine from the pharmacy catalogue, so the patient can order exactly it. */
  medicineId: z.string().min(1).max(40).optional(),
  dose: z.string().trim().max(60).default(''),
  /** e.g. 1+0+1 — morning, noon, night. */
  frequency: z.string().trim().max(40).default(''),
  days: z.number().int().min(0).max(365).default(0),
  instructions: z.string().trim().max(200).default(''),
});
export const ePrescriptionSchema = z.object({
  diagnosis: z.string().trim().max(300).default(''),
  items: z.array(prescriptionItemSchema).max(20).default([]),
  advice: z.string().trim().max(1000).default(''),
  followUpDays: z.number().int().min(0).max(365).default(0),
});
export type EPrescription = z.infer<typeof ePrescriptionSchema>;
export const consultationStatusSchema = z.object({
  status: z.enum(['COMPLETED', 'NO_SHOW']),
  notes: z.string().trim().max(2000).optional(),
  prescription: ePrescriptionSchema.optional(),
});
const doctorPhotoSchema = z.union([z.literal(''), z.url().startsWith('https://'), z.url().startsWith('http://localhost')]);
/** What the doctor controls about their public profile. BMDC, specialty, fee and call types stay with admins. */
export const doctorProfileSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  bio: z.string().trim().max(1000).default(''),
  meetLink: z.union([z.literal(''), z.url().startsWith('https://')]).default(''),
  whatsapp: z.union([z.literal(''), phoneSchema]).default(''),
  photoUrl: doctorPhotoSchema.optional(),
  qualifications: z.string().trim().max(160).optional(),
  experienceYears: z.number().int().min(0).max(70).optional(),
  workplace: z.string().trim().max(120).optional(),
  languages: z.array(z.string().trim().min(1).max(30)).max(8).optional(),
});

/** A superadmin invites a doctor by email; the doctor finishes their own account from the link. */
export const doctorInviteSchema = z.object({
  email: emailSchema,
  name: z.string().trim().min(2).max(80),
  bmdcNo: z.string().trim().min(1).max(30),
  specialty: z.string().trim().min(1).max(80),
  feePoisha: z.number().int().min(0).max(10_000_000).optional(),
  tier: doctorTierSchema.default('SPECIALIST'),
  channels: z.array(consultationChannelSchema).min(1),
});
export const doctorInviteOtpSchema = z.object({ phone: phoneSchema });
export const doctorInviteAcceptSchema = z.object({ phone: phoneSchema, code: z.string().regex(/^\d{6}$/), password: passwordSchema });
/** Admin edits to a doctor's listing. */
export const doctorAdminUpdateSchema = z.object({
  specialty: z.string().trim().min(1).max(80).optional(),
  feePoisha: z.number().int().min(0).max(10_000_000).nullable().optional(),
  channels: z.array(consultationChannelSchema).min(1).optional(),
  tier: doctorTierSchema.optional(),
  photoUrl: doctorPhotoSchema.optional(),
});
export const paymentStartSchema = z.object({
  purpose: z.enum(['ORDER', 'CONSULTATION']),
  refId: z.string().min(1),
});
export const prescriptionUploadSchema = z.object({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
});
/** Before the visit: what the doctor should know. Every field is optional; blanks clear it. */
export const healthProfileSchema = z.object({
  dateOfBirth: z.union([z.literal(''), z.iso.date()]).default(''),
  sex: z.enum(['', 'MALE', 'FEMALE', 'OTHER']).default(''),
  weightKg: z.number().min(0.5).max(400).nullable().default(null),
  bloodGroup: z.enum(['', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).default(''),
  allergies: z.string().trim().max(500).default(''),
  conditions: z.string().trim().max(500).default(''),
  medications: z.string().trim().max(500).default(''),
});
export type HealthProfile = z.infer<typeof healthProfileSchema>;
export const consultationCancelSchema = z.object({ reason: z.string().trim().max(300).optional() });
export const consultationRescheduleSchema = z.object({ startsAt: z.iso.datetime() });
export const consultationRateSchema = z.object({
  rating: z.number().int().min(1).max(5),
  review: z.string().trim().max(500).optional(),
});
const doseMinute = z.number().int().min(0).max(1439);
/** When this patient takes their medicines, and whether to remind them. */
export const medicinePlanSchema = z.object({
  remind: z.boolean(),
  times: z.object({ MORNING: doseMinute, NOON: doseMinute, EVENING: doseMinute, NIGHT: doseMinute })
    .refine((t) => t.MORNING < t.NOON && t.NOON < t.EVENING && t.EVENING < t.NIGHT, 'Morning, noon, evening and night must come in that order'),
});
export const doseTakenSchema = z.object({
  key: z.string().regex(/^\d{4}-\d{2}-\d{2}\.(MORNING|NOON|EVENING|NIGHT)$/).refine((k) => !Number.isNaN(Date.parse(k.slice(0, 10))), 'Not a date'),
  taken: z.boolean(),
});
/** A report or photo the patient shares with the doctor. */
export const consultationFileUploadSchema = z.object({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  name: z.string().trim().min(1).max(120),
});
export const consultationFileConfirmSchema = z.object({
  key: z.string().min(1).max(200),
  name: z.string().trim().min(1).max(120),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
});
export const productImageUploadSchema = z.object({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp']),
});
export const settleSchema = z.object({ amountPoisha: z.number().int().min(1), note: z.string().trim().max(200).optional() });


export const writeOffSchema = z.object({ qty: z.number().int().min(1).max(1_000_000), reason: z.string().trim().min(1).max(200) });

// ---- live doctors, kiosks and doctor payouts ----

/** A paper prescription photographed by the doctor, or a PDF of it. */
export const rxPhotoUploadSchema = z.object({
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
});
export const rxPhotoConfirmSchema = z.object({
  key: z.string().min(1).max(200),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  /** e.g. "Scanned prescription · 2 pages"; defaults to "Prescription page N". */
  name: z.string().trim().min(1).max(120).optional(),
});
/** A partner such as a university medical centre, whose kiosks book on its account. */
export const organizationSchema = z.object({
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,12}$/, 'Use 2-12 letters, digits or dashes'),
  contactName: z.string().trim().max(80).default(''),
  contactEmail: z.union([z.literal(''), z.email()]).default(''),
  contactPhone: z.union([z.literal(''), phoneSchema]).default(''),
  ratePoisha: z.number().int().min(0).max(10_000_00).nullable().default(null),
  isActive: z.boolean().default(true),
});
const hexColor = z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, 'Use a colour like #0b7ac4');
/** How a partner's portal looks and what its desk asks for. Every field is editable by an admin. */
export const organizationBrandSchema = z.object({
  slug: z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/, 'Use lowercase letters, digits and dashes'),
  displayName: z.string().trim().max(80).default(''),
  tagline: z.string().trim().max(120).default(''),
  logoUrl: z.union([z.literal(''), z.url()]).nullable().default(null).transform((v) => v || null),
  primaryColor: hexColor.default('#0b7ac4'),
  accentColor: hexColor.default('#14a866'),
  welcomeText: z.string().trim().max(400).default(''),
  supportPhone: z.string().trim().max(30).default(''),
  patientNoun: z.string().trim().min(2).max(24).default('Student'),
  memberIdLabel: z.string().trim().min(2).max(30).default('Student ID'),
  memberIdRequired: z.boolean().default(false),
  careAreas: z.array(z.string().trim().max(24)).max(20).default([]),
});
export const organizationFullSchema = organizationSchema.extend(organizationBrandSchema.shape);
/** Adds someone to a partner's team: an admin (OWNER) runs the centre's portal, desk staff send patients. */
export const kioskAccountSchema = z.object({
  phone: phoneSchema,
  name: z.string().trim().min(2).max(80),
  partnerRole: z.enum(['OWNER', 'DESK']).default('DESK'),
});
/** A new partner, with its first admin so the centre can take over from there. */
export const organizationCreateSchema = organizationFullSchema.extend({
  admin: z.object({ phone: phoneSchema, name: z.string().trim().min(2).max(80) }).optional(),
});
/** A person's name or access, or a kiosk's name. */
export const partnerMemberUpdateSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  partnerRole: z.enum(['OWNER', 'DESK']).optional(),
});
/** A shared device at the centre, named after where it stands. */
export const kioskDeviceSchema = z.object({ name: z.string().trim().min(2).max(40) });
/** The code read off the admin's screen; spaces, dashes and small letters are fine. */
export const kioskPairSchema = z.object({
  code: z.string().max(20).transform((v) => v.replace(/[\s-]/g, '').toUpperCase()).pipe(z.string().regex(/^[2-9A-HJKMNP-Z]{8}$/, 'The code has 8 letters and numbers')),
});
/** What a centre's own admin may change. The legal name, code, portal address, rate and on/off stay with BarakaBari. */
export const centreSettingsSchema = organizationBrandSchema.omit({ slug: true }).extend({
  logoUrl: z.union([z.literal(''), z.url({ protocol: /^https?$/ })]).nullable().transform((v) => v || null),
  contactName: organizationSchema.shape.contactName,
  contactEmail: organizationSchema.shape.contactEmail,
  contactPhone: organizationSchema.shape.contactPhone,
});
/** A patient sent to a doctor from a partner's desk. */
export const partnerSessionSchema = z.object({
  reason: z.string().trim().min(3).max(500),
  patientPhone: phoneSchema.optional(),
  triage: triageSchema,
  patientName: z.string().trim().min(2).max(80),
  memberId: z.string().trim().min(1).max(40).optional(),
  photoKey: z.string().min(1).max(200).optional(),
});
/** What the centre knows about a student between visits; doctors see it before the call. */
export const centrePatientSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  phone: z.union([z.literal(''), phoneSchema]).optional(),
  allergies: z.string().trim().max(500).optional(),
  conditions: z.string().trim().max(500).optional(),
  medications: z.string().trim().max(500).optional(),
});
export const payoutPaySchema = z.object({
  method: z.string().trim().min(2).max(40),
  reference: z.string().trim().max(120).default(''),
});
export const ledgerAdjustSchema = z.object({
  amountPoisha: z.number().int().min(-10_000_000).max(10_000_000).refine((v) => v !== 0, 'Amount cannot be zero'),
  note: z.string().trim().min(3).max(200),
});

// ---- scheduled video calls, chat and the floating note taker ----

/** A Google Meet room link, e.g. https://meet.google.com/abc-defg-hij (query string dropped). */
export const googleMeetUrlSchema = z
  .string()
  .trim()
  .transform((v) => (/^https?:\/\//i.test(v) ? v : `https://${v}`).split(/[?#]/)[0]!.replace(/\/$/, '').replace(/^http:/i, 'https:'))
  .pipe(z.string().regex(/^https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}$/, 'Paste a Google Meet link like meet.google.com/abc-defg-hij'));

/** The doctor schedules a video call with the patient: the visit itself or a follow-up. */
export const meetingScheduleSchema = z.object({
  startsAt: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().int().min(5).max(120).default(20),
  agenda: z.string().trim().max(500).default(''),
  /** A fresh Meet the doctor just created for this call; without it their own room is used. */
  joinUrl: googleMeetUrlSchema.optional(),
  /** GOOGLE_MEET needs the doctor's Google account connected; LINK uses their own Meet room or a private room. */
  provider: z.enum(['GOOGLE_MEET', 'LINK']).optional(),
});
/** Binds another Meet room to a call that has not ended. */
export const meetingLinkSchema = z.object({ joinUrl: googleMeetUrlSchema });
export const meetingRescheduleSchema = z.object({
  startsAt: z.iso.datetime({ offset: true }),
  durationMinutes: z.number().int().min(5).max(120).optional(),
});

export const CHAT_FILE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] as const;
export const chatUploadSchema = z.object({ contentType: z.enum(CHAT_FILE_TYPES) });
export const chatMessageSchema = z.object({
  body: z.string().trim().max(2000).default(''),
  file: z.object({
    key: z.string().min(1).max(200),
    name: z.string().trim().min(1).max(120),
    contentType: z.enum(CHAT_FILE_TYPES),
  }).optional(),
}).refine((m) => m.body.length > 0 || !!m.file, { message: 'Write a message or attach a file' });

// ---- our own audio and video call ------------------------------------------------------------------------

const peerId = z.string().regex(/^[A-Za-z0-9-]{8,64}$/);
/** Identifies one open browser tab, so a call answered on one device stops ringing on the others. */
export const callPeerSchema = z.object({ peer: peerId });
/** `video`: the caller starts with their camera on. Either side can still turn theirs on or off during the call. */
export const callStartSchema = callPeerSchema.extend({ video: z.boolean().default(false) });
export const callRefSchema = z.object({ callId: z.uuid(), peer: peerId });
export const callSignalSchema = z.object({
  callId: z.uuid(),
  from: peerId,
  to: peerId,
  kind: z.enum(['offer', 'answer', 'ice']),
  /** The session description, or the network candidate as JSON. */
  data: z.string().min(1).max(20_000),
});

// ---- notifications on the device ---------------------------------------------------------------

const b64url = z.string().regex(/^[A-Za-z0-9_-]+=*$/);
export const pushSubscribeSchema = z.object({
  endpoint: z.url().startsWith('https://').max(1000),
  keys: z.object({ p256dh: b64url.max(200), auth: b64url.max(60) }),
});
export const pushUnsubscribeSchema = z.object({ endpoint: z.string().min(1).max(1000) });

// ---- reading a handwritten prescription --------------------------------------------------------

export const rxReadSchema = z.object({ keys: z.array(z.string().min(1).max(200)).min(1).max(4) });

/** What the floating note taker saves while the doctor works; never shown to the patient. Lines may be half-typed. */
const draftItemSchema = z.object({
  medicine: z.string().max(160).default(''),
  medicineId: z.string().max(40).optional(),
  dose: z.string().max(60).default(''),
  frequency: z.string().max(40).default(''),
  days: z.number().int().min(0).max(365).default(0),
  instructions: z.string().max(200).default(''),
});
export const rxDraftSchema = z.object({
  notes: z.string().max(5000).default(''),
  rx: z.object({
    diagnosis: z.string().max(300).default(''),
    items: z.array(draftItemSchema).max(20).default([]),
    advice: z.string().max(1000).default(''),
    followUpDays: z.number().int().min(0).max(365).default(0),
  }).optional(),
});
