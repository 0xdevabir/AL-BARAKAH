'use client';

import { BarList, EmptyState, fmtDay, fmtRelative, initials, LargeTitle, SearchField, Segmented, SkeletonList, StatTile, useRouter, Stars, Rating } from '@albarakah/ui';
import { useSearchParams } from 'next/navigation';
import { Suspense, useDeferredValue, useEffect, useMemo, useState } from 'react';
import { History } from '@/components/Consult';
import { Icon } from '@/components/Icon';
import { useGet } from '@/lib/api';
import { downloadCsv, message, telLink } from '@/lib/app';
import { ageOf, type DoctorMe, freqLabel, type PatientChart, type PatientRow } from '@/lib/doctor';

type Sort = 'recent' | 'visits' | 'name';
type Filter = 'all' | 'followup' | 'upcoming' | 'returning' | 'allergy';

const FILTERS: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'followup', label: 'Follow-up due' },
  { value: 'upcoming', label: 'Booked again' },
  { value: 'returning', label: 'Returning' },
  { value: 'allergy', label: 'Allergies' },
];

const facts = (p: Pick<PatientRow, 'dateOfBirth' | 'sex'>) =>
  [p.dateOfBirth ? `${ageOf(p.dateOfBirth)} y` : '', p.sex ? p.sex[0] : ''].filter(Boolean).join(' ');

export default function DoctorPatientsPage() {
  return (
    <Suspense fallback={<SkeletonList rows={6} />}>
      <DoctorPatients />
    </Suspense>
  );
}

