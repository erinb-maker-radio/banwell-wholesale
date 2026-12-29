// /approve?order=<id>&proof=<index>&label=<label>&token=<hmac>
// Customer lands here after clicking "Choose This Design" in the proof email.
// Records their choice in PocketBase, notifies Tamara, shows confirmation.
import { notFound } from 'next/navigation';
import { verifyApproveToken, notifyProofApproved } from '@/lib/notifications';
import { createServerPB, authenticateAdmin } from '@/lib/pocketbase';

interface PageProps {
  searchParams: Promise<{ order?: string; proof?: string; label?: string; token?: string }>;
}

export default async function ApprovePage({ searchParams }: PageProps) {
  const { order: orderId, proof: proofIndexStr, label: proofLabel, token } = await searchParams;

  const proofIndex = parseInt(proofIndexStr || '0', 10);
  const label = proofLabel ? decodeURIComponent(proofLabel) : `Proof ${proofIndex + 1}`;

  if (!orderId || !token || !verifyApproveToken(orderId, proofIndex, token)) {
    notFound();
  }

  const pb = createServerPB();
  await authenticateAdmin(pb);

  let vetOrder: {
    id: string;
    customer_name: string;
    customer_email: string;
    size: string;
    amount_cents: number;
    approval_status: string;
    chosen_proof: string;
    proof_sent: boolean;
  };
  try {
    vetOrder = await pb.collection('vet_orders').getOne(orderId);
  } catch {
    notFound();
  }

  // Count total proofs from the order (we don't store the count, so infer from label)
  // We'll just notify Tamara with what we know
  const alreadyApproved = vetOrder.approval_status === 'approved';
  const previousChoice = vetOrder.chosen_proof;

  if (!alreadyApproved) {
    // Record the choice
    await pb.collection('vet_orders').update(orderId, {
      chosen_proof: label,
      approval_status: 'approved',
    });

    // Notify Tamara
    await notifyProofApproved({
      orderId,
      customerName: vetOrder.customer_name,
      customerEmail: vetOrder.customer_email,
      size: vetOrder.size,
      chosenProof: label,
      proofCount: proofIndex + 1, // best estimate
    }).catch(err => console.error('Approval notify failed:', err));
  }

  const firstName = vetOrder.customer_name?.split(' ')[0] || 'there';

  return (
    <div style={{ fontFamily: 'Georgia, serif', maxWidth: 540, margin: '0 auto', padding: '60px 24px', color: '#232946', textAlign: 'center', background: '#faf7f1', minHeight: '100vh', boxSizing: 'border-box' as const }}>
      <div style={{ marginBottom: 32 }}>
        <div style={{ fontSize: 64, marginBottom: 16 }}>🎉</div>
        {alreadyApproved ? (
          <>
            <h1 style={{ fontSize: 26, margin: '0 0 12px' }}>Already approved!</h1>
            <p style={{ color: '#666', fontSize: 16, lineHeight: 1.6 }}>
              You already chose <strong>{previousChoice || label}</strong> for your {vetOrder.size} portrait.
              We&rsquo;re on it — no need to do anything else.
            </p>
          </>
        ) : (
          <>
            <h1 style={{ fontSize: 26, margin: '0 0 12px' }}>
              {firstName}, you&rsquo;re all set!
            </h1>
            <p style={{ color: '#666', fontSize: 16, lineHeight: 1.6 }}>
              You chose <strong>{label}</strong> for your {vetOrder.size} portrait.
              We&rsquo;ve notified our team and will begin production right away.
            </p>
          </>
        )}
      </div>

      <div style={{ background: '#faf7f1', border: '1px solid #e5e0d4', borderRadius: 10, padding: '20px 24px', marginBottom: 28, textAlign: 'left' }}>
        <h2 style={{ fontSize: 15, margin: '0 0 12px', color: '#232946' }}>What happens next</h2>
        <ol style={{ paddingLeft: 20, lineHeight: 1.9, fontSize: 14, color: '#555', margin: 0 }}>
          <li>We&rsquo;ll handcraft your <strong>{vetOrder.size}</strong> stained glass style portrait.</li>
          <li>Once finished, we&rsquo;ll ship it to you — typically <strong>7–10 days</strong> from approval.</li>
          <li>You&rsquo;ll receive a shipping confirmation with tracking.</li>
        </ol>
      </div>

      <div style={{ background: '#fef3c7', border: '1px solid #d97706', borderRadius: 8, padding: '14px 18px', marginBottom: 24, fontSize: 14, color: '#78350f', textAlign: 'left' }}>
        <strong>Need a change?</strong> If you&rsquo;d like a revision, one additional round of edits is available for <strong>$75</strong>.
        Reply to your proof email or contact us at{' '}
        <a href="mailto:banwelldetsy@gmail.com" style={{ color: '#78350f' }}>banwelldetsy@gmail.com</a>.
      </div>

      <p style={{ fontSize: 13, color: '#aaa' }}>Order {orderId}</p>
    </div>
  );
}
