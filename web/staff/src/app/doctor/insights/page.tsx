'use client';

import { formatTk } from '@albarakah/domain';
import { AreaChart, BarList, EmptyState, fmtDay, LargeTitle, MiniBars, Segmented, SkeletonList, StatTile, Stars, Rating, plural } from '@albarakah/ui';
import { useState } from 'react';
import { useGet } from '@/lib/api';
import { downloadCsv, message, pct } from '@/lib/app';
import { CHANNEL, type Insights } from '@/lib/doctor';

const monthShort = (m: string) => new Date(`${m}-01T00:00:00+06:00`).toLocaleDateString('en-GB', { month: 'short', timeZone: 'Asia/Dhaka' });
const monthLong = (m: string) => new Date(`${m}-01T00:00:00+06:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' });
const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const hourLabel = (h: number) => `${h % 12 || 12}${h < 12 ? 'am' : 'pm'}`;

export default function DoctorInsights() {
  const [months, setMonths] = useState<'3' | '6' | '12'>('6');
  const { data, pending, error } = useGet<Insights>(`/doctor/insights?months=${months}`, { staleMs: 300_000 });

  const cur = data?.series.at(-1);
  const prev = data?.series.at(-2);
  // This month is not over, so it stands beside the whole of the last one rather than claiming a rise or a fall.
  const before = (was?: string) => (prev && was ? `${was} in all of ${monthLong(prev.month).split(' ')[0]}` : null);
  const closed = data ? data.total.completed + data.total.noShows : 0;
  // The busiest stretch of the day, from the visits actually held.
  const busiest = data ? data.hours.reduce((best, n, h) => (n > data.hours[best]! ? h : best), 0) : 0;
  const activeHours = data ? data.hours.map((n, h) => ({ n, h })).filter((x) => x.n) : [];
  const hourRange = activeHours.length ? { from: activeHours[0]!.h, to: activeHours.at(-1)!.h } : null;

  function exportCsv() {
    if (!data) return;
    downloadCsv('practice-insights', [
      ['Month', 'Completed', 'No-shows', 'Cancelled', 'New patients', 'Returning', 'Minutes', 'Earned (Tk)'],
      ...data.series.map((m) => [monthLong(m.month), m.completed, m.noShows, m.cancelled, m.newPatients, m.returning, m.minutes, m.earnedPoisha / 100]),
    ]);
  }

  return (
    <>
      <LargeTitle sub="How your practice is going" action={data ? <button type="button" className="btn small ghost" onClick={exportCsv}>Export CSV</button> : undefined}>
        Insights
      </LargeTitle>
      <Segmented label="Period" value={months} onChange={setMonths} options={[{ value: '3', label: '3 months' }, { value: '6', label: '6 months' }, { value: '12', label: '12 months' }]} />

      {error ? <p className="error">{message(error)}</p> : null}
      {pending ? <SkeletonList rows={6} /> : null}
      {data && !data.total.completed && !data.total.noShows ? (
        <EmptyState icon="trend" title="No visits in this period">Your charts fill in as you complete visits.</EmptyState>
      ) : null}

      {data && (data.total.completed || data.total.noShows) ? (
        <>
          <div className="stats" style={{ marginTop: 14 }}>
            <StatTile label="Visits this month" value={cur?.completed ?? 0} hint={before(prev && String(prev.completed)) ?? `${data.total.completed} in ${data.months} months`} />
            <StatTile label="Earned this month" value={formatTk(cur?.earnedPoisha ?? 0)} hint={before(prev && formatTk(prev.earnedPoisha)) ?? `${formatTk(data.total.earnedPoisha)} in ${data.months} months`} />
            <StatTile label="Returning patients" value={data.total.newPatients + data.total.returning ? pct(data.total.returning / (data.total.newPatients + data.total.returning)) : '—'} hint={`${data.total.newPatients} new`} tone="ok" />
            <StatTile label="No-show rate" value={closed ? pct(data.total.noShows / closed) : '—'} tone={closed && data.total.noShows / closed > 0.15 ? 'warn' : undefined} hint={`${data.total.cancelled} cancelled`} />
          </div>

          <div className="panel" style={{ marginTop: 16 }}>
            <div className="panel-title"><strong>Earnings</strong><span className="muted">your share, by month</span></div>
            <AreaChart label="Earnings by month" format={formatTk} points={data.series.map((m) => ({ x: monthShort(m.month), y: m.earnedPoisha }))} />
          </div>

          <div className="cols two" style={{ marginTop: 16 }}>
            <div className="panel">
              <div className="panel-title"><strong>Visits</strong><span className="muted">completed by month</span></div>
              <MiniBars values={data.series.map((m) => m.completed)} labels={data.series.map((m) => monthLong(m.month))} format={(n) => plural(n, 'visit')} />
            </div>
            <div className="panel">
              <div className="panel-title"><strong>New vs returning</strong></div>
              <div className="split-bars">
                {data.series.map((m) => {
                  const all = m.newPatients + m.returning;
                  return (
                    <div key={m.month} className="split-row" title={`${monthLong(m.month)}: ${m.newPatients} new, ${m.returning} returning`}>
                      <span className="muted small">{monthShort(m.month)}</span>
                      <span className="split-track">
                        {all ? <><i className="new" style={{ flex: m.newPatients }} /><i className="ret" style={{ flex: m.returning }} /></> : null}
                      </span>
                      <span className="mono small">{all || '—'}</span>
                    </div>
                  );
                })}
                <p className="muted small legend"><i className="new" /> New <i className="ret" /> Returning</p>
              </div>
            </div>
          </div>

          <div className="cols two" style={{ marginTop: 16 }}>
            <div className="panel">
              <div className="panel-title"><strong>Busiest days</strong></div>
              <MiniBars values={data.weekdays} labels={WEEK} format={(n) => plural(n, 'visit')} />
            </div>
            <div className="panel">
              <div className="panel-title">
                <strong>Time of day</strong>
                {hourRange ? <span className="muted">peak {hourLabel(busiest)}</span> : null}
              </div>
              {hourRange ? (
                <>
                <div className="hour-strip" role="img" aria-label={`Most visits start around ${hourLabel(busiest)}`}>
                  {data.hours.slice(hourRange.from, hourRange.to + 1).map((n, i) => {
                    const max = Math.max(...data.hours);
                    const h = hourRange.from + i;
                    return <span key={h} title={`${hourLabel(h)}: ${plural(n, 'visit')}`} style={{ opacity: n ? 0.25 + (0.75 * n) / max : 0.08 }} />;
                  })}
                </div>
                <div className="hour-ends" aria-hidden="true"><span>{hourLabel(hourRange.from)}</span><span>{hourLabel(hourRange.to)}</span></div>
                </>
              ) : <p className="muted small">No visits yet.</p>}
            </div>
          </div>

          <div className="cols two" style={{ marginTop: 16 }}>
            <div className="panel">
              <div className="panel-title"><strong>Top diagnoses</strong></div>
              {data.diagnoses.length ? <BarList items={data.diagnoses} /> : <p className="muted small">Diagnoses you write on prescriptions appear here.</p>}
            </div>
            <div className="panel">
              <div className="panel-title"><strong>Most prescribed</strong><span className="muted">{data.avgItems} per ℞, {pct(data.rxRate)} of visits</span></div>
              {data.medicines.length ? <BarList items={data.medicines} /> : <p className="muted small">No prescriptions in this period.</p>}
            </div>
          </div>

          <div className="cols two" style={{ marginTop: 16 }}>
            <div className="panel">
              <div className="panel-title"><strong>Ratings</strong><span className="muted">{data.rating.average ? <Rating value={data.rating.average} count={data.rating.count} /> : 'none yet'}</span></div>
              <BarList items={[...data.rating.stars].reverse().map((s) => ({ label: `${s.stars} star${s.stars === 1 ? '' : 's'}`, value: s.count }))} />
              {data.rating.recent.length ? (
                <ul className="reviews" style={{ marginTop: 12 }}>
                  {data.rating.recent.map((r) => (
                    <li key={`${r.at}${r.patient}`}><Stars n={r.rating} /> <span className="muted small">{r.patient}, {fmtDay(r.at)}</span><p>{r.review}</p></li>
                  ))}
                </ul>
              ) : null}
            </div>
            <div className="panel">
              <div className="panel-title"><strong>How patients reach you</strong></div>
              <BarList items={data.channels.map((c) => ({ label: CHANNEL[c.channel] ?? c.channel, value: c.count }))} />
              <p className="muted small" style={{ marginTop: 10 }}>
                {data.instant ? `${plural(data.instant, 'patient')} asked for a doctor straight away. ` : ''}You spent {Math.round(data.series.reduce((s, m) => s + m.minutes, 0) / 60)} hours with patients in {data.months} months.
              </p>
            </div>
          </div>
        </>
      ) : null}
    </>
  );
}
