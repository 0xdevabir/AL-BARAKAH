import { formatTk } from '@albarakah/domain';
import { Count, Link, T } from '@albarakah/ui';
import type { ReactNode } from 'react';

export interface SlipLine { key: string; name: string; note?: string; qty: number; poisha: number; href?: string }

/** The pharmacy slip: what is in the bag and what it costs. The same paper in the cart, at checkout and on the order. */
export function OrderSlip({ title, lines, fees, totalPoisha, totalLabel = 'Total', children }: {
  title: string; lines: SlipLine[]; fees: { label: string; poisha: number; was?: number }[]; totalPoisha: number; totalLabel?: string; children?: ReactNode;
}) {
  return (
    <section className="slip" aria-label={title}>
      <h2><T>{title}</T></h2>
      {lines.length ? (
        <ul>
          {lines.map((l) => {
            const inside = <><span className="slip-qty">{l.qty}</span><span className="grow">{l.name}{l.note ? <span className="muted small"> {l.note}</span> : null}</span><span className="price">{formatTk(l.poisha)}</span></>;
            return <li key={l.key}>{l.href ? <Link href={l.href}>{inside}</Link> : inside}</li>;
          })}
        </ul>
      ) : null}
      <dl>
        {fees.map((f) => (
          <div key={f.label}><dt><T line>{f.label}</T></dt><dd>{f.was ? <s className="muted">{formatTk(f.was)}</s> : null} {f.poisha || !f.was ? formatTk(f.poisha) : <T line>Free</T>}</dd></div>
        ))}
        <div className="slip-total"><dt><T line>{totalLabel}</T></dt><dd><Count still to={totalPoisha} format={formatTk} /></dd></div>
      </dl>
      {children}
    </section>
  );
}
