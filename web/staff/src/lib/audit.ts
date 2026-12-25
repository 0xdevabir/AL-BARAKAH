import { formatTk } from '@albarakah/domain';
import { type IconName, plural } from '@albarakah/ui';

export interface AuditEntry {
  id: string; action: string; entity: string; entityId: string | null; data: unknown; createdAt: string;
  /** What the entry is about (an order code, a medicine, a doctor) and, for partner teams, which person. */
  about: string | null; person: string | null;
  actor: { name: string; role: string; phone: string } | null;
}

type Data = Record<string, unknown>;
const tk = (v: unknown) => (typeof v === 'number' ? formatTk(v) : null);
const ROLE: Record<string, string> = { ADMIN: 'an admin', RIDER: 'a rider', DOCTOR: 'a doctor' };
const month = (v: unknown) => (typeof v === 'string' ? new Date(`${v}-01T00:00:00+06:00`).toLocaleDateString('en-GB', { month: 'long', timeZone: 'Asia/Dhaka' }) : 'the month');

/** One plain sentence for each kind of entry. `a` is the thing it is about, already in words. */
const SAY: Record<string, (a: string, d: Data, e: AuditEntry) => string> = {
  'order.items': (a) => `Changed the medicines in order ${a}`,
  'prescription.view': (a) => `Looked at the prescription of order ${a}`,
  'prescription.list.view': () => 'Opened the list of prescriptions',
  'payment.refund': (a, d) => `Paid back ${tk(d.amountPoisha) ?? 'the money'} for ${a}`,
  'payment.needs_refund': (a) => `${a} has to be paid back`,
  'medicine.create': (a) => `Added ${a} to the catalog`,
  'medicine.update': (a, d) => (d.priceBefore !== d.priceAfter && tk(d.priceAfter) ? `Changed the price of ${a} from ${tk(d.priceBefore)} to ${tk(d.priceAfter)}` : `Edited ${a}`),
  'medicine.request': (_, d) => (d.status ? `Answered a medicine request: ${String(d.status).toLowerCase()}` : 'Answered a medicine request'),
  'batch.add': (a, d) => `Added ${plural(Number(d.qty) || 0, 'pack')} of ${a}`,
  'batch.write_off': (a, d) => `Wrote off ${plural(Number(d.qty) || 0, 'pack')} of ${a}`,
  'staff.add': (a, d) => `Added ${a} as ${ROLE[String(d.role)] ?? 'staff'}`,
  'staff.active': (a, d) => (d.isActive ? `Let ${a} sign in again` : `Stopped ${a} from signing in`),
  'rider.settle': (a, d) => `Took ${tk(d.amountPoisha) ?? 'cash'} in cash from ${a}`,
  'doctor.invite': (a) => `Invited ${a} to join as a doctor`,
  'doctor.invite.resend': (a) => `Sent ${a} a new invitation`,
  'doctor.invite.revoke': (a) => `Cancelled the invitation for ${a}`,
  'doctor.invite.accept': (a) => `${a} accepted the invitation`,
  'doctor.onboard': (a) => `Added ${a} as a doctor`,
  'doctor.onboarded': (a) => `${a} finished setting up`,
  'doctor.active': (a, d) => (d.isActive ? `Opened ${a} for booking` : `Hid ${a} from booking`),
  'doctor.update': (a) => `Edited the profile of ${a}`,
  'doctor.portal.view': (a) => `Looked at the portal of ${a}`,
  'doctor.payout.draft': (_, d) => `Worked out ${plural(Number(d.drafted) || 0, 'doctor payout')} for ${month(d.month)}`,
  'doctor.payout': (a, d) => `Paid ${a} ${tk(d.amountPoisha) ?? ''}`.trim(),
  'doctor.ledger.adjust': (a, d) => `Changed the balance of ${a} by ${tk(d.amountPoisha) ?? 'an amount'}`,
  'consultation.decline': (a) => `Turned down visit ${a}`,
  'consultation.release': (a) => `Gave visit ${a} back to the waiting list`,
  'meeting.schedule': () => 'Set up a video meeting',
  'meeting.link': () => 'Changed the link of a video meeting',
  'rx.photo.add': (a) => `Added a prescription photo to visit ${a}`,
  'rx.photo.remove': (a) => `Removed a prescription photo from visit ${a}`,
  'organization.create': (a) => `Added ${a} as a partner`,
  'organization.update': (a, d) => (d.isActive === false ? `Paused ${a}` : d.isActive === true ? `Opened ${a} again` : `Edited ${a}`),
  'organization.member.add': (a, _, e) => `Gave ${e.person ?? 'somebody'} access to ${a}`,
  'organization.member.update': (a, _, e) => `Changed the access of ${e.person ?? 'somebody'} at ${a}`,
  'organization.member.remove': (a, d, e) => (d.kiosk ? `Removed a kiosk from ${a}` : `Removed ${e.person ?? 'somebody'} from ${a}`),
  'organization.kiosk.add': (a) => `Added a kiosk to ${a}`,
  'organization.kiosk.code': (a) => `Made a new kiosk code for ${a}`,
  'organization.kiosk.pair': (a) => `Signed a kiosk in at ${a}`,
  'partner.invoice.draft': (_, d) => `Made ${plural(Number(d.drafted) || 0, 'partner bill')} for ${month(d.month)}`,
  'partner.invoice.paid': (a, d) => `Marked ${tk(d.amountPoisha) ?? 'a bill'} from ${a} as paid`,
  'partner.patient.update': () => 'Edited a patient at a partner centre',
  'partner.session.cancel': (a) => `Cancelled visit ${a} at the centre`,
  'partner.centre.update': (a) => `Edited the details of ${a}`,
  'expense.add': (_, d) => `Recorded ${tk(d.amountPoisha) ?? 'an expense'} for ${String(d.category ?? 'an expense').toLowerCase()}`,
  'expense.delete': (_, d) => `Deleted an expense of ${tk(d.amountPoisha) ?? 'an amount'} for ${String(d.category ?? 'an expense').toLowerCase()}`,
  'mail.send': (a, d) => `Sent “${String(d.subject ?? a)}” to ${plural(Number(d.total) || 0, 'person', 'people')}`,
  'mail.retry': (a, d) => `Tried ${plural(Number(d.count) || 0, 'failed email')} of “${a}” again`,
  'settings.update': () => 'Changed the settings',
};

