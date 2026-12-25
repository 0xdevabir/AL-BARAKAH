import { Inject, Injectable } from '@nestjs/common';
import type { PrismaClient } from '@albarakah/database';
import { careArea, dhakaMonthKey, dhakaMonthRange } from '@albarakah/domain';
import { conflict, notFound, PRISMA } from '@albarakah/nest-common';
import { notify } from '../notifications/notify.js';

/** Days a partner has to pay, from the first of the month after. */
const DUE_DAYS = 15;
/** A visit asked for just before midnight on the last day may be finished after the bill is drafted: the next one picks it up. */
const CARRY_MS = 3 * 86_400_000;
const taka = (poisha: number) => `${(poisha / 100).toLocaleString('en-US')} Tk`;

/**
 * Month-end bills for medical centres: every visit a doctor completed there, at the price agreed when it was booked.
 * A visit is billed once: the bill it is on is recorded on the visit.
 */
@Injectable()
export class PartnerBilling {
  constructor(@Inject(PRISMA) private readonly prisma: PrismaClient) {}

  /** Safe to run again: a bill is drafted once per partner and month, and paid bills never change. */
  async draft(month: string) {
    const { start, end } = dhakaMonthRange(month);
    const orgs = await this.prisma.organization.findMany({
      where: { invoices: { none: { month } } },
      select: { id: true, code: true, kiosks: { where: { partnerRole: 'OWNER', isActive: true }, select: { id: true } } },
    });
    let drafted = 0;
    for (const o of orgs) {
      const where = {
        organizationId: o.id, status: 'COMPLETED' as const, partnerInvoiceId: null,
        createdAt: { gte: new Date(start.getTime() - CARRY_MS), lt: end },
      };
      const inv = await this.prisma.$transaction(async (tx) => {
        if (!(await tx.consultation.count({ where }))) return null;
        const row = await tx.partnerInvoice.create({
          data: { number: `${o.code}-${month}`, organizationId: o.id, month, sessions: 0, amountPoisha: 0, dueAt: new Date(end.getTime() + DUE_DAYS * 86_400_000) },
        });
        await tx.consultation.updateMany({ where, data: { partnerInvoiceId: row.id } });
        const sum = await tx.consultation.aggregate({ where: { partnerInvoiceId: row.id }, _sum: { feePoisha: true }, _count: { _all: true } });
        return tx.partnerInvoice.update({ where: { id: row.id }, data: { sessions: sum._count._all, amountPoisha: sum._sum.feePoisha ?? 0 } });
      });
      if (!inv) continue;
      drafted++;
      await notify(this.prisma, o.kiosks.map((t) => ({
        userId: t.id, kind: 'partner.invoice', title: `Your bill for ${month} is ready`, body: `${inv.sessions} visits, ${taka(inv.amountPoisha)}.`, link: '/billing',
      })));
    }
    return drafted;
  }

  async markPaid(id: string, actorId: string, method: string, reference: string) {
    const inv = await this.prisma.partnerInvoice.findUnique({ where: { id }, include: { organization: { select: { kiosks: { where: { partnerRole: 'OWNER', isActive: true }, select: { id: true } } } } } });
    if (!inv) throw notFound('Bill not found');
    const r = await this.prisma.partnerInvoice.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'PAID', paidAt: new Date(), paidById: actorId, method, reference: reference || null } });
    if (r.count === 0) throw conflict('ALREADY_PAID', 'This bill is already marked paid');
    await this.prisma.auditLog.create({ data: { actorId, action: 'partner.invoice.paid', entity: 'PartnerInvoice', entityId: id, data: { amountPoisha: inv.amountPoisha, method, reference } } });
    await notify(this.prisma, inv.organization.kiosks.map((t) => ({
      userId: t.id, kind: 'partner.invoice', title: `Payment received for ${inv.month}`, body: `${taka(inv.amountPoisha)} via ${method}. Thank you.`, link: '/billing',
    })));
    return { ok: true };
  }

  /** The partner's own billing page: the month so far, which nobody has to pay yet, and every bill. */
  async forPartner(organizationId: string, now = new Date()) {
    const month = dhakaMonthKey(now);
    const [running, invoices] = await Promise.all([
      this.prisma.consultation.aggregate({
        where: { organizationId, status: 'COMPLETED', partnerInvoiceId: null, createdAt: { gte: dhakaMonthRange(month).start } }, _sum: { feePoisha: true }, _count: { _all: true },
      }),
      this.prisma.partnerInvoice.findMany({ where: { organizationId }, orderBy: { month: 'desc' }, take: 36 }),
    ]);
    return {
      running: { month, sessions: running._count._all, amountPoisha: running._sum.feePoisha ?? 0, billedOn: dhakaMonthRange(month).end },
      duePoisha: invoices.filter((i) => i.status === 'PENDING').reduce((s, i) => s + i.amountPoisha, 0),
      invoices: invoices.map(({ paidById: _p, ...i }) => i),
    };
  }

  /** One bill with a line for every visit, for printing. Pass the partner to keep it to their own. */
  async one(id: string, organizationId?: string) {
    const inv = await this.prisma.partnerInvoice.findFirst({
      where: { id, ...(organizationId ? { organizationId } : {}) },
      include: {
        organization: { select: { name: true, displayName: true, code: true, contactName: true, contactEmail: true, contactPhone: true } },
        consultations: {
          orderBy: { createdAt: 'asc' },
          select: { id: true, code: true, createdAt: true, patientName: true, memberId: true, specialty: true, feePoisha: true, callSeconds: true, doctor: { select: { user: { select: { name: true } } } } },
        },
      },
    });
    if (!inv) throw notFound('Bill not found');
    const { consultations, paidById: _p, ...rest } = inv;
    return { ...rest, visits: consultations.map(({ doctor, specialty, ...c }) => ({ ...c, areaLabel: careArea(specialty).label, doctor: doctor?.user.name ?? null })) };
  }

  async listAll(month?: string) {
    const rows = await this.prisma.partnerInvoice.findMany({
      where: month ? { month } : {}, orderBy: [{ status: 'asc' }, { month: 'desc' }], take: 200,
      include: { organization: { select: { id: true, name: true, contactPhone: true } } },
    });
    const sum = (status: string) => rows.filter((r) => r.status === status).reduce((s, r) => s + r.amountPoisha, 0);
    return { invoices: rows, totals: { duePoisha: sum('PENDING'), paidPoisha: sum('PAID') } };
  }
}
