'use client';

import { useEffect, useState } from 'react';

// Valentine's order-by line. Matches the Meta ad and Etsy listing copy.
// Checked in the browser so it disappears on its own after the cutoff
// without a rebuild.
const SHOW_UNTIL = Date.parse('2027-01-30T00:00:00-08:00');

export default function ValentineNotice({ className = '' }: { className?: string }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    setShow(Date.now() < SHOW_UNTIL);
  }, []);

  if (!show) return null;

  return (
    <p className={className}>
      <span className="font-semibold">Valentine&rsquo;s Day: order by Friday, January 29</span>{' '}
      and approve your proof quickly. Time in the mail is extra.
    </p>
  );
}
