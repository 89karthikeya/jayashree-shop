import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

console.log('🧪 Testing Complete Bidirectional Flow: Customisation -> Out for Delivery -> Orders -> Back to Customisation...');

let scriptContent = fs.readFileSync(path.resolve(__dirname, 'js/script.js'), 'utf8');

// Strip top-level import statements and export keywords for evaluation in new Function
scriptContent = scriptContent.replace(/import\s*\{[\s\S]*?\}\s*from\s*['"][^'"]+['"];?/g, '// [import stripped]');
scriptContent = scriptContent.replace(/import\s+.*?;\s*/g, '// [import stripped]');
scriptContent = scriptContent.replace(/^\s*export\s+/gm, '');

const mockImports = `
  let initializeApp = () => ({});
  let getFirestore = () => null;
  let getAuth = () => null;
  let collection = () => ({});
  let addDoc = async () => ({ id: 'mock' });
  let doc = () => ({});
  let setDoc = async () => {};
  let getDoc = async () => ({ exists: () => false });
  let getDocs = async () => ({ empty: true, forEach: () => {} });
  let updateDoc = async () => {};
  let deleteDoc = async () => {};
  let serverTimestamp = () => new Date().toISOString();
  let query = () => ({});
  let where = () => ({});
  let orderBy = () => ({});
  let onSnapshot = () => () => {};
  let writeBatch = () => ({ commit: async () => {} });
  let signInWithEmailAndPassword = async () => ({ user: {} });
  let createUserWithEmailAndPassword = async () => ({ user: {} });
  let signOut = async () => {};
  let onAuthStateChanged = () => () => {};
  let GoogleAuthProvider = class {};
  let OAuthProvider = class {};
  let signInWithPopup = async () => {};
  let signInWithRedirect = async () => {};
  let getRedirectResult = async () => null;
  let locationService = { getStates: () => [], getDistrictData: () => ({}) };
  let BRIDAL_CATEGORIES = [];
  let ETHNIC_CATEGORIES = [];
  let KIDS_CATEGORIES = [];
  let WESTERN_CATEGORIES = [];
  let WOMEN_CATEGORIES = [];
  let evaluateRuleChatbot = () => {};
  let resetConversationState = () => {};
  let getMergedCatalog = () => [];
  let getCustomCollections = () => ({});
  let getCatalogOverrides = () => ({});
  let getDeletedCollections = () => new Set();
  let markCollectionDeleted = () => {};
  let unmarkCollectionDeleted = () => {};
  let createNewCollection = () => {};
  let addStyleToCollection = () => {};
  let addOutfitToStyle = () => {};
  let deleteCollection = () => {};
  let deleteStyle = () => {};
  let deleteOutfit = () => {};
  let setupFirestoreCatalogListener = () => {};
  let slugify = (s) => s;
`;

let emailsSent = [];

let initialCustomisations = [
  {
    id: 'CUST-304',
    fullName: 'Kavitha Sundaram',
    contactNumber: '+91 98765 43210',
    email: 'kavitha.sundaram@example.com',
    colour: 'Deep Maroon with Antique Gold Zari',
    fabric: 'Velvet with Dupion Silk dupatta',
    design: 'Handcrafted lehenga with sweetheart neckline blouse',
    measurements: 'Bust: 36, Waist: 30, Hip: 39',
    embellishments: 'Heavy hand-embroidered zardozi work',
    status: 'In Review'
  }
];

let initialOrders = [
  {
    id: 'ORD-1051',
    orderNumber: '1051',
    customerName: 'Priya Sharma',
    customerEmail: 'priya.sharma@example.com',
    status: 'Processing'
  }
];

global.history = {
  replaceState: () => {},
  scrollRestoration: 'manual'
};

global.window = {
  fbDb: null,
  fbFns: null,
  fbAuth: null,
  history: global.history,
  location: { hash: '#/admin?tab=customisation' },
  dispatchEvent: () => true,
  addEventListener: () => {},
  scrollTo: () => {}
};
global.location = global.window.location;

global.CustomEvent = class CustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.detail = init.detail;
  }
};

