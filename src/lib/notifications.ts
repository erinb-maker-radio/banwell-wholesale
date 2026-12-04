import sgMail from '@sendgrid/mail';
import { execFile } from 'child_process';
import crypto from 'node:crypto';

const SENDGRID_API_KEY = process.env.SENDGRID_API_KEY || '';
if (SENDGRID_API_KEY) {
  sgMail.setApiKey(SENDGRID_API_KEY);
}

const HOLLA_URL = process.env.HOLLA_URL || '';
const HOLLA_TOKEN = process.env.HOLLA_TOKEN || '';
const HOLLA_SCRIPT_PATH = process.env.HOLLA_SCRIPT_PATH || '';

// ============================================
// HOLLA PUSH NOTIFICATIONS
// ============================================

interface HollaParams {
  title: string;
  message: string;
  priority?: 'low' | 'normal' | 'high' | 'urgent';
  url?: string;
  urlLabel?: string;
}

export async function sendHollaAlert(params: HollaParams): Promise<boolean> {
  const { title, message, priority = 'normal', url, urlLabel = 'View' } = params;

  // Method 1: Local Python script (holla.py)
  if (HOLLA_SCRIPT_PATH) {
    try {
      const args = [HOLLA_SCRIPT_PATH, title, message, '--priority', priority, '--source', 'Banwell Wholesale'];
      if (url) { args.push('--url', url); }
      if (urlLabel) { args.push('--label', urlLabel); }
      return await new Promise((resolve) => {
        execFile('python3', args, (error) => {
          if (error) {
            console.error('Holla script failed:', error.message);
            resolve(false);
          } else {
            console.log('Holla alert sent via script:', title);
            resolve(true);
          }
        });
      });
    } catch (error) {
      console.error('Holla script failed:', error);
      return false;
    }
  }

  // Method 2: HTTP relay endpoint
  if (HOLLA_URL && HOLLA_TOKEN) {
    try {
      console.log('Sending Holla alert:', title);
      const res = await fetch(HOLLA_URL, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${HOLLA_TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          title,
          message,
          priority,
          source: 'Banwell Wholesale',
          action_url: url,
          action_label: urlLabel,
        }),
      });

      const data = await res.json();
      if (data.success) {
        console.log('Holla alert sent');
        return true;
      } else {
        console.error('Holla alert failed:', data.result);
        return false;
      }
    } catch (error) {
      console.error('Holla alert failed:', error);
      return false;
    }
  }

  console.log('Holla not configured, skipping push notification:', title);
  return false;
}

// ============================================
// EMAIL HELPERS
// ============================================

async function sendEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
  replyTo?: string;
}): Promise<boolean> {
  if (!SENDGRID_API_KEY) {
    console.log('SendGrid not configured, email not sent:', params.subject);
    return false;
  }

  try {
    const fromEmail = process.env.SENDGRID_FROM_EMAIL || 'wholesale@banwelldesigns.com';
    // Support comma-separated recipient lists (e.g. ORDER_NOTIFICATION_EMAIL with multiple admins)
    const toField = params.to.includes(',')
      ? params.to.split(',').map(s => s.trim()).filter(Boolean)
      : params.to;
    await sgMail.send({
      to: toField,
      from: { email: fromEmail, name: 'Banwell Designs' },
      subject: params.subject,
      text: params.text,
      html: params.html,
      ...(params.replyTo ? { replyTo: params.replyTo } : {}),
    });
    console.log('Email sent:', params.subject, '→', params.to);
    return true;
  } catch (error) {
    console.error('Email send failed:', error);
    return false;
  }
}

// ============================================
// NEW CUSTOMER REGISTRATION
// ============================================

