// /admin/send-proof?order=<id>&token=<hmac>
// Tamara's proof-delivery page — no login required, link is HMAC-signed per order.
import { notFound } from 'next/navigation';
import { verifyProofToken } from '@/lib/notifications';
import { createServerPB, authenticateAdmin } from '@/lib/pocketbase';
import SendProofForm from './SendProofForm';

interface PageProps {
  searchParams: Promise<{ order?: string; token?: string }>;
}

export default async function SendProofPage({ searchParams }: PageProps) {
  const { order: orderId, token } = await searchParams;

  if (!orderId || !token || !verifyProofToken(orderId, token)) {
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
    design_preferences: string;
    proof_sent: boolean;
    photo_received: boolean;
  };
  try {
    vetOrder = await pb.collection('vet_orders').getOne(orderId);
  } catch {
    notFound();
  }

  return (
    <div style={{ fontFamily: 'Arial, sans-serif', maxWidth: 560, margin: '40px auto', padding: '0 20px', background: '#faf7f1', minHeight: '100vh', boxSizing: 'border-box' as const, paddingTop: 40, paddingBottom: 40 }}>
      <div style={{ borderBottom: '2px solid #d4a33d', paddingBottom: 12, marginBottom: 24 }}>
        <p style={{ margin: 0, fontSize: 12, color: '#888', textTransform: 'uppercase', letterSpacing: '.08em' }}>Banwell Designs — Admin</p>
        <h1 style={{ margin: '8px 0 0', fontSize: 22, color: '#232946' }}>Send Proof to Customer</h1>
      </div>

      <div style={{ background: '#faf7f1', borderRadius: 8, padding: '16px 20px', marginBottom: 24 }}>
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 14 }}>
          <tbody>
            <tr><td style={{ padding: '4px 0', fontWeight: 'bold', width: 140 }}>Order #</td><td style={{ padding: '4px 0', fontFamily: 'monospace' }}>{vetOrder.id}</td></tr>
            <tr><td style={{ padding: '4px 0', fontWeight: 'bold' }}>Customer</td><td style={{ padding: '4px 0' }}>{vetOrder.customer_name}</td></tr>
            <tr><td style={{ padding: '4px 0', fontWeight: 'bold' }}>Email</td><td style={{ padding: '4px 0' }}>{vetOrder.customer_email}</td></tr>
            <tr><td style={{ padding: '4px 0', fontWeight: 'bold' }}>Size</td><td style={{ padding: '4px 0' }}>{vetOrder.size}</td></tr>
            {vetOrder.design_preferences && (
              <tr><td style={{ padding: '4px 0', fontWeight: 'bold' }}>Design prefs</td><td style={{ padding: '4px 0' }}>{vetOrder.design_preferences}</td></tr>
            )}
            <tr><td style={{ padding: '4px 0', fontWeight: 'bold' }}>Photo</td><td style={{ padding: '4px 0' }}>{vetOrder.photo_received ? '✅ Received' : '⚠️ Not yet received'}</td></tr>
            <tr><td style={{ padding: '4px 0', fontWeight: 'bold' }}>Proof sent</td><td style={{ padding: '4px 0' }}>{vetOrder.proof_sent ? '✅ Already sent' : '—'}</td></tr>
          </tbody>
        </table>
      </div>

      {vetOrder.proof_sent && (
        <div style={{ background: '#fef3c7', border: '1px solid #f59e0b', borderRadius: 6, padding: '10px 14px', marginBottom: 20, fontSize: 14 }}>
          ⚠️ A proof was already sent to this customer. You can send another if needed.
        </div>
      )}

      <SendProofForm
        orderId={orderId}
        token={token}
        customerEmail={vetOrder.customer_email}
        customerName={vetOrder.customer_name}
        size={vetOrder.size}
      />
    </div>
  );
}
