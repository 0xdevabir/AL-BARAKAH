import { Link, Lost, T } from '@albarakah/ui';

export default function DoctorGone() {
  return (
    <Lost
      title="This doctor isn’t taking bookings here any more"
      action={<><Link href="/doctors" className="btn primary"><T>See all doctors</T></Link><Link href="/doctors/bookings" className="btn"><T>Your visits</T></Link></>}
    >
      <T>The link may be old, or the doctor may have stopped seeing patients on BarakaBari. Your past consultations and prescriptions are still in your account.</T>
    </Lost>
  );
}
