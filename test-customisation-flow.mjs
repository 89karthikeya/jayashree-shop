import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('🧪 Testing Customisation Out for Delivery Order Creation & Email Dispatch Flow...');

// 1. Verify script.js contents
const scriptContent = fs.readFileSync(path.resolve(__dirname, 'js/script.js'), 'utf8');

assert(scriptContent.includes('async function autoCreateOrderAndNotifyFromCustomisation'), 'autoCreateOrderAndNotifyFromCustomisation defined');
assert(scriptContent.includes("if (newStatus === 'Out for Delivery')"), 'Checks newStatus === "Out for Delivery"');
assert(scriptContent.includes("fetch('/api/customisation/order-email'"), 'Calls /api/customisation/order-email');

// 2. Mock environment to run commitAdminCustomisationStatusChange & autoCreateOrderAndNotifyFromCustomisation
let savedRequests = [
  {
    id: '7bDWegAmc2LMhZfPIaXj',
    fullName: 'Venkata Satya Siva Karthikeya Pasala',
    contactNumber: '9676282359',
    design: 'I want a pant',
    colour: 'Blue',
    fabric: 'Linen',
    measurements: 'Not specified',
    embellishments: 'Not specified',
    status: 'In Review'
  }
];

let savedOrders = [
  {
    id: 'ORD-9999',
    orderNumber: '9999',
    customerName: 'Karthikeya',
    customerEmail: 'luckyoct16@gmail.com',
    customerPhone: '9676282359',
    product: 'Casual Dresses',
    status: 'Processing'
  }
];

let emailDispatched = null;

global.window = {
  fbDb: null,
  fbFns: null,
  prompt: () => 'luckyoct16@gmail.com',
  dispatchEvent: () => true
};

global.CustomEvent = class CustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
  }
};

global.document = {
  querySelectorAll: () => [],
  getElementById: () => null
};

global.alert = (msg) => {
  console.log('  📢 Alert called:', msg.replace(/\n/g, ' '));
};

global.fetch = async (url, options) => {
  if (url === '/api/customisation/order-email') {
    emailDispatched = JSON.parse(options.body);
    console.log('  📧 fetch called for /api/customisation/order-email with:', emailDispatched.to, 'Order #' + emailDispatched.orderNumber);
    return {
      json: async () => ({ success: true, method: 'direct', messageId: 'test-msg-123' })
    };
  }
  return { json: async () => ({}) };
};

// Evaluate the functions in a controlled scope
const fnScope = new Function(`
  let savedRequests = arguments[0];
  let savedOrders = arguments[1];
  let getAdminOrders = () => savedOrders;
  let saveAdminOrders = (o) => { savedOrders = o; };
  let getAdminCustomisations = () => savedRequests;
  let saveAdminCustomisations = (r) => { savedRequests = r; };
  let getDisplayOrderNumber = (o) => o.orderNumber || o.displayOrderNumber || '';
  let normalizeCustomisationStatus = (s) => s || 'In Review';
  let formatDynamicDeliveryDateRange = () => '16 Oct - 19 Oct 2026';
  let formatOrderDisplayDate = () => '12 October 2026';
  let getCustomerSession = () => null;
  let renderAdminOrders = () => {};
  let renderAdminCustomisation = () => {};
  let showCustomisationDetailsModal = () => {};

  ${scriptContent.slice(
    scriptContent.indexOf('function getCustomisationRequestNumber('),
    scriptContent.indexOf('window.getCustomisationRequestNumber = getCustomisationRequestNumber;') + 'window.getCustomisationRequestNumber = getCustomisationRequestNumber;'.length
  )}

  ${scriptContent.slice(
    scriptContent.indexOf('const activeOrderCreationLocks = new Set();'),
    scriptContent.indexOf('async function executeAdminOrderCancellation')
  )}

  return {
    commitAdminCustomisationStatusChange,
    autoCreateOrderAndNotifyFromCustomisation,
    getSavedRequests: () => savedRequests,
    getSavedOrders: () => savedOrders
  };
`);

const { commitAdminCustomisationStatusChange, getSavedRequests, getSavedOrders } = fnScope(savedRequests, savedOrders);

