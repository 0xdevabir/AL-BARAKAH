'use client';

import { clearQueries, confirmAction, DoctorPhoto, EmptyState, fmtDay, fmtSpan, fmtTime, fmtWhen, formatTk, haptic, hasPoint, Icon, type IconName, initials, invalidate, Link, MapView, plural, say, Sheet, SkeletonList, statusLabel, T, toast, useLang } from '@albarakah/ui';
import { useState } from 'react';
import { type Address, AddressComposer } from '@/components/AddressComposer';
import { BrandLockup } from '@/components/BrandLockup';
import { OrderRoad } from '@/components/OrderRoad';
import { QuickDemo } from '@/components/QuickDemo';
import { useApi, useGet } from '@/lib/api';
import { dayName } from '@/lib/doctors';

interface Active { id: string; status: string; promisedBy: string; slotStart: string | null; slotEnd: string | null; items: { qty: number }[] }
interface Visit { id: string; startsAt: string; endsAt: string; status: string; kind?: string; doctor: { id: string; photoUrl: string | null; user: { name: string } } | null }

const MENU: { href: string; icon: IconName; hue: string; label: string; hint: string }[] = [
  { href: '/orders', icon: 'box', hue: 'blue', label: 'Orders', hint: 'Track, reorder, receipts' },
  { href: '/doctors/bookings', icon: 'video', hue: 'green', label: 'Visits and prescriptions', hint: 'Every doctor you have seen' },
  { href: '/account/health', icon: 'doc', hue: 'red', label: 'Health profile', hint: 'Allergies, blood group, medicines' },
  { href: '/requests', icon: 'pill', hue: 'amber', label: 'Medicine requests', hint: 'Ask for one we don’t stock' },
  { href: '/doctors', icon: 'stetho', hue: 'blue', label: 'Find a doctor', hint: 'Book a time or talk now' },
];

