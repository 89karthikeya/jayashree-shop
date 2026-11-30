import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import tls from 'tls';

/**
 * Native TLS SMTP Sender for Gmail / standard SMTP (port 465 SSL)
 * Zero external dependencies required.
 */
function sendViaSmtp({
  host = 'smtp.gmail.com',
  port = 465,
  user,
  pass,
  from,
  to,
  subject,
  body
}) {
  return new Promise((resolve, reject) => {
    const cleanUser = String(user || '').trim();
    const cleanPass = String(pass || '').replace(/\s+/g, '').trim();

    if (!cleanUser || !cleanPass) {
      return reject(new Error('SMTP authentication requires both username and password'));
    }

    const socket = tls.connect(port, host, { rejectUnauthorized: false, timeout: 20000 }, () => {
      // TLS connection established
    });

    let step = 0;
    let buffer = '';

    socket.setEncoding('utf8');

    socket.on('error', (err) => {
      reject(new Error(`SMTP connection error: ${err.message}`));
    });

    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error('SMTP connection timed out'));
    });

    socket.on('data', (chunk) => {
      buffer += chunk;
      const lines = buffer.split('\r\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (!line) continue;
        const code = parseInt(line.slice(0, 3), 10);
        const isLastReplyLine = line.charAt(3) === ' ';
        if (!isLastReplyLine) continue;

        if (code >= 400) {
          socket.destroy();
          return reject(new Error(`SMTP error (${code}): ${line}`));
        }

        switch (step) {
          case 0:
            step++;
            socket.write('EHLO localhost\r\n');
            break;
          case 1:
            step++;
            socket.write('AUTH LOGIN\r\n');
            break;
          case 2:
            step++;
            socket.write(Buffer.from(cleanUser).toString('base64') + '\r\n');
            break;
          case 3:
            step++;
            socket.write(Buffer.from(cleanPass).toString('base64') + '\r\n');
            break;
          case 4:
            step++;
            socket.write(`MAIL FROM:<${cleanUser}>\r\n`);
            break;
          case 5:
            step++;
            socket.write(`RCPT TO:<${to}>\r\n`);
            break;
          case 6:
            step++;
            socket.write('DATA\r\n');
            break;
          case 7:
            step++;
            const subjectEncoded = `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
            const senderHeader = from || `"Jayashree Team" <${cleanUser}>`;
            const rfcMessage = [
              `From: ${senderHeader}`,
              `To: ${to}`,
              `Subject: ${subjectEncoded}`,
              'MIME-Version: 1.0',
              'Content-Type: text/plain; charset=UTF-8',
              'Content-Transfer-Encoding: 8bit',
              '',
              body,
              '.'
            ].join('\r\n') + '\r\n';
            socket.write(rfcMessage);
            break;
          case 8:
            step++;
            socket.write('QUIT\r\n');
            resolve({ success: true, recipient: to, provider: 'smtp', messageId: `smtp_${Date.now()}` });
            break;
          default:
            break;
        }
      }
    });
  });
}

/**
 * In-memory cache for access tokens
 */
let cachedAccessToken = null;
let tokenExpiresAt = 0;

/**
 * Get a valid access token using the stored refresh token
 */
export async function getGmailAccessToken() {
  const clientId = process.env.GMAIL_CLIENT_ID;
  const clientSecret = process.env.GMAIL_CLIENT_SECRET;
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN;

  if (!clientId || !clientSecret || !refreshToken) {
    throw new Error('Gmail API credentials incomplete. Ensure GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, and GMAIL_REFRESH_TOKEN are configured in .env');
  }

  // Return cached token if valid (with 60-second buffer)
  if (cachedAccessToken && Date.now() < tokenExpiresAt - 60000) {
    return cachedAccessToken;
  }

  const params = new URLSearchParams({
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: refreshToken,
    grant_type: 'refresh_token'
  });

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString()
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(`Failed to refresh Gmail access token: ${data.error_description || data.error || res.statusText}`);
  }

  cachedAccessToken = data.access_token;
  tokenExpiresAt = Date.now() + ((data.expires_in || 3600) * 1000);
  return cachedAccessToken;
}

/**
 * Format RFC 2822 cancellation email and send via Gmail REST API
 */
export async function sendCancellationEmail({ to, customerName, orderNumber, productName, itemType = 'order' }) {
  if (!to || !to.includes('@')) {
    throw new Error(`Invalid recipient email address: "${to}"`);
  }

  const senderEmail = process.env.GMAIL_SENDER_EMAIL || 'designerjayashree9@gmail.com';
  const cleanOrderNum = String(orderNumber || '').replace(/^#/, '');
  const cleanCustomerName = customerName && customerName !== '—' && customerName.toLowerCase() !== 'customer'
    ? customerName.trim()
    : 'Customer';
  const cleanProduct = productName || (itemType === 'customisation' ? 'Customised Outfit' : 'Designer Outfit');

  const isCustomisation = itemType === 'customisation';
  const subject = isCustomisation
    ? `Your Jayashree Customisation Request #${cleanOrderNum} Has Been Cancelled`
    : `Your Jayashree Order #${cleanOrderNum} Has Been Cancelled`;

  const body = isCustomisation
    ? `Dear ${cleanCustomerName},

We regret to inform you that your customisation request #${cleanOrderNum} for ${cleanProduct} has been cancelled by Jayashree.

We apologise for any inconvenience caused. If you have any questions or need assistance, please contact our Help Centre.

Regards,
Jayashree Team
${senderEmail}`
    : `Dear ${cleanCustomerName},

We regret to inform you that your order #${cleanOrderNum} for ${cleanProduct} has been cancelled by Jayashree.

We apologise for any inconvenience caused. If you have any questions or need assistance, please contact our Help Centre.

Regards,
Jayashree Team
${senderEmail}`;

  const appPassword = process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS;
  if (appPassword) {
    return await sendViaSmtp({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT) || 465,
      user: senderEmail,
      pass: appPassword,
      from: `"Jayashree Team" <${senderEmail}>`,
      to,
      subject,
      body
    });
  }

  const accessToken = await getGmailAccessToken();

  // Build standard RFC 2822 email format
  const subjectEncoded = `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
  const rawMessage = [
    `From: "Jayashree Team" <${senderEmail}>`,
    `To: ${to}`,
    `Subject: ${subjectEncoded}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    body
  ].join('\r\n');

  // Base64URL encode for Gmail API
  const base64UrlMessage = Buffer.from(rawMessage, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ raw: base64UrlMessage })
  });

  const resData = await res.json();
  if (!res.ok) {
    const errMsg = resData.error?.message || `Gmail API error (${res.status})`;
    throw new Error(errMsg);
  }

  return {
    success: true,
    messageId: resData.id,
    threadId: resData.threadId,
    recipient: to
  };
}

