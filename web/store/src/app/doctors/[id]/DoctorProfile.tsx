'use client';

import { formatTk } from '@albarakah/domain';
import { DoctorProfileView, fmtTime, glide, haptic, Sheet, Skeleton, toast } from '@albarakah/ui';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BookDoctor } from '@/components/BookDoctor';
import { useGet } from '@/lib/api';
import { byDay, dayName, type Doctor, type Slot } from '@/lib/doctors';
import { listIsBehind } from '@/lib/opened';

/** One doctor: who they are, when they are free, and booking without leaving the page. */
export function DoctorProfile({ doctor: d, fee }: { doctor: Doctor; fee: number }) {
  const router = useRouter();
  const { data: slots, pending, error } = useGet<Slot[]>(`/doctors/${d.id}/slots`, { staleMs: 30_000 });
  const days = useMemo(() => byDay(slots ?? []), [slots]);
  const [booking, setBooking] = useState<{ at?: string; via?: string; resume?: boolean } | null>(null);
  const [passed, setPassed] = useState(false);
  const panel = useRef<HTMLElement>(null);

  // Arriving from a Book button, or back from signing in with the time already chosen.
  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    if (p.get('book') !== '1') return;
    const at = p.get('at') ?? undefined;
    setBooking({ at, via: p.get('via') ?? undefined, resume: !!at });
  }, []);

  // Phones keep a Book button in reach once the times have scrolled away.
  useEffect(() => {
    if (!panel.current) return;
    const io = new IntersectionObserver(([e]) => setPassed(!!e && !e.isIntersecting && e.boundingClientRect.top < 0), { rootMargin: '-96px 0px 0px' });
    io.observe(panel.current);
    return () => io.disconnect();
  }, []);

  const close = () => {
    setBooking(null);
    if (window.location.search) window.history.replaceState(window.history.state, '', `/doctors/${d.id}`);
  };
  const book = (at?: string) => { haptic('light'); setBooking({ at }); };

  async function share() {
    const url = `${window.location.origin}/doctors/${d.id}`;
    try {
      if (navigator.share) await navigator.share({ title: d.name, text: `${d.name}, ${d.specialty}`, url });
      else {
        await navigator.clipboard.writeText(url);
        toast('Link copied');
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast(url);
    }
  }

  const free = days.length > 0;
  return (
    <div className="page doctor-page">
      <Link href="/doctors" className="doctor-back" onClick={glide('doctor-back', () => (listIsBehind() ? router.back() : router.push('/doctors')))}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6" /></svg>
        Doctors
      </Link>
      <DoctorProfileView
        d={d}
        heading="h1"
        share={(
          <button type="button" className="dp-share" onClick={() => void share()} aria-label={`Share ${d.name}'s page`}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4m0 0L8 8m4-4 4 4M6 11.500H5.500a1.500 1.500 0 0 0-1.500 1.500v6A1.500 1.500 0 0 0 5.500 20.500h13a1.500 1.500 0 0 0 1.500-1.500v-6a1.500 1.500 0 0 0-1.500-1.500H18" /></svg>
          </button>
        )}
      >
        <section className="dp-book" ref={panel} aria-label="Book a call">
          <div className="dp-book-top"><h2>{free || pending ? 'Free times' : 'No free times this week'}</h2><strong className="price">{formatTk(fee)}</strong></div>
          {pending ? <><Skeleton h={44} r={12} /><Skeleton h={44} r={12} /></> : null}
          {error ? <p className="error">{error.message}</p> : null}
          {days.slice(0, 2).map((day) => (
            <div key={day.key} className="dp-day">
              <span>{dayName(day.date)}</span>
              <div className="dp-times">
                {day.slots.slice(0, 4).map((s) => <button key={s.start} type="button" onClick={() => book(s.start)}>{fmtTime(s.start)}</button>)}
              </div>
            </div>
          ))}
          {free ? <button type="button" className="btn primary block" onClick={() => book()}>See all times and book</button> : null}
          {!free && !pending && !error ? <p className="muted">New times open every day. If it can’t wait, a doctor who is online now can see you. <Link href="/doctors?now=1">Talk to a doctor now</Link></p> : null}
        </section>
      </DoctorProfileView>

      <div className={`book-bar glass${passed && free ? ' on' : ''}`} inert={!(passed && free)}>
        <span><small>{days[0] ? `Free ${dayName(days[0].date).toLowerCase()}` : ''}</small><strong>{formatTk(fee)}</strong></span>
        <button type="button" className="btn primary" onClick={() => book()}>Book a call</button>
      </div>

      <Sheet open={!!booking} onClose={close} title="Book a call">
        {booking ? <BookDoctor key={booking.at ?? 'any'} doctor={d} fee={fee} at={booking.at} via={booking.via} resume={booking.resume} /> : null}
      </Sheet>
    </div>
  );
}
