import { z } from 'zod';

/**
 * The care areas a patient picks from in the "see a doctor now" triage. Each maps to the kind of doctor
 * who should see the request first; `keywords` match against a doctor's free-text specialty.
 */
export const CARE_AREAS = [
  {
    key: 'general', label: 'General illness', hint: 'Fever, cold, cough, headache, weakness', specialty: 'General Physician',
    keywords: ['general', 'medicine', 'physician', 'family', 'gp', 'internal'],
    symptoms: ['Fever', 'Cold or flu', 'Cough', 'Sore throat', 'Headache', 'Body ache', 'Weakness', 'Vomiting', 'Loose motion', 'Dizziness'],
  },
  {
    key: 'child', label: 'Child health', hint: 'A baby or child under 13', specialty: 'Pediatrics',
    keywords: ['pediatric', 'paediatric', 'child', 'neonat'],
    symptoms: ['Fever', 'Cough or cold', 'Not feeding well', 'Vomiting', 'Loose motion', 'Rash', 'Ear pain', 'Crying a lot'],
  },
  {
    key: 'women', label: "Women's health", hint: 'Periods, pregnancy, gynae problems', specialty: 'Gynecology & Obstetrics',
    keywords: ['gyn', 'gynae', 'obstet', 'women'],
    symptoms: ['Irregular periods', 'Painful periods', 'Pregnancy question', 'White discharge', 'Lower belly pain', 'Burning urine', 'Breast concern'],
  },
  {
    key: 'skin', label: 'Skin & hair', hint: 'Rash, itching, acne, hair fall', specialty: 'Dermatology',
    keywords: ['derma', 'skin', 'venereo'],
    symptoms: ['Rash', 'Itching', 'Acne', 'Fungal infection', 'Hair fall', 'Allergy or hives', 'Burn or wound'],
  },
  {
    key: 'stomach', label: 'Stomach & digestion', hint: 'Gastric, acidity, belly pain', specialty: 'Gastroenterology',
    keywords: ['gastro', 'hepato', 'liver', 'digest'],
    symptoms: ['Acidity or gastric', 'Belly pain', 'Constipation', 'Loose motion', 'Bloating', 'Vomiting', 'Jaundice'],
  },
  {
    key: 'breathing', label: 'Lungs & breathing', hint: 'Asthma, long cough, chest tightness', specialty: 'Respiratory Medicine',
    keywords: ['chest', 'respir', 'pulmon', 'lung', 'asthma'],
    symptoms: ['Long cough', 'Wheezing', 'Asthma', 'Chest tightness', 'Phlegm', 'Short of breath on effort'],
  },
  {
    key: 'heart', label: 'Heart & blood pressure', hint: 'BP, palpitations, cholesterol', specialty: 'Cardiology',
    keywords: ['cardio', 'heart'],
    symptoms: ['High blood pressure', 'Low blood pressure', 'Palpitations', 'Swollen feet', 'Cholesterol', 'Report review'],
  },
  {
    key: 'diabetes', label: 'Diabetes & hormones', hint: 'Sugar, thyroid, weight', specialty: 'Endocrinology',
    keywords: ['endocrin', 'diabet', 'hormone', 'thyroid'],
    symptoms: ['High sugar', 'Low sugar', 'Thyroid', 'Weight gain', 'Weight loss', 'Report review'],
  },
  {
    key: 'bones', label: 'Bones, joints & back', hint: 'Joint pain, back pain, sprain', specialty: 'Orthopedics',
    keywords: ['ortho', 'rheuma', 'physical medicine', 'physio', 'bone'],
    symptoms: ['Back pain', 'Neck pain', 'Knee pain', 'Joint swelling', 'Sprain', 'Sports injury'],
  },
  {
    key: 'ent', label: 'Ear, nose & throat', hint: 'Ear pain, sinus, tonsils', specialty: 'ENT',
    keywords: ['ent', 'otolaryn', 'ear', 'nose', 'throat'],
    symptoms: ['Ear pain', 'Blocked nose', 'Sinus', 'Tonsils', 'Hoarse voice', 'Nose bleed'],
  },
  {
    key: 'eye', label: 'Eyes', hint: 'Red eye, itching, blurred vision', specialty: 'Ophthalmology',
    keywords: ['ophthal', 'eye'],
    symptoms: ['Red eye', 'Itchy eye', 'Watering', 'Blurred vision', 'Eye pain', 'Something in the eye'],
  },
  {
    key: 'mind', label: 'Mind & sleep', hint: 'Stress, anxiety, low mood, sleep', specialty: 'Psychiatry',
    keywords: ['psychiat', 'mental', 'psycholog'],
    symptoms: ['Stress', 'Anxiety', 'Low mood', 'Cannot sleep', 'Exam pressure', 'Panic'],
  },
] as const;

