'use client';

import { Bi, bnNum, bnOf, fmtShortDay, fmtSpan, fmtWeekday, haptic, hasPoint, Icon, type IconName, MapView, plural, Sheet, Skeleton, T } from '@albarakah/ui';
import { formatTk } from '@albarakah/domain';
import { type ReactNode, useEffect, useMemo, useState } from 'react';
import { type Address, AddressComposer } from '@/components/AddressComposer';
import { api } from '@/lib/api';

export interface Slot { start: string; end: string }

const dayKeyFmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' });
const dayKey = (d: string | Date) => dayKeyFmt.format(new Date(d));
const hourFmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Dhaka', hour: '2-digit', hourCycle: 'h23' });
const partOf = (d: string) => {
  const h = Number(hourFmt.format(new Date(d)));
  return h < 12 ? 'Morning' : h < 17 ? 'Afternoon' : 'Evening';
};

/** Where and when: the same choices for a cart order and for an order made from a prescription photo. */
export function useDelivery(on: boolean, medicineIds?: string) {
  const [addresses, setAddresses] = useState<Address[]>([]);
  const [addressId, setAddressId] = useState('');
  const [slots, setSlots] = useState<Slot[]>([]);
  const [emergency, setEmergency] = useState({ available: false, feePoisha: 0, minutes: 60 });
  const [sourcingDays, setSourcingDays] = useState(0);
  const [type, setType] = useState<'NORMAL' | 'EMERGENCY'>('NORMAL');
  const [slotStart, setSlotStart] = useState('');
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!on) return;
    Promise.all([
      api.get<Address[]>('/addresses'),
      api.get<{ slots: Slot[]; emergency: typeof emergency; sourcingDays?: number }>(`/delivery-slots${medicineIds ? `?ids=${medicineIds}` : ''}`),
    ])
      .then(([a, s]) => {
        setAddresses(a);
        setAddressId(a[0]?.id ?? '');
        setSlots(s.slots);
        setSlotStart(s.slots[0]?.start ?? '');
        setEmergency(s.emergency);
        setSourcingDays(s.sourcingDays ?? 0);
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setReady(true));
  }, [on, medicineIds]);

  const address = addresses.find((a) => a.id === addressId);
  const slot = slots.find((s) => s.start === slotStart);
  const zoneFee = address?.zone.deliveryFeePoisha ?? 0;
  const urgent = type === 'EMERGENCY';
  return {
    ready, error, addresses, address, slots, slot, emergency, sourcingDays, type, urgent, zoneFee,
    // Paying for urgent delivery replaces the regular delivery charge; the server applies the same rule.
    deliveryFee: urgent ? 0 : zoneFee,
    urgentFee: urgent ? emergency.feePoisha : 0,
    timeOk: urgent ? emergency.available : !!slot,
    body: { addressId, type, ...(urgent ? {} : { slotStart }) },
    setAddressId, setType, setSlotStart,
    added: (a: Address) => {
      setAddresses((prev) => [a, ...prev.filter((x) => x.id !== a.id)]);
      setAddressId(a.id);
    },
  };
}
export type Delivery = ReturnType<typeof useDelivery>;

/** One choice of a few, with room to say what it means. */
export function Pick({ on, icon, title, end, disabled, onPick, children }: {
  on: boolean; icon: IconName; title: ReactNode; end?: string; disabled?: boolean; onPick: () => void; children?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      className="pick"
      disabled={disabled}
      onClick={() => {
        if (!on) haptic('light');
        onPick();
      }}
    >
      <span className="pick-icon" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <span className="grow">
        <strong>{title}</strong>
        {children ? <span className="muted small">{children}</span> : null}
      </span>
      {end ? <span className="price">{end}</span> : null}
      <span className="pick-mark" aria-hidden="true"><Icon name="check" size={14} /></span>
    </button>
  );
}

const placeIcon = (label: string): IconName => (/office|work/i.test(label) ? 'building' : /parent|family/i.test(label) ? 'users' : 'home');

