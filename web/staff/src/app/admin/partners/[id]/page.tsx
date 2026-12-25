'use client';

import { CARE_AREAS } from '@albarakah/domain';
import { invalidate, LargeTitle, SkeletonList, Switch, toast } from '@albarakah/ui';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, useGet } from '@/lib/api';
import { message, poishaToTk, tkToPoisha } from '@/lib/app';
import { type PartnerOrg, partnerPortalUrl } from '@/lib/partner';

type Form = {
  name: string; code: string; slug: string; contactName: string; contactEmail: string; contactPhone: string; rate: string; isActive: boolean;
  displayName: string; tagline: string; logoUrl: string; primaryColor: string; accentColor: string; welcomeText: string; supportPhone: string;
  patientNoun: string; memberIdLabel: string; memberIdRequired: boolean; careAreas: string[];
};

const PRESETS = [
  { name: 'Sky', primary: '#0b7ac4', accent: '#14a866' },
  { name: 'Forest', primary: '#166534', accent: '#ca8a04' },
  { name: 'Royal', primary: '#3730a3', accent: '#db2777' },
  { name: 'Crimson', primary: '#9f1239', accent: '#0e7490' },
  { name: 'Teal', primary: '#0f766e', accent: '#ea580c' },
  { name: 'Slate', primary: '#1e293b', accent: '#0ea5e9' },
];

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 32);

function fromOrg(o: PartnerOrg | null): Form {
  return {
    name: o?.name ?? '', code: o?.code ?? '', slug: o?.slug ?? '', contactName: o?.contactName ?? '', contactEmail: o?.contactEmail ?? '',
    contactPhone: o?.contactPhone ?? '', rate: o?.ratePoisha != null ? poishaToTk(o.ratePoisha) : '', isActive: o?.isActive ?? true,
    displayName: o?.displayName ?? '', tagline: o?.tagline ?? '', logoUrl: o?.logoUrl ?? '', primaryColor: o?.primaryColor ?? '#0b7ac4',
    accentColor: o?.accentColor ?? '#14a866', welcomeText: o?.welcomeText ?? '', supportPhone: o?.supportPhone ?? '',
    patientNoun: o?.patientNoun ?? 'Student', memberIdLabel: o?.memberIdLabel ?? 'Student ID', memberIdRequired: o?.memberIdRequired ?? false,
    careAreas: o?.careAreas ?? [],
  };
}

/**
 * Everything that makes a partner's portal its own: name, address, logo, colours, wording and what its desk asks.
 * The preview on the right is the partner's sign-in and desk screen, updated as you type.
 */