/**
 * Check whether Gmail API or SMTP credentials are ready for sending
 */
export function isGmailConfigured() {
  return Boolean(
    (process.env.GMAIL_CLIENT_ID &&
     process.env.GMAIL_CLIENT_SECRET &&
     process.env.GMAIL_REFRESH_TOKEN) ||
    process.env.GMAIL_APP_PASSWORD ||
    process.env.SMTP_PASS
  );
}

/**
 * Format RFC 2822 order confirmation email and send via Gmail REST API or TLS SMTP
 */
export async function sendOrderConfirmationEmail({
  to,
  customerName,
  orderNumber,
  productName,
  size,
  amount,
  paymentMethod,
  deliveryAddress,
  estimatedDelivery
}) {
  if (!to || !to.includes('@')) {
    throw new Error(`Invalid recipient email address: "${to}"`);
  }

  const senderEmail = process.env.GMAIL_SENDER_EMAIL || 'designerjayashree9@gmail.com';
  const cleanOrderNum = String(orderNumber || '').replace(/^#/, '');
  const cleanCustomerName = customerName && customerName !== '—' && customerName.toLowerCase() !== 'customer'
    ? customerName.trim()
    : 'Customer';
  const cleanProduct = productName || 'Designer Outfit';
  const cleanSize = size || 'Standard';
  const cleanAmount = amount || '₹1,999';
  const cleanPaymentMethod = paymentMethod || 'Online Payment (Razorpay)';
  const cleanAddress = deliveryAddress || 'Registered Delivery Address';
  const cleanDelivery = estimatedDelivery || '4–7 Business Days';

  const isCodPayment = cleanPaymentMethod.toLowerCase().includes('cash on delivery') || cleanPaymentMethod.toLowerCase().includes('cod');
  const greetingDetails = isCodPayment
    ? `We are pleased to confirm that your order #${cleanOrderNum} has been received with Cash on Delivery.`
    : `We are pleased to confirm that your order #${cleanOrderNum} has been received and your payment has been successfully processed via ${cleanPaymentMethod}.`;
  const paymentStatusLine = isCodPayment
    ? `Cash on Delivery (Pay upon delivery)`
    : `Paid (${cleanPaymentMethod})`;

  const subject = `Your Jayashree Order #${cleanOrderNum} Has Been Confirmed!`;
  const body = `Dear ${cleanCustomerName},

Thank you for your purchase with Jayashree! ${greetingDetails}

Order Details:
----------------------------------------
Order Number: #${cleanOrderNum}
Product: ${cleanProduct}
Size: ${cleanSize}
Total Amount: ${cleanAmount}
Payment Status: ${paymentStatusLine}
Estimated Delivery: ${cleanDelivery}

Delivery Address:
${cleanAddress}
----------------------------------------

You can view and track your order anytime under "My Orders" on our website.

If you have any questions or need styling assistance, please feel free to reach out to us at ${senderEmail} or contact our Help Centre.

Warm regards,
Jayashree Team
${senderEmail}`;

  const appPassword = process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS;
  if (appPassword) {
    return await sendViaSmtp({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT) || 465,
      user: senderEmail,
      pass: appPassword,
      from: `"Jayashree Team" <${senderEmail}>`,
      to,
      subject,
      body
    });
  }

  const accessToken = await getGmailAccessToken();

  // Build standard RFC 2822 email format
  const subjectEncoded = `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
  const rawMessage = [
    `From: "Jayashree Team" <${senderEmail}>`,
    `To: ${to}`,
    `Subject: ${subjectEncoded}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    body
  ].join('\r\n');

  // Base64URL encode for Gmail API
  const base64UrlMessage = Buffer.from(rawMessage, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ raw: base64UrlMessage })
  });

  const resData = await res.json();
  if (!res.ok) {
    const errMsg = resData.error?.message || `Gmail API error (${res.status})`;
    throw new Error(errMsg);
  }

  return {
    success: true,
    messageId: resData.id,
    threadId: resData.threadId,
    recipient: to
  };
}