const THING: Record<string, string> = {
  Order: 'an order', Payment: 'a payment', Consultation: 'a visit', Medicine: 'a medicine', Batch: 'a medicine', Doctor: 'a doctor', DoctorInvite: 'a doctor',
  DoctorPayout: 'a doctor', User: 'somebody', Organization: 'a centre', PartnerInvoice: 'a centre', EmailMessage: 'an email',
};
const dataOf = (e: AuditEntry): Data => (e.data && typeof e.data === 'object' && !Array.isArray(e.data) ? (e.data as Data) : {});
const capital = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

export function auditSentence(e: AuditEntry): string {
  const say = SAY[e.action];
  // An action added later still reads as words.
  return capital(say ? say(e.about ?? THING[e.entity] ?? 'it', dataOf(e), e) : `${e.action.replace(/[._]/g, ' ')}${e.about ? `, ${e.about}` : ''}`);
}

const ICON: [string, IconName][] = [
  ['order', 'bag'], ['prescription', 'rx'], ['rx', 'rx'], ['payment', 'undo'], ['medicine', 'pill'], ['batch', 'box'], ['staff', 'person'], ['rider', 'bike'],
  ['doctor.payout', 'wallet'], ['doctor.ledger', 'wallet'], ['doctor', 'stetho'], ['consultation', 'stetho'], ['meeting', 'video'], ['organization', 'building'],
  ['partner.invoice', 'receipt'], ['partner', 'building'], ['expense', 'receipt'], ['mail', 'mail'], ['settings', 'gear'],
];
export const auditIcon = (e: AuditEntry): IconName => ICON.find(([p]) => e.action.startsWith(p))?.[1] ?? 'shield';

/** The recorded values, as labelled lines. Money is in taka; ids that mean nothing to a reader are left out. */
export function auditFacts(e: AuditEntry): [string, string][] {
  const facts: [string, string][] = [];
  const walk = (o: Data, under: string) => {
    for (const [k, v] of Object.entries(o)) {
      if (v === null || v === undefined || v === '' || k === 'id' || k === 'page' || /Id$/.test(k)) continue;
      const money = /Poisha$/.test(k) || /^price(Before|After)$/.test(k);
      const label = capital(`${under}${k.replace(/Poisha$/, '').replace(/([A-Z])/g, ' $1').toLowerCase()}`);
      if (typeof v === 'object' && !Array.isArray(v)) walk(v as Data, `${label} `);
      else if (Array.isArray(v)) facts.push([label, v.every((x) => typeof x !== 'object') ? v.join(', ') : plural(v.length, 'entry', 'entries')]);
      else facts.push([label, money && typeof v === 'number' ? formatTk(v) : typeof v === 'boolean' ? (v ? 'Yes' : 'No') : String(v)]);
    }
  };
  walk(dataOf(e), '');
  return facts;
}