global.sessionStorage = {
  store: { 'jayashree_admin_logged': 'true' },
  getItem: (k) => global.sessionStorage.store[k] || null,
  setItem: (k, v) => { global.sessionStorage.store[k] = String(v); },
  removeItem: (k) => { delete global.sessionStorage.store[k]; }
};

global.localStorage = {
  store: {
    'jayashree_orders_store': JSON.stringify(initialOrders),
    'jayashree_customisations_store': JSON.stringify(initialCustomisations)
  },
  getItem: (k) => global.localStorage.store[k] || null,
  setItem: (k, v) => { global.localStorage.store[k] = String(v); },
  removeItem: (k) => { delete global.localStorage.store[k]; }
};

const mockEl = {
  classList: { toggle: () => {}, add: () => {}, remove: () => {}, contains: () => false },
  setAttribute: () => {},
  removeAttribute: () => {},
  getAttribute: () => null,
  addEventListener: () => {},
  querySelector: () => mockEl,
  querySelectorAll: () => [],
  options: [],
  style: {}
};

let customisationContentHtml = '';
const custContainerMock = {
  ...mockEl,
  set innerHTML(val) { customisationContentHtml = val; },
  get innerHTML() { return customisationContentHtml; }
};

global.document = {
  getElementById: (id) => {
    if (id === 'adminModalOverlay') return { ...mockEl, style: { display: 'none' } };
    if (id === 'adminCustomisationContent') return custContainerMock;
    return mockEl;
  },
  querySelector: () => mockEl,
  querySelectorAll: () => [],
  addEventListener: () => {}
};

global.fetch = async (url, opts) => {
  if (url === '/api/customisation/order-email') {
    const body = JSON.parse(opts.body);
    emailsSent.push(body);
    return { json: async () => ({ success: true, messageId: 'msg-123' }) };
  }
  return { json: async () => ({}) };
};

// Execute script
const fnEnv = new Function(`
  ${mockImports}
  ${scriptContent}

  return {
    handleAdminCustomisationStatusChange: window.handleAdminCustomisationStatusChange,
    handleSendOrderBackToCustomisation: window.handleSendOrderBackToCustomisation,
    handleAdminOrderStatusChange: window.handleAdminOrderStatusChange,
    getCustomisationRequestNumber: window.getCustomisationRequestNumber,
    renderAdminCustomisation: renderAdminCustomisation,
    switchAdminTab: window.switchAdminTab,
    getAdminOrders: getAdminOrders,
    getAdminCustomisations: getAdminCustomisations,
    getCurrentAdminTab: () => currentAdminTab
  };
`);

const ctx = fnEnv();

// Step 1: Initial state
const req = ctx.getAdminCustomisations()[0];
const initialFourDigit = ctx.getCustomisationRequestNumber(req);
console.log('▶️ Step 1: Initial customisation request has 4-digit number:', initialFourDigit);
assert(/^\d{4}$/.test(initialFourDigit), 'Request number must be 4 digits');

// Render initial customisation UI
ctx.renderAdminCustomisation();
assert(customisationContentHtml.includes('CUST-304'), 'Initial Customisation view must display CUST-304');
console.log('  ✅ Initial Customisation section displays request CUST-304');

// Step 2: Select 'Out for Delivery' in Customisation section
console.log('\n▶️ Step 2: Admin selects "Out for Delivery" on request CUST-304...');
await ctx.handleAdminCustomisationStatusChange('CUST-304', 'Out for Delivery');

// Verify tab DID NOT switch to orders (screen remains on what admin selected: customisation)
console.log('  Current Admin Tab after status change:', ctx.getCurrentAdminTab());
assert.strictEqual(ctx.getCurrentAdminTab(), 'customisation', 'Screen must remain on Customisation tab (must not switch to orders)');

// Verify request IS REMOVED from the Customisation section!
assert(!customisationContentHtml.includes('CUST-304'), 'Request must be REMOVED from Customisation section when Out for Delivery is selected');
assert(customisationContentHtml.includes('0 Requests'), 'Customisation section must display 0 Requests after removal');
console.log('  ✅ Request CUST-304 REMOVED from Customisation section (0 Requests displayed)');