function DoctorPatients() {
  const params = useSearchParams();
  const router = useRouter();
  const id = params.get('id');
  const { data, pending, error } = useGet<PatientRow[]>('/doctor/patients', { staleMs: 60_000 });
  const [q, setQ] = useState('');
  const query = useDeferredValue(q.trim().toLowerCase());
  const [sort, setSort] = useState<Sort>('recent');
  const [filter, setFilter] = useState<Filter>('all');
  const asked = params.get('filter');
  useEffect(() => {
    if (asked && FILTERS.some((f) => f.value === asked)) setFilter(asked as Filter);
  }, [asked]);
  const now = Date.now();

  const counts = useMemo(() => {
    const rows = data ?? [];
    return {
      all: rows.length,
      followup: rows.filter((p) => p.followUpDue).length,
      upcoming: rows.filter((p) => p.nextVisit).length,
      returning: rows.filter((p) => p.completed > 1).length,
      allergy: rows.filter((p) => p.allergies.trim()).length,
    };
  }, [data]);

  const rows = useMemo(() => {
    const list = (data ?? []).filter((p) => {
      if (filter === 'followup' && !p.followUpDue) return false;
      if (filter === 'upcoming' && !p.nextVisit) return false;
      if (filter === 'returning' && p.completed < 2) return false;
      if (filter === 'allergy' && !p.allergies.trim()) return false;
      return !query || `${p.name} ${p.phone} ${p.lastDiagnosis ?? ''} ${p.conditions}`.toLowerCase().includes(query);
    });
    const at = (p: PatientRow) => new Date(p.nextVisit ?? p.lastVisit ?? p.firstVisit).getTime();
    return list.sort((a, b) =>
      sort === 'name' ? a.name.localeCompare(b.name)
      : sort === 'visits' ? b.visits - a.visits || at(b) - at(a)
      // Overdue follow-ups first when that is what the doctor is looking at.
      : filter === 'followup' ? new Date(a.followUpDue!).getTime() - new Date(b.followUpDue!).getTime()
      : at(b) - at(a));
  }, [data, query, sort, filter]);

  if (id) return <PatientChartView id={id} row={data?.find((p) => p.id === id)} onBack={() => router.push('/doctor/patients')} />;

  function exportCsv() {
    downloadCsv('patients', [
      ['Name', 'Phone', 'Age', 'Sex', 'Visits', 'Completed', 'No-shows', 'First visit', 'Last visit', 'Next visit', 'Follow-up due', 'Last diagnosis', 'Allergies', 'Conditions'],
      ...rows.map((p) => [
        p.name, p.phone, p.dateOfBirth ? ageOf(p.dateOfBirth) : '', p.sex, p.visits, p.completed, p.noShows,
        fmtDay(p.firstVisit), p.lastVisit ? fmtDay(p.lastVisit) : '', p.nextVisit ? fmtDay(p.nextVisit) : '', p.followUpDue ? fmtDay(p.followUpDue) : '',
        p.lastDiagnosis ?? '', p.allergies, p.conditions,
      ]),
    ]);
  }

  return (
    <>
      <LargeTitle
        sub={data ? `${data.length} patient${data.length === 1 ? '' : 's'}, ${counts.returning} returning` : undefined}
        action={data?.length ? <button type="button" className="btn small ghost" onClick={exportCsv}>Export CSV</button> : undefined}
      >
        Patients
      </LargeTitle>
      <div className="stack">
        <SearchField value={q} onChange={setQ} placeholder="Name, phone, diagnosis, condition" />
        <div className="hscroll chips-row" role="tablist" aria-label="Filter">
          {FILTERS.map((f) => (
            <button key={f.value} type="button" role="tab" aria-selected={filter === f.value} className={`chip${filter === f.value ? ' live' : ''}`} onClick={() => setFilter(f.value)}>
              {f.label}{counts[f.value] ? <> <b>{counts[f.value]}</b></> : null}
            </button>
          ))}
        </div>
        <Segmented label="Sort" value={sort} onChange={setSort} options={[{ value: 'recent', label: 'Recent' }, { value: 'visits', label: 'Most visits' }, { value: 'name', label: 'A–Z' }]} />
      </div>

      {error ? <p className="error">{message(error)}</p> : null}
      {pending ? <SkeletonList rows={6} /> : null}
      {data && !rows.length ? (
        <EmptyState icon="users" title={data.length ? 'No matches' : 'No patients yet'}>
          {data.length ? 'Try another search or filter.' : 'Everyone you see appears here with their full history.'}
        </EmptyState>
      ) : null}
      {rows.length ? (
        <div className="group cv" style={{ marginTop: 14 }}>
          {rows.map((p) => {
            const overdue = p.followUpDue && new Date(p.followUpDue).getTime() < now;
            return (
              <button key={p.id} type="button" className="press" onClick={() => router.push(`/doctor/patients?id=${p.id}`)}>
                <span className="avatar" aria-hidden="true">{initials(p.name)}</span>
                <span className="cell-main">
                  <strong>{p.name}{facts(p) ? <span className="muted small">, {facts(p)}</span> : null}</strong>
                  <span className="cell-sub">
                    {p.lastDiagnosis || 'No diagnosis recorded'}, {p.visits} visit{p.visits === 1 ? '' : 's'}
                    {p.lastVisit ? `, last ${fmtRelative(p.lastVisit)}` : ''}
                  </span>
                </span>
                <span className="row-tags">
                {p.allergies.trim() ? <span className="chip bad" title={`Allergies: ${p.allergies}`}>Allergy</span> : null}
                {p.nextVisit ? (
                  <span className="chip ok">Booked {fmtDay(p.nextVisit)}</span>
                ) : p.followUpDue ? (
                  <span className={`chip ${overdue ? 'warn' : ''}`}>Follow-up {overdue ? 'overdue' : fmtDay(p.followUpDue)}</span>
                ) : null}
                </span>
                <span className="chev" />
              </button>
            );
          })}
        </div>
      ) : null}
    </>
  );
}

