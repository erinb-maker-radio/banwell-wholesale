'use client';

import { useState } from 'react';

interface Props {
  orderId: string;
  token: string;
  customerEmail: string;
  customerName: string;
  size: string;
}

const MAX_PROOFS = 3;

export default function SendProofForm({ orderId, token, customerEmail, customerName, size }: Props) {
  const [proofs, setProofs] = useState<(File | null)[]>([null]);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);

  function setProofFile(index: number, file: File | null) {
    setProofs(prev => {
      const next = [...prev];
      next[index] = file;
      return next;
    });
  }

  function addProofSlot() {
    if (proofs.length < MAX_PROOFS) setProofs(prev => [...prev, null]);
  }

  function removeProofSlot(index: number) {
    setProofs(prev => prev.filter((_, i) => i !== index));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const filled = proofs.filter(Boolean) as File[];
    if (filled.length === 0) return;
    setLoading(true);
    setResult(null);

    const formData = new FormData();
    formData.append('order', orderId);
    formData.append('token', token);
    formData.append('note', note);
    filled.forEach((f, i) => formData.append(`proof_${i}`, f));
    formData.append('proof_count', String(filled.length));

    try {
      const res = await fetch('/api/proof-send', { method: 'POST', body: formData });
      const data = await res.json();
      setResult({ ok: res.ok, message: data.message || (res.ok ? 'Proofs sent!' : 'Error sending proofs.') });
    } catch {
      setResult({ ok: false, message: 'Network error — please try again.' });
    } finally {
      setLoading(false);
    }
  }

  const filledCount = proofs.filter(Boolean).length;

  if (result?.ok) {
    return (
      <div style={{ background: '#dcfce7', border: '1px solid #16a34a', borderRadius: 8, padding: '20px 24px', textAlign: 'center' }}>
        <p style={{ fontSize: 20, margin: '0 0 8px' }}>✅ Proofs sent!</p>
        <p style={{ color: '#166534', margin: 0 }}>Email delivered to <strong>{customerEmail}</strong> with approval buttons for each design.</p>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit}>
      <p style={{ fontSize: 14, color: '#555', marginBottom: 20 }}>
        Upload up to {MAX_PROOFS} proof images. The customer will get an email with a <strong>"Choose This Design"</strong> button for each one.
      </p>

      <div style={{ marginBottom: 20 }}>
        {proofs.map((file, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10, padding: '10px 12px', background: '#f9fafb', borderRadius: 6, border: '1px solid #e5e7eb' }}>
            <span style={{ fontWeight: 'bold', fontSize: 14, minWidth: 60, color: '#232946' }}>
              Proof {i + 1}
            </span>
            <input
              type="file"
              accept="image/*,.pdf"
              required={i === 0}
              onChange={e => setProofFile(i, e.target.files?.[0] ?? null)}
              style={{ flex: 1, fontSize: 13 }}
            />
            {i > 0 && (
              <button
                type="button"
                onClick={() => removeProofSlot(i)}
                style={{ background: 'none', border: 'none', color: '#dc2626', cursor: 'pointer', fontSize: 18, lineHeight: 1, padding: '0 4px' }}
                title="Remove"
              >×</button>
            )}
          </div>
        ))}
        {proofs.length < MAX_PROOFS && (
          <button
            type="button"
            onClick={addProofSlot}
            style={{ background: 'none', border: '1px dashed #9ca3af', borderRadius: 6, padding: '8px 16px', color: '#6b7280', cursor: 'pointer', fontSize: 13, marginTop: 4 }}
          >
            + Add another proof option
          </button>
        )}
      </div>

      <div style={{ marginBottom: 20 }}>
        <label style={{ display: 'block', fontWeight: 'bold', marginBottom: 6, fontSize: 14 }}>
          Note to customer <span style={{ fontWeight: 'normal', color: '#888' }}>(optional)</span>
        </label>
        <textarea
          value={note}
          onChange={e => setNote(e.target.value)}
          rows={4}
          maxLength={2000}
          placeholder={`Hi ${customerName?.split(' ')[0] || 'there'},\n\nHere are your design options — choose the one you love most!`}
          style={{ width: '100%', padding: '10px 12px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 14, resize: 'vertical', boxSizing: 'border-box' }}
        />
        <p style={{ margin: '4px 0 0', fontSize: 12, color: '#888' }}>
          The edit policy (1 round of revisions for $75) is automatically included in the email — you don&apos;t need to add it.
        </p>
      </div>

      {result && !result.ok && (
        <p style={{ color: '#dc2626', fontSize: 14, marginBottom: 12 }}>{result.message}</p>
      )}

      <button
        type="submit"
        disabled={loading || filledCount === 0}
        style={{
          background: loading || filledCount === 0 ? '#9ca3af' : '#d4a33d',
          color: '#232946',
          border: 'none',
          borderRadius: 6,
          padding: '12px 28px',
          fontWeight: 'bold',
          fontSize: 15,
          cursor: loading || filledCount === 0 ? 'not-allowed' : 'pointer',
          width: '100%',
        }}
      >
        {loading
          ? 'Sending...'
          : `📤 Send ${filledCount} Proof${filledCount !== 1 ? 's' : ''} to ${customerEmail}`}
      </button>

      <p style={{ marginTop: 12, fontSize: 12, color: '#888', textAlign: 'center' }}>
        {size} portrait · Order {orderId}
      </p>
    </form>
  );
}