// Verify order created in orders list
const ordersAfter = ctx.getAdminOrders();
console.log('  Orders in list:', ordersAfter.length);
const createdOrder = ordersAfter.find(o => o.orderNumber === initialFourDigit || o.id === 'ORD-' + initialFourDigit);
assert(createdOrder, 'Created order must exist in Orders list with 4-digit number');
assert.strictEqual(createdOrder.orderNumber, initialFourDigit, 'Order number must match initial 4-digit request number');
assert.strictEqual(createdOrder.status, 'Out for Delivery', 'Order status must be Out for Delivery');
assert(createdOrder.isCustomOrder, 'Order must be flagged as custom order');

// Step 3: Verify email was sent
console.log('\n▶️ Step 3: Checking email notification...');
assert.strictEqual(emailsSent.length, 1, 'Email notification must be dispatched');
assert.strictEqual(emailsSent[0].orderNumber, initialFourDigit, 'Email order number matches 4-digit number');
console.log('  ✅ Email sent to:', emailsSent[0].to, 'for Order #' + emailsSent[0].orderNumber);

// Step 4: Admin views Orders section and clicks "Back to Customisation" button
console.log('\n▶️ Step 4: Admin views Orders section and clicks "Back to Customisation" button on order...');
ctx.switchAdminTab('orders');
assert.strictEqual(ctx.getCurrentAdminTab(), 'orders', 'Admin is viewing Orders tab');

await ctx.handleSendOrderBackToCustomisation(createdOrder.id);

// Verify screen remains in Orders section (does NOT jump to Customisation)
console.log('  Current Admin Tab after Back to Customisation:', ctx.getCurrentAdminTab());
assert.strictEqual(ctx.getCurrentAdminTab(), 'orders', 'Screen must remain in Orders tab (must not change to customisation)');

// Verify order is removed from orders list
const ordersAfterBack = ctx.getAdminOrders();
const orderStillThere = ordersAfterBack.find(o => o.orderNumber === initialFourDigit || o.id === 'ORD-' + initialFourDigit);
assert(!orderStillThere, 'Order must be removed from Orders list');
console.log('  ✅ Order removed from Orders section. Remaining orders in list:', ordersAfterBack.length);

// Verify customisation request is restored in the Customisation section when viewed!
ctx.switchAdminTab('customisation');
assert(customisationContentHtml.includes('CUST-304'), 'Request must be RESTORED to Customisation section');
assert(customisationContentHtml.includes('1 Request'), 'Customisation section must display 1 Request');
console.log('  ✅ Request CUST-304 RESTORED in Customisation section');

const reqAfterBack = ctx.getAdminCustomisations().find(r => r.id === 'CUST-304');
assert(reqAfterBack, 'Customisation request must still exist');
assert.strictEqual(reqAfterBack.status, 'In Progress', 'Customisation request status must be In Progress');
assert.strictEqual(reqAfterBack.orderCreated, false, 'orderCreated flag must be reset to false');
assert.strictEqual(reqAfterBack.requestNumber, initialFourDigit, 'Request number must remain identical 4-digit number');
console.log('  ✅ Customisation request restored as "In Progress" with persistent 4-digit number:', reqAfterBack.requestNumber);

// Step 5: Round-trip test: Select "Out for Delivery" again on the same request
console.log('\n▶️ Step 5: Round-trip: Selecting "Out for Delivery" AGAIN on CUST-304...');
await ctx.handleAdminCustomisationStatusChange('CUST-304', 'Out for Delivery');

assert.strictEqual(ctx.getCurrentAdminTab(), 'customisation', 'Screen must remain on customisation tab');
assert(!customisationContentHtml.includes('CUST-304'), 'Request must be REMOVED from Customisation section again');
const ordersRoundTrip = ctx.getAdminOrders();
const reCreatedOrder = ordersRoundTrip.find(o => o.orderNumber === initialFourDigit);
assert(reCreatedOrder, 'Re-created order must exist in Orders list');
assert.strictEqual(reCreatedOrder.orderNumber, initialFourDigit, 'Must have the exact same 4-digit number across cycles');
console.log('  ✅ Re-created order in Orders list with identical 4-digit number:', reCreatedOrder.orderNumber);
console.log('  ✅ Request REMOVED from Customisation section again');

console.log('\n================================================================');
console.log('🎉 100% SUCCESS: All round-trip and edge-case requirements verified!');
console.log('================================================================\n');
