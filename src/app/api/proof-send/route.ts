// POST /api/proof-send
// Receives a multipart form from Tamara's send-proof page, validates the HMAC
// token, sends all proof images to the customer via SendGrid with per-proof
// "Choose This Design" approval buttons, and marks the order proof_sent=true.
import { NextResponse } from 'next/server';
import sgMail from '@sendgrid/mail';
import { verifyProofToken, makeApproveToken } from '@/lib/notifications';
import { createServerPB, authenticateAdmin } from '@/lib/pocketbase';

const SENDGRID_API_KEY = process.env.SENDGRID_API_KEY || '';
if (SENDGRID_API_KEY) sgMail.setApiKey(SENDGRID_API_KEY);

const MAX_BYTES_PER_FILE = 20 * 1024 * 1024; // 20 MB
const MAX_PROOFS = 3;

// $75 edit fee notice — shown in every proof email so the policy is clear
const EDIT_POLICY = `Your design is included with your order. Each proof option is unique — choose the one you love most. If you&rsquo;d like a revision after choosing, we can do one more round of edits for $75.`;
const EDIT_POLICY_TEXT = `Your design is included with your order. If you'd like a revision after choosing, we can do one more round of edits for $75.`;

export async function POST(request: Request) {
  try {
    if (!SENDGRID_API_KEY) {
      return NextResponse.json({ message: 'Email not configured on this server.' }, { status: 500 });
    }

    const formData = await request.formData();
    const orderId = formData.get('order') as string | null;
    const token = formData.get('token') as string | null;
    const note = (formData.get('note') as string | null) || '';
    const proofCountRaw = formData.get('proof_count') as string | null;
    const proofCount = Math.min(parseInt(proofCountRaw || '1', 10) || 1, MAX_PROOFS);

    if (!orderId || !token || !verifyProofToken(orderId, token)) {
      return NextResponse.json({ message: 'Invalid or expired link.' }, { status: 403 });
    }

    // Collect proof files
    const proofFiles: Array<{ file: File; label: string; index: number }> = [];
    for (let i = 0; i < proofCount; i++) {
      const file = formData.get(`proof_${i}`) as File | null;
      if (!file || file.size === 0) continue;
      if (file.size > MAX_BYTES_PER_FILE) {
        return NextResponse.json({ message: `Proof ${i + 1} is too large (max 20 MB).` }, { status: 400 });
      }
      proofFiles.push({ file, label: `Proof ${i + 1}`, index: i });
    }

    if (proofFiles.length === 0) {
      return NextResponse.json({ message: 'No proof files attached.' }, { status: 400 });
    }

    // Load order from PocketBase
    const pb = createServerPB();
    await authenticateAdmin(pb);
    const vetOrder = await pb.collection('vet_orders').getOne(orderId);

    const firstName = vetOrder.customer_name?.split(' ')[0] || 'there';
    const baseUrl = 'https://stainedglassportraits.com';
    const fromEmail = process.env.SENDGRID_FROM_EMAIL || 'erin@banwelldesigns.com';
    const adminEmail = process.env.ORDER_NOTIFICATION_EMAIL || 'banwelldetsy@gmail.com';

    // Build per-proof approve buttons
    const approveButtons = proofFiles.map(({ label, index }) => {
      const approveToken = makeApproveToken(orderId, index);
      const approveUrl = `${baseUrl}/approve?order=${orderId}&proof=${index}&label=${encodeURIComponent(label)}&token=${approveToken}`;
      return { label, url: approveUrl, index };
    });

    // Build email body
    const defaultNote = proofFiles.length > 1
      ? `Hi ${firstName},\n\nHere are your ${proofFiles.length} design options! Take a look and click the button under your favorite to approve it.`
      : `Hi ${firstName},\n\nHere's your design proof! Take a look and click the button below to approve it, or reply if you have questions.`;
    const bodyText = note.trim() || defaultNote;

    // Build HTML approve buttons section
    const approveButtonsHtml = approveButtons.map(({ label, url }) => `
  <div style="margin-bottom:24px; padding:20px; background:#f5f1e6; border-radius:8px; border:1px solid #e5e0d4;">
    <p style="margin:0 0 12px; font-weight:bold; font-size:16px; color:#232946;">${label}</p>
    <a href="${url}"
       style="display:inline-block; background:#232946; color:#d4a33d; padding:14px 32px; text-decoration:none; border-radius:6px; font-weight:bold; font-size:16px; letter-spacing:.03em;">
      ✓ Choose ${label}
    </a>
  </div>`).join('');

    // Build attachments array for SendGrid
    const attachments = await Promise.all(
      proofFiles.map(async ({ file, label }) => {
        const buffer = Buffer.from(await file.arrayBuffer());
        const ext = file.name.split('.').pop() || 'jpg';
        return {
          content: buffer.toString('base64'),
          filename: `${label.replace(' ', '-').toLowerCase()}.${ext}`,
          type: file.type || 'image/jpeg',
          disposition: 'attachment' as const,
        };
      })
    );

    const proofWord = proofFiles.length > 1 ? `${proofFiles.length} design options` : 'your design proof';
    const subject = `Your portrait ${proofWord} ${proofFiles.length > 1 ? 'are' : 'is'} ready — please choose one`;

    const textBody = [
      bodyText,
      ``,
      proofFiles.length > 1
        ? `To choose your design, follow one of these links:`
        : `To approve your design, follow this link:`,
      ...approveButtons.map(({ label, url }) => `  ${label}: ${url}`),
      ``,
      EDIT_POLICY_TEXT,
      ``,
      `Questions? Just reply to this email.`,
      ``,
      `— Tamara & Erin`,
      `Banwell Designs`,
    ].join('\n');

    await sgMail.send({
      to: vetOrder.customer_email,
      from: { email: fromEmail, name: 'Banwell Designs' },
      replyTo: adminEmail,
      subject,
      text: textBody,
      html: `
<div style="font-family:Georgia,serif; max-width:580px; margin:0 auto; padding:32px 24px; background:#faf7f1; color:#232946;">
  <div style="border-bottom:2px solid #d4a33d; padding-bottom:12px; margin-bottom:24px;">
    <p style="margin:0; font-size:12px; color:#888; text-transform:uppercase; letter-spacing:.08em;">Banwell Designs</p>
    <h1 style="margin:8px 0 0; font-size:22px; color:#232946;">
      ${proofFiles.length > 1 ? 'Your Design Options' : 'Your Design Proof'}
    </h1>
  </div>

  <p style="font-size:16px; white-space:pre-line; line-height:1.7;">${bodyText.replace(/</g,'&lt;').replace(/>/g,'&gt;')}</p>

  <h2 style="font-size:16px; color:#232946; margin:28px 0 16px; border-top:1px solid #e5e0d4; padding-top:20px;">
    ${proofFiles.length > 1 ? 'Choose your favorite:' : 'Approve your design:'}
  </h2>
  <p style="font-size:14px; color:#666; margin:0 0 20px;">
    ${proofFiles.length > 1
      ? 'Click the button under the design you want. No additional edits are included — see the note below.'
      : 'Click the button to approve. No additional edits are included — see the note below.'}
  </p>

  ${approveButtonsHtml}

  <div style="margin-top:28px; padding:14px 18px; background:#fef3c7; border-left:3px solid #d97706; border-radius:0 6px 6px 0; font-size:14px; color:#78350f;">
    <strong>Edit policy:</strong> ${EDIT_POLICY}
  </div>

  <p style="margin-top:24px; font-size:14px; color:#666;">Questions? Just reply to this email — we're happy to help.</p>
  <p>— Tamara &amp; Erin<br><span style="font-size:13px; color:#888;">Banwell Designs &middot; Chico, CA</span></p>

  <hr style="border:none; border-top:1px solid #e5e7eb; margin:32px 0;" />
  <p style="font-size:11px; color:#aaa; text-align:center;">Order ${orderId} &middot; ${vetOrder.size} portrait</p>
</div>`,
      attachments,
    });

    // Mark proof_sent in PocketBase
    await pb.collection('vet_orders').update(orderId, {
      proof_sent: true,
      approval_status: 'pending',
    });

    console.log(`${proofFiles.length} proof(s) sent for order ${orderId} to ${vetOrder.customer_email}`);
    return NextResponse.json({ message: `${proofFiles.length} proof${proofFiles.length !== 1 ? 's' : ''} sent successfully.` });
  } catch (err) {
    console.error('[api/proof-send] error:', err);
    const msg = err instanceof Error ? err.message : 'Unknown error';
    return NextResponse.json({ message: `Failed to send: ${msg}` }, { status: 500 });
  }
}
