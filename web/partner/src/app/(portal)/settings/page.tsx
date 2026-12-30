'use client';

import { CARE_AREAS } from '@albarakah/domain';
import { AREA_HUE, AreaIcon, haptic, invalidate, say, SkeletonList, Switch, toast, useLang } from '@albarakah/ui';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { BrandMark } from '@/components/BrandMark';
import { useMe } from '@/components/PortalShell';
import { api, useGet } from '@/lib/api';
import { applyBrand, type Brand } from '@/lib/brand';

type Centre = Pick<Brand, 'displayName' | 'tagline' | 'logoUrl' | 'primaryColor' | 'accentColor' | 'welcomeText' | 'supportPhone' | 'patientNoun' | 'memberIdLabel' | 'memberIdRequired' | 'careAreas'>
  & { contactName: string; contactEmail: string; contactPhone: string };
const KEYS = ['displayName', 'tagline', 'logoUrl', 'primaryColor', 'accentColor', 'welcomeText', 'supportPhone', 'patientNoun', 'memberIdLabel', 'memberIdRequired', 'careAreas', 'contactName', 'contactEmail', 'contactPhone'] as const;
const only = (c: Centre) => Object.fromEntries(KEYS.map((k) => [k, c[k] ?? (k === 'logoUrl' ? null : '')])) as unknown as Centre;

const COLOURS = [
  { name: 'Sky', primary: '#0b7ac4', accent: '#14a866' },
  { name: 'Forest', primary: '#166534', accent: '#ca8a04' },
  { name: 'Royal', primary: '#3730a3', accent: '#db2777' },
  { name: 'Crimson', primary: '#9f1239', accent: '#0e7490' },
  { name: 'Teal', primary: '#0f766e', accent: '#ea580c' },
  { name: 'Slate', primary: '#1e293b', accent: '#0ea5e9' },
];

