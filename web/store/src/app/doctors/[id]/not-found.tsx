import { Link, Lost } from '@albarakah/ui';

export default function DoctorGone() {
  return (
    <Lost
      title="This doctor isn’t taking bookings here any more"
      action={<><Link href="/doctors" className="btn primary">See all doctors</Link><Link href="/doctors/bookings" className="btn">My consultations</Link></>}
    >
      The link may be old, or the doctor may have stopped seeing patients on BarakaBari. Your past consultations and prescriptions are still in your account.
    </Lost>
  );
}
