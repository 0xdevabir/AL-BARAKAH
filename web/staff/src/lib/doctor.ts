import { native } from '@albarakah/ui';
import type { Rx } from './types';
import type { Triage } from '@albarakah/domain';

/** GOOGLE_MEET is the stored name for calls inside BarakaBari; only a call the doctor books on Google Meet leaves the app. */
export type Channel = 'GOOGLE_MEET' | 'WHATSAPP';
/** IN_APP is only used for instant calls; doctors never pick it as one of their call types. */
export type CallChannel = Channel | 'IN_APP';
export type Tier = 'SPECIALIST' | 'INTERN';
export interface Booking {
  id: string; code: string; startsAt: string; endsAt: string; status: 'CONFIRMED' | 'COMPLETED' | 'NO_SHOW';
  channel: CallChannel; reason: string | null; patientPhone: string; notes: string | null; prescription: Rx | null;
  customerId: string; customer: { name: string }; kind?: 'SCHEDULED' | 'INSTANT';
  acceptedAt?: string | null; patientName?: string | null; memberId?: string | null; organization?: KioskOrg | null;
  areaLabel?: string | null; rxPhotos?: number;
  /** The next call the doctor scheduled for this booking (the visit itself or a follow-up). `own` calls run in the portal. */
  nextCall?: { id: string; title: string; startsAt: string; endsAt: string; status: 'SCHEDULED' | 'LIVE'; joinUrl: string; own: boolean; provider: 'GOOGLE_MEET' | 'LINK' } | null;
}
export interface GoogleStatus { configured: boolean; connected: boolean; email: string | null; connectedAt: string | null }
/** A paid consultation waiting for the doctor to accept or decline. */
export interface QueueItem {
  id: string; code: string; kind: 'SCHEDULED' | 'INSTANT'; startsAt: string; endsAt: string; channel: CallChannel;
  reason: string | null; patientPhone: string; customerId: string; customer: { name: string }; waitingSince: string; overdue: boolean;
}
export interface Window { weekday: number; startMinute: number; endMinute: number; slotMinutes: number }
export interface DoctorMe {
  id: string; bmdcNo: string; specialty: string; bio: string; feePoisha: number | null; channels: Channel[];
  meetLink: string | null; whatsapp: string | null; isActive: boolean; availability: (Window & { id: string })[];
  photoUrl: string; qualifications: string; experienceYears: number; workplace: string; languages: string[]; onboardedAt: string | null;
  tier: Tier; onDuty: boolean;
  user: { name: string; phone: string };
}
export interface DoctorSummary {
  today: number; openToday: number; completedMonth: number; noShowMonth: number; patients: number; earnedMonthPoisha: number; hasAvailability: boolean; pending: number; rating: number | null; ratings: number;
  next: Pick<Booking, 'id' | 'code' | 'startsAt' | 'endsAt' | 'channel' | 'reason' | 'patientPhone' | 'customerId' | 'customer'> | null;
}
export interface PatientHistory {
  patient: { id: string; name: string; phone: string; since?: string };
  visits: Pick<Booking, 'id' | 'code' | 'startsAt' | 'status' | 'channel' | 'reason' | 'notes' | 'prescription'>[];
}

export const CHANNEL: Record<CallChannel, string> = { GOOGLE_MEET: 'Video call', WHATSAPP: 'WhatsApp', IN_APP: 'Instant call' };
export const TIER: Record<Tier, string> = { SPECIALIST: 'Specialist', INTERN: 'Duty doctor (intern)' };
export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** A booking can be closed from 15 minutes before it starts. */
export const canClose = (b: Pick<Booking, 'status' | 'startsAt'>, now = Date.now()) =>
  b.status === 'CONFIRMED' && new Date(b.startsAt).getTime() - 15 * 60_000 <= now;

/** The doctor can ring the patient from the portal once they have taken the visit, and for a follow-up after it. */
export const canRing = (b: Pick<Booking, 'status' | 'acceptedAt'>) => b.status === 'COMPLETED' || (b.status === 'CONFIRMED' && !!b.acceptedAt);

/** A call that happens outside the portal: a Google Meet the doctor booked, or a WhatsApp visit. */
export function outsideCall(b: Pick<Booking, 'channel' | 'patientPhone' | 'nextCall'>): { href: string; label: string } | null {
  if (b.nextCall && !b.nextCall.own) return { href: b.nextCall.joinUrl, label: b.nextCall.provider === 'GOOGLE_MEET' ? 'Google Meet' : 'Meeting link' };
  if (b.channel === 'WHATSAPP') return { href: `https://wa.me/${b.patientPhone.replace(/\D/g, '')}`, label: 'WhatsApp' };
  return null;
}

