import type { PrismaClient } from '@albarakah/database';
import type { Triage } from '@albarakah/domain';
import { readRx } from './rx.js';

/**
 * Finds the student's record at their centre, or opens one on the first visit. The centre's own ID decides; without
 * one, the same phone and name. Someone who gives neither gets a new record rather than another person's history.
 */
export async function trackCentrePatient(
  prisma: PrismaClient, organizationId: string,
  v: { name: string; memberId?: string; patientPhone?: string; photoKey?: string; triage?: Triage }, now = new Date(),
) {
  const found = v.memberId
    ? await prisma.centrePatient.findUnique({ where: { organizationId_memberId: { organizationId, memberId: v.memberId } }, select: { id: true } })
    : v.patientPhone
      ? await prisma.centrePatient.findFirst({ where: { organizationId, phone: v.patientPhone, name: { equals: v.name, mode: 'insensitive' } }, orderBy: { lastVisitAt: 'desc' }, select: { id: true } })
      : null;
  const seen = {
    lastVisitAt: now,
    ...(v.patientPhone ? { phone: v.patientPhone } : {}),
    ...(v.photoKey ? { photoKey: v.photoKey } : {}),
    ...(v.triage ? { sex: v.triage.sex, birthYear: now.getUTCFullYear() - v.triage.age } : {}),
  };
  if (found) return (await prisma.centrePatient.update({ where: { id: found.id }, data: seen, select: { id: true } })).id;
  const data = { organizationId, name: v.name, memberId: v.memberId ?? null, phone: v.patientPhone ?? '', ...seen };
  // Two tablets registering the same new ID at once: the second one joins the first's record.
  const row = v.memberId
    ? await prisma.centrePatient.upsert({ where: { organizationId_memberId: { organizationId, memberId: v.memberId } }, create: data, update: seen, select: { id: true } })
    : await prisma.centrePatient.create({ data, select: { id: true } });
  return row.id;
}

/** Finished visits as a short history a doctor can scan before the call. */
export async function pastVisits(prisma: PrismaClient, where: { patientId: string } | { customerId: string; organizationId: null }, exceptId?: string, take = 20) {
  const rows = await prisma.consultation.findMany({
    where: { ...where, status: 'COMPLETED', ...(exceptId ? { id: { not: exceptId } } : {}) },
    orderBy: { startsAt: 'desc' }, take,
    select: { id: true, code: true, startsAt: true, specialty: true, reason: true, patientName: true, prescription: true, doctor: { select: { user: { select: { name: true } } } } },
  });
  return rows.map(({ prescription, doctor, ...r }) => {
    const rx = readRx(prescription);
    return { ...r, doctor: doctor?.user.name ?? null, diagnosis: rx?.diagnosis ?? '', medicines: rx?.items.map((i) => [i.medicine, i.dose].filter(Boolean).join(' ')) ?? [] };
  });
}