export async function notifyNewCustomer(customer: {
  business_name: string;
  contact_name: string;
  email: string;
}): Promise<void> {
  const adminEmail = process.env.ORDER_NOTIFICATION_EMAIL || 'banwelldetsy@gmail.com';
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000';

  // Email to admin
  await sendEmail({
    to: adminEmail,
    subject: `New Wholesale Customer: ${customer.business_name}`,
    text: `New wholesale customer registered!\n\nBusiness: ${customer.business_name}\nContact: ${customer.contact_name}\nEmail: ${customer.email}\n\nLog in to the admin dashboard: ${baseUrl}`,
    html: `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
  <h2 style="color: #1e40af;">New Wholesale Customer</h2>
  <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
    <h3 style="margin-top: 0;">${customer.business_name}</h3>
    <p><strong>Contact:</strong> ${customer.contact_name}</p>
    <p><strong>Email:</strong> <a href="mailto:${customer.email}">${customer.email}</a></p>
  </div>
  <p><a href="${baseUrl}" style="color: #1e40af;">View in Admin Dashboard</a></p>
  <p style="color: #9ca3af; font-size: 12px;">Banwell Designs Wholesale System</p>
</div>`,
  });

  // Holla push
  await sendHollaAlert({
    title: `New Customer: ${customer.business_name}`,
    message: `${customer.contact_name} (${customer.email}) just registered.`,
    priority: 'high',
    url: baseUrl,
    urlLabel: 'View Dashboard',
  });
}

// ============================================
// ORDER NOTIFICATIONS
// ============================================

export async function notifyOrderPlaced(order: {
  orderNumber: string;
  businessName: string;
  contactName: string;
  customerEmail: string;
  total: number; // cents
  itemCount: number;
  paymentMethod: string;
}): Promise<void> {
  const adminEmail = process.env.ORDER_NOTIFICATION_EMAIL || 'banwelldetsy@gmail.com';
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000';
  const totalFormatted = (order.total / 100).toFixed(2);

  // Email to admin
  await sendEmail({
    to: adminEmail,
    subject: `New Order ${order.orderNumber} from ${order.businessName}`,
    text: `New wholesale order!\n\nOrder: ${order.orderNumber}\nCustomer: ${order.businessName}\nItems: ${order.itemCount}\nTotal: $${totalFormatted}\nPayment: ${order.paymentMethod}\n\nView: ${baseUrl}`,
    html: `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
  <h2 style="color: #1e40af;">New Wholesale Order</h2>
  <div style="background: #dbeafe; padding: 20px; border-radius: 8px; margin: 20px 0; text-align: center;">
    <p style="font-size: 24px; font-weight: bold; margin: 0;">${order.orderNumber}</p>
    <p style="color: #1e40af; margin: 5px 0;">$${totalFormatted}</p>
  </div>
  <div style="background: #f3f4f6; padding: 20px; border-radius: 8px;">
    <p><strong>Customer:</strong> ${order.businessName}</p>
    <p><strong>Contact:</strong> ${order.contactName}</p>
    <p><strong>Items:</strong> ${order.itemCount}</p>
    <p><strong>Payment:</strong> ${order.paymentMethod === 'square' ? 'Square (Pay Now)' : 'Invoice'}</p>
  </div>
  <p style="margin-top: 20px;"><a href="${baseUrl}" style="color: #1e40af;">View in Admin Dashboard</a></p>
  <p style="color: #9ca3af; font-size: 12px;">Banwell Designs Wholesale System</p>
</div>`,
  });

  // Email to customer
  await sendEmail({
    to: order.customerEmail,
    subject: `Your Banwell Designs wholesale order is confirmed — ${order.orderNumber}`,
    text: `Hi ${order.contactName},\n\nThank you for your order! Your order ${order.orderNumber} has been received.\n\nItems: ${order.itemCount}\nTotal: $${totalFormatted}\n\nWe'll send you updates as your order is processed.\n\nThank you,\nBanwell Designs`,
    html: `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h1 style="color: #1e40af;">Order Confirmed!</h1>
  <p>Hi ${order.contactName},</p>
  <p>Thank you for your order! We've received your wholesale order.</p>
  <div style="background: #dbeafe; padding: 20px; border-radius: 8px; margin: 25px 0; text-align: center;">
    <p style="margin: 0; color: #666;">Order Number</p>
    <p style="font-size: 24px; font-weight: bold; margin: 5px 0;">${order.orderNumber}</p>
    <p style="font-size: 20px; color: #1e40af; margin: 5px 0;">$${totalFormatted}</p>
  </div>
  <p>We'll send you updates as your order moves through fulfillment.</p>
  <p>Thank you for choosing Banwell Designs!</p>
  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 30px 0;" />
  <p style="color: #9ca3af; font-size: 12px;">Banwell Designs</p>
</div>`,
  });

  // Holla push
  await sendHollaAlert({
    title: `Order ${order.orderNumber}`,
    message: `${order.businessName} - ${order.itemCount} items - $${totalFormatted}`,
    priority: 'high',
    url: baseUrl,
    urlLabel: 'View Order',
  });
}