/**
 * Format RFC 2822 customisation order confirmation email and send via Gmail REST API
 */
export async function sendCustomisationOrderEmail({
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
}) {
  if (!to || !to.includes('@')) {
    throw new Error(`Invalid recipient email address: "${to}"`);
  }

  const appPassword = process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS;
  if (appPassword) {
    return await sendViaSmtp({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT) || 465,
      user: senderEmail,
      pass: appPassword,
      from: `"Jayashree Team" <${senderEmail}>`,
      to,
      subject,
      body
    });
  }

  const accessToken = await getGmailAccessToken();
  const senderEmail = process.env.GMAIL_SENDER_EMAIL || 'designerjayashree9@gmail.com';
  const cleanOrderNum = String(orderNumber || '').replace(/^#/, '');
  const cleanCustomerName = customerName && customerName !== '—' && customerName.toLowerCase() !== 'customer'
    ? customerName.trim()
    : 'Valued Customer';
  const cleanDesign = design || 'Custom Design';
  const cleanFabric = fabric || 'As Selected';
  const cleanColour = colour || 'As Selected';
  const cleanMeasurements = measurements || 'Custom Size';
  const cleanEmbellishments = embellishments || 'As Selected';
  const cleanAddress = deliveryAddress || 'Registered Delivery Address';
  const cleanDelivery = estimatedDelivery || 'Soon';
  const cleanOrderDate = orderDate || new Date().toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' });
  const formattedAmount = amount ? String(amount).replace(/^\(|\)$/g, '').trim() : '₹1,999';

  const subject = `Your Customized Outfit Order #${cleanOrderNum} is Out for Delivery! — Jayashree`;
  const body = `Dear ${cleanCustomerName},

Good news! Your customized outfit from Jayashree is ready and is now out for delivery!

Our delivery partner is on the way to deliver your order to your address.

Order Details:
----------------------------------------
Order Number: #${cleanOrderNum}
Order Date: ${cleanOrderDate}
Status: Out for Delivery
Payment Method: Cash on Delivery (COD) (${formattedAmount})
Estimated Delivery: ${cleanDelivery}

Your Customization Details:
----------------------------------------
Design: ${cleanDesign}
Fabric: ${cleanFabric}
Colour: ${cleanColour}
Measurements: ${cleanMeasurements}
Embellishments: ${cleanEmbellishments}

Delivery Address:
${cleanAddress}
----------------------------------------

Your order will be delivered soon! This is a Cash on Delivery (COD) order, so please keep the cash ready and pay the delivery person when your order arrives.

Please make sure someone is available at this address to receive your order and complete the payment. You can also check your order status under "Orders" on our website.

If you have any questions, feel free to reply directly to ${senderEmail} or contact our Help Centre.

Thank you for shopping with Jayashree!

Warm regards,
Jayashree Team
${senderEmail}`;

  // Build standard RFC 2822 email format
  const subjectEncoded = `=?UTF-8?B?${Buffer.from(subject, 'utf8').toString('base64')}?=`;
  const rawMessage = [
    `From: "Jayashree Team" <${senderEmail}>`,
    `To: ${to}`,
    `Subject: ${subjectEncoded}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    body
  ].join('\r\n');

  // Base64URL encode for Gmail API
  const base64UrlMessage = Buffer.from(rawMessage, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ raw: base64UrlMessage })
  });

  const resData = await res.json();
  if (!res.ok) {
    const errMsg = resData.error?.message || `Gmail API error (${res.status})`;
    throw new Error(errMsg);
  }

  return {
    success: true,
    messageId: resData.id,
    threadId: resData.threadId,
    recipient: to
  };
}

/**
 * Send direct custom email from designerjayashree9@gmail.com to customer
 */
export async function sendDirectAdminEmail({ to, subject, message }) {
  if (!to || !to.includes('@')) {
    throw new Error(`Invalid recipient email address: "${to}"`);
  }
  const cleanSubject = (subject || '').trim() || 'Order Update';
  const cleanMessage = (message || '').trim();
  const senderEmail = process.env.GMAIL_SENDER_EMAIL || 'designerjayashree9@gmail.com';

  const appPassword = process.env.GMAIL_APP_PASSWORD || process.env.SMTP_PASS;
  if (appPassword) {
    return await sendViaSmtp({
      host: process.env.SMTP_HOST || 'smtp.gmail.com',
      port: Number(process.env.SMTP_PORT) || 465,
      user: senderEmail,
      pass: appPassword,
      from: `"Designer Jayashree" <${senderEmail}>`,
      to: to.trim(),
      subject: cleanSubject,
      body: cleanMessage
    });
  }

  const accessToken = await getGmailAccessToken();
  const subjectEncoded = `=?UTF-8?B?${Buffer.from(cleanSubject, 'utf8').toString('base64')}?=`;
  const rawMessage = [
    `From: "Designer Jayashree" <${senderEmail}>`,
    `To: ${to.trim()}`,
    `Subject: ${subjectEncoded}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    cleanMessage
  ].join('\r\n');

  const base64UrlMessage = Buffer.from(rawMessage, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

  const res = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ raw: base64UrlMessage })
  });

  const resData = await res.json();
  if (!res.ok) {
    const errMsg = resData.error?.message || `Gmail API error (${res.status})`;
    throw new Error(errMsg);
  }

  return {
    success: true,
    messageId: resData.id,
    recipient: to
  };
}