export type RxDoctor = Pick<DoctorMe, 'bmdcNo' | 'specialty'> & { user: { name: string } };
export function rxText(rx: Rx, patient: string, doctor?: RxDoctor) {
  const lines = [
    doctor ? `${doctor.user.name}, ${doctor.specialty}, BMDC ${doctor.bmdcNo}` : '',
    `Patient: ${patient}`,
    rx.diagnosis ? `Diagnosis: ${rx.diagnosis}` : '',
    '',
    ...rx.items.map((i, n) => `${n + 1}. ${i.medicine}${i.dose ? ` ${i.dose}` : ''}${i.frequency ? ` — ${i.frequency}` : ''}${i.days ? ` × ${i.days} days` : ''}${i.instructions ? ` (${i.instructions})` : ''}`),
    rx.advice ? `\nAdvice: ${rx.advice}` : '',
    rx.followUpDays ? `Follow up in ${rx.followUpDays} days` : '',
  ];
  return lines.filter((l, i) => l || i === 3).join('\n').trim();
}

/** Dose patterns doctors in Bangladesh write, with plain words for the patient. */
export const FREQ: { code: string; label: string }[] = [
  { code: '1+0+1', label: 'Morning & night' },
  { code: '1+1+1', label: '3 times a day' },
  { code: '1+0+0', label: 'Morning' },
  { code: '0+0+1', label: 'Night' },
  { code: '0+1+0', label: 'Noon' },
  { code: '1+1+1+1', label: '4 times a day' },
  { code: 'As needed', label: 'When needed' },
];
export const freqLabel = (code: string) => FREQ.find((f) => f.code === code)?.label ?? '';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** Prints a clean letterhead prescription (or Save as PDF): in a window of its own, or on the app's print screen. */
export function printRx(rx: Rx, patient: string, doctor?: RxDoctor, when: string | Date = new Date()) {
  const date = new Date(when).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
  const items = rx.items
    .map(
      (i, n) => `<tr><td class="n">${n + 1}</td><td><b>${esc(i.medicine)}</b> ${esc(i.dose)}<div class="sub">${esc([i.instructions, i.days ? `${i.days} days` : ''].filter(Boolean).join(', '))}</div></td><td class="f">${esc(i.frequency)}<div class="sub">${esc(freqLabel(i.frequency))}</div></td></tr>`,
    )
    .join('');
  const page = `<!doctype html><html><head><meta charset="utf-8"><title>Prescription, ${esc(patient)}</title><style>
    body{font:15px/1.45 system-ui,sans-serif;color:#1d241f;margin:40px;max-width:640px}
    header{display:flex;justify-content:space-between;border-bottom:2px solid #0b7ac4;padding-bottom:12px}
    h1{font-size:20px;margin:0} .muted{color:#667} .rx{font:700 34px Georgia,serif;color:#0b7ac4;margin:18px 0 6px}
    table{width:100%;border-collapse:collapse} td{padding:10px 6px;border-bottom:1px solid #e3e6e1;vertical-align:top}
    .n{width:22px;color:#667} .f{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums} .sub{color:#667;font-size:13px}
    footer{margin-top:60px;display:flex;justify-content:flex-end} .sign{border-top:1px solid #1d241f;padding-top:6px;min-width:200px;text-align:center}
  </style></head><body>
    <header><div><h1>${esc(doctor?.user.name ?? 'Doctor')}</h1><div class="muted">${esc(doctor?.specialty ?? '')}${doctor ? `, BMDC ${esc(doctor.bmdcNo)}` : ''}</div></div>
    <div style="text-align:right"><div><b>${esc(patient || 'Patient')}</b></div><div class="muted">${date}</div></div></header>
    ${rx.diagnosis ? `<p><span class="muted">Diagnosis</span><br><b>${esc(rx.diagnosis)}</b></p>` : ''}
    <div class="rx">℞</div><table>${items}</table>
    ${rx.advice ? `<p><span class="muted">Advice</span><br>${esc(rx.advice).replace(/\n/g, '<br>')}</p>` : ''}
    ${rx.followUpDays ? `<p><b>Follow up in ${rx.followUpDays} days</b></p>` : ''}
    <footer><div class="sign">${esc(doctor?.user.name ?? '')}</div></footer>
    </body></html>`;
  if (native('PagePrint', 'print', { html: page, name: `Prescription, ${patient}` })) return true;
  const w = window.open('', '_blank', 'width=720,height=900');
  if (!w) return false;
  w.document.write(page);
  w.document.close();
  w.print();
  return true;
}

export interface RxTemplate { name: string; rx: Rx }
const TPL_KEY = 'rx-templates:v1';
export function loadTemplates(): RxTemplate[] {
  try {
    return JSON.parse(localStorage.getItem(TPL_KEY) ?? '[]') as RxTemplate[];
  } catch {
    return [];
  }
}
export function saveTemplates(t: RxTemplate[]) {
  try {
    localStorage.setItem(TPL_KEY, JSON.stringify(t.slice(0, 30)));
  } catch {
    /* storage blocked */
  }
}

/** Ordinal visit label: "First visit", "2nd visit"… */
export function visitLabel(n: number) {
  if (n <= 1) return 'First visit';
  const s = n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th';
  return `${n}${s} visit`;
}

/** A partner kiosk's booking is for one of its members (a student), not for the shared desk account. */
export interface KioskOrg { name: string; code: string }