// ============================================
// PAYMENT RECEIVED
// ============================================

export async function notifyPaymentReceived(params: {
  orderNumber: string;
  customerEmail: string;
  contactName: string;
  total: number; // cents
}): Promise<void> {
  const totalFormatted = (params.total / 100).toFixed(2);

  await sendEmail({
    to: params.customerEmail,
    subject: `Payment received — Banwell Designs order ${params.orderNumber}`,
    text: `Hi ${params.contactName},\n\nWe've received your payment of $${totalFormatted} for order ${params.orderNumber}.\n\nWe're now preparing your order for shipment. You'll receive tracking information once it ships.\n\nThank you,\nBanwell Designs`,
    html: `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h1 style="color: #1e40af;">Payment Received</h1>
  <p>Hi ${params.contactName},</p>
  <p>We've received your payment for order <strong>${params.orderNumber}</strong>.</p>
  <div style="background: #d1fae5; padding: 20px; border-radius: 8px; margin: 25px 0; text-align: center;">
    <p style="font-size: 20px; margin: 0;">$${totalFormatted} received</p>
  </div>
  <p>We're now preparing your order for shipment. You'll receive tracking information once it ships.</p>
  <p>Thank you,<br><strong>Banwell Designs</strong></p>
</div>`,
  });
}

// ============================================
// ORDER SHIPPED
// ============================================

export async function notifyOrderShipped(params: {
  orderNumber: string;
  customerEmail: string;
  contactName: string;
  trackingNumber?: string;
}): Promise<void> {
  const trackingInfo = params.trackingNumber
    ? `Tracking Number: ${params.trackingNumber}`
    : 'Tracking information will be provided separately.';

  await sendEmail({
    to: params.customerEmail,
    subject: `Your Banwell Designs order has shipped — ${params.orderNumber}`,
    text: `Hi ${params.contactName},\n\nYour order ${params.orderNumber} has shipped!\n\n${trackingInfo}\n\nThank you,\nBanwell Designs`,
    html: `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h1 style="color: #1e40af;">Your Order Has Shipped!</h1>
  <p>Hi ${params.contactName},</p>
  <p>Your order <strong>${params.orderNumber}</strong> is on its way!</p>
  ${params.trackingNumber ? `
  <div style="background: #dbeafe; padding: 20px; border-radius: 8px; margin: 25px 0; text-align: center;">
    <p style="margin: 0; color: #666;">Tracking Number</p>
    <p style="font-size: 18px; font-weight: bold; margin: 5px 0;">${params.trackingNumber}</p>
  </div>` : ''}
  <p>Thank you for choosing Banwell Designs!</p>
</div>`,
  });
}

// ============================================
// REORDER REMINDER (Follow-up)
// ============================================

export async function sendReorderReminder(params: {
  customerEmail: string;
  contactName: string;
  businessName: string;
  lastOrderNumber: string;
  catalogUrl: string;
}): Promise<void> {
  await sendEmail({
    to: params.customerEmail,
    subject: `Time to restock? - Banwell Designs`,
    text: `Hi ${params.contactName},\n\nIt's been about a month since your last order (${params.lastOrderNumber}). Ready to restock?\n\nBrowse our catalog: ${params.catalogUrl}\n\nThank you,\nBanwell Designs`,
    html: `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h1 style="color: #1e40af;">Time to Restock?</h1>
  <p>Hi ${params.contactName},</p>
  <p>It's been about a month since your last order (<strong>${params.lastOrderNumber}</strong>). We wanted to check in and see if ${params.businessName} is ready to restock!</p>
  <div style="text-align: center; margin: 30px 0;">
    <a href="${params.catalogUrl}" style="display: inline-block; background: #1e40af; color: white; padding: 12px 24px; text-decoration: none; border-radius: 6px; font-weight: bold;">Browse Our Catalog</a>
  </div>
  <p>Thank you for being a valued wholesale partner!</p>
  <p><strong>Banwell Designs</strong></p>
</div>`,
  });

  await sendHollaAlert({
    title: `Reorder Reminder Sent`,
    message: `Sent to ${params.businessName} (${params.contactName})`,
    priority: 'normal',
  });
}

