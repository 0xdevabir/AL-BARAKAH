'use client';

import { useState } from 'react';
import { type Brand, brandName } from '@/lib/brand';

/** The partner's logo, or its initial on its own colour when there is none (or it fails to load). */
export function BrandMark({ brand, size = 40, className = '' }: { brand: Pick<Brand, 'logoUrl' | 'displayName' | 'name'>; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size, fontSize: size * 0.42, borderRadius: size * 0.3 };
  return (
    <span className={`brand-mark ${className}`} style={style} aria-hidden="true">
      {brand.logoUrl && !broken ? <img src={brand.logoUrl} alt="" onError={() => setBroken(true)} /> : brandName(brand).slice(0, 1).toUpperCase()}
    </span>
  );
}
