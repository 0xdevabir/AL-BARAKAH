'use client';

import { fmtTime, plural, QrCard } from '@albarakah/ui';
import { api, useGet } from '@/lib/api';
import { type Booking, patientOf } from '@/lib/doctor';
import { useVisitDock } from './VisitDock';

/** What just went out with a finished visit. */
export interface Sent { id: string; name: string; kiosk: string | null; medicines: string[]; pages: number; advice: boolean; followUpDays: number }

/** The end of a visit: the prescription folds up and leaves, then who is next. */
export function VisitSent({ sent, onClose }: { sent: Sent; onClose: () => void }) {
  const dock = useVisitDock();
  const { data } = useGet<Booking[]>('/doctor/bookings?scope=upcoming', { staleMs: 15_000 });
  const now = Date.now();
  // Offer the next patient only when they are due soon; otherwise the doctor simply closes this.
  const next = data?.find((b) => b.id !== sent.id && b.status === 'CONFIRMED' && new Date(b.endsAt).getTime() > now && new Date(b.startsAt).getTime() - now < 20 * 60_000);
  const wrote = sent.medicines.length > 0 || sent.advice || sent.pages > 0;
  const what = [
    sent.medicines.length ? plural(sent.medicines.length, 'medicine') : sent.advice ? 'your advice' : '',
    sent.pages ? plural(sent.pages, 'scanned page') : '',
  ].filter(Boolean).join(' and ');

  return (
    <div className="sent" role="status">
      <div className="sent-stage" aria-hidden="true">
        {wrote ? (
          <div className="sent-paper">
            <b>℞</b>
            {(sent.medicines.length ? sent.medicines.slice(0, 3) : [sent.pages ? 'Scanned pages' : 'Advice']).map((m, i) => <span key={i}>{m}</span>)}
          </div>
        ) : null}
        <svg className="sent-tick" viewBox="0 0 64 64"><circle cx="32" cy="32" r="32" /><path d="M20 33.5l8.5 8.5L45 25" /></svg>
      </div>
      <h2>{wrote ? `Prescription sent to ${sent.name}` : `Visit with ${sent.name} is complete`}</h2>
      <p>
        {wrote ? `They have ${what}. ` : ''}
        {sent.followUpDays ? `You asked to see them again in ${plural(sent.followUpDays, 'day')}.` : 'The session is in your earnings.'}
      </p>
      {sent.kiosk ? (
        <QrCard api={api} path={`/doctor/bookings/${sent.id}/share`} title="QR for the patient" text={`${sent.kiosk} shows this too. Scanning it keeps the prescription on their own phone.`} />
      ) : null}
      <div className="sent-next">
        {next ? (
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              onClose();
              dock.open(next.id);
            }}
          >
            Next: {patientOf(next)}, {fmtTime(next.startsAt)}
          </button>
        ) : null}
        <button type="button" className={`btn${next ? '' : ' primary'}`} onClick={onClose}>Done</button>
      </div>
    </div>
  );
}