// ============================================
// INVOICE SENT
// ============================================

// ============================================
// SUBSCRIBER WELCOME EMAIL
// ============================================

export async function sendWelcomeEmail(params: {
  email: string;
  name?: string;
  discountCode: string;
}): Promise<void> {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'http://localhost:3000';
  const etsyShop = 'https://banwelldesigns.etsy.com';
  const greeting = params.name ? `Hi ${params.name},` : 'Hi there,';
  const unsubUrl = `${baseUrl}/unsubscribe?email=${encodeURIComponent(params.email)}`;
  const code = params.discountCode;

  await sendEmail({
    to: params.email,
    subject: 'Your 25% Off Discount Code - Banwell Designs',
    text: `${greeting}\n\nThank you for subscribing! Here's your exclusive 25% discount code:\n\n${code}\n\nUse it at checkout in any of our Etsy shops:\n- Art Glass: https://banwelldesigns.etsy.com\n- Paper Art: https://banwelldesignspaper.etsy.com\n- Leather: https://banwelldesignleather.etsy.com\n\nHappy shopping!\nBanwell Designs\n\nUnsubscribe: ${unsubUrl}`,
    html: `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h1 style="color: #A22020; text-align: center;">Welcome to Banwell Designs!</h1>
  <p>${greeting}</p>
  <p>Thank you for subscribing! Here&rsquo;s your exclusive <strong>25% discount</strong> on your retail order:</p>
  <div style="background: #fef2f2; border: 2px dashed #A22020; border-radius: 8px; padding: 24px; margin: 24px 0; text-align: center;">
    <p style="margin: 0; color: #666; font-size: 14px;">Your Discount Code</p>
    <p style="font-size: 32px; font-weight: bold; color: #A22020; margin: 8px 0; letter-spacing: 2px;">${code}</p>
  </div>
  <p style="text-align: center;">Apply the code at checkout in any of our Etsy shops:</p>
  <h3 style="color: #333; text-align: center; margin-top: 32px;">Shop Our Collections</h3>
  <table width="100%" cellpadding="0" cellspacing="0" border="0" style="margin: 16px 0;">
    <tr>
      <td width="33%" align="center" valign="top" style="padding: 4px;">
        <a href="https://banwelldesigns.etsy.com" style="text-decoration: none;">
          <img src="${baseUrl}/images/brand/glass/glass-hero.jpg" alt="Art Glass" width="170" height="170" style="width: 170px; display: block; border-radius: 8px;" />
          <p style="margin: 8px 0 0; font-size: 13px; font-weight: bold; color: #333;">Art Glass</p>
        </a>
      </td>
      <td width="33%" align="center" valign="top" style="padding: 4px;">
        <a href="https://banwelldesignspaper.etsy.com" style="text-decoration: none;">
          <img src="${baseUrl}/images/brand/paper/paper-art-hero.jpg" alt="Paper Art" width="170" height="170" style="width: 170px; display: block; border-radius: 8px;" />
          <p style="margin: 8px 0 0; font-size: 13px; font-weight: bold; color: #333;">Paper Art</p>
        </a>
      </td>
      <td width="33%" align="center" valign="top" style="padding: 4px;">
        <a href="https://banwelldesignleather.etsy.com" style="text-decoration: none;">
          <img src="${baseUrl}/images/brand/leather/plague-doctor-hero.jpg" alt="Leather" width="170" height="170" style="width: 170px; display: block; border-radius: 8px;" />
          <p style="margin: 8px 0 0; font-size: 13px; font-weight: bold; color: #333;">Leather</p>
        </a>
      </td>
    </tr>
  </table>
  <p style="text-align: center;">Happy shopping!</p>
  <p style="text-align: center;"><strong>Banwell Designs</strong></p>
  <hr style="border: none; border-top: 1px solid #e5e7eb; margin: 30px 0;" />
  <p style="color: #9ca3af; font-size: 11px; text-align: center;">
    You received this email because you subscribed to Banwell Designs.
    <a href="${unsubUrl}" style="color: #9ca3af;">Unsubscribe</a>
  </p>
</div>`,
  });
}

// ============================================
// NEW SUBSCRIBER PUSH NOTIFICATION
// ============================================