// Execute commitAdminCustomisationStatusChange for 7bDWegAmc2LMhZfPIaXj
console.log('\n▶️ Executing commitAdminCustomisationStatusChange("7bDWegAmc2LMhZfPIaXj", "Out for Delivery")...');
await commitAdminCustomisationStatusChange('7bDWegAmc2LMhZfPIaXj', 'Out for Delivery');

const finalReqs = getSavedRequests();
const finalOrders = getSavedOrders();
const targetReq = finalReqs.find(r => r.id === '7bDWegAmc2LMhZfPIaXj');

console.log('\n▶️ Validating results:');
console.log('  - Request status:', targetReq.status);
console.log('  - Request orderCreated:', targetReq.orderCreated);
console.log('  - Request orderNumber:', targetReq.orderNumber);
console.log('  - Request resolved email:', targetReq.email);
console.log('  - Total orders in Orders list:', finalOrders.length);
console.log('  - Top order:', finalOrders[0].orderNumber, finalOrders[0].productName, finalOrders[0].status, finalOrders[0].customerEmail);

assert.strictEqual(targetReq.status, 'Out for Delivery', 'Target request status should be "Out for Delivery"');
assert.strictEqual(targetReq.orderCreated, true, 'orderCreated should be true');
assert(targetReq.orderNumber && /^\d{4}$/.test(targetReq.orderNumber), 'orderNumber should be a 4-digit number');
assert.strictEqual(targetReq.email, 'luckyoct16@gmail.com', 'Resolved customer email should be luckyoct16@gmail.com');

assert.strictEqual(finalOrders[0].orderNumber, targetReq.orderNumber, 'Created order number matches');
assert.strictEqual(finalOrders[0].status, 'Out for Delivery', 'Created order status is "Out for Delivery"');
assert.strictEqual(finalOrders[0].paymentMethod, 'Cash on Delivery', 'Payment method is Cash on Delivery');
assert.strictEqual(finalOrders[0].customerEmail, 'luckyoct16@gmail.com', 'Created order email is luckyoct16@gmail.com');

assert(emailDispatched !== null, 'Email was dispatched');
assert.strictEqual(emailDispatched.to, 'luckyoct16@gmail.com', 'Email sent to luckyoct16@gmail.com');
assert.strictEqual(emailDispatched.orderNumber, targetReq.orderNumber, 'Email order number matches');

// Test Reversal: Switch from Out for Delivery to In Review
console.log('\n▶️ Testing status reversal to "In Progress"...');
await commitAdminCustomisationStatusChange('7bDWegAmc2LMhZfPIaXj', 'In Progress');
const reversedReq = getSavedRequests().find(r => r.id === '7bDWegAmc2LMhZfPIaXj');
const reversedOrders = getSavedOrders();
assert.strictEqual(reversedReq.status, 'In Progress');
assert.strictEqual(reversedReq.orderCreated, false);
assert(reversedReq.orderNumber && /^\d{4}$/.test(reversedReq.orderNumber), 'Maintains 4-digit number on reversal');
assert.strictEqual(reversedReq.orderNumber, targetReq.orderNumber, 'Reversed request preserves the exact same 4-digit number');
assert.strictEqual(reversedOrders.length, 1, 'Linked order removed on status reversal');
console.log('  ✅ Status reversed cleanly and order removed.');

// Test Re-creation: Switch back to Out for Delivery
console.log('\n▶️ Testing re-switching back to "Out for Delivery"...');
emailDispatched = null;
await commitAdminCustomisationStatusChange('7bDWegAmc2LMhZfPIaXj', 'Out for Delivery');
const reCreatedReq = getSavedRequests().find(r => r.id === '7bDWegAmc2LMhZfPIaXj');
const reCreatedOrders = getSavedOrders();
assert.strictEqual(reCreatedReq.status, 'Out for Delivery');
assert.strictEqual(reCreatedReq.orderCreated, true);
assert(reCreatedReq.orderNumber && /^\d{4}$/.test(reCreatedReq.orderNumber));
assert.strictEqual(reCreatedReq.orderNumber, targetReq.orderNumber, 'Re-created order has the exact same 4-digit number');
assert.strictEqual(reCreatedOrders.length, 2);
assert(emailDispatched !== null);
console.log('  ✅ Order re-created and email sent again on Out for Delivery!');

console.log('\n✅ ALL CUSTOMISATION ORDER & EMAIL TESTS PASSED!\n');