export default function PartnerEditPage() {
  const { id } = useParams<{ id: string }>();
  const isNew = id === 'new';
  const router = useRouter();
  const { data: org } = useGet<PartnerOrg>(isNew ? null : `/admin/organizations/${id}`);
  const { data: pub } = useGet<{ instantConsultFeePoisha?: number }>('/settings/public', { staleMs: 600_000 });
  const [f, setF] = useState<Form>(() => fromOrg(null));
  const [loaded, setLoaded] = useState(isNew);
  const [slugTouched, setSlugTouched] = useState(!isNew);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [admin, setAdmin] = useState({ name: '', phone: '' });

  useEffect(() => {
    if (org && !loaded) {
      setF(fromOrg(org));
      setLoaded(true);
    }
  }, [org, loaded]);

  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));
  const text = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => set(k, e.target.value as never);

  async function uploadLogo(e: React.ChangeEvent<HTMLInputElement>) {
    const input = e.target;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) return toast('Choose a logo under 2 MB', 'bad');
    setUploading(true);
    try {
      const { url, publicUrl } = await api.post<{ url: string; publicUrl: string }>('/admin/organizations/logo-upload-url', { contentType: file.type });
      const put = await fetch(url, { method: 'PUT', headers: { 'content-type': file.type }, body: file });
      if (!put.ok) throw new Error('The upload failed. Please try again.');
      set('logoUrl', publicUrl);
      toast('Logo uploaded. Save to keep it.');
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setUploading(false);
      input.value = '';
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const ratePoisha = f.rate.trim() ? tkToPoisha(f.rate) : null;
    if (f.rate.trim() && ratePoisha === null) return toast('Enter the rate in Taka, e.g. 150', 'bad');
    setBusy(true);
    try {
      const { rate: _rate, ...rest } = f;
      const body = { ...rest, ratePoisha, logoUrl: f.logoUrl.trim() || null, ...(isNew && admin.phone.trim() ? { admin } : {}) };
      const saved = isNew ? await api.post<PartnerOrg>('/admin/organizations', body) : await api.patch<PartnerOrg>(`/admin/organizations/${id}`, body);
      invalidate('/admin/organizations');
      toast(isNew ? admin.phone.trim() ? `Partner created. ${admin.name.trim()} is its admin.` : 'Partner created. Now add its admin.' : 'Partner saved');
      router.push(`/admin/partners?open=${saved.id}`);
    } catch (err) {
      toast(message(err), 'bad');
    } finally {
      setBusy(false);
    }
  }

  if (!loaded) return <SkeletonList rows={4} />;
  const portalUrl = f.slug ? partnerPortalUrl(f.slug) : '';

  return (
    <>
      <LargeTitle sub={isNew ? 'A medical centre with its own branded portal' : f.name} action={<Link href="/admin/partners" className="btn small">Back</Link>}>
        {isNew ? 'New partner' : 'Edit partner'}
      </LargeTitle>

      <div className="pe-layout">
        <form className="pe-form stack" onSubmit={(e) => void save(e)}>
          <section className="pe-sec">
            <h3>Identity</h3>
            <div className="form-grid two">
              <label className="field span">Legal name
                <input className="input" required minLength={2} placeholder="Daffodil International University Medical Centre" value={f.name}
                  onChange={(e) => { const name = e.target.value; setF((x) => ({ ...x, name, slug: slugTouched ? x.slug : slugify(x.code || name) })); }} />
              </label>
              <label className="field">Short code <small>on invoices</small>
                <input className="input mono" required pattern="[A-Za-z0-9\-]{2,12}" placeholder="DIU" value={f.code}
                  onChange={(e) => { const code = e.target.value.toUpperCase(); setF((x) => ({ ...x, code, slug: slugTouched ? x.slug : slugify(code || x.name) })); }} />
              </label>
              <label className="field">Portal address
                <span className="pe-slug">
                  <span className="muted small">partners/</span>
                  <input className="input mono" required pattern="[a-z0-9](?:[a-z0-9\-]{0,30}[a-z0-9])?" placeholder="diu" value={f.slug}
                    onChange={(e) => { setSlugTouched(true); set('slug', slugify(e.target.value)); }} />
                </span>
              </label>
              {portalUrl ? <p className="span muted small pe-url">Their staff sign in at <a href={portalUrl} target="_blank" rel="noreferrer" className="mono">{portalUrl.replace(/^https?:\/\//, '')}</a></p> : null}
            </div>
          </section>

          {isNew ? (
            <section className="pe-sec">
              <h3>Their admin</h3>
              <div className="form-grid two">
                <label className="field">Name<input className="input" minLength={2} maxLength={80} required={!!admin.phone.trim()} placeholder="Dr. Rahim" value={admin.name} onChange={(e) => setAdmin({ ...admin, name: e.target.value })} /></label>
                <label className="field">Mobile number<input className="input" inputMode="tel" required={!!admin.name.trim()} placeholder="01XXXXXXXXX" value={admin.phone} onChange={(e) => setAdmin({ ...admin, phone: e.target.value })} /></label>
                <p className="span muted small" style={{ margin: 0 }}>They run the centre&rsquo;s portal and can add other admins, desk staff and kiosks. They sign in with this number.</p>
              </div>
            </section>
          ) : null}

          <section className="pe-sec">
            <h3>Branding</h3>
            <div className="form-grid two">
              <label className="field">Display name <small>shown in the portal</small>
                <input className="input" maxLength={80} placeholder={f.name || 'DIU Medical Centre'} value={f.displayName} onChange={text('displayName')} />
              </label>
              <label className="field">Tagline
                <input className="input" maxLength={120} placeholder="Care for every student, any time" value={f.tagline} onChange={text('tagline')} />
              </label>
              <div className="field span">Logo
                <div className="pe-logo">
                  <span className="pe-logo-box" style={{ background: f.primaryColor }}>
                    {f.logoUrl ? <img src={f.logoUrl} alt="" /> : <b>{(f.displayName || f.name || '?').slice(0, 1).toUpperCase()}</b>}
                  </span>
                  <span className="grow stack" style={{ gap: 8 }}>
                    <input className="input" type="url" placeholder="https://… or upload" value={f.logoUrl} onChange={text('logoUrl')} />
                    <span className="row" style={{ gap: 8 }}>
                      <label className="btn small">
                        {uploading ? 'Uploading…' : 'Upload logo'}
                        <input type="file" accept="image/png,image/jpeg,image/webp" hidden disabled={uploading} onChange={(e) => void uploadLogo(e)} />
                      </label>
                      {f.logoUrl ? <button type="button" className="btn small ghost" onClick={() => set('logoUrl', '')}>Remove</button> : null}
                    </span>
                  </span>
                </div>
                <small>A square PNG with a transparent background looks best.</small>
              </div>
              <div className="field span">Colours
                <div className="pe-presets">
                  {PRESETS.map((p) => (
                    <button key={p.name} type="button" className={`pe-preset${f.primaryColor === p.primary && f.accentColor === p.accent ? ' on' : ''}`}
                      onClick={() => setF((x) => ({ ...x, primaryColor: p.primary, accentColor: p.accent }))}>
                      <span style={{ background: `linear-gradient(135deg, ${p.primary} 50%, ${p.accent} 50%)` }} />{p.name}
                    </button>
                  ))}
                </div>
                <div className="form-grid two">
                  <label className="pe-color">
                    <input type="color" value={f.primaryColor} onChange={text('primaryColor')} />
                    <span><strong>Main colour</strong><small className="mono">{f.primaryColor}</small></span>
                  </label>
                  <label className="pe-color">
                    <input type="color" value={f.accentColor} onChange={text('accentColor')} />
                    <span><strong>Action colour</strong><small className="mono">{f.accentColor}</small></span>
                  </label>
                </div>
              </div>
              <label className="field span">Welcome message <small>on the sign-in page</small>
                <textarea className="input" rows={3} maxLength={400} placeholder="Students can talk to a doctor from the medical centre, free of charge." value={f.welcomeText} onChange={text('welcomeText')} />
              </label>
              <label className="field span">Help line <small>shown to the desk staff</small>
                <input className="input" maxLength={30} placeholder="Ext. 214 or 01XXXXXXXXX" value={f.supportPhone} onChange={text('supportPhone')} />
              </label>
            </div>
          </section>

          <section className="pe-sec">
            <h3>Desk</h3>
            <div className="form-grid two">
              <label className="field">They serve <small>singular</small>
                <input className="input" required minLength={2} maxLength={24} placeholder="Student" value={f.patientNoun} onChange={text('patientNoun')} />
              </label>
              <label className="field">ID label
                <input className="input" required minLength={2} maxLength={30} placeholder="Student ID" value={f.memberIdLabel} onChange={text('memberIdLabel')} />
              </label>
              <div className="group span">
                <div>
                  <span className="grow">{f.memberIdLabel || 'ID'} is required<span className="muted small" style={{ display: 'block' }}>The desk cannot send a patient without it</span></span>
                  <Switch label="ID required" checked={f.memberIdRequired} onChange={(v) => set('memberIdRequired', v)} />
                </div>
              </div>
              <div className="field span">Care offered at this desk <small>{f.careAreas.length ? `${f.careAreas.length} selected` : 'all areas'}</small>
                <div className="pe-areas">
                  {CARE_AREAS.map((a) => {
                    const on = !f.careAreas.length || f.careAreas.includes(a.key);
                    return (
                      <button key={a.key} type="button" aria-pressed={on} className={`pe-area${on ? ' on' : ''}`}
                        onClick={() => {
                          const cur: string[] = f.careAreas.length ? f.careAreas : CARE_AREAS.map((x) => x.key);
                          const next = cur.includes(a.key) ? cur.filter((k) => k !== a.key) : [...cur, a.key];
                          set('careAreas', next.length === CARE_AREAS.length || !next.length ? [] : next);
                        }}>
                        {a.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          <section className="pe-sec">
            <h3>Billing &amp; contact</h3>
            <div className="form-grid two">
              <label className="field">Rate per session (Tk)
                <input className="input" inputMode="decimal" placeholder={pub?.instantConsultFeePoisha ? `Standard: ${poishaToTk(pub.instantConsultFeePoisha)}` : 'Standard fee'} value={f.rate} onChange={text('rate')} />
              </label>
              <label className="field">Contact person<input className="input" value={f.contactName} onChange={text('contactName')} /></label>
              <label className="field">Contact phone<input className="input" inputMode="tel" placeholder="01XXXXXXXXX" value={f.contactPhone} onChange={text('contactPhone')} /></label>
              <label className="field">Billing email<input className="input" type="email" value={f.contactEmail} onChange={text('contactEmail')} /></label>
              <div className="group span">
                <div><span className="grow">Active<span className="muted small" style={{ display: 'block' }}>A paused partner&rsquo;s desk cannot send new patients</span></span><Switch label="Active" checked={f.isActive} onChange={(v) => set('isActive', v)} /></div>
              </div>
            </div>
          </section>

          <div className="pe-save">
            <button className="btn primary block" disabled={busy}>{busy ? 'Saving…' : isNew ? 'Create partner' : 'Save changes'}</button>
          </div>
        </form>

        <aside className="pe-preview" aria-label="Preview">
          <p className="group-label" style={{ margin: '0 0 8px' }}>Live preview</p>
          <Preview f={f} />
        </aside>
      </div>
    </>
  );
}

/** A miniature of the partner portal: the branded header, welcome and the desk's first screen. */
function Preview({ f }: { f: Form }) {
  const name = f.displayName || f.name || 'Your medical centre';
  return (
    <div className="pv" style={{ '--pv-p': f.primaryColor, '--pv-a': f.accentColor } as React.CSSProperties}>
      <div className="pv-bar">
        <span className="pv-logo">{f.logoUrl ? <img src={f.logoUrl} alt="" /> : name.slice(0, 1).toUpperCase()}</span>
        <span className="grow" style={{ minWidth: 0 }}>
          <strong>{name}</strong>
          <small>{f.tagline || 'Doctor desk'}</small>
        </span>
        <span className="pv-live"><i /> 4 online</span>
      </div>
      <div className="pv-hero">
        <small>Doctor desk</small>
        <strong>Send a {f.patientNoun.toLowerCase() || 'patient'} to a doctor</strong>
        <p>{f.welcomeText || `A verified doctor calls back in minutes. ${f.patientNoun || 'Patients'} pay nothing at the desk.`}</p>
        <span className="pv-btn">+ New {f.patientNoun.toLowerCase() || 'patient'}</span>
      </div>
      <div className="pv-form">
        <span className="pv-field"><small>{f.patientNoun || 'Patient'}&rsquo;s name</small><b /></span>
        <span className="pv-field"><small>{f.memberIdLabel || 'ID'}{f.memberIdRequired ? ' *' : ' (optional)'}</small><b /></span>
        <span className="pv-chips">
          {CARE_AREAS.filter((a) => !f.careAreas.length || f.careAreas.includes(a.key)).slice(0, 5).map((a, i) => <i key={a.key} className={i === 0 ? 'on' : undefined}>{a.label}</i>)}
        </span>
      </div>
      <div className="pv-queue">
        <span><b className="pv-dot wait" /> Waiting · 2</span>
        <span><b className="pv-dot live" /> With doctor · 1</span>
        <span><b className="pv-dot done" /> Done · 14</span>
      </div>
      {f.supportPhone ? <p className="pv-help">Help: {f.supportPhone}</p> : null}
    </div>
  );
}