export async function notifyNewSubscriber(params: {
  email: string;
  type: string;
  source: string;
}): Promise<void> {
  await sendHollaAlert({
    title: 'New Subscriber!',
    message: `${params.email} (${params.type}, via ${params.source.replace(/_/g, ' ')})`,
    priority: 'normal',
  });
}

// ============================================
// PROOF TOKEN — HMAC-signed, ties a "Send Proof" link to one order ID
// ============================================

export function makeProofToken(orderId: string): string {
  const secret = process.env.PROOF_TOKEN_SECRET || 'dev-secret';
  return crypto.createHmac('sha256', secret).update(orderId).digest('hex');
}

export function verifyProofToken(orderId: string, token: string): boolean {
  const expected = makeProofToken(orderId);
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(token, 'hex'));
  } catch {
    return false;
  }
}

// Approve token is per-proof: ties a specific approval button to one order + proof index.
export function makeApproveToken(orderId: string, proofIndex: number): string {
  const secret = process.env.PROOF_TOKEN_SECRET || 'dev-secret';
  return crypto.createHmac('sha256', secret).update(`${orderId}:approve:${proofIndex}`).digest('hex');
}

export function verifyApproveToken(orderId: string, proofIndex: number, token: string): boolean {
  const expected = makeApproveToken(orderId, proofIndex);
  try {
    return crypto.timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(token, 'hex'));
  } catch {
    return false;
  }
}

// ============================================
// VET / DTC PORTRAIT ORDER — ADMIN NOTIFICATION
// Sent to Tamara when Square payment clears.
// ============================================

