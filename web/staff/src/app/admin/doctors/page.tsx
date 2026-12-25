import { redirect } from 'next/navigation';

/** Doctors live on the Team page; this keeps a shortened address working. */
export default function DoctorsIndex() {
  redirect('/admin/people?view=DOCTOR');
}
