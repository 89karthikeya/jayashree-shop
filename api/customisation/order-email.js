import { sendCustomisationOrderEmail, isGmailConfigured } from '../../server/emailService.js';
import { enqueueEmail } from '../../server/emailQueueService.js';

/**
 * POST /api/customisation/order-email
 * Sends a customisation order confirmation email to the customer.
 * Falls back to the email queue if Gmail API is not configured.
 */
export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  const {
    to,
    customerName,
    orderNumber,
    requestId,
    orderDate,
    estimatedDelivery,
    amount,
    design,
    fabric,
    colour,
    measurements,
    embellishments,
    deliveryAddress
  } = req.body || {};

  if (!to || !to.includes('@')) {
    return res.status(400).json({ success: false, error: `Invalid recipient email: "${to}"` });
  }

  // Try direct send via Gmail API first
  if (isGmailConfigured()) {
    try {
      const result = await sendCustomisationOrderEmail({
        to, customerName, orderNumber, requestId, orderDate,
        estimatedDelivery, amount, design, fabric, colour, measurements,
        embellishments, deliveryAddress
      });
      return res.json({ success: true, method: 'direct', ...result });
    } catch (err) {
      console.warn(`[CustomisationOrderEmail] Direct send failed: ${err.message}. Falling back to queue.`);
      // Fall through to queue
    }
  }

  // Queue for background retry
  try {
    const queuedItem = enqueueEmail({
      type: 'customisation_order',
      orderId: requestId || orderNumber,
      orderNumber,
      customerEmail: to,
      customerName: customerName || 'Valued Customer',
      productName: design ? `Customised Outfit — ${design}` : 'Customised Outfit',
      itemType: 'customisation',
      payload: {
        requestId, orderDate, estimatedDelivery, amount,
        design, fabric, colour, measurements,
        embellishments, deliveryAddress
      }
    });
    return res.json({ success: true, method: 'queued', queueId: queuedItem.id });
  } catch (queueErr) {
    console.error('[CustomisationOrderEmail] Queue fallback also failed:', queueErr);
    return res.status(500).json({ success: false, error: queueErr.message });
  }
}
