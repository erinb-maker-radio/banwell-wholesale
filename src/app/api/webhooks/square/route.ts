import { NextResponse } from 'next/server';
import crypto from 'node:crypto';
import { createServerPB, authenticateAdmin } from '@/lib/pocketbase';
import { notifyPaymentReceived, notifyVetOrderReceived, notifyVetOrderConfirmation } from '@/lib/notifications';

// The exact notification URL registered with the Square webhook subscription.
// Square signs (this URL + raw body); the URL must match byte-for-byte.
const SQUARE_WEBHOOK_URL = 'https://stainedglassportraits.com/api/webhooks/square';

function verifySquareSignature(rawBody: string, header: string | null): boolean {
  const key = process.env.SQUARE_WEBHOOK_SIGNATURE_KEY;
  // No key configured -> skip verification (fail open) so a missing secret
  // never silently drops real payments. The reconcile cron is the backstop.
  if (!key) return true;
  if (!header) return false;
  const expected = crypto
    .createHmac('sha256', key)
    .update(SQUARE_WEBHOOK_URL + rawBody)
    .digest('base64');
  try {
    return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(header));
  } catch {
    return false;
  }
}

export async function POST(request: Request) {
  try {
    const rawBody = await request.text();
    const signature = request.headers.get('x-square-hmacsha256-signature');
    if (!verifySquareSignature(rawBody, signature)) {
      console.warn('Square webhook rejected: bad signature');
      return NextResponse.json({ error: 'invalid signature' }, { status: 401 });
    }
    const body = JSON.parse(rawBody);
    const eventType = body.type;

    console.log('Square webhook received:', eventType);

    // Square fires payment.created / payment.updated (there is no
    // "payment.completed"). Act once the payment reaches COMPLETED.
    if (eventType !== 'payment.updated' && eventType !== 'payment.created') {
      return NextResponse.json({ received: true });
    }

    const payment = body.data?.object?.payment;
    if (!payment) {
      console.log('No payment data in webhook');
      return NextResponse.json({ received: true });
    }
    if (payment.status !== 'COMPLETED') {
      console.log('Payment not completed yet:', payment.status);
      return NextResponse.json({ received: true });
    }

    const paymentId = payment.id;
    const pb = createServerPB();
    await authenticateAdmin(pb);

    // Vet/DTC portrait orders live in vet_orders (separate from wholesale
    // `orders`). Mark them paid here so kill-gate metrics and the
    // abandoned-checkout recovery can trust the status field.
    if (payment.order_id) {
      try {
        const vetOrder = await pb
          .collection('vet_orders')
          .getFirstListItem(`square_order_id="${payment.order_id}"`, { expand: 'clinic' });
        const wasAlreadyPaid = vetOrder.status === 'paid' && vetOrder.square_payment_id;
        if (!wasAlreadyPaid) {
          await pb.collection('vet_orders').update(vetOrder.id, {
            status: 'paid',
            square_payment_id: paymentId,
          });
          console.log('vet_orders marked paid:', vetOrder.id);

          // Notify Tamara/admin
          await notifyVetOrderReceived({
            id: vetOrder.id,
            customerName: vetOrder.customer_name,
            customerEmail: vetOrder.customer_email,
            size: vetOrder.size,
            amountCents: vetOrder.amount_cents,
            shippingCents: vetOrder.shipping_cents || 0,
            isGift: vetOrder.is_gift,
            giftNote: vetOrder.gift_note || '',
            photoReceived: vetOrder.photo_received,
            clinicSlug: vetOrder.expand?.clinic?.slug ?? vetOrder.clinic,
            squarePaymentId: paymentId,
            designPreferences: vetOrder.design_preferences || '',
          }).catch((err: unknown) => console.error('Admin notification failed:', err));

          // Confirmation email to the customer
          await notifyVetOrderConfirmation({
            id: vetOrder.id,
            customerName: vetOrder.customer_name,
            customerEmail: vetOrder.customer_email,
            size: vetOrder.size,
            amountCents: vetOrder.amount_cents,
            shippingCents: vetOrder.shipping_cents || 0,
            isGift: vetOrder.is_gift,
            designPreferences: vetOrder.design_preferences || '',
          }).catch((err: unknown) => console.error('Customer confirmation failed:', err));
        }
        // Vet orders have no wholesale `orders` counterpart — done.
        return NextResponse.json({ received: true, vetOrderId: vetOrder.id });
      } catch {
        /* not a vet order — fall through to wholesale handling */
      }
    }

    // Correlate by the Square order_id we stored at checkout (payment objects
    // carry order_id, not payment_link_id). Fall back to payment_link_id.
    let order;
    try {
      const squareOrderId = payment.order_id;
      const paymentLinkId = payment.payment_link_id;
      if (squareOrderId) {
        try {
          order = await pb.collection('orders').getFirstListItem(
            `square_order_id="${squareOrderId}"`, { expand: 'customer' });
        } catch { /* fall through to payment_link_id */ }
      }
      if (!order && paymentLinkId) {
        order = await pb.collection('orders').getFirstListItem(
          `square_checkout_id="${paymentLinkId}"`, { expand: 'customer' });
      }
    } catch {
      console.log('No order found for payment', paymentId, 'order_id', payment.order_id);
      return NextResponse.json({ received: true });
    }

    if (!order) {
      console.log('No matching order found for webhook; payment', paymentId, 'order_id', payment.order_id);
      return NextResponse.json({ received: true });
    }

    // Idempotency: skip if already marked paid
    if (order.status === 'payment_received' || order.square_payment_id) {
      return NextResponse.json({ received: true, alreadyProcessed: true });
    }

    // Update order status
    await pb.collection('orders').update(order.id, {
      status: 'payment_received',
      square_payment_id: paymentId,
    });

    // Log communication
    await pb.collection('communications').create({
      customer: order.customer,
      type: 'payment_received',
      subject: `Payment received for ${order.order_number}`,
      content: `Square payment ${paymentId} completed. Amount: $${(order.total / 100).toFixed(2)}`,
      date: new Date().toISOString(),
      logged_by: 'system',
    });

    // Notify customer
    const customer = order.expand?.customer;
    if (customer) {
      // Await on serverless so the email isn't killed when the function returns.
      await notifyPaymentReceived({
        orderNumber: order.order_number,
        customerEmail: customer.email,
        contactName: customer.contact_name,
        total: order.total,
      }).catch(console.error);
    }

    return NextResponse.json({ received: true, orderId: order.id });
  } catch (err) {
    console.error('Webhook error:', err);
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 });
  }
}