export async function notifyVetOrderReceived(order: {
  id: string;
  customerName: string;
  customerEmail: string;
  size: string;
  amountCents: number;
  shippingCents?: number;
  isGift: boolean;
  giftNote: string;
  photoReceived: boolean;
  clinicSlug: string;
  squarePaymentId: string;
  designPreferences?: string;
}): Promise<void> {
  const adminEmail = process.env.ORDER_NOTIFICATION_EMAIL || 'banwelldetsy@gmail.com';
  const pbAdminUrl = 'http://pb.banwelldesigns.com/_/#/collections/pbc_1509110699';
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://stainedglassportraits.com';
  const portrait = (order.amountCents / 100).toFixed(2);
  const shipping = ((order.shippingCents ?? 0) / 100).toFixed(2);
  const total = ((order.amountCents + (order.shippingCents ?? 0)) / 100).toFixed(2);
  const source = order.clinicSlug === 'direct' ? 'Direct (stainedglassportraits.com)' : `Vet clinic: ${order.clinicSlug}`;
  const giftLine = order.isGift ? `\nGift note: "${order.giftNote}"` : '';
  const photoLine = order.photoReceived ? 'Photo uploaded — check PocketBase to download.' : '⚠️ Photo NOT yet received.';
  const proofToken = makeProofToken(order.id);
  const proofUrl = `${baseUrl}/proof-send?order=${order.id}&token=${proofToken}`;

  const subject = `New Portrait Order — ${order.customerName}, ${order.size}`;
  const designLine = order.designPreferences ? `\nDesign preferences: ${order.designPreferences}` : '';
  const text = [
    `New portrait order paid. Ready to make.`,
    ``,
    `Customer: ${order.customerName} (${order.customerEmail})`,
    `Size: ${order.size}`,
    `Portrait: $${portrait}`,
    `Shipping: $${shipping}`,
    `Total: $${total}`,
    `Source: ${source}`,
    `Gift: ${order.isGift ? 'Yes' : 'No'}${giftLine}`,
    designLine,
    ``,
    photoLine,
    ``,
    `Send proof to customer: ${proofUrl}`,
    `PocketBase record: ${pbAdminUrl}`,
    `Order ID: ${order.id}`,
    `Square payment: ${order.squarePaymentId}`,
  ].filter(l => l !== undefined).join('\n');

  const photoStatusHtml = order.photoReceived
    ? '<span style="color:#166534; font-weight:bold; background:#dcfce7; padding:2px 8px; border-radius:4px;">RECEIVED</span>'
    : '<span style="color:#991b1b; font-weight:bold; background:#fee2e2; padding:2px 8px; border-radius:4px;">REQUIRED — not yet uploaded</span>';

  const designPrefsHtml = order.designPreferences
    ? `<tr><td style="padding:8px 12px; font-weight:bold;">Design prefs</td><td style="padding:8px 12px;">${order.designPreferences.replace(/</g,'&lt;').replace(/>/g,'&gt;')}</td></tr>`
    : '';

  const html = `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h2 style="color: #232946;">New Portrait Order — Ready to Make</h2>
  <table style="width:100%; border-collapse:collapse; background:#faf7f1; border-radius:8px;">
    <tr style="background:#232946;"><td style="padding:8px 12px; font-weight:bold; color:#d4a33d;">Order #</td><td style="padding:8px 12px; font-weight:bold; color:#fff; font-size:15px;">${order.id}</td></tr>
    <tr><td style="padding:8px 12px; font-weight:bold;">Customer</td><td style="padding:8px 12px;">${order.customerName} &lt;${order.customerEmail}&gt;</td></tr>
    <tr style="background:#f5f1e6;"><td style="padding:8px 12px; font-weight:bold;">Size</td><td style="padding:8px 12px;">${order.size}</td></tr>
    <tr><td style="padding:8px 12px; font-weight:bold;">Portrait</td><td style="padding:8px 12px;">$${portrait}</td></tr>
    <tr style="background:#f5f1e6;"><td style="padding:8px 12px; font-weight:bold;">Shipping</td><td style="padding:8px 12px;">$${shipping}</td></tr>
    <tr><td style="padding:8px 12px; font-weight:bold;">Total paid</td><td style="padding:8px 12px; font-weight:bold;">$${total}</td></tr>
    <tr style="background:#f5f1e6;"><td style="padding:8px 12px; font-weight:bold;">Source</td><td style="padding:8px 12px;">${source}</td></tr>
    <tr><td style="padding:8px 12px; font-weight:bold;">Gift?</td><td style="padding:8px 12px;">${order.isGift ? `Yes — <em>${order.giftNote}</em>` : 'No'}</td></tr>
    ${designPrefsHtml}
    <tr style="background:#f5f1e6;"><td style="padding:8px 12px; font-weight:bold;">Photo upload</td><td style="padding:8px 12px;">${photoStatusHtml}</td></tr>
  </table>
  <p style="margin-top:24px;">
    <a href="${proofUrl}" style="background:#d4a33d; color:#232946; padding:12px 24px; text-decoration:none; border-radius:6px; display:inline-block; font-weight:bold; font-size:15px;">📤 Send Proof to Customer</a>
  </p>
  <p style="margin-top:12px;">
    <a href="${pbAdminUrl}" style="background:#232946; color:#fff; padding:10px 20px; text-decoration:none; border-radius:6px; display:inline-block;">View in PocketBase</a>
  </p>
  <p style="color:#9ca3af; font-size:11px;">Square payment: ${order.squarePaymentId}</p>
</div>`;

  await sendEmail({ to: adminEmail, subject, text, html });
}

// ============================================
// VET / DTC PORTRAIT ORDER — CUSTOMER CONFIRMATION
// Sent to the customer immediately after Square payment clears.
// ============================================