export default function AccountPage() {
  useLang();
  const { api, user, ready } = useApi();
  const { data: addresses, pending } = useGet<Address[]>(user ? '/addresses' : null);
  const { data: active } = useGet<Active[]>(user ? '/orders?scope=active&page=1' : null);
  const { data: visits } = useGet<Visit[]>(user ? '/consultations' : null);
  const [editing, setEditing] = useState<Address | 'new' | null>(null);

  if (!ready) {
    return (
      <div className="page stack">
        <BrandLockup />
        <SkeletonList rows={3} />
      </div>
    );
  }

  if (!user) {
    return (
      <div className="page stack" style={{ paddingTop: 48 }}>
        <BrandLockup size={30} />
        <h1 className="title"><T>Your account</T></h1>
        <p className="muted"><T>Sign in to track orders, save addresses and book doctors.</T></p>
        <Link className="btn primary block" href="/login?next=/account"><T>Sign in</T></Link>
        <QuickDemo />
      </div>
    );
  }

  const order = active?.[0];
  const visit = visits?.filter((v) => v.status === 'CONFIRMED' && v.doctor && (v.kind === 'INSTANT' || new Date(v.endsAt).getTime() > Date.now())).sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];

  async function remove(a: Address) {
    if (!(await confirmAction({ title: say`Delete “${say(a.label)}”?`, message: a.line, confirm: 'Delete', destructive: true }))) return;
    try {
      await api.del(`/addresses/${a.id}`);
      haptic('light');
      toast('Address deleted');
      invalidate('/addresses');
    } catch (err) {
      toast((err as Error).message, 'bad');
    }
  }

  return (
    <div className="page screen acct">
      <div className="acct-me">
        <span className="avatar lg">{initials(user.name)}</span>
        <span className="grow">
          <h1 className="title">{user.name}</h1>
          <span className="muted">{user.phone}</span>
        </span>
      </div>

      <nav className="group acct-menu" aria-label={say('Your account')}>
        {MENU.map((m) => (
          <Link key={m.href} href={m.href} className="chev">
            <span className="row-ic" data-hue={m.hue}><Icon name={m.icon} size={19} /></span>
            <span className="grow"><strong><T>{m.label}</T></strong></span>
            {m.href === '/orders' && active?.length ? <span className="badge">{active.length}</span> : null}
          </Link>
        ))}
      </nav>

      <section className="acct-main">
      {order || visit ? (
        <div className="soon">
          {order ? (
            <Link href={`/orders/${order.id}`} className="soon-order">
              <OrderRoad status={order.status} />
              <strong>{statusLabel(order.status)}</strong>
              <span>{say`${plural(order.items.length, 'item')}, arriving`}{' '}{order.slotStart && order.slotEnd ? `${fmtDay(order.slotStart)}, ${fmtSpan(order.slotStart, order.slotEnd)}` : say`by ${fmtWhen(order.promisedBy)}`}</span>
            </Link>
          ) : null}
          {visit?.doctor ? (
            <Link href={`/doctors/bookings/${visit.id}`} className="card soon-visit chev">
              <DoctorPhoto d={{ id: visit.doctor.id, name: visit.doctor.user.name, photoUrl: visit.doctor.photoUrl }} size={52} />
              <span className="grow">
                <strong>{visit.doctor.user.name}</strong>
                <small>{visit.kind === 'INSTANT' ? <T>Open the visit</T> : `${dayName(visit.startsAt, Date.now())}, ${fmtTime(visit.startsAt)}`}</small>
              </span>
            </Link>
          ) : null}
        </div>
      ) : null}
      <div className="row between acct-h">
        <h2 className="visit-h"><T>Saved addresses</T></h2>
        <button className="btn small" type="button" onClick={() => setEditing('new')}><Icon name="plus" size={16} /><T>Add address</T></button>
      </div>
      {pending ? <SkeletonList rows={2} /> : null}
      {addresses && !addresses.length ? <EmptyState icon="home" title={<T>No saved addresses</T>}><T>Add one now to check out faster.</T></EmptyState> : null}
      {addresses?.length ? (
        <div className="addr-list">
          {addresses.map((a) => (
            <article key={a.id} className="addr-card">
              {hasPoint(a) ? (
                <MapView still recenter={false} zoom={15.5} center={{ lat: a.lat!, lng: a.lng! }} pins={[{ id: 'home', kind: 'home', point: { lat: a.lat!, lng: a.lng! } }]} style={{ height: 110, borderRadius: 0 }} />
              ) : (
                <button type="button" className="addr-nopin" onClick={() => setEditing(a)}><Icon name="map" size={17} /> <T>Add a map pin so riders find you faster</T></button>
              )}
              <div className="addr-body">
                <span className="grow" style={{ minWidth: 0 }}>
                  <strong>{say(a.label)}</strong>
                  <span className="cell-sub" style={{ display: 'block' }}>{a.line}</span>
                  <span className="cell-sub" style={{ display: 'block' }}>{say`${a.zone.name}, ${formatTk(a.zone.deliveryFeePoisha)} delivery`}</span>
                  <span className="cell-sub" style={{ display: 'block' }}>{a.phone}</span>
                </span>
                <span className="row" style={{ gap: 4 }}>
                  <button className="btn small ghost" onClick={() => setEditing(a)}><T>Edit</T><span className="sr-only"> {say(a.label)}</span></button>
                  <button className="btn small ghost danger" onClick={() => void remove(a)}><T>Delete</T><span className="sr-only"> {say(a.label)}</span></button>
                </span>
              </div>
            </article>
          ))}
        </div>
      ) : null}
      </section>

      <button
        className="btn danger block acct-out"
        type="button"
        onClick={async () => {
          if (!(await confirmAction({ title: 'Sign out?', confirm: 'Sign out', destructive: true }))) return;
          await api.logout();
          clearQueries();
        }}
      >
        <T>Sign out</T>
      </button>

      <Sheet open={!!editing} onClose={() => setEditing(null)} title={editing && editing !== 'new' ? say`Edit “${editing.label}”` : say('New address')} heading={editing === 'new' ? <T>New address</T> : undefined}>
        {editing ? (
          <AddressComposer key={editing === 'new' ? 'new' : editing.id} initial={editing === 'new' ? undefined : editing} defaultPhone={user.phone} onSaved={() => setEditing(null)} />
        ) : null}
      </Sheet>
    </div>
  );
}
