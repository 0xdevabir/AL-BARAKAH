import { DOSE_PARTS, dosesByPart } from '@albarakah/domain';
import { fmtDate, fmtDay, fmtTime } from '@albarakah/ui';

export interface RxItem { medicine: string; dose: string; frequency: string; days: number; instructions: string }
export interface Rx { diagnosis: string; items: RxItem[]; advice: string; followUpDays: number }
export interface RxDoctor { name: string; specialty: string; bmdcNo: string; qualifications: string; workplace: string }

/** "1+0+1" also said in words, so nobody has to know the code: "1+0+1, morning and night". */
export function howOften(frequency: string) {
  const parts = dosesByPart(frequency).map((p) => p.part.toLowerCase());
  if (!parts.length) return frequency;
  const words = parts.length === DOSE_PARTS.length ? 'four times a day' : parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : `${parts[0]} only`;
  return `${frequency}, ${words}`;
}
export const rxLine = (i: RxItem) => [howOften(i.frequency), i.days ? `for ${i.days} day${i.days === 1 ? '' : 's'}` : '', i.instructions && i.instructions[0]!.toLowerCase() + i.instructions.slice(1)].filter(Boolean).join(', ');

/** The prescription as the document it is. The same sheet for the patient, for a pharmacy with the link, and on paper. */
export function RxPad({ doctor, writtenAt, patient, memberId, area, rx, followUpOn, validUntil, children }: {
  doctor: RxDoctor | null;
  writtenAt: string;
  patient?: string | null;
  memberId?: string | null;
  area?: string | null;
  /** Null while the visit is still going on. */
  rx: Rx | null;
  followUpOn?: string | null;
  validUntil?: string | null;
  children?: React.ReactNode;
}) {
  return (
    <article className="rx-pad" aria-label="Prescription">
      <div className="rx-pad-top">
        <div>
          <strong className="rx-pad-doc">{doctor?.name ?? 'Doctor'}</strong>
          <small>{[doctor?.qualifications, doctor?.specialty].filter(Boolean).join(', ')}</small>
          {doctor ? <small>BMDC Reg. {doctor.bmdcNo}</small> : null}
          {doctor?.workplace ? <small>{doctor.workplace}</small> : null}
        </div>
        <span className="rx-pad-date">{fmtDate(writtenAt)}</span>
      </div>
      {patient || area ? (
        <dl className="rx-pad-meta">
          {patient ? <div><dt>Patient</dt><dd>{patient}{memberId ? ` (${memberId})` : ''}</dd></div> : null}
          {area ? <div><dt>Seen for</dt><dd>{area}</dd></div> : null}
        </dl>
      ) : null}
      {rx?.diagnosis ? <p className="rx-pad-dx"><small>Diagnosis</small>{rx.diagnosis}</p> : null}
      {rx?.items.length ? (
        <>
          <span className="rx-pad-symbol" aria-hidden="true">℞</span>
          <ol className="rx-pad-items">
            {rx.items.map((i, n) => <li key={n}><strong>{i.medicine} {i.dose}</strong><span>{rxLine(i)}</span></li>)}
          </ol>
        </>
      ) : null}
      {rx?.advice ? <p className="rx-pad-dx"><small>Advice</small>{rx.advice}</p> : null}
      {children}
      {rx ? (
        <footer className="rx-pad-foot">
          {followUpOn ? <span><small>Follow up</small><b>{fmtDay(followUpOn)}</b></span> : null}
          {validUntil ? <span><small>Valid until</small><b>{fmtDate(validUntil)}</b></span> : null}
          <span><small>Issued</small><b>{fmtTime(writtenAt)}</b></span>
        </footer>
      ) : null}
    </article>
  );
}