function PatientChartView({ id, row, onBack }: { id: string; row?: PatientRow; onBack: () => void }) {
  const { data, pending, error } = useGet<PatientChart>(`/doctor/patients/${id}/chart`, { staleMs: 60_000 });
  const { data: me } = useGet<DoctorMe>('/doctor/me', { staleMs: 300_000 });
  const [tab, setTab] = useState<'visits' | 'medicines' | 'overview'>('visits');
  const h = data?.health;
  const profile = h
    ? [h.dateOfBirth ? `${ageOf(h.dateOfBirth)} years` : '', h.sex ? h.sex[0] + h.sex.slice(1).toLowerCase() : '', h.weightKg ? `${h.weightKg} kg` : '', h.bloodGroup ? `Blood ${h.bloodGroup}` : ''].filter(Boolean)
    : [];
  const phone = row?.phone;

  return (
    <>
      <button type="button" className="btn small ghost" onClick={onBack} style={{ marginBottom: 8 }}><Icon name="back" size={18} /> All patients</button>
      {error ? <p className="error">{message(error)}</p> : null}
      {pending ? <SkeletonList rows={5} /> : null}
      {data ? (
        <>
          <header className="patient-head">
            <span className="hero-avatar" aria-hidden="true">{initials(data.patient.name)}</span>
            <span className="grow">
              <h1>{data.patient.name || 'Patient'}</h1>
              <span className="muted small">
                {[...profile, data.patient.since ? `with BarakaBari since ${fmtDay(data.patient.since)}` : ''].filter(Boolean).join(', ')}
              </span>
            </span>
            {phone ? (
              <span className="row" style={{ gap: 6 }}>
                <a className="btn small" href={telLink(phone)}><Icon name="phone" size={16} /> Call</a>
                <a className="btn small" href={`https://wa.me/${phone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer">WhatsApp</a>
              </span>
            ) : null}
          </header>

          {h?.allergies.trim() ? <div className="error small" role="alert" style={{ marginTop: 12 }}><strong>Allergies:</strong> {h.allergies}</div> : null}
          {h && (h.conditions || h.medications) ? (
            <div className="group" style={{ marginTop: 12 }}>
              {h.conditions ? <div className="row between" style={{ gap: 12 }}><span className="muted small">Conditions</span><span className="small" style={{ textAlign: 'right' }}>{h.conditions}</span></div> : null}
              {h.medications ? <div className="row between" style={{ gap: 12 }}><span className="muted small">Regular medicines</span><span className="small" style={{ textAlign: 'right' }}>{h.medications}</span></div> : null}
            </div>
          ) : !h ? <p className="muted small" style={{ marginTop: 10 }}>No health profile yet. Ask about allergies and current medicines at the next visit.</p> : null}

          <div className="stats" style={{ marginTop: 14 }}>
            <StatTile label="Visits" value={data.stats.visits} hint={`${data.stats.completed} completed`} />
            <StatTile label="No-shows" value={data.stats.noShows} tone={data.stats.noShows > 1 ? 'warn' : undefined} />
            <StatTile label="Medicines given" value={data.medicines.length} />
            <StatTile label="Their rating" value={data.stats.rating ? <Rating value={data.stats.rating} /> : '—'} />
          </div>
          {row?.nextVisit ? <p className="notice ok" style={{ marginTop: 12 }}>Next visit booked for {fmtDay(row.nextVisit)}.</p>
            : row?.followUpDue ? <p className="notice" style={{ marginTop: 12 }}>You asked for a follow-up by {fmtDay(row.followUpDue)}; it is not booked yet.</p> : null}

          <div style={{ margin: '16px 0 12px' }}>
            <Segmented label="Chart" value={tab} onChange={setTab} options={[{ value: 'visits', label: 'Visits' }, { value: 'medicines', label: 'Medicines' }, { value: 'overview', label: 'Overview' }]} />
          </div>

          {tab === 'visits' ? <History customerId={id} exclude="" me={me} /> : null}

          {tab === 'medicines' ? (
            data.medicines.length ? (
              <div className="group">
                {data.medicines.map((m) => (
                  <div key={m.medicine}>
                    <span className="cell-main">
                      <strong>{m.medicine}</strong>
                      <span className="cell-sub">
                        Last: {[m.lastDose, m.lastFrequency && `${m.lastFrequency}${freqLabel(m.lastFrequency) ? ` (${freqLabel(m.lastFrequency)})` : ''}`].filter(Boolean).join(', ') || '—'}, {fmtDay(m.last)}
                      </span>
                    </span>
                    <span className={`chip${m.times > 2 ? ' warn' : ''}`}>{m.times === 1 ? 'Once' : `${m.times} times`}</span>
                  </div>
                ))}
              </div>
            ) : <EmptyState icon="pill" title="Nothing prescribed yet" />
          ) : null}

          {tab === 'overview' ? (
            <div className="stack">
              <div className="panel">
                <div className="panel-title"><strong>Treated for</strong></div>
                {data.diagnoses.length ? <BarList items={data.diagnoses}  /> : <p className="muted small">No diagnoses recorded.</p>}
              </div>
              <div className="panel">
                <div className="panel-title"><strong>What they said</strong></div>
                {data.reviews.length ? (
                  <ul className="reviews">
                    {data.reviews.map((r) => (
                      <li key={r.at}><Stars n={r.rating} /> <span className="muted small">{fmtDay(r.at)}</span><p>{r.review}</p></li>
                    ))}
                  </ul>
                ) : <p className="muted small">No written reviews.</p>}
              </div>
            </div>
          ) : null}
        </>
      ) : null}
    </>
  );
}
