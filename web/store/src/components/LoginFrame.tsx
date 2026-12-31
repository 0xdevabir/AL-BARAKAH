import { Bi } from '@albarakah/ui';
import { BrandLockup } from '@/components/BrandLockup';
import { Cross } from '@/components/Mark';

/** The one sign-in page. Every step (number, password, code, an admin's authenticator, a kiosk's code) is a card in this same place. */
export function LoginFrame({ step, title, blurb, children, foot }: { step: string; title: React.ReactNode; blurb?: React.ReactNode; children: React.ReactNode; foot?: React.ReactNode }) {
  return (
    <div className="login-screen two">
      <aside className="login-side">
        <BrandLockup size={30} tone="light" />
        <p><Bi bn="ডাক্তার ফোনে, ওষুধ দরজায়" en="A doctor on your phone, medicine at your door" /></p>
        <Cross className="login-cross" />
        <img src="/home/team-woman-800.webp" srcSet="/home/team-woman-800.webp 525w, /home/team-woman-1400.webp 919w" sizes="420px" width={919} height={1400} alt="" loading="lazy" decoding="async" />
      </aside>
      <div className="login-main">
        <section className="login-panel">
          <header className="login-head" key={step}>
            <h1 className="title">{title}</h1>
            {blurb ? <div className="login-blurb">{blurb}</div> : null}
          </header>
          {children}
        </section>
        {foot}
      </div>
    </div>
  );
}