export async function notifyVetOrderConfirmation(order: {
  id: string;
  customerName: string;
  customerEmail: string;
  size: string;
  amountCents: number;
  shippingCents?: number;
  isGift: boolean;
  designPreferences?: string;
}): Promise<void> {
  const baseUrl = process.env.NEXT_PUBLIC_BASE_URL || 'https://stainedglassportraits.com';
  const portrait = (order.amountCents / 100).toFixed(2);
  const shipping = ((order.shippingCents ?? 0) / 100).toFixed(2);
  const total = ((order.amountCents + (order.shippingCents ?? 0)) / 100).toFixed(2);
  const firstName = order.customerName?.split(' ')[0] || 'there';
  const uploadUrl = `${baseUrl}/portrait/direct/thank-you?o=${order.id}`;
  const designBlock = order.designPreferences
    ? `<div style="background:#faf7f1; border-left:3px solid #d4a33d; padding:12px 16px; margin:20px 0; border-radius:0 6px 6px 0;">
        <p style="margin:0 0 4px; font-size:12px; color:#888; text-transform:uppercase; letter-spacing:.05em;">Your design preferences</p>
        <p style="margin:0; color:#232946;">${order.designPreferences.replace(/</g,'&lt;').replace(/>/g,'&gt;')}</p>
      </div>`
    : '';

  const subject = `Your portrait order is confirmed — order ${order.id}`;
  const text = [
    `Hi ${firstName},`,
    ``,
    `Your order is confirmed! Here's what happens next:`,
    ``,
    `1. Send us your photo — upload it here: ${uploadUrl}`,
    `   (or reply to this email and attach it)`,
    `2. We'll design your ${order.size} portrait and send you a digital proof to approve.`,
    `3. Once you approve, we handcraft it and ship it to you — typically 7–10 days after approval.`,
    ``,
    `Order: ${order.id}`,
    `Size: ${order.size}`,
    `Portrait: $${portrait}`,
    `Shipping: $${shipping}`,
    `Total paid: $${total}`,
    order.designPreferences ? `Design preferences: ${order.designPreferences}` : '',
    ``,
    `Questions? Just reply to this email.`,
    ``,
    `— Tamara & Erin`,
    `Banwell Designs`,
  ].filter(l => l !== undefined && l !== '').join('\n');

  const html = `
<div style="font-family: Georgia, serif; max-width: 580px; margin: 0 auto; padding: 32px 24px; background:#faf7f1; color:#232946;">
  <div style="border-bottom:2px solid #d4a33d; padding-bottom:16px; margin-bottom:24px;">
    <p style="margin:0; font-size:13px; letter-spacing:.08em; text-transform:uppercase; color:#888;">Banwell Designs</p>
    <h1 style="margin:8px 0 0; font-size:26px; color:#232946;">Your order is confirmed ✓</h1>
  </div>

  <p style="font-size:16px;">Hi ${firstName},</p>
  <p>Thank you for your order! Here's your ${order.size} custom portrait — order <strong>${order.id}</strong>.</p>
  <table style="font-size:14px; color:#555; margin:12px 0 20px; border-collapse:collapse;">
    <tr><td style="padding:3px 16px 3px 0;">Portrait</td><td style="padding:3px 0;">$${portrait}</td></tr>
    <tr><td style="padding:3px 16px 3px 0;">Shipping</td><td style="padding:3px 0;">$${shipping}</td></tr>
    <tr style="border-top:1px solid #d4a33d;"><td style="padding:5px 16px 3px 0; font-weight:bold; color:#232946;">Total paid</td><td style="padding:5px 0; font-weight:bold; color:#232946;">$${total}</td></tr>
  </table>

  ${designBlock}

  <h2 style="font-size:17px; color:#232946; margin-top:28px;">What happens next</h2>
  <ol style="padding-left:20px; line-height:1.9; font-size:15px;">
    <li><strong>Send us your photo</strong> — <a href="${uploadUrl}" style="color:#a8823a;">upload it here</a>, or just reply to this email with it attached.</li>
    <li><strong>We design your portrait</strong> and email you a digital proof to approve before anything is made.</li>
    <li><strong>You approve → we make it</strong> — handcrafted and shipped, typically <strong>7–10 days</strong> after approval.</li>
  </ol>

  <div style="background:#232946; color:#faf7f1; border-radius:8px; padding:16px 20px; margin:28px 0; text-align:center;">
    <a href="${uploadUrl}" style="color:#d4a33d; font-size:16px; font-weight:bold; text-decoration:none;">📸 Upload your photo now →</a>
  </div>

  <p style="font-size:14px; color:#666;">Questions? Just reply to this email — we're happy to help.</p>
  <p style="margin-top:24px;">— Tamara &amp; Erin<br><span style="color:#888; font-size:13px;">Banwell Designs &middot; Chico, CA</span></p>

  <hr style="border:none; border-top:1px solid #e5e7eb; margin:32px 0;" />
  <p style="font-size:11px; color:#aaa; text-align:center;">Order ${order.id} &middot; ${order.size} portrait &middot; $${portrait} + $${shipping} shipping = $${total}</p>
</div>`;

  await sendEmail({
    to: order.customerEmail,
    subject,
    text,
    html,
    replyTo: process.env.ORDER_NOTIFICATION_EMAIL || 'banwelldetsy@gmail.com',
  });
}

// ============================================
// PROOF APPROVED — customer chose a design
// ============================================

