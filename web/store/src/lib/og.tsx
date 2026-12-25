import { ImageResponse } from 'next/og';

/** The picture a chat app shows for a shared link. */
export const OG_SIZE = { width: 1200, height: 630 };

export function ogImage({ title, line, note, photo, initials }: { title: string; line: string; note: string; photo?: string | null; initials?: string }) {
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', background: '#eef2f3', color: '#0f2236', padding: 40 }}>
        <div style={{ width: 420, height: 550, borderRadius: 44, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#0b63c1', color: '#ffffff', fontSize: 190, letterSpacing: -10 }}>
          {photo ? <img src={photo} alt="" width={420} height={550} style={{ objectFit: 'cover', objectPosition: '50% 15%' }} /> : initials ?? <Cross size={210} color="#ffffff" />}
        </div>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'space-between', padding: '20px 24px 20px 64px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 34, color: '#084c95' }}><Cross size={36} color="#0b63c1" />BarakaBari</div>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            <div style={{ fontSize: title.length > 24 ? 66 : 82, lineHeight: 1.04, letterSpacing: -1 }}>{title}</div>
            <div style={{ fontSize: 38, marginTop: 22, color: '#0a6b62' }}>{line}</div>
          </div>
          <div style={{ fontSize: 30, color: '#566676' }}>{note}</div>
        </div>
      </div>
    ),
    OG_SIZE,
  );
}

/** The app's icon as a picture: phones cut their own corners, so it is drawn to the edge. */
export function appIcon() {
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'linear-gradient(135deg, #1273d6, #084c95)' }}><Cross size={300} color="#fff" /></div>,
    { width: 512, height: 512 },
  );
}

function Cross({ size, color }: { size: number; color: string }) {
  return <svg width={size} height={size} viewBox="0 0 24 24"><path d="M9 2h6v7h7v6h-7v7H9v-7H2V9h7z" fill={color} /></svg>;
}