export type CareAreaKey = (typeof CARE_AREAS)[number]['key'];
export const CARE_AREA_KEYS = CARE_AREAS.map((a) => a.key) as [CareAreaKey, ...CareAreaKey[]];
export const careArea = (key: string | null | undefined) => CARE_AREAS.find((a) => a.key === key) ?? CARE_AREAS[0];

/** Signs that need a hospital, not a video call. The patient is warned before paying. */
export const RED_FLAGS = [
  'Chest pain or pressure',
  'Severe difficulty breathing',
  'Fainted or confused',
  'Fits or seizure',
  'Heavy bleeding',
  'Weakness on one side or slurred speech',
  'Thoughts of self-harm',
  'Poisoning or overdose',
] as const;

export const triageSchema = z.object({
  forWhom: z.enum(['SELF', 'OTHER']),
  age: z.number().int().min(0).max(120),
  sex: z.enum(['MALE', 'FEMALE', 'OTHER']),
  area: z.enum(CARE_AREA_KEYS),
  symptoms: z.array(z.string().trim().min(1).max(60)).max(12).default([]),
  duration: z.enum(['TODAY', 'DAYS', 'WEEK', 'LONGER']),
  severity: z.enum(['MILD', 'MODERATE', 'SEVERE']),
  redFlags: z.array(z.string().trim().min(1).max(80)).max(10).default([]),
});
export type Triage = z.infer<typeof triageSchema>;

export const DURATION_LABEL: Record<Triage['duration'], string> = {
  TODAY: 'Since today', DAYS: '1-3 days', WEEK: 'About a week', LONGER: 'More than a week',
};
export const SEVERITY_LABEL: Record<Triage['severity'], string> = { MILD: 'Mild', MODERATE: 'Moderate', SEVERE: 'Severe' };

/** The care area to route to: a young child goes to a child doctor whatever the complaint, except eyes, skin and ENT. */
export function routeArea(t: Pick<Triage, 'age' | 'area'>): CareAreaKey {
  if (t.age < 13 && !['skin', 'eye', 'ent', 'child'].includes(t.area)) return 'child';
  return t.area;
}

/**
 * Whether a doctor suits a request. General requests suit general doctors and duty interns; a specialist
 * area suits doctors whose specialty mentions it. Requests nobody picks up are widened to all live doctors.
 */
export function doctorSuits(doctor: { specialty: string; tier: string }, area: string | null | undefined): boolean {
  const a = careArea(area);
  const spec = doctor.specialty.toLowerCase();
  const matches = a.keywords.some((k) => (k.length <= 3 ? new RegExp(`\\b${k}\\b`).test(spec) : spec.includes(k)));
  if (a.key === 'general') return matches || doctor.tier === 'INTERN';
  return matches;
}

/** A one-paragraph summary a doctor can read in five seconds. */
export function triageSummary(t: Triage): string {
  const who = `${t.forWhom === 'SELF' ? 'Self' : 'For someone else'}, ${t.age} y, ${t.sex.toLowerCase()}`;
  const parts = [
    `${careArea(t.area).label}: ${t.symptoms.length ? t.symptoms.join(', ') : 'no symptoms picked'}`,
    `${DURATION_LABEL[t.duration]} · ${SEVERITY_LABEL[t.severity]}`,
    who,
  ];
  if (t.redFlags.length) parts.push(`RED FLAGS: ${t.redFlags.join(', ')}`);
  return parts.join('. ');
}
