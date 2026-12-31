'use client';

import { EmptyState, fmtRelative, fmtTime, LargeTitle, type LatLng, Link, type MapPin, MapView, SkeletonList, StatTile, statusLabel, statusTone, useFlip } from '@albarakah/ui';
import { useState } from 'react';
import { useGet } from '@/lib/api';
import { telLink } from '@/lib/app';

interface Fix { lat: number; lng: number; heading: number | null; speed: number | null; accuracy: number | null; at: string }
interface LiveOrder {
  id: string;
  code: string;
  status: string;
  type: string;
  promisedBy: string | null;
  late: boolean;
  riderAccepted: boolean;
  rider: { id: string; name: string; phone: string } | null;
  destination: LatLng | null;
  area: string;
  line: string;
  location: Fix | null;
}
interface Live { pharmacy: LatLng | null; orders: LiveOrder[] }

/** A fix older than this is shown greyed out: the rider's phone has probably stopped sharing. */
const STALE_MS = 3 * 60_000;

/** Every open delivery on one map, with each rider's last GPS fix. Refreshes every 15 seconds. */
export default function LiveDeliveries() {
  const { data, error, pending } = useGet<Live>('/admin/deliveries/live', { pollMs: 15_000 });
  const [sel, setSel] = useState<string | null>(null);

  const list = useFlip<HTMLDivElement>();

  const title = <LargeTitle sub="Open deliveries and where each rider is now">Live deliveries</LargeTitle>;
  if (error && !data) return <>{title}<p className="error">{error.message}</p></>;
  if (pending || !data) return <>{title}<SkeletonList rows={5} /></>;

  const now = Date.now();
  const orders = data.orders;
  const onRoad = orders.filter((o) => o.location);
  const pins: MapPin[] = [];
  if (data.pharmacy) pins.push({ id: 'store', point: data.pharmacy, kind: 'store', title: 'Pharmacy' });
  const riderSeen = new Set<string>();
  for (const o of orders) {
    if (o.destination) pins.push({ id: `d-${o.id}`, point: o.destination, kind: 'home', label: o.code.slice(-4), active: sel === o.id, muted: !!sel && sel !== o.id, title: `${o.code}, ${o.area}`, onClick: () => setSel(o.id) });
    if (o.rider && o.location && !riderSeen.has(o.rider.id)) {
      riderSeen.add(o.rider.id);
      pins.push({
        id: `r-${o.rider.id}`,
        point: { lat: o.location.lat, lng: o.location.lng },
        kind: 'rider',
        heading: o.location.heading,
        label: o.rider.name.split(' ')[0],
        muted: now - new Date(o.location.at).getTime() > STALE_MS,
        active: sel === o.id,
        title: `${o.rider.name}, seen ${fmtRelative(o.location.at, now)}`,
        onClick: () => setSel(o.id),
      });
    }
  }
  const focusOrder = orders.find((o) => o.id === sel);
  const focus = focusOrder ? [`d-${focusOrder.id}`, ...(focusOrder.rider ? [`r-${focusOrder.rider.id}`] : [])] : undefined;

  return (
    <>
      {title}
      <div className="stats">
        <StatTile label="Open deliveries" value={orders.length} />
        <StatTile label="Riders on the map" value={riderSeen.size} />
        <StatTile label="Waiting for a rider" value={orders.filter((o) => !o.rider).length} tone={orders.some((o) => !o.rider) ? 'warn' : undefined} />
        <StatTile label="Late" value={orders.filter((o) => o.late).length} tone={orders.some((o) => o.late) ? 'bad' : undefined} />
      </div>

      {orders.length ? (
        <div className="live-board">
          <div className="live-map">
            <MapView pins={pins} fitKey={sel ?? `all-${orders.length}`} focus={focus} style={{ height: 'var(--live-h)' }} />
          </div>
          <div className="live-list">
          <div ref={list} className="group flip">
            {orders.map((o) => {
              const stale = o.location ? now - new Date(o.location.at).getTime() > STALE_MS : false;
              return (
                <div key={o.id} data-k={o.id} className={`cell live-row${sel === o.id ? ' on' : ''}`} onClick={() => setSel(sel === o.id ? null : o.id)}>
                  <span className="cell-main">
                    {/* The whole row answers a click; this button is the same choice for a keyboard or a screen reader. */}
                    <button type="button" className="live-pick" aria-pressed={sel === o.id}>
                      {o.code} <span className="muted small">{o.area}</span>
                    </button>
                    <span className="cell-sub">
                      {o.rider ? (
                        <>
                          {o.rider.name}, <a href={telLink(o.rider.phone)} onClick={(e) => e.stopPropagation()}>{o.rider.phone}</a>
                          {o.rider && !o.riderAccepted ? ', not accepted yet' : ''}
                          {o.location ? `, ${stale ? 'last seen' : 'seen'} ${fmtRelative(o.location.at, now)}` : ', location off'}
                        </>
                      ) : 'No rider assigned'}
                    </span>
                    {o.promisedBy ? <span className={`cell-sub${o.late ? ' bad' : ''}`}>{o.late ? 'Late, promised by ' : 'Promised by '}{fmtTime(o.promisedBy)}{o.type === 'EMERGENCY' ? ', urgent' : ''}</span> : null}
                  </span>
                  <span className="row" style={{ gap: 6 }}>
                    <span className={`chip ${statusTone(o.status)}`}>{statusLabel(o.status)}</span>
                    <Link className="btn small" href={`/admin/orders?open=${o.id}`} onClick={(e) => e.stopPropagation()}>Open</Link>
                  </span>
                </div>
              );
            })}
          </div>
          {!onRoad.length ? <p className="muted small" style={{ marginTop: 8 }}>No rider is sharing a location right now. They appear on the map once they accept a job in the rider app.</p> : null}
          </div>
        </div>
      ) : (
        <EmptyState icon="bike" title="No deliveries on the road">Orders appear here once they are assigned to a rider.</EmptyState>
      )}
    </>
  );
}
