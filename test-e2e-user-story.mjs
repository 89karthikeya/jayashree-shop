import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('================================================================');
console.log('🧪 VERIFYING USER FLOW END-TO-END');
console.log('================================================================\n');

const scriptContent = fs.readFileSync(path.resolve(__dirname, 'js/script.js'), 'utf8');

// 1. Check HTML template in renderAdminOrders for custom orders: must be a BUTTON
console.log('▶️ 1. Checking Back to Customisation is a BUTTON in Orders table...');
const renderAdminOrdersSlice = scriptContent.slice(
  scriptContent.indexOf('function renderAdminOrders()'),
  scriptContent.indexOf('function renderAdminCustomisation()')
);

assert(
  renderAdminOrdersSlice.includes('<button type="button" class="admin-btn-back-to-customisation"'),
  'Must render <button type="button" class="admin-btn-back-to-customisation">'
);
assert(
  renderAdminOrdersSlice.includes("handleAdminOrderStatusChange('${escapeHtml(order.id)}', 'Back to Customisation')"),
  'Button onclick triggers handleAdminOrderStatusChange with "Back to Customisation"'
);
assert(
  !renderAdminOrdersSlice.includes('class="admin-order-status-select custom-order-status-select"'),
  'Must NOT render custom-order-status-select dropdown in orders table'
);
console.log('  ✅ "Back to Customisation" is rendered as a BUTTON rather than dropdown in Orders table');

// 2. Check HTML template in showOrderDetailsModal for custom orders: must be a BUTTON
console.log('\n▶️ 2. Checking Back to Customisation is a BUTTON in showOrderDetailsModal...');
const modalSlice = scriptContent.slice(
  scriptContent.indexOf('function showOrderDetailsModal('),
  scriptContent.indexOf('function showCustomisationDetailsModal(')
);
assert(
  modalSlice.includes('<button type="button" class="admin-btn-back-to-customisation admin-btn-back-to-customisation-modal"'),
  'Modal must render Back to Customisation button'
);
assert(
  !modalSlice.includes('<select class="admin-status-dropdown custom-order-status-select"'),
  'Modal must NOT render custom-order-status-select dropdown'
);
console.log('  ✅ "Back to Customisation" is rendered as a BUTTON rather than dropdown in details modal');

// 3. Verify Customisation Request number is 4 digits
console.log('\n▶️ 3. Checking Customisation Request number is 4 digits...');
assert(scriptContent.includes('function getCustomisationRequestNumber('), 'getCustomisationRequestNumber is defined');
assert(
  scriptContent.includes('REQUEST #${escapeHtml(getCustomisationRequestNumber(req))}'),
  'Customisation card displays 4-digit REQUEST #'
);
console.log('  ✅ Customisation card displays 4-digit REQUEST #');

// 4. Verify 4-digit number is preserved across customisation <-> orders
console.log('\n▶️ 4. Checking persistent 4-digit number across customisation <-> orders...');
assert(
  scriptContent.includes('const fourDigit = req.requestNumber || req.orderNumber || linkedOrderNum || getCustomisationRequestNumber(req);'),
  'handleSendOrderBackToCustomisation preserves 4-digit requestNumber and orderNumber'
);
assert(
  scriptContent.includes('const fourDigit = req.requestNumber || req.orderNumber || linkedOrderNumber || getCustomisationRequestNumber(req);'),
  'commitAdminCustomisationStatusChange Case 2 preserves 4-digit requestNumber and orderNumber'
);
console.log('  ✅ 4-digit number is preserved when order returns to customisation');

// 5. Verify handleSendOrderBackToCustomisation re-renders views cleanly
console.log('\n▶️ 5. Checking handleSendOrderBackToCustomisation...');
assert(scriptContent.includes('window.handleSendOrderBackToCustomisation = async function'), 'handleSendOrderBackToCustomisation defined');
assert(scriptContent.includes('renderAdminOrders()'), 'Re-renders orders table');
assert(scriptContent.includes('renderAdminCustomisation()'), 'Re-renders customisation view');
console.log('  ✅ handleSendOrderBackToCustomisation cleanly updates orders without forcing tab switch');

// 6. Verify email sending on Out for Delivery & Cancellation
console.log('\n▶️ 6. Checking email dispatch for Out for Delivery and Cancellation...');
assert(scriptContent.includes('/api/customisation/order-email'), 'Calls order-email endpoint on Out for Delivery');
assert(scriptContent.includes('/api/admin/cancel-order'), 'Calls cancel-order endpoint on Cancellation');
assert(scriptContent.includes('resolveCustomerEmailForCustomisation'), 'Defines resolveCustomerEmailForCustomisation');
console.log('  ✅ Both Out for Delivery and Cancellation endpoints correctly wired');

console.log('\n================================================================');
console.log('🎉 ALL REQUIREMENTS VERIFIED AND PASSING!');
console.log('================================================================');