export async function notifyProofApproved(params: {
  orderId: string;
  customerName: string;
  customerEmail: string;
  size: string;
  chosenProof: string; // e.g. "Proof 1", "Proof 2"
  proofCount: number;
}): Promise<void> {
  const adminEmail = process.env.ORDER_NOTIFICATION_EMAIL || 'banwelldetsy@gmail.com';
  const pbAdminUrl = `http://pb.banwelldesigns.com/_/#/collections/pbc_1509110699/${params.orderId}`;

  const subject = `✅ Proof approved — ${params.customerName} chose ${params.chosenProof}`;
  const text = [
    `${params.customerName} has approved their proof.`,
    ``,
    `Order: ${params.orderId}`,
    `Customer: ${params.customerName} (${params.customerEmail})`,
    `Size: ${params.size}`,
    `Chosen: ${params.chosenProof} (of ${params.proofCount})`,
    ``,
    `Ready to send to production.`,
    ``,
    `PocketBase: ${pbAdminUrl}`,
  ].join('\n');

  const html = `
<div style="font-family:Arial,sans-serif; max-width:580px; margin:0 auto; padding:20px;">
  <div style="background:#166534; color:#fff; border-radius:8px 8px 0 0; padding:16px 20px;">
    <h2 style="margin:0; font-size:20px;">✅ Proof Approved — Ready for Production</h2>
  </div>
  <div style="background:#faf7f1; border:1px solid #e5e7eb; border-top:0; border-radius:0 0 8px 8px; padding:20px;">
    <table style="width:100%; border-collapse:collapse; font-size:14px;">
      <tr><td style="padding:6px 0; font-weight:bold; width:130px;">Order #</td><td style="padding:6px 0; font-family:monospace;">${params.orderId}</td></tr>
      <tr><td style="padding:6px 0; font-weight:bold;">Customer</td><td style="padding:6px 0;">${params.customerName} &lt;${params.customerEmail}&gt;</td></tr>
      <tr><td style="padding:6px 0; font-weight:bold;">Size</td><td style="padding:6px 0;">${params.size}</td></tr>
      <tr><td style="padding:6px 0; font-weight:bold;">Chosen design</td><td style="padding:6px 0;"><strong style="color:#166534;">${params.chosenProof}</strong> of ${params.proofCount}</td></tr>
    </table>
    <p style="margin-top:20px; padding:12px 16px; background:#dcfce7; border-radius:6px; font-weight:bold; color:#166534;">
      Customer approved. Send to UV printer.
    </p>
    <a href="${pbAdminUrl}" style="display:inline-block; background:#232946; color:#fff; padding:10px 20px; text-decoration:none; border-radius:6px; font-size:14px; margin-top:4px;">View in PocketBase</a>
  </div>
</div>`;

  await sendEmail({ to: adminEmail, subject, text, html });
}

// ============================================
// INVOICE SENT
// ============================================

export async function notifyInvoiceSent(params: {
  customerEmail: string;
  contactName: string;
  invoiceNumber: string;
  amount: number; // cents
  dueDate: string;
  orderNumber: string;
}): Promise<void> {
  const amountFormatted = (params.amount / 100).toFixed(2);

  await sendEmail({
    to: params.customerEmail,
    subject: `Invoice ${params.invoiceNumber} - Banwell Designs`,
    text: `Hi ${params.contactName},\n\nInvoice ${params.invoiceNumber} for order ${params.orderNumber}\nAmount: $${amountFormatted}\nDue: ${params.dueDate}\n\nThank you,\nBanwell Designs`,
    html: `
<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 20px;">
  <h1 style="color: #1e40af;">Invoice ${params.invoiceNumber}</h1>
  <p>Hi ${params.contactName},</p>
  <p>Here's your invoice for order <strong>${params.orderNumber}</strong>.</p>
  <div style="background: #f3f4f6; padding: 20px; border-radius: 8px; margin: 25px 0;">
    <p><strong>Invoice:</strong> ${params.invoiceNumber}</p>
    <p><strong>Amount:</strong> $${amountFormatted}</p>
    <p><strong>Due Date:</strong> ${params.dueDate}</p>
  </div>
  <p>Please remit payment at your earliest convenience.</p>
  <p>Thank you,<br><strong>Banwell Designs</strong></p>
</div>`,
  });
}
