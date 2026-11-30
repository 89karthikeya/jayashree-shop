import 'dotenv/config';
import { sendDirectAdminEmail, isGmailConfigured } from '../../server/emailService.js';
import { enqueueEmail } from '../../server/emailQueueService.js';

export default async function handler(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ success: false, error: 'Method not allowed' });
  }

  try {
    let body = req.body;
    if (typeof body === 'string') {
      try { body = JSON.parse(body); } catch { return res.status(400).json({ success: false, error: 'Invalid JSON payload' }); }
    } else if (!body && req.on) {
      let raw = '';
      for await (const chunk of req) raw += chunk;
      try { body = raw ? JSON.parse(raw) : {}; } catch { return res.status(400).json({ success: false, error: 'Invalid JSON payload' }); }
    }
    body = body || {};

    const { to, subject, message, orderId, itemType = 'order', customerName = 'Customer', orderNumber } = body;
    if (!to || !to.includes('@')) {
      return res.status(400).json({ success: false, error: 'Valid recipient email address is required' });
    }
    if (!subject || !subject.trim()) {
      return res.status(400).json({ success: false, error: 'Subject is required' });
    }
    if (!message || !message.trim()) {
      return res.status(400).json({ success: false, error: 'Message body is required' });
    }

    try {
      const sendResult = await sendDirectAdminEmail({
        to: to.trim(),
        subject: subject.trim(),
        message: message.trim()
      });

      return res.status(200).json({
        success: true,
        sent: true,
        messageId: sendResult.messageId || 'direct_admin_email',
        recipient: to
      });
    } catch (sendErr) {
      console.warn('Direct admin email send error, queuing for background delivery:', sendErr.message);

      const queuedItem = enqueueEmail({
        type: itemType === 'customisation' ? 'customisation' : 'cancellation',
        orderId: orderId || 'custom-email',
        orderNumber: orderNumber || orderId || '',
        customerEmail: to.trim(),
        customerName: customerName.trim(),
        itemType,
        payload: { subject, message },
        lastError: sendErr.message
      });

      return res.status(200).json({
        success: true,
        sent: false,
        queued: true,
        queueId: queuedItem?.id,
        recipient: to,
        message: 'Email queued for delivery.'
      });
    }
  } catch (err) {
    return res.status(500).json({
      success: false,
      error: err.message
    });
  }
}
