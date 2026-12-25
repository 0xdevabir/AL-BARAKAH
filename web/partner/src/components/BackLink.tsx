'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { glide, type Move } from '@/lib/motion';

export function BackLink({ href, children, kind = 'person' }: { href: string; children: React.ReactNode; kind?: Move }) {
  const router = useRouter();
  return (
    <Link href={href} className="back-link" onClick={glide(kind, () => router.push(href))}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6" /></svg>
      {children}
    </Link>
  );
}
