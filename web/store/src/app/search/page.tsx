'use client';

import { Icon, Link, SearchField } from '@albarakah/ui';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useRef, useState } from 'react';
import { CategoryIcon } from '@/components/CategoryIcon';
import { ProductGrid } from '@/components/ProductGrid';
import { api } from '@/lib/api';

function SearchInner() {
  const params = useSearchParams();
  const category = params.get('category') ?? '';
  const [q, setQ] = useState(params.get('q') ?? '');
  const [appliedQ, setAppliedQ] = useState(q);
  const [categories, setCategories] = useState<{ id: string; name: string; slug: string; count: number }[]>([]);

  useEffect(() => {
    void api.get<{ id: string; name: string; slug: string; count: number }[]>('/categories').then(setCategories).catch(() => undefined);
  }, []);

  useEffect(() => {
    const term = q.trim();
    const t = setTimeout(() => {
      setAppliedQ(term);
      const next = new URLSearchParams({
        ...(term ? { q: term } : {}),
        ...(category ? { category } : {}),
      });
      // Shallow URL update: keeps the link shareable without a Next.js navigation per keystroke.
      window.history.replaceState(null, '', `/search${next.size ? `?${next}` : ''}`);
    }, term ? 250 : 0);
    return () => clearTimeout(t);
  }, [q, category]);

  // A category opened from the home page may be far along the row: bring it into view.
  const chips = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = chips.current;
    const on = row?.querySelector<HTMLElement>('.primary');
    if (row && on) row.scrollTo({ left: on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [category, categories]);

  const chipHref = (slug: string) => {
    const next = new URLSearchParams({
      ...(q.trim() ? { q: q.trim() } : {}),
      ...(slug ? { category: slug } : {}),
    });
    return `/search${next.size ? `?${next}` : ''}`;
  };

  return (
    <div className="page wide">
      <h1 className="title">Pharmacy</h1>
      <div className="search-head">
        <SearchField value={q} onChange={setQ} placeholder="Search by brand or generic name" />
        {categories.length > 0 ? (
          <div className="chips" ref={chips}>
            <Link className={`btn small${!category ? ' primary' : ''}`} href={chipHref('')}>
              All
            </Link>
            {categories.map((c) => (
              <Link key={c.id} className={`btn small${category === c.slug ? ' primary' : ''}`} href={chipHref(c.slug)}>
                <CategoryIcon slug={c.slug} />{c.name}
              </Link>
            ))}
          </div>
        ) : null}
      </div>
      {!appliedQ.trim() ? <p className="hint muted">Popular right now. Type a name to search every medicine.</p> : null}
      <div className="results">
        <ProductGrid q={appliedQ} category={category} />
      </div>
      {appliedQ.trim() ? (
        <div className="group more-help">
          <Link className="chev" href={`/requests?name=${encodeURIComponent(appliedQ.trim())}`}>
            <span className="row-ic" data-hue="amber"><Icon name="pill" size={19} /></span>
            <span className="grow"><strong>Not the one you need?</strong><small>Ask us to get it for you</small></span>
          </Link>
          <Link className="chev" href="/prescription">
            <span className="row-ic" data-hue="green"><Icon name="rx" size={19} /></span>
            <span className="grow"><strong>Have a prescription?</strong><small>Send a photo and we pack it</small></span>
          </Link>
        </div>
      ) : null}
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="page muted">Loading…</div>}>
      <SearchInner />
    </Suspense>
  );
}
