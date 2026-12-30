import { Inject, Injectable, Logger, Module, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import type { PrismaClient } from '@albarakah/database';
import { dhakaMonthKey, previousMonthKey } from '@albarakah/domain';
import { ENV, type Env, PRISMA } from '@albarakah/nest-common';
import { ConsultationsModule, ConsultationsService } from '../consultations/consultations.module.js';
import { DoctorLedger, LiveDesk, LiveDeskModule } from '../consultations/live-desk.module.js';
import { PartnerBilling } from '../consultations/partner-billing.js';
import { RemindersModule, RemindersService } from '../consultations/reminders.module.js';
import { MailModule, MailOutbox } from '../mail/mail.module.js';
import { MeetingsService } from '../meetings/meetings.service.js';
import { PaymentsModule, PaymentsService } from '../payments/payments.module.js';

const MAINTENANCE = 'maintenance';

function bullConnection(redisUrl: string) {
  const u = new URL(redisUrl);
  return {
    host: u.hostname,
    port: Number(u.port || 6379),
    password: u.password || undefined,
    maxRetriesPerRequest: null,
    connectTimeout: 5_000,
  };
}

/** Runs only when SERVICE_ROLE is worker or all, so background load cannot slow customer requests. */
@Injectable()
export class WorkerService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Worker');
  private workers: Worker[] = [];
  private queue?: Queue;

  constructor(
    @Inject(ENV) private readonly env: Env,
    @Inject(PRISMA) private readonly prisma: PrismaClient,
    private readonly payments: PaymentsService,
    private readonly consultations: ConsultationsService,
    private readonly desk: LiveDesk,
    private readonly ledger: DoctorLedger,
    private readonly partnerBilling: PartnerBilling,
    private readonly meetings: MeetingsService,
    private readonly outbox: MailOutbox,
    private readonly reminders: RemindersService,
  ) {}

  async onModuleInit() {
    const connection = bullConnection(this.env.REDIS_URL);
    this.queue = new Queue(MAINTENANCE, { connection });
    await this.queue.upsertJobScheduler('reconcile-payments', { every: 5 * 60_000 }, { name: 'reconcile' });
    await this.queue.upsertJobScheduler('release-holds', { every: 60_000 }, { name: 'release-holds' });
    await this.queue.upsertJobScheduler('live-desk', { every: 60_000 }, { name: 'live-desk' });
    await this.queue.upsertJobScheduler('doctor-payouts', { every: 6 * 3_600_000 }, { name: 'doctor-payouts' });
    // Call reminders (10 minutes before) and "join now" alerts to both the patient and the doctor.
    await this.queue.upsertJobScheduler('meetings', { every: 60_000 }, { name: 'meetings' });
    // Medicine times patients asked to be reminded of, and follow-ups that are due.
    await this.queue.upsertJobScheduler('reminders', { every: 60_000 }, { name: 'reminders' });
    // Emails admins wrote in the admin panel, a batch at a time.
    await this.queue.upsertJobScheduler('mail-outbox', { every: 10_000 }, { name: 'mail-outbox' });
    this.workers.push(new Worker(MAINTENANCE, async (job) => {
      if (job.name === 'meetings') await this.meetings.tick();
      if (job.name === 'reminders') await this.reminders.tick();
      if (job.name === 'reconcile') await this.payments.reconcile();
      if (job.name === 'release-holds') await this.consultations.releaseExpiredHolds();
      if (job.name === 'live-desk') await this.liveDesk();
      if (job.name === 'doctor-payouts') await this.doctorPayouts();
      if (job.name === 'mail-outbox') await this.outbox.drain();
      // BullMQ keeps finished jobs forever by default; that filled Redis and stopped every scheduled job.
    }, { connection, removeOnComplete: { count: 1000 }, removeOnFail: { count: 5000 } }));
    for (const w of this.workers) w.on('failed', (job, err) => this.log.error(`${w.name}/${job?.name} failed: ${err.message}`));
  }

  /** Widens requests nobody suitable took, then calls off ones nobody took at all and refunds the patient. */
  private async liveDesk() {
    await this.desk.widenStale();
    for (const paymentId of await this.desk.expireUnclaimed()) {
      try {
        await this.payments.refund(paymentId, null);
      } catch (err) {
        // bKash said no: leave it on the admins' refund list rather than retrying blindly.
        this.log.warn(`Auto-refund ${paymentId} failed: ${err}`);
        await this.prisma.auditLog.create({ data: { action: 'payment.needs_refund', entity: 'Payment', entityId: paymentId, data: { reason: 'unclaimed_instant' } } });
      }
    }
  }

  /** Credits any missed session, gathers last month's earnings into payouts, and bills the partners for theirs. */
  private async doctorPayouts() {
    await this.ledger.backfill();
    const month = previousMonthKey(dhakaMonthKey(new Date()));
    const drafted = await this.ledger.draftPayouts(month);
    if (drafted) this.log.log(`Drafted ${drafted} doctor payout(s) for ${month}`);
    const billed = await this.partnerBilling.draft(month);
    if (billed) this.log.log(`Billed ${billed} partner(s) for ${month}`);
  }

  async onModuleDestroy() {
    await Promise.all(this.workers.map((w) => w.close()));
    await this.queue?.close();
  }
}

@Module({ imports: [PaymentsModule, ConsultationsModule, LiveDeskModule, MailModule, RemindersModule], providers: [WorkerService] })
export class WorkerModule {}