export function AddressPicks({ d }: { d: Delivery }) {
  const [sheet, setSheet] = useState(false);
  const { address } = d;
  if (!d.ready) return <div className="picks" aria-busy="true"><Skeleton h={78} r={18} /><Skeleton h={52} r={18} /></div>;
  return (
    <>
      {d.addresses.length ? (
        <div className="picks" role="radiogroup" aria-label="Address">
          {d.addresses.map((a) => (
            <Pick key={a.id} on={a.id === address?.id} icon={placeIcon(a.label)} title={a.label} end={formatTk(a.zone.deliveryFeePoisha)} onPick={() => d.setAddressId(a.id)}>
              {a.line}, {a.zone.name}
            </Pick>
          ))}
        </div>
      ) : (
        <p className="muted"><T>Show us where to bring your medicines. You only do this once.</T></p>
      )}
      {address && hasPoint(address) ? (
        <div className="checkout-map">
          <MapView still recenter={false} zoom={16} center={{ lat: address.lat!, lng: address.lng! }} pins={[{ id: 'home', kind: 'home', point: { lat: address.lat!, lng: address.lng! } }]} style={{ height: 150 }} />
          <span className="checkout-map-cap"><T>The rider navigates to this pin</T></span>
        </div>
      ) : address ? (
        <p className="muted small"><T>This address has no pin on the map. Add one from your account and riders find you faster.</T></p>
      ) : null}
      <button className={`btn block${d.addresses.length ? '' : ' primary'}`} type="button" onClick={() => setSheet(true)}>
        <Icon name={d.addresses.length ? 'plus' : 'map'} size={18} /> {d.addresses.length ? <T>Add another address</T> : <T>Pin your address on the map</T>}
      </button>
      <Sheet open={sheet} onClose={() => setSheet(false)} title="New address" heading={<T>New address</T>}>
        {sheet ? (
          <AddressComposer
            defaultPhone={api.user?.phone ?? ''}
            onSaved={(a) => {
              d.added(a);
              setSheet(false);
            }}
          />
        ) : null}
      </Sheet>
    </>
  );
}

export function TimePicks({ d }: { d: Delivery }) {
  const [shown, setShown] = useState('');
  const days = useMemo(() => {
    const today = dayKey(new Date());
    const tomorrow = dayKey(new Date(Date.now() + 86_400_000));
    const byDay = new Map<string, Slot[]>();
    for (const s of d.slots) byDay.set(dayKey(s.start), [...(byDay.get(dayKey(s.start)) ?? []), s]);
    return [...byDay].map(([key, slots]) => ({
      key, slots, label: key === today ? 'Today' : key === tomorrow ? 'Tomorrow' : fmtWeekday(slots[0]!.start),
      parts: ['Morning', 'Afternoon', 'Evening'].map((name) => ({ name, slots: slots.filter((s) => partOf(s.start) === name) })).filter((p) => p.slots.length),
    }));
  }, [d.slots]);
  const day = days.find((x) => x.key === (shown || (d.slot ? dayKey(d.slot.start) : ''))) ?? days[0];
  const { emergency } = d;

  if (!d.ready) return <div className="picks" aria-busy="true"><Skeleton h={78} r={18} /><Skeleton h={78} r={18} /></div>;
  return (
    <>
      <div className="picks" role="radiogroup" aria-label="How fast">
        <Pick on={!d.urgent} icon="clock" title={<T>At a time you choose</T>} end={d.address ? formatTk(d.zoneFee) : undefined} onPick={() => d.setType('NORMAL')}>
          <T>One-hour windows, every day</T>
        </Pick>
        <Pick on={d.urgent} icon="bolt" title={<T>As fast as we can</T>} end={emergency.available ? formatTk(emergency.feePoisha) : undefined} disabled={!emergency.available} onPick={() => d.setType('EMERGENCY')}>
          {emergency.available
            ? <Bi bn={`প্রায় ${bnNum(emergency.minutes)} মিনিটে, আর কোনো ডেলিভারি ফি নেই`} en={`In about ${emergency.minutes} minutes, with no other delivery fee`} />
            : d.sourcingDays ? <T>Not for this order: a medicine has to be sourced first</T> : <T>Closed right now</T>}
        </Pick>
      </div>
      {d.sourcingDays && !d.urgent ? (
        <p className="notice">We source one of your medicines on order, so the first delivery time is {plural(d.sourcingDays, 'day')} later than usual.</p>
      ) : null}
      {!d.urgent ? (
        day ? (
          <>
            <div className="day-tabs" role="tablist" aria-label="Delivery day">
              {days.map((x) => (
                <button
                  key={x.key}
                  type="button"
                  role="tab"
                  aria-selected={x === day}
                  className={`day-tab${x === day ? ' on' : ''}`}
                  onClick={() => {
                    haptic('light');
                    setShown(x.key);
                    if (!d.slot || dayKey(d.slot.start) !== x.key) d.setSlotStart(x.slots[0]!.start);
                  }}
                >
                  <span className="small">{bnOf(x.label) ?? x.label}{bnOf(x.label) ? <span className="sr-only"> {x.label}</span> : null}</span>
                  <strong>{fmtShortDay(x.slots[0]!.start)}</strong>
                </button>
              ))}
            </div>
            <div className="hours" key={day.key} role="radiogroup" aria-label="Time">
              {day.parts.map((p) => (
                <div key={p.name} className="hours-part">
                  <h3><T line>{p.name}</T></h3>
                  <div>
                    {p.slots.map((s) => (
                      <button
                        key={s.start}
                        type="button"
                        role="radio"
                        aria-checked={s === d.slot}
                        className="hour"
                        onClick={() => {
                          haptic('light');
                          d.setSlotStart(s.start);
                        }}
                      >
                        {fmtSpan(s.start, s.end)}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : (
          <p className="muted"><T>No delivery times are open right now.</T>{emergency.available ? ' You can still have it brought as fast as we can.' : ''}</p>
        )
      ) : null}
    </>
  );
}
