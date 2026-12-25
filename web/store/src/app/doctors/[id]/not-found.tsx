import { Link } from '@albarakah/ui';

export default function DoctorGone() {
  return (
    <div className="page doctor-gone">
      <h1>This doctor isn’t taking bookings here any more</h1>
      <p>The link may be old, or the doctor may have stopped seeing patients on BarakaBari. Your past consultations and prescriptions are still in your account.</p>
      <div className="row wrap">
        <Link href="/doctors" className="btn primary">See all doctors</Link>
        <Link href="/doctors/bookings" className="btn">My consultations</Link>
      </div>
    </div>
  );
}
