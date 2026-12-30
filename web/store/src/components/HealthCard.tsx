import { plural, say, T, useLang } from '@albarakah/ui';
import type { Health } from '@/app/account/health/page';

const SEX: Record<string, string> = { FEMALE: 'female', MALE: 'male', OTHER: '' };

export function ageOf(dateOfBirth: string | null) {
  if (!dateOfBirth) return null;
  const b = new Date(dateOfBirth);
  const n = new Date();
  const had = n.getMonth() > b.getUTCMonth() || (n.getMonth() === b.getUTCMonth() && n.getDate() >= b.getUTCDate());
  const years = n.getFullYear() - b.getUTCFullYear() - (had ? 0 : 1);
  return years >= 0 && years < 130 ? years : null;
}

/** A person's health profile as the card a doctor reads first. It changes while the form below it is filled in. */
export function HealthCard({ name, health: h }: { name: string; health: Health }) {
  useLang();
  const age = ageOf(h.dateOfBirth);
  const about = [age === null ? '' : age === 0 ? say('under a year') : plural(age, 'year'), say(SEX[h.sex] ?? ''), h.weightKg ? say`${h.weightKg} kg` : ''].filter(Boolean).join(', ');
  const lines = [['Allergies', h.allergies], ['Conditions', h.conditions], ['Takes now', h.medications]].filter(([, v]) => v?.trim());
  return (
    <div className="hcard">
      <div className="hcard-top">
        <span className="hcard-drop" data-on={!!h.bloodGroup}>
          <svg viewBox="0 0 48 60" aria-hidden="true"><path d="M24 3S45 25 45 39a21 19 0 0 1-42 0C3 25 24 3 24 3Z" /></svg>
          <b key={h.bloodGroup}>{h.bloodGroup ? h.bloodGroup.replace('-', '−') : '?'}</b>
          <span className="sr-only">{h.bloodGroup ? say('blood group') : say('Blood group not known')}</span>
        </span>
        <span className="hcard-who">
          <strong>{name}</strong>
          <span>{about || say('Age, sex and weight not filled in')}</span>
        </span>
      </div>
      {lines.length ? (
        <dl>
          {lines.map(([k, v]) => <div key={k} data-warn={(k === 'Allergies' && v !== 'None known') || undefined}><dt>{say(k)}</dt><dd>{say(v)}</dd></div>)}
        </dl>
      ) : (
        <p><T>No allergies, conditions or medicines noted yet. Doctors see this card before they prescribe.</T></p>
      )}
    </div>
  );
}