/** What an admin can change about their own centre. Colours repaint the whole portal while choosing, and go back if not saved. */
export default function SettingsPage() {
  useLang();
  const me = useMe();
  const admin = me.user.partnerRole === 'OWNER';
  const { data, error } = useGet<Centre>(admin ? '/partner/centre' : null, { staleMs: 60_000 });
  const [f, setF] = useState<Centre | null>(null);
  const [saved, setSaved] = useState<Centre | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  useEffect(() => {
    if (data && !saved) { setF(only(data)); setSaved(only(data)); }
  }, [data, saved]);

  const dirty = !!f && JSON.stringify(f) !== JSON.stringify(saved);
  useEffect(() => { if (f) applyBrand(f); }, [f?.primaryColor, f?.accentColor]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = useRef(saved);
  keep.current = saved;
  useEffect(() => () => { if (keep.current) applyBrand(keep.current); }, []);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);

  if (!admin) return <div className="page stack"><p className="empty-note">{say('Settings are for the centre’s admins.')}</p><Link href="/desk" className="btn">{say('Back to the desk')}</Link></div>;
  if (!f) return <div className="page stack"><h1 className="h1">{say('Settings')}</h1>{error ? <p className="error">{say(error.message)}</p> : <SkeletonList rows={4} />}</div>;

  const set = <K extends keyof Centre>(k: K, v: Centre[K]) => setF((x) => x && { ...x, [k]: v });
  const text = (k: keyof Centre) => ({ value: (f[k] as string) ?? '', onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, e.target.value as never) });

  async function uploadLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return toast('Choose a logo under 2 MB', 'bad');
    setUploading(true);
    try {
      const { url, publicUrl } = await api.post<{ url: string; publicUrl: string }>('/partner/centre/logo-upload-url', { contentType: file.type });
      const put = await fetch(url, { method: 'PUT', headers: { 'content-type': file.type }, body: file });
      if (!put.ok) throw new Error('The logo did not upload. Try again.');
      set('logoUrl', publicUrl);
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setUploading(false);
      input.value = '';
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!f) return;
    setBusy(true);
    try {
      const next = only(await api.put<Centre>('/partner/centre', f));
      setF(next);
      setSaved(next);
      invalidate('/partner/me');
      invalidate('/partner/centre');
      invalidate('/partner/overview');
      haptic('success');
      toast('Saved');
    } catch (err) {
      toast((err as Error).message, 'bad');
    } finally {
      setBusy(false);
    }
  }

  const toggle = (key: string) => {
    haptic('light');
    const cur: string[] = f.careAreas.length ? f.careAreas : CARE_AREAS.map((a) => a.key);
    const next = cur.includes(key) ? cur.filter((k) => k !== key) : [...cur, key];
    if (!next.length) return toast('Keep at least one kind of care', 'bad');
    set('careAreas', next.length === CARE_AREAS.length ? [] : CARE_AREAS.map((a) => a.key as string).filter((k) => next.includes(k)));
  };
  const noun = say(f.patientNoun || 'Patient');

  return (
    <form className="page stack set" onSubmit={(e) => void save(e)}>
      <div>
        <h1 className="h1">{say('Settings')}</h1>
        <p className="muted">{say`How your centre looks and works for staff and ${noun.toLowerCase()}s.`}</p>
      </div>

      <section className="set-sec">
        <h2>{say('Look')}</h2>
        <div className="card-soft stack">
          <div className="set-logo">
            <BrandMark key={f.logoUrl} brand={{ logoUrl: f.logoUrl, displayName: f.displayName, name: me.org.name }} size={92} />
            <div>
              <div className="row">
                <label className="btn small">{uploading ? say('Uploading…') : f.logoUrl ? say('Change logo') : say('Upload logo')}
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" disabled={uploading} onChange={(e) => void uploadLogo(e)} />
                </label>
                {f.logoUrl ? <button type="button" className="btn small ghost" onClick={() => set('logoUrl', null)}>{say('Remove')}</button> : null}
              </div>
              <p className="muted small">{say('A square PNG with a clear background looks best.')}</p>
            </div>
          </div>
          <label className="field">{say('Name patients see')}<input className="input" maxLength={80} placeholder={me.org.name} {...text('displayName')} /></label>
          <label className="field">{say('Short line under the name')}<input className="input" maxLength={120} placeholder={say('Care for every student, any time')} {...text('tagline')} /></label>
          <div className="field" role="group" aria-label={say('Colours')}>{say('Colours')}
            <div className="set-colours">
              {COLOURS.map((c) => (
                <button key={c.name} type="button" aria-pressed={f.primaryColor === c.primary && f.accentColor === c.accent} onClick={() => { haptic('light'); setF({ ...f, primaryColor: c.primary, accentColor: c.accent }); }}>
                  <span style={{ background: `linear-gradient(135deg, ${c.primary} 50%, ${c.accent} 50%)` }} />{say(c.name)}
                </button>
              ))}
            </div>
            <div className="set-own">
              <label><input type="color" value={f.primaryColor} onChange={(e) => set('primaryColor', e.target.value)} />{say('Main colour')}</label>
              <label><input type="color" value={f.accentColor} onChange={(e) => set('accentColor', e.target.value)} />{say('Second colour')}</label>
            </div>
            <small>{say('This whole portal changes while you choose. Nothing is kept until you save.')}</small>
          </div>
        </div>
      </section>

      <section className="set-sec">
        <h2>{say('Who you care for')}</h2>
        <div className="card-soft stack">
          <div className="set-two">
            <label className="field">{say('You call them')}<input className="input" required minLength={2} maxLength={24} placeholder={say('Student')} {...text('patientNoun')} /></label>
            <label className="field">{say('Their ID is called')}<input className="input" required minLength={2} maxLength={30} placeholder={say('Student ID')} {...text('memberIdLabel')} /></label>
          </div>
          <div className="set-switch">
            <span><strong>{say`Always ask for the ${f.memberIdLabel || 'ID'}`}</strong><small>{say('A visit cannot start without it.')}</small></span>
            <Switch label={say`Always ask for the ${f.memberIdLabel || 'ID'}`} checked={f.memberIdRequired} onChange={(v) => set('memberIdRequired', v)} />
          </div>
          <label className="field">{say('Welcome message')}<textarea className="input" rows={3} maxLength={400} placeholder={say('Talk to a doctor from the medical centre, free of charge.')} {...text('welcomeText')} /><small>{say('Shown on your centre’s own page.')}</small></label>
        </div>
      </section>

      <section className="set-sec">
        <h2>{say('Kinds of care')}</h2>
        <div className="card-soft">
          <div className="set-areas">
            {CARE_AREAS.map((a) => (
              <button key={a.key} type="button" aria-pressed={!f.careAreas.length || f.careAreas.includes(a.key)} onClick={() => toggle(a.key)} style={{ '--hue': AREA_HUE[a.key] } as React.CSSProperties}>
                <span className="area-glyph"><AreaIcon area={a.key} /></span>{say(a.label)}
              </button>
            ))}
          </div>
          <p className="muted small">{say('Only these are offered on your kiosk and desk.')}</p>
        </div>
      </section>

      <section className="set-sec" id="help">
        <h2>{say('Help and contact')}</h2>
        <div className="card-soft stack">
          <label className="field">{say('Help line for your staff')}<input className="input" maxLength={30} placeholder={say('Ext. 214 or 01712 345678')} {...text('supportPhone')} /></label>
          <div className="set-two">
            <label className="field">{say('Contact person')}<input className="input" maxLength={80} autoComplete="off" {...text('contactName')} /></label>
            <label className="field">{say('Contact phone')}<input className="input" type="tel" maxLength={30} autoComplete="off" {...text('contactPhone')} /></label>
          </div>
          <label className="field">{say('Email for bills')}<input className="input" type="email" autoComplete="off" {...text('contactEmail')} /></label>
          <p className="muted small">{say`BarakaBari sets your price for each visit, your short code (${me.org.code}) and your web address. Ask us to change those.`}</p>
        </div>
      </section>

      <div className="set-save" data-on={dirty || undefined} inert={!dirty || undefined}>
        <span>{say('Not saved yet')}</span>
        <button type="button" className="btn small ghost" onClick={() => setF(saved)}>{say('Undo')}</button>
        <button className="btn small primary" disabled={busy || uploading}>{busy ? say('Saving…') : say('Save changes')}</button>
      </div>
    </form>
  );
}