/** A "see a doctor now" patient on the live board, waiting for any suitable doctor to pick them up. */
export interface LiveRequest {
  id: string; code: string; specialty: string | null; triage: Triage | null; reason: string | null; widenedAt: string | null;
  patientName: string | null; organization: KioskOrg | null; waitingSince: string; patient: string; areaLabel: string; suits: boolean; overdue: boolean;
}
export type LiveEvent =
  | { type: 'request.new'; id: string; area: string; widened?: boolean }
  | { type: 'request.gone'; id: string; reason: 'claimed' | 'cancelled' | 'expired' };

/** A page of a handwritten prescription, photographed and uploaded for the patient. */
export interface PastVisit { id: string; code: string; startsAt: string; specialty: string | null; reason: string | null; patientName: string | null; doctor: string | null; diagnosis: string; medicines: string[] }
export interface RxPhoto { id: string; name: string; contentType: string; createdAt: string; url: string }

export interface LedgerEntry { id: string; type: 'EARNING' | 'ADJUSTMENT' | 'PAYOUT'; amountPoisha: number; note: string | null; consultationId: string | null; payoutId: string | null; createdAt: string }
export interface Payout { id: string; month: string; amountPoisha: number; sessions: number; status: 'PENDING' | 'PAID'; paidAt: string | null; method: string | null; reference: string | null }
export interface Earnings {
  month: string; commissionPct: number; unpaidPoisha: number; pendingPayoutPoisha: number; earnedMonthPoisha: number; sessionsMonth: number;
  payouts: Payout[]; entries: LedgerEntry[];
}

/** Who is actually being seen: the student at a kiosk, otherwise the account holder. */
export const patientOf = (b: { patientName?: string | null; customer: { name: string } }) => b.patientName || b.customer.name || 'Patient';

/** One row of the doctor's patient list. */
export interface PatientRow {
  id: string; name: string; phone: string; visits: number; completed: number; noShows: number;
  firstVisit: string; lastVisit: string | null; nextVisit: string | null; lastDiagnosis: string | null; followUpDue: string | null;
  allergies: string; conditions: string; dateOfBirth: string | null; sex: string;
}
export interface PatientChart {
  patient: { id: string; name: string; since: string | null };
  health: { dateOfBirth: string | null; sex: string; weightKg: number | null; bloodGroup: string; allergies: string; conditions: string; medications: string; updatedAt: string } | null;
  stats: { visits: number; completed: number; noShows: number; rating: number | null };
  diagnoses: { label: string; value: number }[];
  medicines: { medicine: string; times: number; last: string; lastDose: string; lastFrequency: string }[];
  reviews: { at: string; rating: number; review: string }[];
}
export interface MonthStat { month: string; completed: number; noShows: number; cancelled: number; earnedPoisha: number; newPatients: number; returning: number; minutes: number }
export interface Insights {
  months: number; series: MonthStat[];
  total: { completed: number; noShows: number; cancelled: number; earnedPoisha: number; newPatients: number; returning: number };
  instant: number; rxRate: number; avgItems: number; hours: number[]; weekdays: number[];
  channels: { channel: CallChannel; count: number }[];
  diagnoses: { label: string; value: number }[]; medicines: { label: string; value: number }[];
  rating: { average: number | null; count: number; stars: { stars: number; count: number }[]; recent: { rating: number; review: string; at: string; patient: string }[] };
}

export const ageOf = (dob: string | Date) => Math.floor((Date.now() - new Date(dob).getTime()) / (365.25 * 86_400_000));

/**
 * Safety checks on a prescription being written: a medicine that matches a recorded allergy, the same medicine
 * twice, or a line missing how often or for how long. Matching is by word, so "Penicillin" flags "Amoxicillin"
 * only when the allergy text names it; the doctor stays the judge.
 */
export function rxWarnings(items: { medicine: string; frequency: string; days: number }[], allergies: string) {
  const out: { level: 'bad' | 'warn'; text: string }[] = [];
  const NOISE = new Set(['none', 'known', 'allergy', 'allergies', 'allergic', 'drug', 'drugs', 'food', 'tablet', 'tablets', 'syrup', 'capsule']);
  const words = (s: string) => s.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !NOISE.has(w));
  const allergyWords = /^\s*(no|none|nil|n\/?a|not known)\b/i.test(allergies) ? [] : words(allergies);
  const seen = new Map<string, number>();
  items.forEach((it, n) => {
    if (!it.medicine.trim()) return;
    // "Sulfa" flags "Sulfamethoxazole"; short words must match whole.
    const hit = words(it.medicine).some((w) => allergyWords.some((a) => w === a || (a.length >= 5 && (w.startsWith(a) || a.startsWith(w)))));
    if (hit) out.push({ level: 'bad', text: `${it.medicine} may match the patient's allergy (“${allergies.trim()}”).` });
    const key = it.medicine.toLowerCase().replace(/\s+/g, ' ').trim();
    if (seen.has(key)) out.push({ level: 'warn', text: `${it.medicine} is prescribed twice (lines ${seen.get(key)! + 1} and ${n + 1}).` });
    else seen.set(key, n);
    if (!it.frequency || !it.days) out.push({ level: 'warn', text: `Line ${n + 1} (${it.medicine}) has no ${!it.frequency ? 'frequency' : 'duration'}.` });
  });
  return out;
}
