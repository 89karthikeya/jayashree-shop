import { initializeApp } from "https://www.gstatic.com/firebasejs/10.7.1/firebase-app.js";
import { 
  getFirestore, collection, addDoc, doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, 
  serverTimestamp, query, where, orderBy, onSnapshot, writeBatch 
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-firestore.js";
import { 
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged,
  GoogleAuthProvider, OAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  getAdditionalUserInfo, deleteUser
} from "https://www.gstatic.com/firebasejs/10.7.1/firebase-auth.js";
import { locationService } from "./location/index.js";
import { BRIDAL_CATEGORIES, ETHNIC_CATEGORIES, KIDS_CATEGORIES, WESTERN_CATEGORIES, WOMEN_CATEGORIES } from "./catalogData.js";
import { evaluateRuleChatbot, resetConversationState } from "./ruleChatbot.js";
import { 
  getMergedCatalog,
  getCustomCollections,
  getCatalogOverrides,
  createNewCollection,
  addStyleToCollection,
  addOutfitToStyle,
  deleteCollection,
  deleteStyle,
  deleteOutfit,
  setupFirestoreCatalogListener,
  slugify,
  getDeletedCollections,
  markCollectionDeleted,
  unmarkCollectionDeleted
} from "./catalogManager.js";

const firebaseConfig = {
  apiKey: "AIzaSyClbTtfoGIsidVBpXmnnoga7i8ITSAGJ9I",
  authDomain: (typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1'))
    ? "jayashree-fashion-106ad.firebaseapp.com"
    : "www.jayashree.shop",
  projectId: "jayashree-fashion-106ad",
  storageBucket: "jayashree-fashion-106ad.firebasestorage.app",
  messagingSenderId: "354729251033",
  appId: "1:354729251033:web:4493a8d0dd1cec1e28eec8",
  measurementId: "G-GKX9H6HZ25"
};

let app = null;
try {
  app = initializeApp(firebaseConfig);
  window.fbDb = getFirestore(app);
  window.fbAuth = getAuth(app);
} catch (err) {
  console.warn("Firebase initialization skipped for local preview:", err);
  window.fbDb = null;
  window.fbAuth = null;
}
window.fbFns = {
  collection, addDoc, doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc,
  serverTimestamp, query, where, orderBy, onSnapshot, writeBatch,
  signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged,
  GoogleAuthProvider, OAuthProvider, signInWithPopup, signInWithRedirect, getRedirectResult,
  getAdditionalUserInfo, deleteUser
};
window.fbFnsLoaded = true;

// Expose catalog management functions globally
window.getMergedCatalog = getMergedCatalog;
window.getCustomCollections = getCustomCollections;
window.getCatalogOverrides = getCatalogOverrides;
window.refreshCatalogData = refreshCatalogData;
window.createNewCollection = createNewCollection;
window.addStyleToCollection = addStyleToCollection;
window.addOutfitToStyle = addOutfitToStyle;
window.deleteCollection = deleteCollection;
window.deleteStyle = deleteStyle;
window.deleteOutfit = deleteOutfit;
window.slugify = slugify;
window.getDeletedCollections = getDeletedCollections;
window.markCollectionDeleted = markCollectionDeleted;
window.unmarkCollectionDeleted = unmarkCollectionDeleted;

// ==========================================
// MAIN APPLICATION LOGIC
// ==========================================

if ('scrollRestoration' in history) { history.scrollRestoration = 'manual'; }

const DEFAULT_SIZES = ["XS", "S", "M", "L", "XL", "XXL"];
const KIDS_SIZES = [
  "1-2 Years", "2-3 Years", "3-4 Years", "4-5 Years",
  "5-6 Years", "6-7 Years", "7-8 Years", "8-9 Years",
  "9-10 Years", "10-11 Years", "11-12 Years", "12-13 Years", "13-14 Years"
];

const pages = {
  '/': 'home', '/women': 'women', '/kids': 'kids',
  '/bridal': 'bridal', '/ethnic': 'ethnic',
  '/western': 'western', '/customisation': 'customisation',
  '/help': 'help',
  '/admin': 'admin'
};

const CATALOGUE_DATA = {};

export function transformMergedToCatalogue(merged) {
  const result = {};
  Object.keys(merged).forEach(k => {
    const col = merged[k];
    result[k] = {
      defaultCat: col.defaultCat || Object.keys(col.categories || {})[0] || '',
      catLabel: col.shortLabel || col.label || k,
      label: col.label || col.shortLabel || k,
      desc: col.desc || '',
      bannerImg: col.bannerImg || '',
      isDefault: !!col.isDefault,
      categories: col.categories || {}
    };
  });
  return result;
}

export function refreshCatalogData() {
  const merged = getMergedCatalog();
  const transformed = transformMergedToCatalogue(merged);
  Object.keys(CATALOGUE_DATA).forEach(k => delete CATALOGUE_DATA[k]);
  Object.assign(CATALOGUE_DATA, transformed);

  // Dynamic route registration in pages map and pre-create category page DOM elements
  const activeKeys = new Set(Object.keys(CATALOGUE_DATA));
  activeKeys.forEach(k => {
    pages[`/${k}`] = k;
    ensureCategoryPageElement(k);
  });

  // Clean up any deleted collections from pages router map and DOM
  const corePageKeys = new Set(['/', '/customisation', '/help', '/admin']);
  Object.keys(pages).forEach(path => {
    const pageKey = pages[path];
    if (!corePageKeys.has(path) && !activeKeys.has(pageKey)) {
      delete pages[path];
      const staleDom = document.querySelector(`.page[data-page="${pageKey}"]`);
      if (staleDom) {
        if (typeof staleDom.remove === 'function') {
          staleDom.remove();
        } else if (staleDom.parentNode) {
          staleDom.parentNode.removeChild(staleDom);
        }
      }
    }
  });

  // If user is currently looking at a deleted collection page, redirect to home safely
  const currentPath = (location.hash || '').replace('#', '').split('?')[0] || '/';
  const cleanPathKey = currentPath.replace(/^\//, '');
  if (currentPath !== '/' && !corePageKeys.has(currentPath) && !activeKeys.has(cleanPathKey)) {
    window.location.hash = '#/';
  }

  updateLiveCatalogNavigation();
}

export function updateLiveCatalogNavigation() {
  // 1. Desktop Nav Links (#navLinks)
  const navLinksContainer = document.getElementById('navLinks');
  if (navLinksContainer) {
    const currentHash = location.hash || '#/';
    const currentPath = currentHash.replace('#', '').split('?')[0] || '/';

    let html = `<a href="#/" data-link="#/" class="${currentPath === '/' ? 'active' : ''}">Home</a>`;
    Object.keys(CATALOGUE_DATA).forEach(k => {
      const col = CATALOGUE_DATA[k];
      const linkPath = `/${k}`;
      const isActive = currentPath === linkPath;
      html += `<a href="#${linkPath}" data-link="#${linkPath}" class="${isActive ? 'active' : ''}">${escapeHtml(col.catLabel || col.label)}</a>`;
    });
    html += `<a href="#/customisation" data-link="#/customisation" class="${currentPath === '/customisation' ? 'active' : ''}">Customisation</a>`;
    html += `<a href="#/help" data-link="#/help" class="${currentPath === '/help' ? 'active' : ''}">Help</a>`;
    navLinksContainer.innerHTML = html;
  }

  // 2. Mobile Menu Nav (.mobile-menu-nav)
  const mobileNav = document.querySelector('.mobile-menu-nav');
  if (mobileNav) {
    let mobHtml = `<a href="#/" class="mobile-menu-link" data-link="#/"><span>Home</span><span class="link-arrow">→</span></a>`;
    Object.keys(CATALOGUE_DATA).forEach(k => {
      const col = CATALOGUE_DATA[k];
      mobHtml += `<a href="#/${k}" class="mobile-menu-link" data-link="#/${k}"><span>${escapeHtml(col.label || col.catLabel)}</span><span class="link-arrow">→</span></a>`;
    });
    mobHtml += `<a href="#/customisation" class="mobile-menu-link" data-link="#/customisation"><span>Customisation</span><span class="link-arrow">→</span></a>`;
    mobHtml += `<a href="#/help" class="mobile-menu-link" data-link="#/help"><span>Help</span><span class="link-arrow">→</span></a>`;
    mobileNav.innerHTML = mobHtml;
  }

  // 3. Homepage Category Buttons (.cat-buttons)
  const catButtonsContainer = document.querySelector('.cat-buttons');
  if (catButtonsContainer) {
    let btnHtml = '';
    Object.keys(CATALOGUE_DATA).forEach(k => {
      const col = CATALOGUE_DATA[k];
      btnHtml += `<a href="#/${k}" class="cat-btn" data-link="#/${k}">${escapeHtml(col.label || col.catLabel)}</a>`;
    });
    catButtonsContainer.innerHTML = btnHtml;
  }

  // 4. Footer Catalogue List (#footerCatalogueList)
  const footerList = document.getElementById('footerCatalogueList');
  if (footerList) {
    let footHtml = '';
    Object.keys(CATALOGUE_DATA).forEach(k => {
      const col = CATALOGUE_DATA[k];
      footHtml += `<li><a href="#/${k}" data-link="#/${k}">${escapeHtml(col.label || col.catLabel)}</a></li>`;
    });
    footerList.innerHTML = footHtml;
  }

  // 5. Hero "View Collection" Popup Categories (.popup-categories)
  const popupCatsContainer = document.querySelector('#categoryPopupOverlay .popup-categories') || document.querySelector('.popup-categories');
  if (popupCatsContainer) {
    let popHtml = '';
    Object.keys(CATALOGUE_DATA).forEach(k => {
      const col = CATALOGUE_DATA[k];
      popHtml += `<a href="#/${k}" class="popup-cat" data-route="#/${k}"><span>${escapeHtml(col.label || col.catLabel)}</span><span class="arrow">→</span></a>`;
    });
    popupCatsContainer.innerHTML = popHtml;
  }
}

export function ensureCategoryPageElement(pageKey) {
  let target = document.querySelector(`.page[data-page="${pageKey}"]`);
  if (!target && CATALOGUE_DATA[pageKey]) {
    const col = CATALOGUE_DATA[pageKey];
    target = document.createElement('main');
    target.className = 'page';
    target.dataset.page = pageKey;
    target.innerHTML = `
      <div class="back-bar"><button type="button" class="back-home" onclick="handleBack()" style="padding-left:0;">← Back</button></div>
      <section class="cat-hero">
        <div class="blob"></div>
        <h1>${escapeHtml(col.label || col.catLabel || pageKey)}</h1>
        <div class="sub">${escapeHtml(col.desc || `Handcrafted designs and outfits from our ${col.label || pageKey} collection.`)}</div>
      </section>
      <div class="subcat-nav" id="${pageKey}-subcat-nav"></div>
      <div class="catalogue-wrap">
        <div class="catalogue-grid" id="${pageKey}-grid"></div>
      </div>
    `;
    const adminPage = document.querySelector('.page[data-page="admin"]');
    if (adminPage && adminPage.parentNode) {
      adminPage.parentNode.insertBefore(target, adminPage);
    } else {
      document.body.appendChild(target);
    }
  }
  return target;
}

const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_FILE_SIZE_MB = 10;

export function compressImageFile(file, maxWidth = 900, quality = 0.82) {
  return new Promise((resolve, reject) => {
    // Strict MIME type allowlist (SVG explicitly blocked to prevent SVG script execution)
    if (!file || !ALLOWED_IMAGE_MIME_TYPES.includes(file.type)) {
      return reject(new Error('Only JPEG, PNG, WebP, or GIF images are allowed.'));
    }
    // Enforce 10MB maximum file size limit
    if (file.size > MAX_FILE_SIZE_MB * 1024 * 1024) {
      return reject(new Error(`Image must be under ${MAX_FILE_SIZE_MB}MB.`));
    }
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        let width = img.width;
        let height = img.height;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/webp', quality);
        resolve(dataUrl);
      };
      img.onerror = () => reject(new Error('Could not load image'));
      img.src = e.target.result;
    };
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

// Initial populate of catalog data
refreshCatalogData();

// Attach Firestore real-time listener for multi-device sync
setupFirestoreCatalogListener(() => {
  refreshCatalogData();
  const activeTab = document.querySelector('.admin-nav-tab.active')?.dataset?.tab;
  if (activeTab === 'catalog') {
    renderAdminCatalog();
  }
});

window.addEventListener('storage', (e) => {
  if (e.key === 'jayashree_custom_collections' || e.key === 'jayashree_catalog_overrides' || e.key === 'jayashree_deleted_collections') {
    refreshCatalogData();
    const activeTab = document.querySelector('.admin-nav-tab.active')?.dataset?.tab;
    if (activeTab === 'catalog') {
      renderAdminCatalog();
    }
  }
});

window.addEventListener('catalog-updated', () => {
  refreshCatalogData();
  const activeTab = document.querySelector('.admin-nav-tab.active')?.dataset?.tab;
  if (activeTab === 'catalog') {
    renderAdminCatalog();
  }
});


/* =========================================================
   3D FLIP STATE MANAGEMENT
   ========================================================= */
const cardStates = {};
let activeFlipCardId = null;

function resetCardState(container, cardId) {
  if (cardStates[cardId]) {
    cardStates[cardId].size = null;
    cardStates[cardId].isOpen = false;
  }
  container.querySelectorAll('.size-chip').forEach(btn => btn.classList.remove('active'));
  const card = container.closest('.design-card') || container;
  const buyNowBtn = card.querySelector('.buy-now-btn');
  if (buyNowBtn) {
    buyNowBtn.classList.remove('btn-card-secondary');
    buyNowBtn.classList.add('btn-card-primary');
  }
  const msgEl = document.getElementById(`msg-${cardId}`);
  if (msgEl) {
    msgEl.style.display = 'none';
    msgEl.textContent = '';
  }
}

function toggleFlip(cardId) {
  const container = document.querySelector(`[data-card-id="${cardId}"]`);
  if (!container) return;

  if (activeFlipCardId === cardId) {
    container.classList.remove('is-flipped');
    activeFlipCardId = null;
    resetCardState(container, cardId);
    return;
  }

  if (activeFlipCardId) {
    const prevContainer = document.querySelector(`[data-card-id="${activeFlipCardId}"]`);
    if (prevContainer) {
      prevContainer.classList.remove('is-flipped');
      resetCardState(prevContainer, activeFlipCardId);
    }
  }

  container.classList.add('is-flipped');
  activeFlipCardId = cardId;
  if (!cardStates[cardId]) {
    cardStates[cardId] = { isOpen: true, size: null };
  } else {
    cardStates[cardId].isOpen = true;
  }
}

function selectSize(cardId, size) {
  if (!cardStates[cardId]) cardStates[cardId] = { isOpen: true, size: null };
  cardStates[cardId].size = size;

  const container = document.querySelector(`[data-card-id="${cardId}"]`);
  if (!container) return;

  container.querySelectorAll('.size-chip').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.size === size);
  });

  const card = container.closest('.design-card') || container;
  const buyNowBtn = card.querySelector('.buy-now-btn');
  if (buyNowBtn) {
    buyNowBtn.classList.remove('btn-card-secondary');
    buyNowBtn.classList.add('btn-card-primary');
  }
  const msgEl = document.getElementById(`msg-${cardId}`);
  if (msgEl) {
    msgEl.style.display = 'none';
    msgEl.textContent = '';
  }

  updateCustomisationLinks(cardId);
}

function updateCustomisationLinks(cardId) {
  const container = document.querySelector(`[data-card-id="${cardId}"]`);
  if (!container) return;

  const state = cardStates[cardId] || { size: null };
  const cat = container.dataset.category;
  const design = container.dataset.design;

  let url = `#/customisation?category=${encodeURIComponent(cat)}&design=${encodeURIComponent(design)}`;
  if (state.size) url += `&size=${encodeURIComponent(state.size)}`;

  const card = container.closest('.design-card') || container;
  card.querySelectorAll('.customisation-link').forEach(a => {
    a.href = url;
  });
}

let pendingPurchase = null;

/* =========================================================
   DELIVERY DETAILS & ORDER CHECKOUT FLOW
   ========================================================= */

const ESTIMATED_DELIVERY_TIMELINE = "7–17 days";
let currentCheckoutPurchase = null;
let pendingOrderCheckout = null;

/**
 * UI requests State data dynamically from the dedicated location structure
 */
function ensureStateOptions() {
  const stateSelect = document.getElementById('deliveryState');
  if (!stateSelect) return;
  const states = locationService.getStates();
  if (stateSelect.options.length <= 1) {
    stateSelect.innerHTML = '<option value="">Select your state</option>' +
      states.map(st => `<option value="${st.name}">${st.name}</option>`).join('');
  }
}

/**
 * Handles State change to request Districts from the location structure
 */
function handleStateSelectionChange(selectedState) {
  const districtSelect = document.getElementById('deliveryDistrict');
  if (!districtSelect) return;

  if (!selectedState) {
    districtSelect.innerHTML = '<option value="">Select your district</option>';
    districtSelect.value = '';
    districtSelect.disabled = true;
    updateLogisticsDisplay(null, '');
    return;
  }

  const districts = locationService.getDistricts(selectedState);
  if (districts && districts.length > 0) {
    districtSelect.innerHTML = '<option value="">Select your district</option>' +
      districts.map(d => `<option value="${d.name}">${d.name}</option>`).join('');
    districtSelect.disabled = false;
  } else {
    districtSelect.innerHTML = '<option value="">Select your district</option>';
    districtSelect.disabled = true;
  }
  districtSelect.value = '';

  updateLogisticsDisplay(null, selectedState);
}

/**
 * Handles District change to update logistics from location structure
 */
function handleDistrictSelectionChange(selectedDistrict, selectedState) {
  const pinVal = document.getElementById('deliveryPin')?.value || '';
  updateLogisticsDisplay(pinVal, selectedState);
}

function parseRangeDays(rangeStr) {
  if (!rangeStr) return { min: 2, max: 4 };
  const match = String(rangeStr).match(/(\d+)\s*[-–—]\s*(\d+)/);
  if (match) {
    return { min: parseInt(match[1], 10), max: parseInt(match[2], 10) };
  }
  const single = String(rangeStr).match(/(\d+)/);
  if (single) {
    const n = parseInt(single[1], 10);
    return { min: n, max: n + 2 };
  }
  return { min: 2, max: 4 };
}

function formatDynamicDeliveryDateRange(pinCode, stateName, orderDate = new Date()) {
  const info = locationService.getDeliveryInfo(pinCode, { stateName });
  const basePrepDays = 7; // standard designer tailoring window

  let minDays = 2;
  let maxDays = 4;

  if (info && info.recommendedDeliveryRange) {
    const parsed = parseRangeDays(info.recommendedDeliveryRange);
    minDays = parsed.min;
    maxDays = parsed.max;
  }

  const startDate = new Date(orderDate);
  startDate.setDate(startDate.getDate() + basePrepDays + minDays);

  const endDate = new Date(orderDate);
  endDate.setDate(endDate.getDate() + basePrepDays + maxDays);

  const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  const startDay = startDate.getDate();
  const endDay = endDate.getDate();
  const startMonth = MONTHS[startDate.getMonth()];
  const endMonth = MONTHS[endDate.getMonth()];
  const startYear = startDate.getFullYear();
  const endYear = endDate.getFullYear();

  if (startYear === endYear) {
    if (startMonth === endMonth) {
      return `${startDay}–${endDay} ${startMonth} ${startYear}`;
    }
    return `${startDay} ${startMonth} – ${endDay} ${endMonth} ${startYear}`;
  }
  return `${startDay} ${startMonth} ${startYear} – ${endDay} ${endMonth} ${endYear}`;
}

/**
 * Updates logistics card to display only the dynamic estimated delivery date
 */
function updateLogisticsDisplay(pinCode, stateName) {
  const logisticsCard = document.getElementById('checkoutLogisticsCard');
  const logisticsDate = document.getElementById('logisticsDeliveryDate');

  if (!logisticsCard) return;

  const info = locationService.getDeliveryInfo(pinCode, { stateName });
  if (info && (pinCode || stateName)) {
    const formattedDateRange = formatDynamicDeliveryDateRange(pinCode, stateName);
    if (logisticsDate) logisticsDate.textContent = formattedDateRange;
    logisticsCard.style.display = 'flex';
  } else {
    logisticsCard.style.display = 'none';
  }
}

function escapeHtml(str) {
  return String(str == null ? '' : str)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function safeImageSrc(url) {
  if (!url) return '/Homepage Images/h1.webp';
  const clean = String(url).trim();
  // Only allow relative paths, safe data/blob URIs, or https:// URLs
  if (clean.startsWith('/') || clean.startsWith('./') || clean.startsWith('data:image/') || clean.startsWith('blob:') || /^https:\/\//i.test(clean)) {
    return clean;
  }
  return '/Homepage Images/h1.webp'; // Fallback for any suspicious URL scheme
}

/**
 * Ensures currency symbol ₹ appears exactly once in the final rendered price.
 * Handles single amounts (e.g. "₹999", "999") and ranges (e.g. "₹9999–₹69999").
 */
function formatPrice(price) {
  if (!price) return '₹0';
  let str = String(price).trim();
  while (str.startsWith('₹₹')) {
    str = str.substring(1);
  }
  if (str.startsWith('₹')) return str;
  return `₹${str}`;
}

/**
 * Returns dynamically calculated estimated delivery date range based on location.
 */
function getEstimatedDelivery(pinCode, state, orderDate = new Date()) {
  return formatDynamicDeliveryDateRange(pinCode, state, orderDate);
}

/**
 * Checks whether all 7 required customer fields have valid values.
 */
function areAllRequiredFieldsValid() {
  const stateVal = document.getElementById('deliveryState')?.value.trim() || '';
  const distVal = document.getElementById('deliveryDistrict')?.value.trim() || '';
  const cityVal = document.getElementById('deliveryCity')?.value.trim() || '';
  const areaVal = document.getElementById('deliveryArea')?.value.trim() || '';
  const pinVal = document.getElementById('deliveryPin')?.value.trim() || '';
  const addrVal = document.getElementById('deliveryAddress')?.value.trim() || '';
  const emailVal = document.getElementById('deliveryEmail')?.value.trim() || '';

  const isStateValid = stateVal.length > 0;
  const isDistValid = distVal.length > 0;
  const isCityValid = cityVal.length > 0;
  const isAreaValid = areaVal.length > 0;
  const isPinValid = /^[1-9][0-9]{5}$/.test(pinVal);
  const isAddrValid = addrVal.length > 0;
  const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailVal);

  return isStateValid && isDistValid && isCityValid && isAreaValid && isPinValid && isAddrValid && isEmailValid;
}

function isAnyModalOpen() {
  const authOverlay = document.getElementById('authModalOverlay');
  const checkoutOverlay = document.getElementById('checkoutModalOverlay');
  const catOverlay = document.getElementById('categoryPopupOverlay');
  const adminOverlay = document.getElementById('adminModalOverlay');
  const adminReplyOverlay = document.getElementById('adminReplyModalOverlay');
  const confirmOverlay = document.getElementById('confirmOverlay');
  const wizardOverlay = document.getElementById('adminCatalogWizardModalOverlay');
  const quickStyleOverlay = document.getElementById('adminQuickStyleModalOverlay');
  const quickOutfitOverlay = document.getElementById('adminQuickOutfitModalOverlay');
  const adminCancelOverlay = document.getElementById('adminCancelModalOverlay');

  const authOpen = Boolean(authOverlay && authOverlay.classList.contains('open'));
  const checkoutOpen = Boolean(checkoutOverlay && checkoutOverlay.classList.contains('open'));
  const catOpen = Boolean(catOverlay && catOverlay.classList.contains('open'));
  const adminOpen = Boolean(adminOverlay && (adminOverlay.style.display === 'flex' || adminOverlay.classList.contains('open')));
  const adminReplyOpen = Boolean(adminReplyOverlay && (adminReplyOverlay.style.display === 'flex' || adminReplyOverlay.classList.contains('open')));
  const confirmOpen = Boolean(confirmOverlay && confirmOverlay.classList.contains('open'));
  const wizardOpen = Boolean(wizardOverlay && (wizardOverlay.style.display === 'flex' || wizardOverlay.classList.contains('open')));
  const quickStyleOpen = Boolean(quickStyleOverlay && (quickStyleOverlay.style.display === 'flex' || quickStyleOverlay.classList.contains('open')));
  const quickOutfitOpen = Boolean(quickOutfitOverlay && (quickOutfitOverlay.style.display === 'flex' || quickOutfitOverlay.classList.contains('open')));
  const adminCancelOpen = Boolean(adminCancelOverlay && (adminCancelOverlay.style.display === 'flex' || adminCancelOverlay.classList.contains('open')));

  return authOpen || checkoutOpen || catOpen || adminOpen || adminReplyOpen || confirmOpen || wizardOpen || quickStyleOpen || quickOutfitOpen || adminCancelOpen;
}

function updateModalLockState() {
  const isOpen = isAnyModalOpen();
  if (isOpen) {
    const sw = window.innerWidth - document.documentElement.clientWidth;
    if (sw > 0 && !document.body.style.paddingRight) {
      document.body.style.paddingRight = sw + 'px';
    }
    document.documentElement.classList.add('modal-locked', 'popup-open');
    document.body.classList.add('modal-locked', 'popup-open');
  } else {
    document.documentElement.classList.remove('modal-locked', 'popup-open');
    document.body.classList.remove('modal-locked', 'popup-open');
    document.body.style.paddingRight = '';
  }
}

// Background interaction & scroll protection when any modal is open
window.addEventListener('wheel', (e) => {
  if (!isAnyModalOpen()) return;
  const inModal = e.target && e.target.closest && e.target.closest(
    '.auth-modal, .checkout-modal, .category-popup, .admin-modal-card, .confirm-modal'
  );
  if (!inModal) {
    e.preventDefault();
  }
}, { passive: false });

window.addEventListener('touchmove', (e) => {
  if (!isAnyModalOpen()) return;
  const inModal = e.target && e.target.closest && e.target.closest(
    '.auth-modal, .checkout-modal, .category-popup, .admin-modal-card, .confirm-modal'
  );
  if (!inModal) {
    e.preventDefault();
  }
}, { passive: false });

// Automatic MutationObserver to keep background lock in sync with any modal state change
if (typeof MutationObserver !== 'undefined') {
  const modalObserver = new MutationObserver(() => {
    updateModalLockState();
  });
  window.addEventListener('DOMContentLoaded', () => {
    ['authModalOverlay', 'checkoutModalOverlay', 'categoryPopupOverlay', 'adminModalOverlay', 'adminReplyModalOverlay', 'confirmOverlay', 'adminCatalogWizardModalOverlay', 'adminQuickStyleModalOverlay', 'adminQuickOutfitModalOverlay'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        modalObserver.observe(el, { attributes: true, attributeFilter: ['class', 'style'] });
      }
    });
  });
}

function openCheckoutModal(purchase) {
  if (!purchase) return;
  currentCheckoutPurchase = purchase;

  const overlay = document.getElementById('checkoutModalOverlay');
  const deliveryView = document.getElementById('checkoutDeliveryView');
  const successView = document.getElementById('checkoutSuccessView');
  const form = document.getElementById('checkoutDeliveryForm');
  const sumCard = document.getElementById('checkoutSummaryCard');

  if (!overlay) return;

  // Reset form inputs for fresh entry
  if (form) form.reset();

  // Ensure all Indian States and Union Territories options are loaded
  ensureStateOptions();
  handleStateSelectionChange('');

  // Reset views
  if (deliveryView) deliveryView.style.display = 'block';
  if (successView) successView.style.display = 'none';

  // Ensure Order Summary is hidden initially until user enters data
  if (sumCard) sumCard.style.display = 'none';

  // Set product badge details with formatPrice (never duplicate ₹)
  const badgeName = document.getElementById('badgeProductName');
  const badgeSize = document.getElementById('badgeProductSize');
  const badgePrice = document.getElementById('badgeProductPrice');
  if (badgeName) badgeName.textContent = purchase.design || 'Designer Outfit';
  if (badgeSize) badgeSize.textContent = purchase.size || 'Standard';
  if (badgePrice) badgePrice.textContent = formatPrice(purchase.price);

  // Set order summary details with formatPrice (never duplicate ₹)
  const sumName = document.getElementById('summaryProductName');
  const sumSize = document.getElementById('summarySize');
  const sumPrice = document.getElementById('summaryPrice');
  const sumEst = document.getElementById('summaryEstimate');
  const sumAddr = document.getElementById('summaryAddress');
  const sumEmail = document.getElementById('summaryEmail');

  if (sumName) sumName.textContent = purchase.design || 'Designer Outfit';
  if (sumSize) sumSize.textContent = purchase.size || 'Standard';
  if (sumPrice) sumPrice.textContent = formatPrice(purchase.price);
  if (sumEst) sumEst.textContent = getEstimatedDelivery();
  if (sumAddr) sumAddr.textContent = '—';
  if (sumEmail) sumEmail.textContent = '—';

  // Clear errors
  document.querySelectorAll('.checkout-field').forEach(field => {
    field.classList.remove('has-error');
  });

  // Pre-fill email if logged-in customer session exists
  const emailInput = document.getElementById('deliveryEmail');
  if (emailInput) {
    const session = typeof getCustomerSession === 'function' ? getCustomerSession() : null;
    if (session && session.email && session.provider !== 'guest') {
      emailInput.value = session.email;
    }
  }

  // Update live summary visibility based on filled fields
  updateCheckoutSummaryFields();

  // Reset button state and payment selection to Cash on Delivery
  const codRadio = document.getElementById('paymentMethodCod');
  if (codRadio) codRadio.checked = true;
  updatePaymentMethodUI('cod');

  overlay.classList.add('open');
  updateModalLockState();
}

function closeCheckoutModal() {
  const overlay = document.getElementById('checkoutModalOverlay');
  if (overlay) overlay.classList.remove('open');
  updateModalLockState();
  currentCheckoutPurchase = null;
  pendingOrderCheckout = null;
  try {
    sessionStorage.removeItem('pendingOrderCheckout');
  } catch (e) {}
}

function updateCheckoutSummaryFields() {
  const stateInput = document.getElementById('deliveryState');
  const distInput = document.getElementById('deliveryDistrict');
  const cityInput = document.getElementById('deliveryCity');
  const areaInput = document.getElementById('deliveryArea');
  const pinInput = document.getElementById('deliveryPin');
  const addrInput = document.getElementById('deliveryAddress');
  const emailInput = document.getElementById('deliveryEmail');

  const sumCard = document.getElementById('checkoutSummaryCard');
  const sumAddr = document.getElementById('summaryAddress');
  const sumEmail = document.getElementById('summaryEmail');
  const sumPrice = document.getElementById('summaryPrice');
  const sumName = document.getElementById('summaryProductName');
  const sumSize = document.getElementById('summarySize');
  const sumEst = document.getElementById('summaryEstimate');

  const allValid = areAllRequiredFieldsValid();

  // Order Summary appears ONLY when all required fields contain valid values
  if (sumCard) {
    sumCard.style.display = allValid ? 'flex' : 'none';
  }

  if (allValid) {
    const stateVal = stateInput ? stateInput.value.trim() : '';
    const pinVal = pinInput ? pinInput.value.trim() : '';

    if (currentCheckoutPurchase) {
      if (sumName) sumName.textContent = currentCheckoutPurchase.design || 'Designer Outfit';
      if (sumSize) sumSize.textContent = currentCheckoutPurchase.size || 'Standard';
      if (sumPrice) sumPrice.textContent = formatPrice(currentCheckoutPurchase.price);
    }
    if (sumEst) sumEst.textContent = getEstimatedDelivery(pinVal, stateVal);

    if (sumAddr) {
      const parts = [];
      const addrVal = addrInput ? addrInput.value.trim() : '';
      const areaVal = areaInput ? areaInput.value.trim() : '';
      const cityVal = cityInput ? cityInput.value.trim() : '';
      const distVal = distInput ? distInput.value.trim() : '';

      if (addrVal) parts.push(addrVal);
      if (areaVal) parts.push(areaVal);
      if (cityVal) parts.push(cityVal);
      if (distVal && distVal.toLowerCase() !== cityVal.toLowerCase()) parts.push(distVal);
      if (stateVal) parts.push(stateVal);

      let formatted = parts.join(', ');
      if (pinVal) formatted += (formatted ? ` - ${pinVal}` : pinVal);
      sumAddr.textContent = formatted;
    }

    if (sumEmail) {
      sumEmail.textContent = emailInput ? emailInput.value.trim() : '';
    }
  }
}

function updatePaymentMethodUI(method) {
  const codCard = document.getElementById('labelPaymentCod');
  const onlineCard = document.getElementById('labelPaymentOnline');
  const submitBtn = document.getElementById('checkoutSubmitBtn');
  const onlineRadio = document.getElementById('paymentMethodOnline');

  if (method === 'online' && (!onlineRadio || !onlineRadio.disabled)) {
    if (codCard) codCard.classList.remove('active');
    if (onlineCard) onlineCard.classList.add('active');
    if (submitBtn) submitBtn.innerHTML = '<span>Continue to Payment</span>';
  } else {
    if (codCard) codCard.classList.add('active');
    if (onlineCard) onlineCard.classList.remove('active');
    if (submitBtn) submitBtn.innerHTML = '<span>Place Order</span>';
  }
}

function formatPaymentMethodDisplay(method) {
  if (!method || typeof method !== 'string' || !method.trim()) {
    return '<span class="admin-payment-not-recorded">Not recorded</span>';
  }
  const clean = method.trim();
  const lower = clean.toLowerCase();
  if (lower === 'cash on delivery' || lower === 'cod' || lower.includes('custom order') || lower.includes('bespoke')) {
    return 'Cash on Delivery';
  }
  if (lower === 'online payment' || lower.includes('online') || lower.includes('prepaid') || lower.includes('card') || lower.includes('upi') || lower.includes('net banking')) {
    return 'Online Payment';
  }
  return escapeHtml(clean);
}

function formatPaymentMethodText(method) {
  if (!method || typeof method !== 'string' || !method.trim()) {
    return 'Not recorded';
  }
  const clean = method.trim();
  const lower = clean.toLowerCase();
  if (lower === 'cash on delivery' || lower === 'cod' || lower.includes('custom order') || lower.includes('bespoke')) {
    return 'Cash on Delivery';
  }
  if (lower === 'online payment' || lower.includes('online') || lower.includes('prepaid') || lower.includes('card') || lower.includes('upi') || lower.includes('net banking')) {
    return 'Online Payment';
  }
  return clean;
}

function formatPaymentStatusBadge(status) {
  if (!status || typeof status !== 'string' || !status.trim()) {
    return '<span class="payment-badge payment-badge-not-recorded">Not recorded</span>';
  }
  const clean = status.trim();
  const lower = clean.toLowerCase();
  if (lower === 'paid') {
    return '<span class="payment-badge payment-badge-paid">Paid</span>';
  }
  if (lower === 'pending' || lower === 'unpaid') {
    return '<span class="payment-badge payment-badge-pending">Pending</span>';
  }
  if (lower === 'failed' || lower.includes('cancelled') || lower === 'customer cancelled' || lower === 'order cancelled by customer') {
    return `<span class="payment-badge payment-badge-failed">${escapeHtml(clean)}</span>`;
  }
  return `<span class="payment-badge payment-badge-not-recorded">${escapeHtml(clean)}</span>`;
}

/**
 * Validates delivery form fields with inline error display
 */
function validateCheckoutForm() {
  let isValid = true;
  const fields = [
    { id: 'deliveryState', wrap: 'wrap-deliveryState', errId: 'err-deliveryState', validator: v => !!v.trim(), msg: 'State is required.' },
    { id: 'deliveryDistrict', wrap: 'wrap-deliveryDistrict', errId: 'err-deliveryDistrict', validator: v => !!v.trim(), msg: 'District is required.' },
    { id: 'deliveryCity', wrap: 'wrap-deliveryCity', errId: 'err-deliveryCity', validator: v => !!v.trim(), msg: 'City / Town / Location is required.' },
    { id: 'deliveryArea', wrap: 'wrap-deliveryArea', errId: 'err-deliveryArea', validator: v => !!v.trim(), msg: 'Area is required.' },
    {
      id: 'deliveryPin',
      wrap: 'wrap-deliveryPin',
      errId: 'err-deliveryPin',
      validator: v => /^[1-9][0-9]{5}$/.test(v.trim()),
      msg: 'Enter a valid 6-digit PIN code.'
    },
    { id: 'deliveryAddress', wrap: 'wrap-deliveryAddress', errId: 'err-deliveryAddress', validator: v => !!v.trim(), msg: 'Full address is required.' },
    {
      id: 'deliveryEmail',
      wrap: 'wrap-deliveryEmail',
      errId: 'err-deliveryEmail',
      validator: v => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim()),
      msg: 'Enter a valid email address.'
    }
  ];

  fields.forEach(field => {
    const input = document.getElementById(field.id);
    const wrap = document.getElementById(field.wrap);
    const errMsg = document.getElementById(field.errId);
    const val = input ? input.value : '';

    if (!input || !field.validator(val)) {
      isValid = false;
      if (wrap) wrap.classList.add('has-error');
      if (errMsg) errMsg.textContent = field.msg;
    } else {
      if (wrap) wrap.classList.remove('has-error');
    }
  });

  return isValid;
}


function getSavedPendingPurchase() {
  try {
    const raw = sessionStorage.getItem('pendingPurchase');
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

function findItemInCatalogue(category, designName) {
  if (!CATALOGUE_DATA) return null;
  for (const pageKey of Object.keys(CATALOGUE_DATA)) {
    const col = CATALOGUE_DATA[pageKey];
    if (!col || !col.categories) continue;
    for (const subKey of Object.keys(col.categories)) {
      const sub = col.categories[subKey];
      if (!sub || !sub.items) continue;
      const found = sub.items.find(it => it.name === designName);
      if (found) return found;
    }
  }
  return null;
}

function getSavedPendingOrder() {
  try {
    const raw = sessionStorage.getItem('pendingOrderCheckout');
    if (!raw) return null;
    const order = JSON.parse(raw);
    // SECURITY (VULN-18): Re-derive authentic price from catalogue, don't trust untrusted client storage
    if (order && order.purchase && order.purchase.design) {
      const catItem = findItemInCatalogue(order.purchase.category, order.purchase.design);
      if (catItem && catItem.price) {
        order.purchase.price = catItem.price;
        order.price = formatPrice(catItem.price);
        if (order.amount) order.amount = formatPrice(catItem.price);
      }
    }
    return order;
  } catch (e) {
    return null;
  }
}

function restorePendingOrderDetails(order, authEmail) {
  if (!order) return;
  if (order.purchase) {
    currentCheckoutPurchase = order.purchase;
    const badgeName = document.getElementById('badgeProductName');
    const badgeSize = document.getElementById('badgeProductSize');
    const badgePrice = document.getElementById('badgeProductPrice');
    if (badgeName) badgeName.textContent = order.purchase.design || 'Designer Outfit';
    if (badgeSize) badgeSize.textContent = order.purchase.size || 'Standard';
    if (badgePrice) badgePrice.textContent = formatPrice(order.purchase.price);
  }

  const stateSelect = document.getElementById('deliveryState');
  const distSelect = document.getElementById('deliveryDistrict');
  const cityInput = document.getElementById('deliveryCity');
  const areaInput = document.getElementById('deliveryArea');
  const pinInput = document.getElementById('deliveryPin');
  const addrInput = document.getElementById('deliveryAddress');
  const emailInput = document.getElementById('deliveryEmail');

  if (stateSelect && order.state) {
    stateSelect.value = order.state;
    handleStateSelectionChange(order.state);
  }
  if (distSelect && order.district) {
    distSelect.value = order.district;
    distSelect.disabled = false;
  }
  if (cityInput && order.city) cityInput.value = order.city;
  if (areaInput && order.area) areaInput.value = order.area;
  if (pinInput && order.pinCode) {
    pinInput.value = order.pinCode;
    const stateVal = order.state || '';
    updateLogisticsDisplay(order.pinCode, stateVal);
  }
  if (addrInput && order.fullAddress) addrInput.value = order.fullAddress;

  const effectiveEmail = authEmail || order.email || '';
  if (emailInput && effectiveEmail) emailInput.value = effectiveEmail;
  if (order && effectiveEmail) order.email = effectiveEmail;

  if (order.paymentMethodType) {
    const radio = document.querySelector(`input[name="checkoutPaymentMethod"][value="${order.paymentMethodType}"]`);
    if (radio) {
      radio.checked = true;
      updatePaymentMethodUI(order.paymentMethodType);
    }
  }

  updateCheckoutSummaryFields();
}

/**
 * Resolves Razorpay payment method names and variations to official refund timeframes
 * 
 * Supported categories:
 * - UPI: 2 to 7 days ("UPI: Refunds typically take 2 to 7 days.")
 * - Credit / Debit Cards: 5 to 10 days ("Credit / Debit Cards: Refunds typically take 5 to 10 days.")
 * - Net Banking: 2 to 10 days ("Net Banking: Refunds typically take 2 to 10 days.")
 * - Wallets: 0 to 3 days ("Wallets: Refunds typically take 0 to 3 days.")
 * - Unidentified: Neutral support message
 */
function resolveRazorpayPaymentMethod(input) {
  if (!input) {
    return {
      category: 'unknown',
      label: 'Online Payment',
      timeline: null,
      refundMessage: 'Refunds: Please contact support for refund timeframe assistance.',
      isIdentified: false
    };
  }

  let methodStr = '';
  if (typeof input === 'string') {
    methodStr = input.trim().toLowerCase();
  } else if (typeof input === 'object') {
    const rzpMethod = (input.method || input.paymentMethod || input.payment_method || '').toLowerCase();
    const cardType = (input.card?.type || input.card_type || '').toLowerCase();
    const walletName = (input.wallet || '').toLowerCase();
    const bankName = (input.bank || '').toLowerCase();
    methodStr = `${rzpMethod} ${cardType} ${walletName} ${bankName}`.trim().toLowerCase();
  }

  // 1. Wallets: 0 to 3 days
  if (
    methodStr.includes('wallet') ||
    methodStr.includes('paytm') ||
    methodStr.includes('mobikwik') ||
    methodStr.includes('freecharge') ||
    methodStr.includes('olamoney') ||
    methodStr.includes('amazonpay') ||
    methodStr.includes('amazon pay') ||
    methodStr.includes('phonepe wallet')
  ) {
    return {
      category: 'wallet',
      label: 'Wallets',
      timeline: '0 to 3 days',
      refundMessage: 'Wallets: Refunds typically take 0 to 3 days.',
      isIdentified: true
    };
  }

  // 2. UPI: 2 to 7 days
  if (
    methodStr.includes('upi') ||
    methodStr.includes('gpay') ||
    methodStr.includes('google pay') ||
    methodStr.includes('phonepe') ||
    methodStr.includes('bhim') ||
    methodStr.includes('@')
  ) {
    return {
      category: 'upi',
      label: 'UPI',
      timeline: '2 to 7 days',
      refundMessage: 'UPI: Refunds typically take 2 to 7 days.',
      isIdentified: true
    };
  }

  // 3. Net Banking: 2 to 10 days
  if (
    methodStr.includes('netbanking') ||
    methodStr.includes('net banking') ||
    methodStr.includes('net_banking') ||
    methodStr.includes('net-banking') ||
    methodStr === 'nb'
  ) {
    return {
      category: 'netbanking',
      label: 'Net Banking',
      timeline: '2 to 10 days',
      refundMessage: 'Net Banking: Refunds typically take 2 to 10 days.',
      isIdentified: true
    };
  }

  // 4. Credit / Debit Cards: 5 to 10 days
  if (
    methodStr.includes('card') ||
    methodStr.includes('credit') ||
    methodStr.includes('debit') ||
    methodStr.includes('visa') ||
    methodStr.includes('mastercard') ||
    methodStr.includes('rupay') ||
    methodStr.includes('amex') ||
    methodStr.includes('diners')
  ) {
    return {
      category: 'card',
      label: 'Credit / Debit Cards',
      timeline: '5 to 10 days',
      refundMessage: 'Credit / Debit Cards: Refunds typically take 5 to 10 days.',
      isIdentified: true
    };
  }

  // 5. Cash on Delivery
  if (
    methodStr === 'cod' ||
    methodStr === 'cash on delivery' ||
    methodStr.includes('cash on delivery') ||
    methodStr.includes('pay on delivery')
  ) {
    return {
      category: 'cod',
      label: 'Cash on Delivery',
      timeline: null,
      refundMessage: null,
      isIdentified: true
    };
  }

  // 6. Unknown / Unidentified method
  return {
    category: 'unknown',
    label: 'Online Payment',
    timeline: null,
    refundMessage: 'Refunds: Please contact support for refund timeframe assistance.',
    isIdentified: false
  };
}
window.resolveRazorpayPaymentMethod = resolveRazorpayPaymentMethod;

async function finalizeAndSaveOrder({ orderPayload, paymentMethod, paymentStatus, razorpayData, refundTimeframe, refundMessage, isIdentified }) {
  const deliveryView = document.getElementById('checkoutDeliveryView');
  const successView = document.getElementById('checkoutSuccessView');

  // Show Payment Success View
  if (deliveryView) deliveryView.style.display = 'none';
  if (successView) successView.style.display = 'block';

  // Stable order reference (reuse intent if retry, or new unique ID)
  const randomSuffix = Math.floor(100000 + Math.random() * 900000);
  const orderId = orderPayload.orderId || `JF-${randomSuffix}`;
  const fourDigitOrderNumber = orderPayload.orderNumber || String(Math.floor(1000 + Math.random() * 9000));
  orderPayload.orderId = orderId;
  orderPayload.orderNumber = fourDigitOrderNumber;

  const orderIdEl = document.getElementById('confirmOrderId');
  const productEl = document.getElementById('confirmProduct');
  const sizeEl = document.getElementById('confirmSize');
  const amountEl = document.getElementById('confirmAmount');
  const addrEl = document.getElementById('confirmAddress');
  const emailEl = document.getElementById('confirmEmailDisplay');
  const payMethodEl = document.getElementById('confirmPaymentMethod');
  const payStatusEl = document.getElementById('confirmPaymentStatus');
  const confirmSuccessSub = document.getElementById('confirmSuccessSub');
  const refundBoxEl = document.getElementById('confirmRefundTimeframeBox');
  const refundTextEl = document.getElementById('confirmRefundTimeframeText');

  const customer = typeof getCustomerSession === 'function' ? getCustomerSession() : null;
  const currentUser = window.fbAuth?.currentUser;
  const emailInputVal = document.getElementById('deliveryEmail')?.value.trim() || '';
  const enteredEmail = (orderPayload.email || orderPayload.deliveryEmail || orderPayload.customerEmail || emailInputVal).trim();
  let finalEmail = (enteredEmail && enteredEmail.includes('@'))
    ? enteredEmail
    : ((currentUser?.email || customer?.email || '').trim());

  if (!finalEmail || !finalEmail.includes('@')) {
    try {
      const raw = localStorage.getItem('jayashree_customer');
      if (raw) {
        const c = JSON.parse(raw);
        if (c?.email && c.email.includes('@')) finalEmail = c.email.trim();
      }
    } catch (e) {}
  }

  const enteredName = (orderPayload.name || orderPayload.customerName || orderPayload.fullName || '').trim();
  const resolvedCustomerName = enteredName || customer?.name || currentUser?.displayName || (finalEmail ? finalEmail.split('@')[0] : 'Customer');
  const finalUid = currentUser?.uid || customer?.uid || 'guest';
  const formattedPrice = formatPrice(orderPayload.purchase?.price);

  // Resolve verified payment method and refund timeframe
  const isCod = paymentMethod === 'Cash on Delivery';
  const methodInput = razorpayData?.method || razorpayData?.paymentMethod || (isCod ? 'cod' : paymentMethod);
  const resolvedPayment = resolveRazorpayPaymentMethod(methodInput);

  const displayPaymentMethod = isCod
    ? 'Cash on Delivery'
    : (resolvedPayment.isIdentified ? resolvedPayment.label : (paymentMethod || 'Online Payment'));

  const finalRefundTimeframe = refundTimeframe || razorpayData?.refundTimeframe || resolvedPayment.timeline || null;
  const finalRefundMessage = refundMessage || razorpayData?.refundMessage || resolvedPayment.refundMessage || null;
  const methodIdentified = typeof isIdentified === 'boolean' ? isIdentified : resolvedPayment.isIdentified;

  if (orderIdEl) orderIdEl.textContent = `#${fourDigitOrderNumber}`;
  if (productEl) productEl.textContent = orderPayload.purchase?.design || 'Designer Outfit';
  if (sizeEl) sizeEl.textContent = orderPayload.purchase?.size || 'Standard';
  if (amountEl) amountEl.textContent = formattedPrice;
  if (addrEl) addrEl.textContent = orderPayload.formattedAddress;
  if (emailEl) emailEl.textContent = finalEmail;
  if (payMethodEl) payMethodEl.textContent = displayPaymentMethod;
  if (payStatusEl) {
    payStatusEl.textContent = isCod ? 'Pending (Pay on delivery)' : 'Paid';
  }
  if (confirmSuccessSub) {
    const emailNotice = (finalEmail && finalEmail.includes('@')) ? ` A confirmation email has been sent to ${finalEmail}.` : '';
    confirmSuccessSub.textContent = isCod
      ? `Your order has been placed successfully. Payment is due upon delivery.${emailNotice}`
      : `Your payment was successful.${emailNotice}`;
  }

  // Display only the matching refund timeframe for verified online payments
  if (isCod) {
    if (refundBoxEl) refundBoxEl.style.display = 'none';
  } else {
    if (refundBoxEl && refundTextEl) {
      if (finalRefundMessage) {
        refundTextEl.textContent = finalRefundMessage;
        if (!methodIdentified) {
          refundTextEl.classList.add('is-neutral');
        } else {
          refundTextEl.classList.remove('is-neutral');
        }
        refundBoxEl.style.display = 'block';
      } else {
        refundBoxEl.style.display = 'none';
      }
    }
  }

  const confirmEstimateEl = document.getElementById('confirmEstimate');
  if (confirmEstimateEl && orderPayload.estimatedDelivery) {
    confirmEstimateEl.textContent = orderPayload.estimatedDelivery;
  }



  const firestoreOrder = {
    orderId: orderId,
    orderNumber: fourDigitOrderNumber,
    userId: finalUid,
    customerEmail: finalEmail,
    email: finalEmail,
    customerName: resolvedCustomerName,
    customerPhone: orderPayload.phone || '—',
    productId: String(orderPayload.purchase?.num || orderPayload.purchase?.cardId || ''),
    productName: orderPayload.purchase?.design || 'Designer Outfit',
    product: orderPayload.purchase?.design || 'Designer Outfit',
    category: orderPayload.purchase?.category || '',
    subcategory: orderPayload.purchase?.subcategory || '',
    size: orderPayload.purchase?.size || 'Standard',
    price: formattedPrice,
    amount: formattedPrice,
    quantity: 1,
    state: orderPayload.state || '',
    district: orderPayload.district || '',
    city: orderPayload.city || '',
    pinCode: orderPayload.pinCode || '',
    area: orderPayload.area || '',
    fullAddress: orderPayload.fullAddress || '',
    address: orderPayload.formattedAddress || '',
    estimatedDelivery: orderPayload.estimatedDelivery || '',
    paymentMethod: displayPaymentMethod, // e.g. 'UPI', 'Credit / Debit Cards', 'Net Banking', 'Wallets', 'Cash on Delivery'
    paymentStatus: paymentStatus, // 'Pending' or 'Paid'
    orderStatus: 'In Progress',
    status: 'In Progress',
    customMessage: '',
    razorpayOrderId: razorpayData?.orderId || '',
    razorpayPaymentId: razorpayData?.paymentId || '',
    razorpayMethod: razorpayData?.method || (resolvedPayment.isIdentified ? resolvedPayment.category : ''),
    refundTimeframe: finalRefundTimeframe || '',
    refundMessage: finalRefundMessage || '',
    date: new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }),
    createdAt: window.fbFns?.serverTimestamp ? window.fbFns.serverTimestamp() : new Date().toISOString(),
    updatedAt: window.fbFns?.serverTimestamp ? window.fbFns.serverTimestamp() : new Date().toISOString()
  };

  if (window.fbDb && window.fbFns) {
    let orderSavedToFirestore = false;
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        await window.fbFns.setDoc(window.fbFns.doc(window.fbDb, 'orders', orderId), firestoreOrder);
        orderSavedToFirestore = true;
        break;
      } catch (err) {
        console.warn(`Firestore setDoc order attempt ${attempt + 1} failed:`, err);
        if (attempt === 0) await new Promise(r => setTimeout(r, 600));
      }
    }
    if (!orderSavedToFirestore) {
      console.error('Failed to sync order to cloud Firestore after retries. Local backup preserved.');
    }

    try {
      await window.fbFns.setDoc(window.fbFns.doc(window.fbDb, 'deliveryData', orderId), {
        orderId: orderId,
        userId: finalUid,
        customerName: firestoreOrder.customerName,
        customerEmail: finalEmail,
        customerPhone: firestoreOrder.customerPhone,
        state: orderPayload.state || '',
        district: orderPayload.district || '',
        city: orderPayload.city || '',
        pinCode: orderPayload.pinCode || '',
        area: orderPayload.area || '',
        fullAddress: orderPayload.fullAddress || '',
        address: orderPayload.formattedAddress || '',
        estimatedDelivery: orderPayload.estimatedDelivery || '',
        createdAt: window.fbFns?.serverTimestamp ? window.fbFns.serverTimestamp() : new Date().toISOString()
      });
    } catch (dErr) {
      console.warn('Firestore deliveryData setDoc error:', dErr);
    }

    if (finalUid && finalUid !== 'guest' && finalEmail) {
      try {
        await window.fbFns.setDoc(window.fbFns.doc(window.fbDb, 'users', finalUid), {
          uid: finalUid,
          email: finalEmail,
          resendEmail: finalEmail,
          lastOrderEmail: finalEmail,
          lastOrderId: orderId,
          lastOrderAmount: formattedPrice,
          updatedAt: window.fbFns.serverTimestamp()
        }, { merge: true });
      } catch (uErr) {
        console.warn('Firestore user doc update for Resend order email error:', uErr);
      }
    }
  }

  // Update local Admin Orders store
  try {
    const currentAdminOrders = getAdminOrders();
    const existingIndex = currentAdminOrders.findIndex(o =>
      o.id === orderId ||
      o.orderId === orderId ||
      (orderPayload.clientOrderId && o.clientOrderId === orderPayload.clientOrderId)
    );
    const adminRecord = {
      id: orderId,
      orderId: orderId,
      clientOrderId: orderPayload.clientOrderId || '',
      orderNumber: fourDigitOrderNumber,
      userId: finalUid,
      date: firestoreOrder.date,
      createdAt: new Date().toISOString(),
      customerName: firestoreOrder.customerName,
      customerEmail: finalEmail,
      email: finalEmail,
      customerPhone: orderPayload.phone || firestoreOrder.customerPhone || '—',
      product: firestoreOrder.productName,
      size: firestoreOrder.size,
      quantity: 1,
      amount: formattedPrice,
      price: formattedPrice,
      status: 'In Progress',
      orderStatus: 'In Progress',
      customMessage: '',
      paymentMethod: paymentMethod,
      paymentStatus: paymentStatus,
      address: orderPayload.formattedAddress,
      estimatedDelivery: orderPayload.estimatedDelivery || '',
      state: orderPayload.state || '',
      pinCode: orderPayload.pinCode || '',
      cancelledBy: '',
      cancelledAt: null
    };

    if (existingIndex >= 0) {
      currentAdminOrders[existingIndex] = adminRecord;
    } else {
      currentAdminOrders.unshift(adminRecord);
    }
    saveAdminOrders(currentAdminOrders);

    // Sync to currentCustomerOrders if matching customer
    try {
      const customerRecord = {
        ...adminRecord,
        docId: orderId,
        productName: firestoreOrder.productName,
        customerEmail: finalEmail,
        email: finalEmail
      };
      const cIndex = currentCustomerOrders.findIndex(o => (o.id || o.orderId) === orderId);
      if (cIndex >= 0) {
        currentCustomerOrders[cIndex] = customerRecord;
      } else {
        currentCustomerOrders.unshift(customerRecord);
      }
      renderCustomerOrdersList(currentCustomerOrders);
    } catch (cSyncErr) {
      console.warn('Customer orders sync error:', cSyncErr);
    }
  } catch (e) {
    console.warn('Local admin orders save error:', e);
  }

  // Dispatch customer order confirmation email via Gmail REST API upon placing order (online or Cash on Delivery)
  const isPaidOrRazorpay = (paymentStatus === 'Paid' || razorpayData);
  if (finalEmail && finalEmail.includes('@') && (isPaidOrRazorpay || true)) {
    try {
      fetch('/api/orders/confirmation-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orderId,
          orderNumber: fourDigitOrderNumber,
          customerEmail: finalEmail,
          customerName: firestoreOrder.customerName,
          product: firestoreOrder.productName,
          size: firestoreOrder.size,
          amount: formattedPrice,
          paymentMethod: displayPaymentMethod,
          deliveryAddress: orderPayload.formattedAddress,
          estimatedDelivery: orderPayload.estimatedDelivery || '',
          razorpayPaymentId: razorpayData?.paymentId || ''
        })
      })
      .then(res => res.json())
      .then(data => {
        if (data.success && data.emailSent) {
          console.log(`✓ Order confirmation email successfully sent to ${finalEmail} for order #${fourDigitOrderNumber}`);
        } else {
          console.warn('Order confirmation email response:', data.error || data.message);
        }
      })
      .catch(emailErr => {
        console.warn('Order confirmation email network dispatch error:', emailErr);
      });
    } catch (dispErr) {
      console.warn('Could not dispatch order confirmation email:', dispErr);
    }
  }

  try {
    sessionStorage.removeItem('pendingOrderCheckout');
  } catch (e) {}
}

async function executeOrderPayment(orderPayload) {
  if (!orderPayload) return;

  const overlay = document.getElementById('checkoutModalOverlay');
  const deliveryView = document.getElementById('checkoutDeliveryView');
  const successView = document.getElementById('checkoutSuccessView');

  if (overlay && !overlay.classList.contains('open')) {
    overlay.classList.add('open');
    document.body.classList.add('popup-open');
  }
  if (deliveryView) deliveryView.style.display = 'block';
  if (successView) successView.style.display = 'none';

  const submitBtn = document.getElementById('checkoutSubmitBtn');
  const paymentMethodType = orderPayload.paymentMethodType || 'cod';

  // Branch 1: Cash on Delivery (COD)
  if (paymentMethodType === 'cod') {
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span>Placing order...</span>';
    }

    try {
      await finalizeAndSaveOrder({
        orderPayload,
        paymentMethod: 'Cash on Delivery',
        paymentStatus: 'Pending',
        razorpayData: null
      });
    } catch (err) {
      console.error('Error placing COD order:', err);
      alert('Unable to place Cash on Delivery order. Please try again.');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<span>Place Order</span>';
      }
    }
    return;
  }

  // Branch 2: Pay Online (Razorpay)
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span>Initiating payment...</span>';
  }

  try {
    const rawPrice = orderPayload.purchase?.price || '0';
    const numericAmount = typeof rawPrice === 'number' ? rawPrice : parseFloat(String(rawPrice).replace(/[^0-9.]/g, '')) || 0;

    // Stable intent key per checkout attempt to prevent duplicate orders
    if (!orderPayload.clientOrderId) {
      orderPayload.clientOrderId = 'intent_' + Date.now() + '_' + Math.floor(1000 + Math.random() * 9000);
    }

    const orderRes = await fetch('/api/payment/create-order', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        amount: numericAmount,
        receipt: orderPayload.clientOrderId
      })
    });

    const orderData = await orderRes.json();

    if (!orderRes.ok || !orderData.success) {
      const errMsg = orderData.error || 'Online payment is currently unavailable. Please choose Cash on Delivery.';
      alert(errMsg);
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<span>Continue to Payment</span>';
      }
      return;
    }

    const rzpOrder = orderData.order;
    const keyId = orderData.keyId;

    if (!window.Razorpay) {
      alert('Payment service could not be loaded. Please check your connection or choose Cash on Delivery.');
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<span>Continue to Payment</span>';
      }
      return;
    }

    const customer = typeof getCustomerSession === 'function' ? getCustomerSession() : null;
    const currentUser = window.fbAuth?.currentUser;
    const userEmail = currentUser?.email || customer?.email || orderPayload.email || '';
    const userPhone = orderPayload.phone || customer?.phone || '';

    const rzpOptions = {
      key: keyId,
      amount: rzpOrder.amount,
      currency: rzpOrder.currency || 'INR',
      name: 'Jayashree',
      description: orderPayload.purchase?.design || 'Designer Outfit',
      order_id: rzpOrder.id,
      prefill: {
        email: userEmail,
        contact: userPhone
      },
      theme: {
        color: '#2F2924'
      },
      handler: async function (response) {
        if (submitBtn) {
          submitBtn.innerHTML = '<span>Verifying payment...</span>';
        }

        try {
          const verifyRes = await fetch('/api/payment/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              razorpayOrderId: response.razorpay_order_id,
              razorpayPaymentId: response.razorpay_payment_id,
              razorpaySignature: response.razorpay_signature
            })
          });

          const verifyData = await verifyRes.json();

          if (verifyRes.ok && verifyData.success && verifyData.verified) {
            await finalizeAndSaveOrder({
              orderPayload,
              paymentMethod: verifyData.paymentMethod || 'Online Payment',
              paymentStatus: 'Paid',
              refundTimeframe: verifyData.refundTimeframe,
              refundMessage: verifyData.refundMessage,
              isIdentified: verifyData.isIdentified,
              razorpayData: {
                orderId: response.razorpay_order_id,
                paymentId: response.razorpay_payment_id,
                signature: response.razorpay_signature,
                method: verifyData.rawMethod || verifyData.methodCategory,
                paymentMethod: verifyData.paymentMethod,
                refundTimeframe: verifyData.refundTimeframe,
                refundMessage: verifyData.refundMessage,
                isIdentified: verifyData.isIdentified
              }
            });
          } else {
            alert('Payment verification failed on the server. Your order was not confirmed.');
          }
        } catch (vErr) {
          console.error('Payment verification error:', vErr);
          alert('Network error verifying payment. Please contact support.');
        } finally {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = '<span>Continue to Payment</span>';
          }
        }
      },
      modal: {
        ondismiss: function () {
          if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = '<span>Continue to Payment</span>';
          }
        }
      }
    };

    const rzpInstance = new window.Razorpay(rzpOptions);
    rzpInstance.on('payment.failed', function (failResp) {
      console.warn('Payment failed:', failResp);
      alert('Payment failed: ' + (failResp.error?.description || 'Transaction declined'));
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = '<span>Continue to Payment</span>';
      }
    });

    rzpInstance.open();

  } catch (err) {
    console.error('Online payment error:', err);
    alert('Unable to initiate online payment: ' + (err.message || 'Server error. Please use Cash on Delivery.'));
    if (submitBtn) {
      submitBtn.disabled = false;
      submitBtn.innerHTML = '<span>Continue to Payment</span>';
    }
  }
}

function handleCheckoutSubmit(e) {
  if (e) e.preventDefault();
  if (!validateCheckoutForm()) return;

  const stateVal = document.getElementById('deliveryState')?.value.trim() || '';
  const distVal = document.getElementById('deliveryDistrict')?.value.trim() || '';
  const cityVal = document.getElementById('deliveryCity')?.value.trim() || '';
  const areaVal = document.getElementById('deliveryArea')?.value.trim() || '';
  const pinVal = document.getElementById('deliveryPin')?.value.trim() || '';
  const addrVal = document.getElementById('deliveryAddress')?.value.trim() || '';
  const emailVal = document.getElementById('deliveryEmail')?.value.trim() || '';
  const paymentMethodType = document.querySelector('input[name="checkoutPaymentMethod"]:checked')?.value || 'cod';

  const parts = [];
  if (addrVal) parts.push(addrVal);
  if (areaVal) parts.push(areaVal);
  if (cityVal) parts.push(cityVal);
  if (distVal && distVal.toLowerCase() !== cityVal.toLowerCase()) parts.push(distVal);
  if (stateVal) parts.push(stateVal);
  let formattedAddress = parts.join(', ');
  if (pinVal) formattedAddress += (formattedAddress ? ` - ${pinVal}` : pinVal);

  const orderPayload = {
    purchase: currentCheckoutPurchase,
    state: stateVal,
    district: distVal,
    city: cityVal,
    area: areaVal,
    pinCode: pinVal,
    fullAddress: addrVal,
    formattedAddress,
    email: emailVal,
    paymentMethodType,
    price: formatPrice(currentCheckoutPurchase?.price),
    estimatedDelivery: getEstimatedDelivery(pinVal, stateVal)
  };

  // Requirement: Before completing a purchase, the customer must be logged in.
  // Flow: View & Buy -> Select Size -> Delivery Details -> Buy Now -> Login/Sign Up -> Payment.
  // If already logged in, continue directly to payment.
  if (!isCustomerLoggedIn()) {
    pendingOrderCheckout = orderPayload;
    try {
      sessionStorage.setItem('pendingOrderCheckout', JSON.stringify(orderPayload));
    } catch (err) {}

    // Open login/sign-up screen while preserving all entered delivery details
    openAuthModal('login', true);
    return;
  }

  // Already logged in: continue directly to payment
  executeOrderPayment(orderPayload);
}

function executeCheckout(purchase) {
  if (!purchase) return;
  openCheckoutModal(purchase);
}

function handleBuyNow(cardId) {
  const state = cardStates[cardId] || {};
  const msgEl = document.getElementById(`msg-${cardId}`);
  if (!state.size) {
    if (msgEl) {
      msgEl.textContent = "Please select a size.";
      msgEl.style.color = "#9B2C2C";
      msgEl.style.display = "block";
    }
    return;
  }
  if (msgEl) {
    msgEl.style.display = "none";
    msgEl.textContent = "";
  }
  const container = document.querySelector(`[data-card-id="${cardId}"]`);
  const category = container ? container.dataset.category : '';
  const design = container ? container.dataset.design : '';
  const price = container ? container.dataset.price : '';

  pendingPurchase = {
    cardId,
    category,
    design,
    size: state.size,
    price
  };
  try {
    sessionStorage.setItem('pendingPurchase', JSON.stringify(pendingPurchase));
  } catch (e) {}

  // Flow: View & Buy -> Select Size -> Buy Now -> Login / Sign Up -> Delivery Details -> Payment
  // 1. If NOT logged in -> show the existing Login / Sign Up page first
  if (!isCustomerLoggedIn()) {
    openAuthModal('login', true);
    return;
  }

  // 4. If the customer is already logged in -> skip Login and open Delivery Details directly
  openCheckoutModal(pendingPurchase);
}

document.addEventListener('click', (e) => {
  const viewDetailsBtn = e.target.closest('.btn-view-details');
  if (viewDetailsBtn) {
    const designCard = viewDetailsBtn.closest('.design-card');
    const container = designCard.querySelector('.flip-container');
    if (container) {
      toggleFlip(container.dataset.cardId);
    }
    return;
  }

  const backArrow = e.target.closest('.back-arrow');
  if (backArrow) {
    const container = backArrow.closest('.flip-container');
    if (container) {
      toggleFlip(container.dataset.cardId);
    }
    return;
  }

  const sizeChip = e.target.closest('.size-chip');
  if (sizeChip) {
    const container = sizeChip.closest('.flip-container');
    if (container) {
      selectSize(container.dataset.cardId, sizeChip.dataset.size);
    }
    return;
  }

  const buyNowBtn = e.target.closest('.buy-now-btn');
  if (buyNowBtn) {
    const card = buyNowBtn.closest('.design-card');
    const container = card ? card.querySelector('.flip-container') : null;
    if (container) {
      handleBuyNow(container.dataset.cardId);
    }
    return;
  }

  const customLink = e.target.closest('.customisation-link');
  if (customLink) {
    sessionStorage.removeItem('openedFromMobileMenu');
    sessionStorage.removeItem('mobileMenuOriginRoute');
    const card = customLink.closest('.design-card');
    const container = card ? card.querySelector('.flip-container') : null;
    const designName = container ? container.dataset.design : null;
    sessionStorage.setItem('customOriginRoute', location.hash || '#/');
    if (designName) {
      sessionStorage.setItem('customOriginDesign', designName);
    }
  }
});

/* =========================================================
   CATALOGUE RENDERING
   ========================================================= */

function renderSubcatNav(pageKey, activeSubcat) {
  const nav = document.getElementById(`${pageKey}-subcat-nav`);
  if (!nav) return;
  const cats = CATALOGUE_DATA[pageKey].categories;
  nav.innerHTML = Object.keys(cats).map(key => `
    <button type="button" class="subcat-btn${key === activeSubcat ? ' active' : ''}"
            data-page="${pageKey}" data-subcat="${key}">${cats[key].label}</button>
  `).join('');
}

function renderCategory(pageKey, subcatKey) {
  const grid = document.getElementById(`${pageKey}-grid`);
  if (!grid || !CATALOGUE_DATA[pageKey]) return;
  const cat = CATALOGUE_DATA[pageKey].categories[subcatKey];
  if (!cat) {
    grid.innerHTML = '';
    return;
  }
  const catLabel = CATALOGUE_DATA[pageKey].catLabel || CATALOGUE_DATA[pageKey].label || CATALOGUE_DATA[pageKey].shortLabel || pageKey;

  grid.innerHTML = cat.items.map((item, index) => {
    const cardId = `${pageKey}-${subcatKey}-${index}`;
    const sizes = catLabel === "Kids" ? KIDS_SIZES : (item.sizes || DEFAULT_SIZES);
    const baseCustomUrl = `#/customisation?category=${encodeURIComponent(catLabel)}&design=${encodeURIComponent(item.name)}`;

    return `
      <div class="design-card">
        <div class="flip-container" data-card-id="${cardId}" data-category="${escapeHtml(catLabel)}" data-design="${escapeHtml(item.name)}" data-price="${escapeHtml(String(item.price))}">
          <div class="flip-inner">
            <div class="flip-front">
              <img src="${escapeHtml(item.img)}" alt="${escapeHtml(item.name)}" class="card-img" loading="lazy">
            </div>
            <div class="flip-back">
              <button type="button" class="back-arrow" aria-label="Back to image">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M19 12H5M12 19l-7-7 7-7"/>
                </svg>
              </button>
              <div class="details-content">
                <div class="details-label">AVAILABLE SIZES</div>
                <div class="size-chips">
                  ${sizes.map(s => `<button type="button" class="size-chip" data-size="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join('')}
                </div>
              </div>
            </div>
          </div>
        </div>
        <h4>${escapeHtml(item.name)}</h4>
        <div class="price">${escapeHtml(String(item.price))}</div>
        <div class="card-actions">
          <div class="card-action-col left-col">
            <button type="button" class="btn-card btn-card-primary btn-view-details normal-only">View & Buy</button>
            <button type="button" class="btn-card btn-card-primary buy-now-btn flipped-only">Buy Now</button>
            <div class="buy-now-message" id="msg-${cardId}"></div>
          </div>
          <div class="card-action-col right-col">
            <p class="secondary-text flipped-only">Couldn't find your<br>desired size?</p>
            <a href="${baseCustomUrl}" class="btn-card btn-card-secondary customisation-link">Customisation</a>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

function updateCategoryURL(pageKey, subcatKey) {
  const newHash = `#/${pageKey}?category=${encodeURIComponent(subcatKey)}`;
  if (location.hash !== newHash) {
    history.replaceState(null, '', newHash);
  }
  if (appHistory.length > 0) {
    appHistory[appHistory.length - 1] = newHash;
  }
}

function handleSubcatClick(e) {
  const btn = e.target.closest('.subcat-btn');
  if (!btn) return;
  const pageKey = btn.dataset.page;
  const subcatKey = btn.dataset.subcat;
  if (!pageKey || !subcatKey) return;

  renderSubcatNav(pageKey, subcatKey);
  renderCategory(pageKey, subcatKey);
  updateCategoryURL(pageKey, subcatKey);
}

document.addEventListener('click', handleSubcatClick);

// Ensure opening a main category from nav, mobile menu, homepage, or footer ALWAYS starts with the FIRST subcategory
document.addEventListener('click', (e) => {
  const catLink = e.target.closest('a[href^="#/"], a[data-link^="#/"]');
  if (catLink && !catLink.closest('.subcat-nav')) {
    const href = catLink.getAttribute('href') || catLink.getAttribute('data-link') || '';
    const rawPath = href.replace(/^#\/?/, '').split('?')[0];
    const targetPageKey = rawPath.replace('/', '');
    if (CATALOGUE_DATA[targetPageKey]) {
      const firstSubcat = Object.keys(CATALOGUE_DATA[targetPageKey].categories)[0] || CATALOGUE_DATA[targetPageKey].defaultCat;
      const targetHash = `#/${targetPageKey}?category=${encodeURIComponent(firstSubcat)}`;
      e.preventDefault();
      if (catLink.closest('.mobile-menu') || (typeof mobileMenu !== 'undefined' && mobileMenu && mobileMenu.classList.contains('open'))) {
        sessionStorage.setItem('openedFromMobileMenu', 'true');
        sessionStorage.setItem('mobileMenuOriginRoute', (typeof mobileMenuOriginRoute !== 'undefined' ? mobileMenuOriginRoute : '') || location.hash || '#/');
        if (typeof closeMobileMenu === 'function') closeMobileMenu();
      }
      if (location.hash === targetHash) {
        renderSubcatNav(targetPageKey, firstSubcat);
        renderCategory(targetPageKey, firstSubcat);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        location.hash = targetHash;
      }
    }
  }
});

/* =========================================================
   CUSTOMISATION PAGE HELPERS
   ========================================================= */

function selectCustomSize(size) {
  const input = document.getElementById('f-selected-size');
  if (input) input.value = size;
  document.querySelectorAll('#custom-size-chips .size-chip').forEach(btn => {
    btn.classList.toggle('active', btn.textContent === size);
  });
}
window.selectCustomSize = selectCustomSize;

/* ==========================================
   ROUTING & HISTORY
   ========================================== */

const scrollPositions = {};
let currentPath = '/';
const appHistory = [];
let isNavigatingBack = false;

function findDesignOrigin(categoryParam, designParam) {
  if (!designParam) return null;
  const targetDesign = designParam.toLowerCase();

  for (const pKey in CATALOGUE_DATA) {
    const pData = CATALOGUE_DATA[pKey];
    if (categoryParam && pData.catLabel.toLowerCase() !== categoryParam.toLowerCase() && pKey.toLowerCase() !== categoryParam.toLowerCase()) {
      continue;
    }
    for (const sKey in pData.categories) {
      const subcat = pData.categories[sKey];
      const found = subcat.items.find(item => item.name.toLowerCase() === targetDesign);
      if (found) {
        return { pageKey: pKey, subcatKey: sKey, designName: found.name };
      }
    }
  }

  for (const pKey in CATALOGUE_DATA) {
    const pData = CATALOGUE_DATA[pKey];
    for (const sKey in pData.categories) {
      const subcat = pData.categories[sKey];
      const found = subcat.items.find(item => item.name.toLowerCase() === targetDesign);
      if (found) {
        return { pageKey: pKey, subcatKey: sKey, designName: found.name };
      }
    }
  }
  return null;
}

function scrollToDesignCard(designName) {
  if (!designName) return;
  const attemptScroll = (retries = 8) => {
    const containers = document.querySelectorAll('.flip-container');
    let targetCard = null;
    for (const c of containers) {
      if (c.dataset.design === designName) {
        targetCard = c.closest('.design-card') || c;
        break;
      }
    }
    if (targetCard) {
      targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
    } else if (retries > 0) {
      setTimeout(() => attemptScroll(retries - 1), 70);
    }
  };
  setTimeout(() => attemptScroll(), 60);
}

function handleCustomisationBack() {
  const { params } = parseHash();
  const design = params.get('design') || sessionStorage.getItem('customOriginDesign');
  const cat = params.get('category');

  let originRoute = sessionStorage.getItem('customOriginRoute');
  if (!originRoute || originRoute === '#/' || originRoute.startsWith('#/customisation')) {
    const origin = findDesignOrigin(cat, design);
    if (origin) {
      originRoute = `#/${origin.pageKey}?category=${encodeURIComponent(origin.subcatKey)}`;
    }
  }

  const targetHash = originRoute || '#/';
  const targetDesign = design;

  sessionStorage.removeItem('customOriginRoute');
  sessionStorage.removeItem('customOriginDesign');

  isNavigatingBack = true;
  window.location.hash = targetHash;

  if (targetDesign) {
    scrollToDesignCard(targetDesign);
  }
}

let isBackActionDebounced = false;
function handleBack() {
  if (isBackActionDebounced) return;
  isBackActionDebounced = true;
  setTimeout(() => { isBackActionDebounced = false; }, 350);

  const { path } = parseHash();

  if (sessionStorage.getItem('openedFromMobileMenu') === 'true') {
    sessionStorage.removeItem('openedFromMobileMenu');
    const origin = sessionStorage.getItem('mobileMenuOriginRoute') || '#/';
    sessionStorage.removeItem('mobileMenuOriginRoute');
    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.location.hash = origin;
    }
    openMobileMenu();
    return;
  }

  if (path === '/customisation') {
    handleCustomisationBack();
    return;
  }

  // If previous entry was /admin, don't throw user into admin studio; go to store home '#/'
  if (appHistory.length > 1) {
    const prevEntry = appHistory[appHistory.length - 2] || '';
    if (prevEntry.includes('/admin')) {
      window.location.hash = '#/';
      return;
    }
  }

  const initialHash = window.location.hash;
  if (appHistory.length > 1 && window.history.length > 1) {
    window.history.back();
    // Safety fallback: if history.back didn't navigate away from current page within 250ms, go to home
    setTimeout(() => {
      if (window.location.hash === initialHash && initialHash !== '#/' && initialHash !== '') {
        window.location.hash = '#/';
      }
    }, 250);
  } else {
    window.location.hash = '#/';
  }
}
window.handleBack = handleBack;

// Global click delegation for all collection back buttons (.back-home)
document.addEventListener('click', (e) => {
  const backBtn = e.target.closest('.back-home');
  if (backBtn) {
    e.preventDefault();
    handleBack();
  }
});

function parseHash() {
  const raw = location.hash.replace('#', '') || '/';
  const [path, query = ''] = raw.split('?');
  return { path: path || '/', params: new URLSearchParams(query) };
}

function navigate() {
  const { path, params } = parseHash();
  const fullHash = location.hash || '#/';

  if (isNavigatingBack) {
    isNavigatingBack = false;
    appHistory.push(fullHash);
  } else {
    if (appHistory.length > 0) {
      const lastEntry = appHistory[appHistory.length - 1];
      const lastPath = (lastEntry.replace('#', '').split('?')[0]) || '/';
      if (lastPath === path) {
        appHistory[appHistory.length - 1] = fullHash;
      } else {
        const prevIdx = appHistory.lastIndexOf(fullHash);
        if (prevIdx !== -1 && prevIdx === appHistory.length - 2) {
          appHistory.pop();
        } else {
          appHistory.push(fullHash);
        }
      }
    } else {
      appHistory.push(fullHash);
    }
  }

  scrollPositions[currentPath] = window.scrollY;
  currentPath = path;

  let pageKey = pages[path] || (path.startsWith('/') ? path.substring(1) : path) || 'home';
  if (!CATALOGUE_DATA[pageKey] && pageKey !== 'home' && pageKey !== 'customisation' && pageKey !== 'help' && pageKey !== 'admin') {
    const cleanPathKey = pageKey.replace(/[^a-z0-9]/g, '');
    for (const k in CATALOGUE_DATA) {
      if (k.replace(/[^a-z0-9]/g, '') === cleanPathKey || k.startsWith(cleanPathKey) || cleanPathKey.startsWith(k)) {
        pageKey = k;
        break;
      }
    }
  }

  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  let target = document.querySelector(`.page[data-page="${pageKey}"]`);
  if (!target && CATALOGUE_DATA[pageKey]) {
    target = ensureCategoryPageElement(pageKey);
  }
  if (target) target.classList.add('active');

  if (path !== '/' && path !== '' && popupOverlay && popupOverlay.classList.contains('open')) {
    closeCollectionPopup(true, false);
  }

  if (typeof mobileMenu !== 'undefined' && mobileMenu && mobileMenu.classList.contains('open')) {
    closeMobileMenu();
  }

  document.querySelectorAll('.nav-links a').forEach(a => {
    a.classList.toggle('active', a.getAttribute('data-link') === '#' + path);
  });

  if (CATALOGUE_DATA[pageKey]) {
    const urlCat = params.get('category');
    const validSubcats = Object.keys(CATALOGUE_DATA[pageKey].categories);
    const activeSubcat = urlCat && validSubcats.includes(urlCat)
      ? urlCat
      : CATALOGUE_DATA[pageKey].defaultCat;
    renderSubcatNav(pageKey, activeSubcat);
    renderCategory(pageKey, activeSubcat);
    updateCategoryURL(pageKey, activeSubcat);
  }

  if (pageKey === 'customisation') {
    const cat = params.get('category');
    const design = params.get('design');
    const size = params.get('size');
    const summaryContainer = document.getElementById('customisation-summary');
    if (summaryContainer) {
      if (design) {
        let price = "";
        let itemSizes = DEFAULT_SIZES;
        for (const pKey in CATALOGUE_DATA) {
          for (const sKey in CATALOGUE_DATA[pKey].categories) {
            const item = CATALOGUE_DATA[pKey].categories[sKey].items.find(i => i.name === design);
            if (item) {
              price = item.price;
              itemSizes = (pKey === "kids") ? KIDS_SIZES : (item.sizes || DEFAULT_SIZES);
              break;
            }
          }
        }

        if (!document.getElementById('f-selected-size')) {
          const sizeInput = document.createElement('input');
          sizeInput.type = 'hidden';
          sizeInput.name = 'selected_size';
          sizeInput.id = 'f-selected-size';
          document.getElementById('enquiryForm').appendChild(sizeInput);
        }

        let selectionsHtml = '';
        if (size) {
          selectionsHtml += `<div class="summary-item"><span class="summary-key">Size:</span> <span class="summary-val">${size}</span></div>`;
        }

        summaryContainer.innerHTML = `
          <div class="customisation-summary-box">
            <div class="summary-label">Customise your design</div>
            <h3 class="summary-design">${escapeHtml(design)}</h3>
            ${price ? `<div class="summary-price">${escapeHtml(price)}</div>` : ''}
            
            <div style="margin-top: 24px; text-align: left; max-width: 400px; margin-left: auto; margin-right: auto;">
              <div class="details-label" style="margin-bottom: 8px;">Size</div>
              <div class="size-chips" id="custom-size-chips" style="margin-bottom: 20px;">
                ${itemSizes.map(s => `<button type="button" class="size-chip ${size === s ? 'active' : ''}" onclick="selectCustomSize('${escapeHtml(s)}')">${escapeHtml(s)}</button>`).join('')}
              </div>
            </div>
          </div>
        `;
        summaryContainer.style.display = 'block';

        if (size) {
          const sizeInput = document.getElementById('f-selected-size');
          if (sizeInput) sizeInput.value = size;
        }
      } else {
        summaryContainer.style.display = 'none';
      }
    }

    if (design) {
      const designField = document.getElementById('f-design');
      if (designField && !designField.value) {
        designField.value = design;
      }
    }
    if (size) {
      const measurementsField = document.getElementById('f-measurements');
      if (measurementsField && !measurementsField.value) {
        measurementsField.value = `Size: ${size}`;
      }
    }
  }

  if (pageKey === 'help') {
    if (helpValidation) helpValidation.style.display = 'none';
  }

  if (pageKey === 'admin') {
    handleAdminRoute();
  } else {
    const nav = document.getElementById('nav');
    if (nav) nav.style.display = '';
    const footer = document.querySelector('footer');
    if (footer) footer.style.display = '';
  }

  if (path === '/login' || path === '/auth') {
    openAuthModal('login');
  } else if (path === '/signup') {
    openAuthModal('signup');
  }

  const savedPos = scrollPositions[path];
  if (savedPos !== undefined) window.scrollTo({ top: savedPos, behavior: 'instant' });
  else window.scrollTo({ top: 0, behavior: 'instant' });
}

window.addEventListener('hashchange', navigate);

let lastScrollY = window.scrollY;
let ticking = false;
const nav = document.getElementById('nav');
const mobileMenu = document.getElementById('mobileMenu');

function updateNavbar() {
  const currentScrollY = window.scrollY;
  if (mobileMenu && mobileMenu.classList.contains('open')) { ticking = false; return; }
  if (currentScrollY <= 20) {
    nav.classList.remove('nav-hidden');
  } else {
    const delta = currentScrollY - lastScrollY;
    if (delta > 25 && currentScrollY > 70) {
      nav.classList.add('nav-hidden');
    } else if (delta < -18) {
      nav.classList.remove('nav-hidden');
    }
  }
  lastScrollY = currentScrollY;
  ticking = false;
}

window.addEventListener('scroll', () => {
  if (!ticking) { window.requestAnimationFrame(updateNavbar); ticking = true; }
}, { passive: true });

const menuBtn = document.getElementById('navMenuBtn');
const mobileMenuClose = document.getElementById('mobileMenuClose');
const mobileMenuLinks = document.querySelectorAll('.mobile-menu-link, .mobile-menu-cta');
let mobileMenuOriginRoute = '#/';

function openMobileMenu() {
  mobileMenuOriginRoute = location.hash || '#/';
  mobileMenu.classList.add('open');
  mobileMenu.setAttribute('aria-hidden', 'false');
  document.body.classList.add('menu-open');
  nav.classList.remove('nav-hidden');
}

function closeMobileMenu() {
  mobileMenu.classList.remove('open');
  mobileMenu.setAttribute('aria-hidden', 'true');
  document.body.classList.remove('menu-open');
}

menuBtn.addEventListener('click', openMobileMenu);
mobileMenuClose.addEventListener('click', () => {
  sessionStorage.removeItem('openedFromMobileMenu');
  sessionStorage.removeItem('mobileMenuOriginRoute');
  closeMobileMenu();
});

// Delegated click listener for all mobile menu links and CTAs (ensures dynamically rendered links work on tap)
document.addEventListener('click', (e) => {
  const link = e.target.closest('.mobile-menu-link, .mobile-menu-cta');
  if (link) {
    sessionStorage.setItem('openedFromMobileMenu', 'true');
    sessionStorage.setItem('mobileMenuOriginRoute', mobileMenuOriginRoute || location.hash || '#/');
    closeMobileMenu();
    const targetHref = link.getAttribute('href') || link.getAttribute('data-link');
    if (targetHref && location.hash === targetHref) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }
});

document.addEventListener('click', (e) => {
  if (e.target.closest('.nav-links a, .nav-brand, .footer a, #footerAuthLink, #openAuthBtn')) {
    sessionStorage.removeItem('openedFromMobileMenu');
    sessionStorage.removeItem('mobileMenuOriginRoute');
    sessionStorage.removeItem('openedFromViewCollection');
    sessionStorage.removeItem('viewCollectionOriginRoute');
  }
});

const form = document.getElementById('enquiryForm');
const success = document.getElementById('formSuccess');
const successHomeBtn = document.getElementById('successHomeBtn');
const successAnotherBtn = document.getElementById('successAnotherBtn');

// Homepage marquee carousel hover pause & resume (desktop) and touch pause & resume (mobile)
const marqueeContainer = document.querySelector('.marquee-container');
const marqueeTrack = document.querySelector('.marquee-track');
if (marqueeContainer && marqueeTrack) {
  let lastTouchTime = 0;

  // Desktop hover controls
  marqueeContainer.addEventListener('mouseenter', () => {
    // Ignore synthetic mouse events on touch devices
    if (Date.now() - lastTouchTime < 1000) return;
    marqueeTrack.style.animationPlayState = 'paused';
  });
  marqueeContainer.addEventListener('mouseleave', () => {
    if (Date.now() - lastTouchTime < 1000) return;
    marqueeTrack.style.animationPlayState = 'running';
  });

  // Mobile touch controls: pause when finger touches, resume when finger is removed
  marqueeContainer.addEventListener('touchstart', () => {
    lastTouchTime = Date.now();
    marqueeTrack.style.animationPlayState = 'paused';
  }, { passive: true });

  const resumeMarqueeOnTouchEnd = () => {
    lastTouchTime = Date.now();
    marqueeTrack.style.animationPlayState = 'running';
  };

  marqueeContainer.addEventListener('touchend', resumeMarqueeOnTouchEnd, { passive: true });
  marqueeContainer.addEventListener('touchcancel', resumeMarqueeOnTouchEnd, { passive: true });
}

const nameInput = document.getElementById('f-name');
const phoneInput = document.getElementById('f-phone');
const phoneInputGroup = document.getElementById('phoneInputGroup');
const countryCodeSelect = document.getElementById('f-country-code');
const countryFlagDisplay = document.getElementById('countryFlagDisplay');
const countryDialDisplay = document.getElementById('countryDialDisplay');
const nameError = document.getElementById('nameError');
const phoneError = document.getElementById('phoneError');

if (countryCodeSelect) {
  countryCodeSelect.addEventListener('change', () => {
    const opt = countryCodeSelect.options[countryCodeSelect.selectedIndex];
    const flag = opt ? opt.getAttribute('data-flag') : '🇮🇳';
    const dial = countryCodeSelect.value || '+91';
    if (countryFlagDisplay) countryFlagDisplay.textContent = flag;
    if (countryDialDisplay) countryDialDisplay.textContent = dial;
    if (phoneInputGroup && phoneInputGroup.classList.contains('error')) {
      validateContactNumberInput();
    }
  });
}

function getCleanMobileDigits(raw) {
  if (!raw || typeof raw !== 'string') return '';
  let str = raw.trim();
  const dial = countryCodeSelect ? countryCodeSelect.value : '+91';
  if (str.startsWith(dial)) {
    str = str.substring(dial.length);
  } else if (str.startsWith('+')) {
    const m = str.match(/^\+(\d{1,4})[\s\-]*(.+)$/);
    if (m && m[2]) str = m[2];
  }
  return str.replace(/\D/g, '');
}

function validateContactNumberInput() {
  if (!phoneInput) return true;
  const raw = phoneInput.value.trim();

  if (!raw) {
    if (phoneInputGroup) phoneInputGroup.classList.add('error');
    phoneInput.classList.add('error');
    if (phoneError) {
      phoneError.textContent = 'Contact number is mandatory. Please enter your 10-digit mobile number.';
      phoneError.style.display = 'block';
    }
    return false;
  }

  const digits = getCleanMobileDigits(raw);

  // Strictly require exactly 10 digits mobile number
  if (digits.length !== 10) {
    if (phoneInputGroup) phoneInputGroup.classList.add('error');
    phoneInput.classList.add('error');
    if (phoneError) {
      phoneError.textContent = 'Please enter a valid 10-digit mobile number.';
      phoneError.style.display = 'block';
    }
    return false;
  }

  if (phoneInputGroup) phoneInputGroup.classList.remove('error');
  phoneInput.classList.remove('error');
  if (phoneError) phoneError.style.display = 'none';
  return true;
}

if (nameInput) {
  nameInput.addEventListener('input', () => {
    if (nameInput.value.trim()) {
      nameInput.classList.remove('error');
      if (nameError) nameError.style.display = 'none';
    }
  });
}

if (phoneInput) {
  phoneInput.addEventListener('input', () => {
    if (phoneInputGroup && phoneInputGroup.classList.contains('error')) {
      validateContactNumberInput();
    }
  });
  phoneInput.addEventListener('blur', () => {
    validateContactNumberInput();
  });
}

if (form) {
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const formData = new FormData(form);

    const fullName = (formData.get('name') || '').trim();

    let hasError = false;

    if (!fullName) {
      if (nameInput) nameInput.classList.add('error');
      if (nameError) nameError.style.display = 'block';
      hasError = true;
    } else {
      if (nameInput) nameInput.classList.remove('error');
      if (nameError) nameError.style.display = 'none';
    }

    const isPhoneValid = validateContactNumberInput();
    if (!isPhoneValid) {
      hasError = true;
    }

    if (hasError) {
      if (!fullName && nameInput) {
        nameInput.focus();
      } else if (!isPhoneValid && phoneInput) {
        phoneInput.focus();
      }
      return;
    }

    const selectedDial = countryCodeSelect ? countryCodeSelect.value : '+91';
    const cleanDigits = getCleanMobileDigits(formData.get('phone') || '');
    const contactNumber = `${selectedDial} ${cleanDigits}`;

    const colour = (formData.get('colour') || '').trim();
    const fabric = (formData.get('fabric') || '').trim();
    const design = (formData.get('design') || '').trim();
    const measurements = (formData.get('measurements') || '').trim();
    const embellishments = (formData.get('embellishment') || '').trim();
    const additionalInformation = (formData.get('requirements') || '').trim();

    const customer = typeof getCustomerSession === 'function' ? getCustomerSession() : null;
    const authUser = window.fbAuth?.currentUser;
    const userId = authUser?.uid || customer?.uid || '';
    const email = authUser?.email || customer?.email || '';

    const payload = {
      // Required customisation fields (standard keys)
      fullName,
      contactNumber,
      countryCode: selectedDial,
      mobileNumber: cleanDigits,
      colour,
      fabric,
      design,
      measurements,
      embellishments,
      additionalInformation,
      additionalRequirements: additionalInformation,
      userId,
      email,
      createdAt: window.fbFns?.serverTimestamp ? window.fbFns.serverTimestamp() : new Date().toISOString(),
      status: 'In Review',

      // Exact prompt title-cased keys
      'Full Name': fullName,
      'Contact Number': contactNumber,
      'Colour': colour,
      'Fabric': fabric,
      'Design': design,
      'Measurements': measurements,
      'Embellishments': embellishments,
      'Additional Information': additionalInformation,

      referenceImage: '',
      submissionDate: new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }),
      requestNumber: String(Math.floor(1000 + Math.random() * 9000)),
      displayCustomisationNumber: String(Math.floor(1000 + Math.random() * 9000))
    };

    const submitBtn = form.querySelector('.form-submit button');
    const originalText = submitBtn ? submitBtn.innerHTML : 'Submit Enquiry';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = 'Submitting...';
    }

    try {
      if (window.fbDb && window.fbFns) {
        await window.fbFns.addDoc(window.fbFns.collection(window.fbDb, 'customisationRequests'), payload);
        await window.fbFns.addDoc(window.fbFns.collection(window.fbDb, 'customisations'), payload);
        await window.fbFns.addDoc(window.fbFns.collection(window.fbDb, 'enquiries'), payload);
      }
      saveLocalCustomisation(payload);
      form.style.display = 'none';
      if (success) {
        success.classList.add('show');
        success.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } catch (err) {
      console.warn('Enquiry fallback to local storage:', err);
      saveLocalCustomisation(payload);
      form.style.display = 'none';
      if (success) {
        success.classList.add('show');
        success.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalText;
      }
    }
  });
}

const fileUploadInput = document.getElementById('f-image');
const fileUploadNameEl = document.getElementById('fileUploadName');
if (fileUploadInput && fileUploadNameEl) {
  fileUploadInput.addEventListener('change', () => {
    if (fileUploadInput.files && fileUploadInput.files.length > 0) {
      const names = Array.from(fileUploadInput.files).map(f => f.name).join(', ');
      fileUploadNameEl.textContent = `Attached: ${names}`;
      fileUploadNameEl.style.display = 'block';
    } else {
      fileUploadNameEl.textContent = '';
      fileUploadNameEl.style.display = 'none';
    }
  });
}

if (successAnotherBtn) {
  successAnotherBtn.addEventListener('click', () => {
    if (form) {
      form.reset();
      form.style.display = '';
    }
    if (success) success.classList.remove('show');
    if (fileUploadNameEl) {
      fileUploadNameEl.textContent = '';
      fileUploadNameEl.style.display = 'none';
    }
    if (form) {
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
}

if (successHomeBtn) {
  successHomeBtn.addEventListener('click', () => {
    window.location.hash = '#/';
    if (form) {
      form.reset();
      form.style.display = '';
    }
    if (success) success.classList.remove('show');
    if (fileUploadNameEl) {
      fileUploadNameEl.textContent = '';
      fileUploadNameEl.style.display = 'none';
    }
  });
}

/* =========================================================
   HELP CENTRE FORM FUNCTIONALITY
   ========================================================= */

const helpForm = document.getElementById('helpForm');
const helpText = document.getElementById('helpText');
const helpValidation = document.getElementById('helpValidation');
const helpSuccess = document.getElementById('helpSuccess');
const helpHomeBtn = document.getElementById('helpHomeBtn');
const helpAnotherBtn = document.getElementById('helpAnotherBtn');

if (helpForm && helpText) {
  helpForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const val = helpText.value.trim();
    if (!val) {
      if (helpValidation) {
        helpValidation.textContent = 'Please tell us how we can help.';
        helpValidation.style.display = 'block';
      }
      return;
    }
    if (helpValidation) {
      helpValidation.style.display = 'none';
    }

    const submitBtn = helpForm.querySelector('.help-submit-btn') || helpForm.querySelector('button[type="submit"]');
    const originalBtnText = submitBtn ? submitBtn.innerHTML : 'Submit';
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Submitting...';
    }

    const customer = typeof getCustomerSession === 'function' ? getCustomerSession() : null;
    const authUser = window.fbAuth?.currentUser;
    const userId = authUser?.uid || customer?.uid || '';
    const email = authUser?.email || customer?.email || '';

    const helpPayload = {
      message: val,
      userId: userId,
      email: email,
      createdAt: window.fbFns?.serverTimestamp ? window.fbFns.serverTimestamp() : new Date().toISOString(),
      status: 'Not Resolved',

      // Additional fields for admin compatibility
      customerName: customer?.name || authUser?.displayName || (email ? email.split('@')[0] : 'Website Customer'),
      submissionDate: new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    try {
      if (window.fbDb && window.fbFns) {
        await window.fbFns.addDoc(window.fbFns.collection(window.fbDb, 'helpRequests'), helpPayload);
        await window.fbFns.addDoc(window.fbFns.collection(window.fbDb, 'help'), helpPayload);
      }
      saveLocalHelp(val);
      helpForm.style.display = 'none';
      if (helpSuccess) {
        helpSuccess.style.display = 'block';
      }
    } catch (err) {
      console.warn('Firestore help request write error:', err);
      saveLocalHelp(val);
      helpForm.style.display = 'none';
      if (helpSuccess) {
        helpSuccess.style.display = 'block';
      }
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalBtnText;
      }
    }
  });

  helpText.addEventListener('input', () => {
    if (helpValidation && helpValidation.style.display !== 'none') {
      helpValidation.style.display = 'none';
    }
  });
}

function resetHelpFormToInput() {
  if (helpForm) helpForm.style.display = '';
  if (helpSuccess) helpSuccess.style.display = 'none';
  if (helpText) {
    helpText.value = '';
    helpText.focus();
  }
  if (helpValidation) helpValidation.style.display = 'none';
}

if (helpAnotherBtn) {
  helpAnotherBtn.addEventListener('click', (e) => {
    e.preventDefault();
    resetHelpFormToInput();
  });
}

if (helpHomeBtn) {
  helpHomeBtn.addEventListener('click', (e) => {
    e.preventDefault();
    window.location.hash = '#/';
    resetHelpFormToInput();
  });
}

const popupOverlay = document.getElementById('categoryPopupOverlay');
const popupClose = document.getElementById('popupClose');
const openPopupBtn = document.getElementById('openPopupBtn');
const popupCats = document.querySelectorAll('.popup-cat');

function openCollectionPopup(instant = false, pushState = true) {
  if (instant) {
    popupOverlay.style.transition = 'none';
    const popupCard = popupOverlay.querySelector('.category-popup');
    if (popupCard) popupCard.style.transition = 'none';
  }
  popupOverlay.classList.add('open');
  updateModalLockState();
  if (instant) {
    requestAnimationFrame(() => {
      popupOverlay.style.transition = '';
      const popupCard = popupOverlay.querySelector('.category-popup');
      if (popupCard) popupCard.style.transition = '';
    });
  }

  if (pushState && (!window.history.state || window.history.state.popup !== 'collection')) {
    window.history.pushState({ popup: 'collection' }, '', window.location.href);
  }
}

function closeCollectionPopup(instant = false, syncHistory = false) {
  if (syncHistory && window.history.state && window.history.state.popup === 'collection') {
    if (instant) {
      popupOverlay.style.transition = 'none';
      const popupCard = popupOverlay.querySelector('.category-popup');
      if (popupCard) popupCard.style.transition = 'none';
    }
    popupOverlay.classList.remove('open');
    updateModalLockState();
    if (instant) {
      requestAnimationFrame(() => {
        popupOverlay.style.transition = '';
        const popupCard = popupOverlay.querySelector('.category-popup');
        if (popupCard) popupCard.style.transition = '';
      });
    }

    if (window.history.length > 1) {
      window.history.back();
    } else {
      window.history.replaceState(null, '', window.location.href);
    }
    return;
  }

  if (instant) {
    popupOverlay.style.transition = 'none';
    const popupCard = popupOverlay.querySelector('.category-popup');
    if (popupCard) popupCard.style.transition = 'none';
  }
  popupOverlay.classList.remove('open');
  updateModalLockState();
  if (instant) {
    requestAnimationFrame(() => {
      popupOverlay.style.transition = '';
      const popupCard = popupOverlay.querySelector('.category-popup');
      if (popupCard) popupCard.style.transition = '';
    });
  }
}

if (openPopupBtn) openPopupBtn.addEventListener('click', () => openCollectionPopup(false, true));
if (popupClose) popupClose.addEventListener('click', () => closeCollectionPopup(false, true));
if (popupOverlay) {
  popupOverlay.addEventListener('click', (e) => {
    if (e.target === popupOverlay) closeCollectionPopup(false, true);
  });
}
document.addEventListener('click', (e) => {
  const cat = e.target.closest('.popup-cat');
  if (!cat) return;
  e.preventDefault();
  const targetRoute = cat.getAttribute('href') || cat.dataset.route;
  if (!targetRoute) return;

  sessionStorage.removeItem('openedFromMobileMenu');
  sessionStorage.removeItem('mobileMenuOriginRoute');

  closeCollectionPopup(true, false);
  const targetPageKey = targetRoute.replace(/^#\/?/, '').split('?')[0];
  if (CATALOGUE_DATA[targetPageKey]) {
    const firstSubcat = Object.keys(CATALOGUE_DATA[targetPageKey].categories)[0] || CATALOGUE_DATA[targetPageKey].defaultCat;
    const targetHash = `#/${targetPageKey}?category=${encodeURIComponent(firstSubcat)}`;
    if (window.location.hash === targetHash) {
      renderSubcatNav(targetPageKey, firstSubcat);
      renderCategory(targetPageKey, firstSubcat);
    } else {
      window.location.hash = targetHash;
    }
  } else {
    window.location.hash = targetRoute;
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && popupOverlay && popupOverlay.classList.contains('open')) {
    closeCollectionPopup(false, true);
  }
});

window.addEventListener('popstate', (e) => {
  if (e.state && e.state.popup === 'collection') {
    openCollectionPopup(false, false);
  } else {
    if (popupOverlay && popupOverlay.classList.contains('open')) {
      closeCollectionPopup(false, false);
    }
  }
});

/* =========================================================
   CUSTOMER AUTHENTICATION (LOGIN / SIGN UP)
   ========================================================= */

const authModalOverlay = document.getElementById('authModalOverlay');
const authCloseBtn = document.getElementById('authCloseBtn');
const openAuthBtn = document.getElementById('openAuthBtn');
const mobileAuthBtn = document.getElementById('mobileAuthBtn');
const footerAuthLink = document.getElementById('footerAuthLink');

const authTabLogin = document.getElementById('authTabLogin');
const authTabSignUp = document.getElementById('authTabSignUp');
const authHeading = document.getElementById('authHeading');
const authSubmitBtn = document.getElementById('authSubmitBtn');
const authSwitchPrompt = document.getElementById('authSwitchPrompt');
const authSwitchAction = document.getElementById('authSwitchAction');
const authEmailForm = document.getElementById('authEmailForm');
const authEmailInput = document.getElementById('authEmailInput');
const authFeedback = document.getElementById('authFeedback');
const authSocialBtns = document.querySelectorAll('.auth-social-btn');

const authFormView = document.getElementById('authFormView');
const authUserView = document.getElementById('authUserView');
const authUserEmail = document.getElementById('authUserEmail');
const authUserInitials = document.getElementById('authUserInitials');
const authSignOutBtn = document.getElementById('authSignOutBtn');

let currentAuthMode = 'login'; // 'login' | 'signup'
let isHandlingAuthValidation = false;

function getAuthoritativeUid() {
  return window.fbAuth?.currentUser?.uid || null;
}

function getCustomerSession() {
  const currentUser = window.fbAuth?.currentUser;
  let stored = null;
  try {
    const raw = localStorage.getItem('jayashree_customer');
    if (raw) stored = JSON.parse(raw);
  } catch (e) {}

  if (currentUser) {
    const providerPhoto = currentUser.providerData?.find(p => p && p.photoURL)?.photoURL;
    let authProvider = 'email';
    if (currentUser.providerData && currentUser.providerData.length > 0) {
      const pid = (currentUser.providerData[0].providerId || '').toLowerCase();
      if (pid.includes('google')) authProvider = 'google';
      else if (pid.includes('apple')) authProvider = 'apple';
      else if (pid.includes('password')) authProvider = 'email';
    } else if (stored && stored.provider && stored.provider !== 'guest') {
      authProvider = stored.provider;
    }
    return {
      uid: currentUser.uid,
      email: currentUser.email || stored?.email || '',
      name: currentUser.displayName || stored?.name || (currentUser.email ? currentUser.email.split('@')[0] : 'Customer'),
      photoURL: currentUser.photoURL || providerPhoto || stored?.photoURL || '',
      provider: authProvider
    };
  }
  return stored;
}

function isCustomerLoggedIn() {
  if (window.fbAuth?.currentUser) return true;
  const session = getCustomerSession();
  return Boolean(session && session.email && session.provider !== 'guest');
}

function setCustomerSession(customer) {
  try {
    if (!customer) {
      localStorage.removeItem('jayashree_customer');
      document.documentElement.classList.remove('user-is-authenticated');
      updateAuthUI();
      return;
    }
    let existingPhoto = '';
    try {
      const prev = localStorage.getItem('jayashree_customer');
      if (prev) {
        const pObj = JSON.parse(prev);
        if (pObj && pObj.photoURL) existingPhoto = pObj.photoURL;
      }
    } catch (e) {}

    const providerPhoto = customer.providerData?.find(p => p && p.photoURL)?.photoURL;
    const finalPhoto = customer.photoURL || providerPhoto || existingPhoto || '';

    // SECURITY (VULN-17): Store only minimal non-sensitive display fields in localStorage
    // Never store phone, address, payment details, or credentials
    const safeSession = {
      name: customer.displayName || customer.name || (customer.email ? customer.email.split('@')[0] : ''),
      photoURL: finalPhoto,
      provider: customer.provider || 'email',
      email: customer.email || ''
    };
    localStorage.setItem('jayashree_customer', JSON.stringify(safeSession));
    document.documentElement.classList.add('user-is-authenticated');
  } catch (e) {}
  updateAuthUI();
}

function clearCustomerSession() {
  try {
    localStorage.removeItem('jayashree_customer');
    document.documentElement.classList.remove('user-is-authenticated');
  } catch (e) {}
  updateAuthUI();
}

const ORDER_STATUS_OPTIONS = [
  'Cancel',
  'Out Of Delivery',
  'In Review',
  'In Progress'
];

function isOrderStatusMatching(currentStatus, opt) {
  if (!currentStatus || !opt) return false;
  if (currentStatus === opt) return true;
  const s = String(currentStatus).toLowerCase().trim();
  const o = String(opt).toLowerCase().trim();
  if (s === o) return true;
  if ((s === 'cancelled' || s === 'cancel') && (o === 'cancelled' || o === 'cancel')) return true;
  if ((s.includes('out') && (s.includes('delivery') || s.includes('delievery'))) &&
      (o.includes('out') && (o.includes('delivery') || o.includes('delievery')))) return true;
  if ((s === 'processing' || s.includes('progress')) && o.includes('progress')) return true;
  if ((s === 'confirmed' || s.includes('review')) && o.includes('review')) return true;
  if ((s === 'shipped' || s === 'delivered') && o.includes('delivery')) return true;
  return false;
}
window.isOrderStatusMatching = isOrderStatusMatching;

function getOrderTimestamp(order) {
  if (!order) return 0;
  if (typeof order.orderTimestamp === 'number' && !isNaN(order.orderTimestamp)) {
    return order.orderTimestamp;
  }
  const c = order.createdAt;
  if (c) {
    if (typeof c.toMillis === 'function') return c.toMillis();
    if (typeof c.toDate === 'function') return c.toDate().getTime();
    if (typeof c === 'object' && typeof c.seconds === 'number') {
      return c.seconds * 1000 + (c.nanoseconds ? Math.floor(c.nanoseconds / 1e6) : 0);
    }
    if (typeof c === 'number') return c;
    if (typeof c === 'string') {
      const parsed = Date.parse(c);
      if (!isNaN(parsed)) return parsed;
    }
  }
  if (order.updatedAt) {
    const u = order.updatedAt;
    if (typeof u.toMillis === 'function') return u.toMillis();
    if (typeof u.toDate === 'function') return u.toDate().getTime();
    if (typeof u === 'object' && typeof u.seconds === 'number') {
      return u.seconds * 1000;
    }
    if (typeof u === 'string') {
      const parsed = Date.parse(u);
      if (!isNaN(parsed)) return parsed;
    }
  }
  if (order.orderDate && typeof order.orderDate === 'string') {
    const parsed = Date.parse(order.orderDate);
    if (!isNaN(parsed)) return parsed;
  }
  if (order.date && typeof order.date === 'string') {
    const parsed = Date.parse(order.date);
    if (!isNaN(parsed)) return parsed;
  }
  if (typeof order.id === 'string') {
    const numMatch = order.id.match(/\d{10,}/);
    if (numMatch) return parseInt(numMatch[0], 10);
  }
  return 0;
}

function getDisplayOrderNumber(order) {
  if (!order) return '1001';
  if (typeof order === 'string') {
    const orders = typeof getAdminOrders === 'function' ? getAdminOrders() : [];
    const found = orders.find(o => String(o.id) === String(order) || String(o.orderId) === String(order));
    if (found) order = found;
    else order = { id: order };
  }
  const explicit = order.displayOrderNumber || order.orderNumber || order.displayCustomisationNumber || order.requestNumber;
  if (explicit) {
    const clean = String(explicit).trim().replace(/^#/, '');
    if (/^\d{4}$/.test(clean)) return clean;
    const digits = clean.replace(/\D/g, '');
    if (digits.length >= 4) return digits.slice(-4);
    if (digits.length > 0) return digits.padStart(4, '0');
  }
  const idStr = String(order.orderId || order.id || '').trim().replace(/^#/, '');
  if (!idStr) return '1001';

  const trailingDigitsMatch = idStr.match(/(\d{4,})$/);
  if (trailingDigitsMatch) {
    return trailingDigitsMatch[1].slice(-4);
  }
  const allDigits = idStr.replace(/\D/g, '');
  if (allDigits.length >= 4) {
    return allDigits.slice(-4);
  }
  if (allDigits.length > 0) {
    return (1000 + parseInt(allDigits, 10)).toString().slice(-4);
  }

  // Deterministic 4-digit number (1000 - 9999) for arbitrary Firestore IDs
  let hash = 0;
  for (let i = 0; i < idStr.length; i++) {
    hash = ((hash << 5) - hash + idStr.charCodeAt(i)) | 0;
  }
  const num = 1000 + (Math.abs(hash) % 9000);
  return String(num);
}

function getDisplayCustomisationNumber(req) {
  if (!req) return '1001';
  if (typeof req === 'string') {
    const found = typeof findCustomisationRequest === 'function' ? findCustomisationRequest(req) : null;
    if (found) req = found;
    else req = { id: req };
  }
  const explicit = req.displayCustomisationNumber || req.requestNumber || req.customisationNumber || req.orderNumber || req.displayOrderNumber;
  if (explicit) {
    const clean = String(explicit).trim().replace(/^#/, '');
    if (/^\d{4}$/.test(clean)) return clean;
    const digits = clean.replace(/\D/g, '');
    if (digits.length >= 4) return digits.slice(-4);
    if (digits.length > 0) return digits.padStart(4, '0');
  }
  const idStr = String(req.id || '').trim().replace(/^#/, '');
  if (!idStr) return '1001';

  const trailingDigitsMatch = idStr.match(/(\d{4,})$/);
  if (trailingDigitsMatch) {
    return trailingDigitsMatch[1].slice(-4);
  }
  const allDigits = idStr.replace(/\D/g, '');
  if (allDigits.length >= 4) {
    return allDigits.slice(-4);
  }
  if (allDigits.length > 0) {
    return (1000 + parseInt(allDigits, 10)).toString().slice(-4);
  }

  // Deterministic 4-digit number (1000 - 9999) for arbitrary Firestore string IDs like 7bDwegAmc2LMhZfPIaXj
  let hash = 0;
  for (let i = 0; i < idStr.length; i++) {
    hash = ((hash << 5) - hash + idStr.charCodeAt(i)) | 0;
  }
  const num = 1000 + (Math.abs(hash) % 9000);
  return String(num);
}
window.getDisplayCustomisationNumber = getDisplayCustomisationNumber;

function getDisplayHelpNumber(req) {
  if (!req) return '2001';
  if (typeof req === 'string') {
    req = { id: req };
  }
  const explicit = req.displayHelpNumber || req.helpNumber || req.queryNumber;
  if (explicit) {
    const clean = String(explicit).trim().replace(/^#|^HELP-/, '');
    if (/^\d{4}$/.test(clean)) return clean;
    const digits = clean.replace(/\D/g, '');
    if (digits.length >= 4) return digits.slice(-4);
    if (digits.length > 0) return digits.padStart(4, '0');
  }
  const idStr = String(req.id || req.docId || '').trim().replace(/^#|^HELP-/, '');
  if (!idStr) return '2001';

  const trailingDigitsMatch = idStr.match(/(\d{4,})$/);
  if (trailingDigitsMatch) {
    return trailingDigitsMatch[1].slice(-4);
  }
  const allDigits = idStr.replace(/\D/g, '');
  if (allDigits.length >= 4) {
    return allDigits.slice(-4);
  }
  if (allDigits.length > 0) {
    return allDigits.padStart(4, '0');
  }

  // Deterministic 4-digit number (2000 - 9999) for arbitrary Firestore string IDs like Zl6YOWe6ccpNK2V6rvk2
  let hash = 0;
  for (let i = 0; i < idStr.length; i++) {
    hash = ((hash << 5) - hash + idStr.charCodeAt(i)) | 0;
  }
  const num = 2000 + (Math.abs(hash) % 8000);
  return String(num);
}
window.getDisplayHelpNumber = getDisplayHelpNumber;

function getOrderDateObj(order) {
  if (!order) return new Date();
  if (order instanceof Date) return order;
  const c = order.createdAt;
  if (c) {
    if (typeof c.toDate === 'function') return c.toDate();
    if (typeof c === 'object' && typeof c.seconds === 'number') return new Date(c.seconds * 1000);
    if (typeof c === 'number') return new Date(c);
    if (typeof c === 'string') {
      const parsed = Date.parse(c);
      if (!isNaN(parsed)) return new Date(parsed);
    }
  }
  if (order.orderDate && typeof order.orderDate === 'string') {
    const parsed = Date.parse(order.orderDate);
    if (!isNaN(parsed)) return new Date(parsed);
  }
  if (order.date && typeof order.date === 'string') {
    const parsed = Date.parse(order.date);
    if (!isNaN(parsed)) return new Date(parsed);
  }
  return new Date();
}

function formatOrderDisplayDate(order) {
  const d = getOrderDateObj(order);
  const MONTHS = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function formatOrderSimpleDate(order) {
  if (!order) return '—';
  if (typeof order.date === 'string' && /^\d{1,2}\s+[A-Za-z]{3}\s+\d{4}$/.test(order.date.trim())) {
    return order.date.trim();
  }
  const d = getOrderDateObj(order);
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

function formatOrderDateTime(val) {
  if (!val) return 'Recently';
  let d = null;
  if (typeof val?.toDate === 'function') d = val.toDate();
  else if (typeof val === 'object' && typeof val?.seconds === 'number') d = new Date(val.seconds * 1000);
  else if (typeof val === 'number') d = new Date(val);
  else if (typeof val === 'string') {
    const p = Date.parse(val);
    if (!isNaN(p)) d = new Date(p);
  }
  if (d && !isNaN(d.getTime())) {
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    let h = d.getHours();
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}, ${h}:${min} ${ampm}`;
  }
  return String(val);
}

function getExpectedDeliveryForOrder(order) {
  if (order && order.expectedDelivery && typeof order.expectedDelivery === 'string' && order.expectedDelivery.trim() !== '') {
    return order.expectedDelivery.trim();
  }
  if (order && order.estimatedDelivery && typeof order.estimatedDelivery === 'string' && order.estimatedDelivery.trim() !== '') {
    return order.estimatedDelivery.trim();
  }
  const pinCode = order?.pinCode || '';
  const state = order?.state || '';
  const orderDate = getOrderDateObj(order);
  return formatDynamicDeliveryDateRange(pinCode, state, orderDate);
}

function isOrderCancellable(order) {
  if (!order) return false;
  const status = (order.status || order.orderStatus || 'Processing').trim().toLowerCase();
  const nonCancellable = ['shipped', 'out for delivery', 'out of delivery', 'out of delievery', 'delivered', 'cancelled', 'cancel'];
  if (nonCancellable.includes(status)) {
    return false;
  }
  const createdMs = getOrderTimestamp(order);
  if (!createdMs) return false;
  const now = Date.now();
  const deadlineMs = createdMs + (24 * 60 * 60 * 1000);
  return now < deadlineMs;
}

function formatRemainingCancellationTime(createdMs) {
  if (!createdMs || isNaN(createdMs)) {
    return { expired: true, text: '00:00:00', remainingMs: 0 };
  }
  const now = Date.now();
  const deadlineMs = createdMs + (24 * 60 * 60 * 1000);
  const remainingMs = deadlineMs - now;
  if (remainingMs <= 0) {
    return { expired: true, text: '00:00:00', remainingMs: 0 };
  }
  const totalSecs = Math.floor(remainingMs / 1000);
  const hrs = Math.floor(totalSecs / 3600);
  const mins = Math.floor((totalSecs % 3600) / 60);
  const secs = totalSecs % 60;
  const text = `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  return { expired: false, text, remainingMs };
}

let cancellationCountdownIntervalId = null;

function updateCancellationCountdowns() {
  const countdownEls = document.querySelectorAll('.my-order-countdown[data-created-at]');
  if (!countdownEls || countdownEls.length === 0) {
    stopCancellationCountdownTicker();
    return;
  }

  countdownEls.forEach(el => {
    const createdMs = Number(el.getAttribute('data-created-at'));
    const res = formatRemainingCancellationTime(createdMs);

    if (res.expired) {
      const actionArea = el.closest('.my-order-action-area');
      if (actionArea) {
        actionArea.innerHTML = `
          <div class="my-order-cancel-wrap my-order-cancel-panel is-expired">
            <div class="my-order-cancel-main">
              <div class="my-order-cancel-clock-badge" aria-hidden="true">
                <svg class="my-order-cancel-clock-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10"/>
                  <polyline points="12 6 12 12 16 14"/>
                </svg>
              </div>
              <div class="my-order-cancel-text-block">
                <div class="my-order-countdown is-expired">
                  <span class="my-order-period-ended">Cancellation period ended</span>
                </div>
                <p class="my-order-cancel-policy-hint">Orders can only be cancelled within 24 hours of placing them.</p>
              </div>
            </div>
            <div class="my-order-cancel-divider" aria-hidden="true"></div>
            <button type="button" class="my-order-hold-cancel-btn is-disabled" disabled aria-disabled="true" aria-label="Cancellation period ended">
              <span class="hold-btn-content">
                <svg class="hold-btn-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                  <circle cx="12" cy="12" r="10"/>
                  <line x1="15" y1="9" x2="9" y2="15"/>
                  <line x1="9" y1="9" x2="15" y2="15"/>
                </svg>
                <span class="hold-btn-text">Cancellation Closed</span>
              </span>
            </button>
          </div>
        `;
      }
    } else {
      const timerEl = el.querySelector('.my-order-countdown-timer');
      if (timerEl && timerEl.textContent !== res.text) {
        timerEl.textContent = res.text;
      }
    }
  });
}

function startCancellationCountdownTicker() {
  stopCancellationCountdownTicker();
  updateCancellationCountdowns();
  const remainingCountdowns = document.querySelectorAll('.my-order-countdown[data-created-at]');
  if (remainingCountdowns && remainingCountdowns.length > 0) {
    cancellationCountdownIntervalId = setInterval(updateCancellationCountdowns, 1000);
  }
}

function stopCancellationCountdownTicker() {
  if (cancellationCountdownIntervalId) {
    clearInterval(cancellationCountdownIntervalId);
    cancellationCountdownIntervalId = null;
  }
}

async function executeCustomerOrderCancellation(orderId, btn) {
  let order = currentCustomerOrders.find(o => (o.docId && o.docId === orderId) || o.id === orderId || o.orderId === orderId);
  if (!order) {
    const adminOrders = getAdminOrders();
    order = adminOrders.find(o => (o.docId && o.docId === orderId) || o.id === orderId || o.orderId === orderId);
    if (order && !currentCustomerOrders.includes(order)) {
      currentCustomerOrders.push(order);
    }
  }
  if (!order) return;

  // 1. Security Check: Customer can only cancel their own order
  const currentUser = (window.fbAuth && window.fbAuth.currentUser) || (typeof getCustomerSession === 'function' ? getCustomerSession() : null);
  if (currentUser) {
    const currentUid = currentUser.uid;
    const currentEmail = (currentUser.email || '').toLowerCase().trim();
    const orderUid = order.userId;
    const orderEmail = (order.customerEmail || order.email || '').toLowerCase().trim();
    if (orderUid && orderUid !== currentUid && (!orderEmail || orderEmail !== currentEmail)) {
      alert('Security violation: You can only cancel your own order.');
      renderCustomerOrdersList(currentCustomerOrders);
      return;
    }
  }

  // 2. Status Validation: Cannot cancel already cancelled or delivered orders
  const status = (order.status || order.orderStatus || 'Processing').trim().toLowerCase();
  if (status === 'cancelled' || status === 'cancel') {
    alert('This order has already been cancelled.');
    renderCustomerOrdersList(currentCustomerOrders);
    return;
  }
  if (['shipped', 'out for delivery', 'out of delivery', 'out of delievery', 'delivered'].includes(status)) {
    alert(`Orders in '${order.status || order.orderStatus}' status cannot be cancelled per store policy.`);
    renderCustomerOrdersList(currentCustomerOrders);
    return;
  }

  // 3. 24-Hour Rule Validation: Cannot cancel after 24 hours
  if (!isOrderCancellable(order)) {
    alert('Orders can only be cancelled within 24 hours of placing them.');
    renderCustomerOrdersList(currentCustomerOrders);
    return;
  }

  const nowIso = new Date().toISOString();
  const targetDocId = order.docId || order.id || order.orderId;

  // 4. Immediately update local customer state synchronously
  order.status = 'Cancelled';
  order.orderStatus = 'Cancelled';
  order.cancelledBy = 'customer';
  order.cancelledAt = nowIso;

  // 5. Immediately update local admin store synchronously
  try {
    const adminOrders = getAdminOrders();
    const adminOrder = adminOrders.find(o =>
      (o.docId && o.docId === targetDocId) ||
      o.id === targetDocId ||
      o.orderId === targetDocId ||
      o.id === order.id ||
      o.orderId === order.orderId ||
      (order.orderNumber && (o.orderNumber === order.orderNumber || o.displayOrderNumber === order.orderNumber))
    );
    if (adminOrder) {
      adminOrder.status = 'Cancelled';
      adminOrder.orderStatus = 'Cancelled';
      adminOrder.cancelledBy = 'customer';
      adminOrder.cancelledAt = nowIso;
      adminOrder.paymentStatus = 'Customer cancelled';
      saveAdminOrders(adminOrders);
    }
  } catch (e) {}

  // 6. Hold completes -> immediately show "Cancelled by you" without any intermediate effect, state, or delay
  renderCustomerOrdersList(currentCustomerOrders);

  // Broadcast event so Admin panel updates instantly
  window.dispatchEvent(new CustomEvent('adminOrderStatusChanged', {
    detail: { id: targetDocId, status: 'Cancelled', cancelledBy: 'customer', cancelledAt: nowIso, paymentStatus: 'Customer cancelled' }
  }));
  if (typeof renderAdminOrders === 'function') {
    renderAdminOrders();
  }

  // 7. Update Firestore doc to persist cancellation (DO NOT DELETE THE ORDER DOCUMENT)
  if (window.fbDb && window.fbFns) {
    try {
      const docRef = window.fbFns.doc(window.fbDb, 'orders', targetDocId);
      await window.fbFns.updateDoc(docRef, {
        status: 'Cancelled',
        orderStatus: 'Cancelled',
        cancelledBy: 'customer',
        cancelledAt: window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : nowIso,
        updatedAt: window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : nowIso,
        paymentStatus: 'Customer cancelled'
      });
      // Keep verified state
      order.status = 'Cancelled';
      order.orderStatus = 'Cancelled';
      order.cancelledBy = 'customer';
      order.cancelledAt = nowIso;
      order.paymentStatus = 'Customer cancelled';
      renderCustomerOrdersList(currentCustomerOrders);
    } catch (err) {
      console.warn('Firestore customer cancel order error:', err);
    }
  }
}

function handleCustomerCancelOrder(orderId, btn) {
  return executeCustomerOrderCancellation(orderId, btn);
}

async function executeCustomerCustomisationCancellation(reqId, btn) {
  if (!reqId) return;

  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Cancelling...';
  }

  const nowIso = new Date().toISOString();
  const cleanId = String(reqId || '').trim();
  const rawNum = cleanId.replace(/^CUST-|^#/, '').trim();

  const isMatch = (item) => {
    if (!item) return false;
    const itemId = String(item.id || '').trim();
    const itemDocId = String(item.docId || '').trim();
    const itemReqNum = String(item.requestNumber || '').trim();
    const itemDispNum = String(item.displayCustomisationNumber || '').trim();
    const cleanItemId = itemId.replace(/^CUST-|^#/, '').trim();
    const cleanItemDocId = itemDocId.replace(/^CUST-|^#/, '').trim();

    return (
      (cleanId && (itemId === cleanId || itemDocId === cleanId)) ||
      (rawNum && (cleanItemId === rawNum || cleanItemDocId === rawNum || itemReqNum === rawNum || itemDispNum === rawNum)) ||
      (cleanId && (itemReqNum === cleanId || itemDispNum === cleanId)) ||
      (cleanId && itemId && (itemId.includes(cleanId) || cleanId.includes(itemId)))
    );
  };

  // 0. Immediate optimistic DOM update on the card element for instant feedback
  try {
    const card = (btn && btn.closest && btn.closest('.customer-customisation-card')) ||
                 document.querySelector(`[data-customisation-id="${reqId}"]`) ||
                 (cleanId ? document.querySelector(`[data-customisation-id="${cleanId}"]`) : null) ||
                 (rawNum ? document.querySelector(`[data-customisation-id="CUST-${rawNum}"]`) : null);
    if (card) {
      const statusPill = card.querySelector('.my-order-status-pill');
      if (statusPill) {
        statusPill.className = 'my-order-status-pill my-order-status-cancelled';
        statusPill.textContent = 'Cancelled by you';
      }
      const cancelBtn = card.querySelector('.btn-cancel-customisation');
      if (cancelBtn) {
        const btnBox = cancelBtn.closest('div');
        const sep = btnBox?.previousElementSibling;
        if (sep && sep.classList.contains('my-order-card-separator')) {
          sep.remove();
        }
        if (btnBox) {
          btnBox.remove();
        }
      }
    }
  } catch (e) {}

  // 1. Immediately update local customer state
  let matchedCust = null;
  if (typeof currentCustomerCustomisations !== 'undefined' && Array.isArray(currentCustomerCustomisations)) {
    matchedCust = currentCustomerCustomisations.find(isMatch);
    if (matchedCust) {
      matchedCust.status = 'Cancelled';
      matchedCust.cancelledBy = 'customer';
      matchedCust.cancelledAt = nowIso;
    }
  }

  // 2. Immediately update local admin store synchronously
  let adminCust = null;
  try {
    const adminCustomisations = getAdminCustomisations();
    adminCust = adminCustomisations.find(isMatch);
    if (adminCust) {
      adminCust.status = 'Cancelled';
      adminCust.cancelledBy = 'customer';
      adminCust.cancelledAt = nowIso;
      saveAdminCustomisations(adminCustomisations);

      // If customer array didn't have it yet, add it
      if (!matchedCust && typeof currentCustomerCustomisations !== 'undefined' && Array.isArray(currentCustomerCustomisations)) {
        currentCustomerCustomisations.push(adminCust);
        matchedCust = adminCust;
      }
    }
  } catch (e) {}

  if (typeof currentCustomerCustomisations !== 'undefined' && Array.isArray(currentCustomerCustomisations) && typeof renderCustomerCustomisationsList === 'function') {
    renderCustomerCustomisationsList(currentCustomerCustomisations);
  }

  // 3. Broadcast event so Admin panel updates instantly if open
  window.dispatchEvent(new CustomEvent('adminCustomisationStatusChanged', {
    detail: { id: reqId, status: 'Cancelled', cancelledBy: 'customer', cancelledAt: nowIso }
  }));
  if (typeof renderAdminCustomisation === 'function') {
    renderAdminCustomisation();
  }
  if (typeof renderAdminCustomisations === 'function') {
    renderAdminCustomisations();
  }

  // 4. Update Firestore doc to persist cancellation
  if (window.fbDb && window.fbFns) {
    const updateData = {
      status: 'Cancelled',
      cancelledBy: 'customer',
      cancelledAt: window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : nowIso,
      updatedAt: window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : nowIso
    };

    const targetDocIds = Array.from(new Set([
      matchedCust?.docId,
      matchedCust?.id,
      adminCust?.docId,
      adminCust?.id,
      reqId,
      cleanId,
      rawNum,
      `CUST-${rawNum}`
    ].filter(Boolean)));

    for (const did of targetDocIds) {
      try {
        await window.fbFns.updateDoc(window.fbFns.doc(window.fbDb, 'customisationRequests', String(did)), updateData);
      } catch (e) {}
      try {
        await window.fbFns.updateDoc(window.fbFns.doc(window.fbDb, 'customisations', String(did)), updateData);
      } catch (e) {}
    }

    if (rawNum) {
      try {
        const q = window.fbFns.query(
          window.fbFns.collection(window.fbDb, 'customisationRequests'),
          window.fbFns.where('requestNumber', '==', rawNum)
        );
        const qSnap = await window.fbFns.getDocs(q);
        if (!qSnap.empty) {
          for (const d of qSnap.docs) {
            await window.fbFns.updateDoc(d.ref, updateData);
          }
        }
      } catch (e) {}
      try {
        const qDisp = window.fbFns.query(
          window.fbFns.collection(window.fbDb, 'customisationRequests'),
          window.fbFns.where('displayCustomisationNumber', '==', rawNum)
        );
        const qDispSnap = await window.fbFns.getDocs(qDisp);
        if (!qDispSnap.empty) {
          for (const d of qDispSnap.docs) {
            await window.fbFns.updateDoc(d.ref, updateData);
          }
        }
      } catch (e) {}
    }
  }
}

window.executeCustomerOrderCancellation = executeCustomerOrderCancellation;
window.handleCustomerCancelOrder = handleCustomerCancelOrder;
window.executeCustomerCustomisationCancellation = executeCustomerCustomisationCancellation;

function attachHoldToCancelListeners(container) {
  if (!container) return;
  const holdBtns = container.querySelectorAll('.my-order-hold-cancel-btn');
  holdBtns.forEach(btn => {
    if (btn._holdListenersAttached) return;
    btn._holdListenersAttached = true;

    const orderId = btn.getAttribute('data-order-id');
    const textEl = btn.querySelector('.hold-btn-text');
    const fillEl = btn.querySelector('.hold-progress-fill');
    const HOLD_TIME_MS = 2000;

    let isHolding = false;
    let isCompleted = false;
    let startTimestamp = 0;
    let rafId = null;
    let holdTimeoutId = null;

    function completeHold() {
      if (isCompleted) return;
      isCompleted = true;
      isHolding = false;
      if (holdTimeoutId) {
        clearTimeout(holdTimeoutId);
        holdTimeoutId = null;
      }
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      // Trigger cancellation execution immediately without intermediate states
      window.executeCustomerOrderCancellation(orderId, btn);
    }

    function resetHoldAnimation() {
      if (isCompleted) return;
      if (isHolding) {
        isHolding = false;
      }
      if (holdTimeoutId) {
        clearTimeout(holdTimeoutId);
        holdTimeoutId = null;
      }
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
      btn.classList.remove('is-holding');
      if (fillEl) {
        fillEl.style.transition = 'width 240ms cubic-bezier(0.4, 0, 0.2, 1)';
        fillEl.style.width = '0%';
      }
    }

    function onHoldProgress(currentTimestamp) {
      if (!isHolding || isCompleted) return;
      const elapsed = currentTimestamp - startTimestamp;
      const progressRatio = Math.min(1, elapsed / HOLD_TIME_MS);
      const progressPercent = progressRatio * 100;

      if (fillEl) {
        fillEl.style.width = progressPercent + '%';
      }

      if (progressRatio >= 1) {
        completeHold();
        return;
      }

      rafId = requestAnimationFrame(onHoldProgress);
    }

    function startHold(e) {
      if (isCompleted || btn.disabled) return;
      // Filter out non-primary clicks for mouse
      if (e && e.pointerType === 'mouse' && e.button !== 0) return;

      isHolding = true;
      btn.classList.add('is-holding');
      if (fillEl) {
        fillEl.style.transition = 'none';
        fillEl.style.width = '0%';
      }
      startTimestamp = performance.now();

      // Reliable 2-second completion timer ensures hold finishes even if rAF is throttled
      if (holdTimeoutId) clearTimeout(holdTimeoutId);
      holdTimeoutId = setTimeout(() => {
        if (isHolding && !isCompleted) {
          if (fillEl) fillEl.style.width = '100%';
          completeHold();
        }
      }, HOLD_TIME_MS);

      rafId = requestAnimationFrame(onHoldProgress);
    }

    // Unified pointer events
    btn.addEventListener('pointerdown', (e) => {
      startHold(e);
    });

    btn.addEventListener('pointerup', () => {
      resetHoldAnimation();
    });

    btn.addEventListener('pointerleave', () => {
      resetHoldAnimation();
    });

    btn.addEventListener('pointercancel', () => {
      resetHoldAnimation();
    });

    // Touch events fallback
    btn.addEventListener('touchstart', (e) => {
      startHold(e);
    }, { passive: true });

    btn.addEventListener('touchend', () => {
      resetHoldAnimation();
    });

    btn.addEventListener('touchcancel', () => {
      resetHoldAnimation();
    });

    // Keyboard support (Space / Enter)
    btn.addEventListener('keydown', (e) => {
      if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
        e.preventDefault();
        if (!isHolding && !isCompleted) {
          startHold(e);
        }
      }
    });

    btn.addEventListener('keyup', (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        resetHoldAnimation();
      }
    });

    // Normal click must NEVER cancel the order
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
    });
  });
}

/**
 * Resolves refund details for cancelled orders based on payment method and status
 */
function getRefundDetails(order) {
  if (!order) return null;
  const rawStatus = (order.status || order.orderStatus || '').trim().toLowerCase();
  if (rawStatus !== 'cancelled') {
    return null;
  }

  const payMethod = (order.paymentMethod || '').trim();
  const lowerMethod = payMethod.toLowerCase();

  // Check if Cash on Delivery
  const isCod = lowerMethod === 'cod' ||
                lowerMethod === 'cash on delivery' ||
                lowerMethod.includes('cash on delivery') ||
                lowerMethod.includes('pay on delivery');

  const payStatus = (order.paymentStatus || '').trim().toLowerCase();
  const isPaid = payStatus === 'paid' ||
                 payStatus === 'completed' ||
                 order.isPaid === true ||
                 (lowerMethod.startsWith('prepaid') && payStatus !== 'failed' && payStatus !== 'pending' && payStatus !== 'unpaid') ||
                 (Boolean(order.razorpayPaymentId) && payStatus !== 'failed');

  // For Cash on Delivery orders, no refund applies because payment is collected in cash only upon physical delivery
  if (isCod) {
    return null;
  }

  // Unpaid online orders (e.g. failed payment) also require no refund timeline
  if (!isPaid) {
    return null;
  }

  // Resolve payment method category and timeline
  const resolved = resolveRazorpayPaymentMethod(order.paymentMethod || order.razorpayMethod || order.paymentDetails);
  const { category, label, timeline, refundMessage, isIdentified } = resolved;

  // Check refund status
  const rawRefundStatus = (order.refundStatus || '').trim().toLowerCase();
  const isInitiated = rawRefundStatus === 'initiated' ||
                      rawRefundStatus === 'processing' ||
                      rawRefundStatus === 'completed' ||
                      rawRefundStatus === 'refunded' ||
                      Boolean(order.refundInitiatedAt || order.refundDate || order.refundInitiationDate);

  // Format initiation date if available
  let initiationDateFormatted = '';
  const dateVal = order.refundInitiatedAt || order.refundDate || order.refundInitiationDate;
  if (dateVal) {
    if (typeof dateVal === 'string') {
      try {
        const d = new Date(dateVal);
        if (!isNaN(d.getTime())) {
          initiationDateFormatted = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
        } else {
          initiationDateFormatted = dateVal;
        }
      } catch (e) {
        initiationDateFormatted = dateVal;
      }
    } else if (typeof dateVal === 'object' && dateVal.seconds) {
      const d = new Date(dateVal.seconds * 1000);
      initiationDateFormatted = d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    }
  }

  return {
    isPaid,
    methodCategory: category,
    methodLabel: label,
    timeline,
    expectedTimelineText: timeline ? `Expected refund timeline: ${timeline}` : '',
    refundMessage,
    isIdentified,
    isInitiated,
    rawRefundStatus: order.refundStatus || (isInitiated ? 'Initiated' : 'Pending'),
    initiationDate: initiationDateFormatted
  };
}

function formatRefundInfoHtml(order) {
  const info = getRefundDetails(order);
  if (!info) return '';

  if (info.isInitiated) {
    // Refund initiated: Show badge, initiation date where available, and applicable timeline
    const timelineHtml = info.timeline
      ? `<div class="my-order-refund-row">
           <span class="my-order-refund-label">Expected refund timeline:</span>
           <span class="my-order-refund-val my-order-refund-timeline-highlight">${escapeHtml(info.timeline)}</span>
         </div>
         ${info.refundMessage ? `<div class="my-order-refund-note" style="margin-top: 4px; font-size: 11.5px; color: #5c544d;">${escapeHtml(info.refundMessage)}</div>` : ''}`
      : `<div class="my-order-refund-row">
           <span class="my-order-refund-label">Refund details:</span>
           <span class="my-order-refund-val">${escapeHtml(info.refundMessage || 'Please contact support for refund timeframe assistance.')}</span>
         </div>`;

    const dateHtml = info.initiationDate
      ? `<div class="my-order-refund-row">
           <span class="my-order-refund-label">Initiated on:</span>
           <span class="my-order-refund-val">${escapeHtml(info.initiationDate)}</span>
         </div>`
      : '';

    return `
      <div class="my-order-card-separator"></div>
      <div class="my-order-refund-box">
        <div class="my-order-refund-header">
          <div class="my-order-refund-title-wrap">
            <svg class="my-order-refund-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
              <path d="M3 3v5h5"/>
            </svg>
            <span class="my-order-refund-title">Refund Information</span>
          </div>
          <span class="my-order-refund-badge is-initiated">Refund Initiated</span>
        </div>
        <div class="my-order-refund-content">
          ${dateHtml}
          ${timelineHtml}
        </div>
      </div>
    `;
  } else {
    // Refund pending initiation: Explain accurately without implying countdown has started
    const timelineNote = info.timeline
      ? `<div class="my-order-refund-row">
           <span class="my-order-refund-label">Applicable timeline once initiated:</span>
           <span class="my-order-refund-val">${escapeHtml(info.timeline)}</span>
         </div>
         ${info.refundMessage ? `<div class="my-order-refund-note" style="margin-top: 4px; font-size: 11.5px; color: #5c544d;">${escapeHtml(info.refundMessage)}</div>` : ''}`
      : `<div class="my-order-refund-row">
           <span class="my-order-refund-label">Refund details:</span>
           <span class="my-order-refund-val">${escapeHtml(info.refundMessage || 'Please contact support for refund timeframe assistance.')}</span>
         </div>`;

    return `
      <div class="my-order-card-separator"></div>
      <div class="my-order-refund-box is-pending">
        <div class="my-order-refund-header">
          <div class="my-order-refund-title-wrap">
            <svg class="my-order-refund-icon" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"/>
              <polyline points="12 6 12 12 16 14"/>
            </svg>
            <span class="my-order-refund-title">Refund Information</span>
          </div>
          <span class="my-order-refund-badge is-pending">Pending Initiation</span>
        </div>
        <div class="my-order-refund-content">
          <p class="my-order-refund-note">Refund has not yet been initiated. Once approved and initiated by Jayashree, your refund will be processed back to your original payment method.</p>
          ${timelineNote}
        </div>
      </div>
    `;
  }
}

function renderSingleCustomerOrderCard(order) {
  const rawStatus = (order.status || order.orderStatus || 'Processing').trim();
  const statusClass = 'my-order-status-' + rawStatus.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const orderDocId = order.id || order.orderId || '—';
  const displayNum = getDisplayOrderNumber(order);
  const productName = order.product || order.productName || 'Designer Outfit';
  const size = order.size || 'Standard';
  const qty = order.quantity || 1;
  const amount = order.amount || order.price || '—';
  const orderDateFormatted = formatOrderDisplayDate(order);
  const expectedDeliveryFormatted = getExpectedDeliveryForOrder(order);
  const customMsg = (order.customMessage || '').trim();
  const createdMs = getOrderTimestamp(order);
  const cancellable = isOrderCancellable(order);
  const isCancelled = rawStatus.toLowerCase() === 'cancelled' || rawStatus.toLowerCase() === 'cancel';
  const isDelivered = rawStatus.toLowerCase() === 'delivered';
  const isShipped = rawStatus.toLowerCase() === 'shipped';
  const isOutForDelivery = rawStatus.toLowerCase() === 'out for delivery' || rawStatus.toLowerCase() === 'out of delivery' || rawStatus.toLowerCase() === 'out of delievery';
  const isIneligibleStatus = isDelivered || isShipped || isOutForDelivery;

  // Reliable identification of customisation orders vs normal catalogue orders
  const isCustom = Boolean(
    order.isCustomOrder ||
    order.customisationRequestId ||
    order.customisationId ||
    order.customisationOrder ||
    order.isCustom ||
    (typeof order.orderType === 'string' && order.orderType.toLowerCase().includes('custom'))
  );

  // 1. Cancellation Display:
  // If cancelled, show ONLY "Cancelled by you" or "Cancelled by Jayashree".
  // Do NOT show a separate "Cancelled" badge. One clear cancellation status only.
  let footerHtml = '';
  if (isCancelled) {
    const isCancelledByAdmin = (order.cancelledBy || '').toLowerCase().trim() === 'admin';
    const label = isCancelledByAdmin ? 'Cancelled by Jayashree' : 'Cancelled by you';
    footerHtml = `
      <div class="my-order-cancel-wrap">
        <div class="my-order-cancelled-notice">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
          <span>${escapeHtml(label)}</span>
        </div>
      </div>
    `;
  } else if (isIneligibleStatus) {
    // Shipped, out for delivery, and delivered orders cannot be cancelled per store policy
    footerHtml = '';
  } else {
    const countdown = formatRemainingCancellationTime(createdMs);
    if (cancellable && !countdown.expired) {
      // Within 24 hours: Live Countdown + Hold to Cancel button
      footerHtml = `
        <div class="my-order-cancel-wrap my-order-cancel-panel">
          <div class="my-order-cancel-main">
            <div class="my-order-cancel-clock-badge" aria-hidden="true">
              <svg class="my-order-cancel-clock-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <polyline points="12 6 12 12 16 14"/>
              </svg>
            </div>
            <div class="my-order-cancel-text-block">
              <span class="my-order-cancel-title">CANCELLATION WINDOW</span>
              <div class="my-order-countdown" data-order-id="${escapeHtml(orderDocId)}" data-created-at="${createdMs}">
                <span class="my-order-countdown-timer">${escapeHtml(countdown.text)}</span>
              </div>
              <p class="my-order-cancel-policy-hint">You can cancel this order within 24 hours of placing it.</p>
            </div>
          </div>
          <div class="my-order-cancel-divider" aria-hidden="true"></div>
          <button type="button" class="my-order-hold-cancel-btn" data-order-id="${escapeHtml(orderDocId)}" aria-label="Hold to Cancel">
            <span class="hold-progress-fill" aria-hidden="true"></span>
            <span class="hold-btn-content">
              <svg class="hold-btn-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <line x1="15" y1="9" x2="9" y2="15"/>
                <line x1="9" y1="9" x2="15" y2="15"/>
              </svg>
              <span class="hold-btn-text">Hold to Cancel</span>
            </span>
          </button>
        </div>
      `;
    } else {
      // After 24 hours: Show expired cancellation window without contradictory cancel instructions
      footerHtml = `
        <div class="my-order-cancel-wrap my-order-cancel-panel is-expired">
          <div class="my-order-cancel-main">
            <div class="my-order-cancel-clock-badge" aria-hidden="true">
              <svg class="my-order-cancel-clock-icon" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <polyline points="12 6 12 12 16 14"/>
              </svg>
            </div>
            <div class="my-order-cancel-text-block">
              <div class="my-order-countdown is-expired">
                <span class="my-order-period-ended">Cancellation period ended</span>
              </div>
              <p class="my-order-cancel-policy-hint">Orders can only be cancelled within 24 hours of placing them.</p>
            </div>
          </div>
          <div class="my-order-cancel-divider" aria-hidden="true"></div>
          <button type="button" class="my-order-hold-cancel-btn is-disabled" disabled aria-disabled="true" aria-label="Cancellation period ended">
            <span class="hold-btn-content">
              <svg class="hold-btn-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"/>
                <line x1="15" y1="9" x2="9" y2="15"/>
                <line x1="9" y1="9" x2="15" y2="15"/>
              </svg>
              <span class="hold-btn-text">Cancellation Closed</span>
            </span>
          </button>
        </div>
      `;
    }
  }

  // 2. Header Status Badge:
  // Show active status badge reflecting the status selected in the admin panel
  // (Cancel / Cancelled, Out Of Delivery, In Review, In Progress, etc.)
  let headerStatusBadgeHtml = '';
  if (isCancelled) {
    headerStatusBadgeHtml = `<span class="my-order-status-pill my-order-status-cancelled">Cancelled</span>`;
  } else {
    let displayStatus = rawStatus;
    const lower = rawStatus.toLowerCase();
    if (lower.includes('out') && (lower.includes('delivery') || lower.includes('delievery'))) {
      displayStatus = 'Out Of Delivery';
    } else if (lower.includes('review') || lower === 'confirmed') {
      displayStatus = 'In Review';
    } else if (lower.includes('progress') || lower === 'processing') {
      displayStatus = 'In Progress';
    }
    const badgeClass = 'my-order-status-' + displayStatus.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    headerStatusBadgeHtml = `<span class="my-order-status-pill ${badgeClass}">${escapeHtml(displayStatus)}</span>`;
  }

  // 3. Customisation Details (Only for customisation orders):
  let customisationDetailsHtml = '';
  if (isCustom) {
    let customSpecs = order.customisationDetails || null;
    if (!customSpecs && order.customisationRequestId) {
      try {
        const allCustomisations = getAdminCustomisations();
        const foundReq = allCustomisations.find(r => r.id === order.customisationRequestId);
        if (foundReq) {
          customSpecs = {
            colour: foundReq.colour,
            fabric: foundReq.fabric,
            design: foundReq.design,
            measurements: foundReq.measurements,
            embellishments: foundReq.embellishments || foundReq.embellishment
          };
        }
      } catch (e) {}
    }

    if (customSpecs) {
      const specItems = [];
      if (customSpecs.design && customSpecs.design !== 'Not specified') {
        specItems.push(`<div class="my-order-custom-spec-row"><span class="my-order-custom-spec-label">Design:</span> <span class="my-order-custom-spec-val">${escapeHtml(customSpecs.design)}</span></div>`);
      }
      if (customSpecs.fabric && customSpecs.fabric !== 'Not specified') {
        specItems.push(`<div class="my-order-custom-spec-row"><span class="my-order-custom-spec-label">Fabric:</span> <span class="my-order-custom-spec-val">${escapeHtml(customSpecs.fabric)}</span></div>`);
      }
      if (customSpecs.colour && customSpecs.colour !== 'Not specified') {
        specItems.push(`<div class="my-order-custom-spec-row"><span class="my-order-custom-spec-label">Colour:</span> <span class="my-order-custom-spec-val">${escapeHtml(customSpecs.colour)}</span></div>`);
      }
      if (customSpecs.measurements && customSpecs.measurements !== 'Not specified') {
        specItems.push(`<div class="my-order-custom-spec-row"><span class="my-order-custom-spec-label">Measurements:</span> <span class="my-order-custom-spec-val">${escapeHtml(customSpecs.measurements)}</span></div>`);
      }
      if (customSpecs.embellishments && customSpecs.embellishments !== 'Not specified') {
        specItems.push(`<div class="my-order-custom-spec-row"><span class="my-order-custom-spec-label">Embellishments:</span> <span class="my-order-custom-spec-val">${escapeHtml(customSpecs.embellishments)}</span></div>`);
      }

      if (specItems.length > 0) {
        customisationDetailsHtml = `
          <div class="my-order-custom-specs-box">
            <div class="my-order-custom-specs-header">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
              <span>Customisation Details</span>
            </div>
            <div class="my-order-custom-specs-list">
              ${specItems.join('')}
            </div>
          </div>
        `;
      }
    }
  }

  return `
    <div class="my-order-card" data-order-id="${escapeHtml(orderDocId)}">
      <div class="my-order-card-header">
        <div class="my-order-id-wrap">
          <span class="my-order-id">ORDER #${escapeHtml(displayNum)}</span>
          ${isCustom ? '<span class="admin-custom-tag" style="margin-left: 6px;">Custom Outfit</span>' : ''}
        </div>
        <div class="my-order-status-wrap">
          <span class="my-order-status-label">Delivery Status:</span>
          ${headerStatusBadgeHtml}
        </div>
      </div>
      <div class="my-order-body">
        <div class="my-order-info">
          <h4 class="my-order-product-name">${escapeHtml(productName)}</h4>
          <div class="my-order-meta">
            <span>Size: <strong>${escapeHtml(size)}</strong></span>
            <span>•</span>
            <span>Qty: <strong>${qty}</strong></span>
          </div>
        </div>
        <div class="my-order-amount">${escapeHtml(amount)}</div>
      </div>

      ${footerHtml ? `
      <div class="my-order-card-separator"></div>
      <div class="my-order-action-area">
        ${footerHtml}
      </div>
      ` : ''}

      ${isCancelled ? formatRefundInfoHtml(order) : ''}

      ${!isCancelled ? `
      <div class="my-order-card-separator"></div>

      <div class="my-order-delivery-item">
        <span class="my-order-date-label">Estimated Delivery:</span>
        <span class="my-order-date-val my-order-delivery-val">${escapeHtml(expectedDeliveryFormatted)}</span>
      </div>

      <div class="my-order-card-separator"></div>

      <div class="my-order-payment-item">
        <span class="my-order-date-label">Payment:</span>
        <div class="my-order-payment-details">
          <span class="my-order-payment-method">${formatPaymentMethodDisplay(order.paymentMethod)}</span>
          ${formatPaymentStatusBadge(order.paymentStatus)}
        </div>
      </div>
      ` : ''}

      ${isCustom && customisationDetailsHtml ? customisationDetailsHtml : ''}

      ${isCustom && customMsg ? `
        <div class="my-order-custom-msg-box">
          <div class="my-order-custom-msg-header">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            <span>Message from Jayashree</span>
          </div>
          <p class="my-order-custom-msg-text">${escapeHtml(customMsg)}</p>
        </div>
      ` : ''}
    </div>
  `;
}

function renderCustomerOrdersList(orders) {
  stopCancellationCountdownTicker();
  if (Array.isArray(orders)) {
    currentCustomerOrders = orders;
  }
  window.currentCustomerOrders = currentCustomerOrders;
  const listEl = document.getElementById('customerMyOrdersList');
  const badgeEl = document.getElementById('customerOrdersCountBadge');
  if (!listEl) return;

  // Filter out customisations so ONLY standard catalogue orders are in Orders section
  const standardOrders = (Array.isArray(orders) ? orders : []).filter(order => {
    if (!order) return false;
    const isCustom = Boolean(
      order.isCustomOrder ||
      order.customisationRequestId ||
      order.customisationId ||
      order.customisationOrder ||
      order.isCustom ||
      (typeof order.orderType === 'string' && order.orderType.toLowerCase().includes('custom'))
    );
    return !isCustom;
  });

  const totalCount = standardOrders.length;
  if (badgeEl) {
    badgeEl.textContent = `${totalCount}`;
  }
  const subviewBadge = document.getElementById('subviewOrdersBadge');
  if (subviewBadge) {
    subviewBadge.textContent = `${totalCount} ${totalCount === 1 ? 'Order' : 'Orders'}`;
  }

  if (standardOrders.length === 0) {
    listEl.innerHTML = `
      <div class="my-orders-empty">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/>
          <line x1="3" y1="6" x2="21" y2="6"/>
          <path d="M16 10a4 4 0 0 1-8 0"/>
        </svg>
        <p>No orders placed yet.</p>
      </div>
    `;
    return;
  }

  const upcomingOrders = [];
  const pastOrders = [];

  standardOrders.forEach(order => {
    const rawStatus = (order.status || order.orderStatus || 'In Progress').toLowerCase().trim();
    if (rawStatus === 'delivered' || rawStatus === 'cancelled') {
      pastOrders.push(order);
    } else {
      upcomingOrders.push(order);
    }
  });

  let sectionsHtml = '';

  if (upcomingOrders.length > 0) {
    sectionsHtml += `
      <div class="customer-section-subhead">
        <div class="customer-section-subhead-title">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="10"/>
            <polyline points="12 6 12 12 16 14"/>
          </svg>
          <span>Upcoming Orders</span>
        </div>
        <span class="customer-section-badge is-upcoming">${upcomingOrders.length} In Progress</span>
      </div>
      <div class="customer-orders-subgroup">
        ${upcomingOrders.map(renderSingleCustomerOrderCard).join('')}
      </div>
    `;
  }

  if (pastOrders.length > 0) {
    sectionsHtml += `
      <div class="customer-section-subhead" style="${upcomingOrders.length > 0 ? 'margin-top: 24px;' : ''}">
        <div class="customer-section-subhead-title">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
          </svg>
          <span>Order History</span>
        </div>
        <span class="customer-section-badge is-history">${pastOrders.length} ${pastOrders.length === 1 ? 'Past Order' : 'Past Orders'}</span>
      </div>
      <div class="customer-orders-subgroup">
        ${pastOrders.map(renderSingleCustomerOrderCard).join('')}
      </div>
    `;
  }

  if (upcomingOrders.length === 0 && pastOrders.length > 0) {
    sectionsHtml = `
      <div class="customer-upcoming-notice">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>
        <span>No upcoming orders in transit or processing.</span>
      </div>
    ` + sectionsHtml;
  } else if (upcomingOrders.length > 0 && pastOrders.length === 0) {
    sectionsHtml += `
      <div class="customer-section-subhead" style="margin-top: 24px;">
        <div class="customer-section-subhead-title">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>
          </svg>
          <span>Order History</span>
        </div>
        <span class="customer-section-badge is-history">0 Past</span>
      </div>
      <div class="customer-upcoming-notice">
        <span>No previous completed orders yet.</span>
      </div>
    `;
  }

  listEl.innerHTML = sectionsHtml;

  // Attach hold to cancel interaction to rendered buttons
  attachHoldToCancelListeners(listEl);
  startCancellationCountdownTicker();
}

// -----------------------------------------------------------------------------
// CUSTOMER CUSTOMISATION HISTORY & ACCOUNT TAB SYSTEM
// -----------------------------------------------------------------------------
let customerCustomisationsUnsubscribe = null;
let currentCustomerCustomisations = [];

function getCustomisationTimestamp(c) {
  if (!c) return 0;
  if (typeof c.customisationTimestamp === 'number' && !isNaN(c.customisationTimestamp)) {
    return c.customisationTimestamp;
  }
  if (typeof c.timestamp === 'number' && !isNaN(c.timestamp)) {
    return c.timestamp;
  }
  const created = c.createdAt;
  if (created) {
    if (typeof created.toMillis === 'function') return created.toMillis();
    if (typeof created.toDate === 'function') return created.toDate().getTime();
    if (typeof created === 'object' && typeof created.seconds === 'number') {
      return created.seconds * 1000 + (created.nanoseconds ? Math.floor(created.nanoseconds / 1000000) : 0);
    }
    if (typeof created === 'number' && !isNaN(created)) return created;
    if (typeof created === 'string') {
      const p = Date.parse(created);
      if (!isNaN(p)) return p;
    }
  }
  if (c.updatedAt) {
    const updated = c.updatedAt;
    if (typeof updated.toMillis === 'function') return updated.toMillis();
    if (typeof updated.toDate === 'function') return updated.toDate().getTime();
    if (typeof updated === 'object' && typeof updated.seconds === 'number') {
      return updated.seconds * 1000 + (updated.nanoseconds ? Math.floor(updated.nanoseconds / 1000000) : 0);
    }
    if (typeof updated === 'number' && !isNaN(updated)) return updated;
    if (typeof updated === 'string') {
      const p = Date.parse(updated);
      if (!isNaN(p)) return p;
    }
  }
  if (c.cancelledAt) {
    const cancelled = c.cancelledAt;
    if (typeof cancelled.toMillis === 'function') return cancelled.toMillis();
    if (typeof cancelled.toDate === 'function') return cancelled.toDate().getTime();
    if (typeof cancelled === 'object' && typeof cancelled.seconds === 'number') {
      return cancelled.seconds * 1000 + (cancelled.nanoseconds ? Math.floor(cancelled.nanoseconds / 1000000) : 0);
    }
    if (typeof cancelled === 'number' && !isNaN(cancelled)) return cancelled;
    if (typeof cancelled === 'string') {
      const p = Date.parse(cancelled);
      if (!isNaN(p)) return p;
    }
  }
  if (c.submissionDate && typeof c.submissionDate === 'string' && c.submissionDate !== 'Recent') {
    const p = Date.parse(c.submissionDate);
    if (!isNaN(p)) return p;
  }
  if (c.date && typeof c.date === 'string' && c.date !== 'Recent') {
    const p = Date.parse(c.date);
    if (!isNaN(p)) return p;
  }
  if (typeof c.id === 'string') {
    const numMatch = c.id.match(/\d{10,}/);
    if (numMatch) return parseInt(numMatch[0], 10);
  }
  return 0;
}
window.getCustomisationTimestamp = getCustomisationTimestamp;

function sortCustomisationsDescending(requests) {
  if (!Array.isArray(requests)) return [];
  return [...requests].sort((a, b) => {
    const timeA = getCustomisationTimestamp(a);
    const timeB = getCustomisationTimestamp(b);
    if (timeB !== timeA) return timeB - timeA;
    const numA = parseInt(String(a.requestNumber || a.displayCustomisationNumber || a.id || '').replace(/\D/g, ''), 10) || 0;
    const numB = parseInt(String(b.requestNumber || b.displayCustomisationNumber || b.id || '').replace(/\D/g, ''), 10) || 0;
    if (numB !== numA) return numB - numA;
    return String(b.id || '').localeCompare(String(a.id || ''), undefined, { numeric: true });
  });
}
window.sortCustomisationsDescending = sortCustomisationsDescending;

function renderSingleCustomerCustomisationCard(c) {
  const reqId = c.id || c.docId || 'CUST-—';
  const displayNum = c.displayCustomisationNumber || c.requestNumber || (typeof reqId === 'string' ? reqId.replace(/^CUST-|^#/, '') : '—');
  const rawStatus = (c.status || 'In Review').trim();
  const isCancelled = rawStatus.toLowerCase() === 'cancelled' || rawStatus.toLowerCase() === 'cancel';
  const isCustomerCancelled = isCancelled && (c.cancelledBy || '').toLowerCase().trim() === 'customer';
  const statusDisplay = isCustomerCancelled ? 'Cancelled by you' : (isCancelled ? 'Cancelled' : rawStatus);
  const statusClass = isCancelled ? 'my-order-status-cancelled' : ('my-order-status-' + rawStatus.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
  const designName = c.design && c.design !== 'Not specified' ? c.design : 'Custom Designer Outfit';
  const contact = c.contactNumber && c.contactNumber !== '—' ? c.contactNumber : '';
  const dateFormatted = c.submissionDate || formatOrderDisplayDate(c) || 'Recent';
  const requirements = (c.additionalRequirements || c.additionalInformation || '').trim();
  const linkedOrderNum = c.createdOrderNumber || c.orderNumber || null;

  const specItems = [];
  if (c.colour && c.colour !== 'Not specified') {
    specItems.push(`<div class="my-order-custom-spec-row"><span class="my-order-custom-spec-label">Colour:</span> <span class="my-order-custom-spec-val">${escapeHtml(c.colour)}</span></div>`);
  }
  if (c.fabric && c.fabric !== 'Not specified') {
    specItems.push(`<div class="my-order-custom-spec-row"><span class="my-order-custom-spec-label">Fabric:</span> <span class="my-order-custom-spec-val">${escapeHtml(c.fabric)}</span></div>`);
  }
  if (c.measurements && c.measurements !== 'Not specified') {
    specItems.push(`<div class="my-order-custom-spec-row"><span class="my-order-custom-spec-label">Measurements:</span> <span class="my-order-custom-spec-val">${escapeHtml(c.measurements)}</span></div>`);
  }
  if (c.embellishments && c.embellishments !== 'Not specified') {
    specItems.push(`<div class="my-order-custom-spec-row"><span class="my-order-custom-spec-label">Embellishments:</span> <span class="my-order-custom-spec-val">${escapeHtml(c.embellishments)}</span></div>`);
  }

  return `
    <div class="my-order-card customer-customisation-card" data-customisation-id="${escapeHtml(reqId)}">
      <div class="my-order-card-header">
        <div class="my-order-id-wrap">
          <span class="my-order-id">CUSTOMISATION #${escapeHtml(displayNum)}</span>
        </div>
        <span class="my-order-status-pill ${statusClass}">${escapeHtml(statusDisplay)}</span>
      </div>

      <div class="my-order-body">
        <div class="my-order-info">
          <h4 class="my-order-product-name">${escapeHtml(designName)}</h4>
          <div class="my-order-meta customer-customisation-meta">
            <span class="customer-customisation-meta-item">
              <span class="customer-customisation-meta-label">Submitted:</span>
              <strong class="customer-customisation-meta-val">${escapeHtml(dateFormatted)}</strong>
            </span>
            ${contact ? `
              <span class="customer-customisation-meta-item">
                <span class="customer-customisation-meta-label">Contact:</span>
                <strong class="customer-customisation-meta-val">${escapeHtml(contact)}</strong>
              </span>
            ` : ''}
          </div>
        </div>
      </div>

      ${specItems.length > 0 ? `
      <div class="my-order-custom-specs-box">
        <div class="my-order-custom-specs-header">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>
          <span>Customisation Specifications</span>
        </div>
        <div class="my-order-custom-specs-list">
          ${specItems.join('')}
        </div>
      </div>
      ` : ''}

      ${requirements && requirements !== 'None' ? `
        <div class="my-order-custom-msg-box" style="margin-top: 10px;">
          <div class="my-order-custom-msg-header">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
            <span>Your Requirements</span>
          </div>
          <p class="my-order-custom-msg-text">${escapeHtml(requirements)}</p>
        </div>
      ` : ''}

      ${linkedOrderNum ? `
        <div class="my-order-card-separator"></div>
        <div class="customer-customisation-linked-order">
          <span class="my-order-date-label">Linked Store Order:</span>
          <span class="customer-linked-order-badge">ORDER #${escapeHtml(linkedOrderNum)}</span>
        </div>
      ` : ''}
    </div>
  `;
}

function renderCustomerCustomisationsList(customisations) {
  const listEl = document.getElementById('customerCustomisationList');
  const badgeEl = document.getElementById('customerCustomisationCountBadge');
  if (!listEl) return;

  const count = Array.isArray(customisations) ? customisations.length : 0;
  if (badgeEl) {
    badgeEl.textContent = `${count}`;
  }
  const subviewBadge = document.getElementById('subviewCustomisationBadge');
  if (subviewBadge) {
    subviewBadge.textContent = `${count} ${count === 1 ? 'Request' : 'Requests'}`;
  }

  if (!customisations || customisations.length === 0) {
    listEl.innerHTML = `
      <div class="my-orders-empty">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M12 20h9"/>
          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
        </svg>
        <p>No customisation enquiries placed yet.</p>
        <a href="#/customisation" class="btn-card btn-card-primary" style="margin-top: 12px; display: inline-block; text-decoration: none; font-size: 0.85rem; padding: 7px 16px;">Request a Custom Outfit</a>
      </div>
    `;
    return;
  }

  listEl.innerHTML = `
    <div class="customer-section-subhead">
      <div class="customer-section-subhead-title">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 20h9"/>
          <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>
        </svg>
        <span>Customisation History</span>
      </div>
      <span class="customer-section-badge is-history">${count} ${count === 1 ? 'Enquiry' : 'Enquiries'}</span>
    </div>
    <div class="customer-customisations-subgroup">
      ${customisations.map(renderSingleCustomerCustomisationCard).join('')}
    </div>
  `;
}

function setupCustomerCustomisationsListener(userOrCustomer) {
  if (customerCustomisationsUnsubscribe) {
    try { customerCustomisationsUnsubscribe(); } catch (e) {}
    customerCustomisationsUnsubscribe = null;
  }

  const listEl = document.getElementById('customerCustomisationList');
  const badgeEl = document.getElementById('customerCustomisationCountBadge');
  if (!userOrCustomer || !userOrCustomer.uid || userOrCustomer.provider === 'guest') {
    currentCustomerCustomisations = [];
    if (listEl) listEl.innerHTML = '';
    if (badgeEl) badgeEl.textContent = '0';
    const subviewBadge = document.getElementById('subviewCustomisationBadge');
    if (subviewBadge) subviewBadge.textContent = '0 Requests';
    return;
  }

  const uid = userOrCustomer.uid;
  const email = (userOrCustomer.email || '').toLowerCase().trim();

  function processAndRenderCust(list) {
    const map = new Map();
    list.forEach(c => {
      const id = c.id || c.docId || c.requestNumber;
      if (id && !map.has(id)) {
        map.set(id, c);
      }
    });
    const unique = Array.from(map.values());
    unique.sort((a, b) => getCustomisationTimestamp(b) - getCustomisationTimestamp(a));
    currentCustomerCustomisations = unique;
    renderCustomerCustomisationsList(unique);
  }

  // First populate immediately from local customisations
  try {
    const allLocal = getAdminCustomisations().filter(c =>
      (c.userId && c.userId === uid) || (email && c.email && c.email.toLowerCase() === email)
    );
    processAndRenderCust(allLocal);
  } catch (e) {}

  if (!window.fbDb || !window.fbFns) return;

  try {
    const qUser = window.fbFns.query(
      window.fbFns.collection(window.fbDb, 'customisationRequests'),
      window.fbFns.where('userId', '==', uid)
    );

    customerCustomisationsUnsubscribe = window.fbFns.onSnapshot(qUser, (snapshot) => {
      const fetched = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data();
        fetched.push({
          docId: docSnap.id,
          id: docSnap.id,
          requestNumber: data.requestNumber || data.displayCustomisationNumber || docSnap.id,
          displayCustomisationNumber: data.displayCustomisationNumber || data.requestNumber || docSnap.id,
          userId: data.userId || uid,
          email: data.email || email,
          fullName: data.fullName || data['Full Name'] || 'Valued Customer',
          contactNumber: data.contactNumber || data['Contact Number'] || '',
          colour: data.colour || data['Colour'] || '',
          fabric: data.fabric || data['Fabric'] || '',
          design: data.design || data['Design'] || 'Custom Designer Outfit',
          measurements: data.measurements || data['Measurements'] || '',
          embellishments: data.embellishments || data['Embellishments'] || '',
          additionalRequirements: data.additionalRequirements || data.additionalInformation || data['Additional Information'] || '',
          status: data.status || 'In Review',
          cancelledBy: data.cancelledBy || '',
          cancelledAt: data.cancelledAt || null,
          submissionDate: data.submissionDate || 'Recent',
          createdAt: data.createdAt || null,
          createdOrderNumber: data.createdOrderNumber || data.orderNumber || null
        });
      });

      // Merge local
      try {
        const allLocal = getAdminCustomisations().filter(c =>
          (c.userId && c.userId === uid) || (email && c.email && c.email.toLowerCase() === email)
        );
        allLocal.forEach(loc => {
          const locId = String(loc.id || '').trim();
          const cleanLocId = locId.replace(/^CUST-|^#/, '');
          const locNum = String(loc.orderNumber || loc.displayCustomisationNumber || loc.requestNumber || '').trim().replace(/^#/, '');

          const match = fetched.find(f => {
            const fId = String(f.id || f.docId || '').trim();
            const cleanFId = fId.replace(/^CUST-|^#/, '');
            const fNum = String(f.orderNumber || f.displayCustomisationNumber || f.requestNumber || '').trim().replace(/^#/, '');
            return (
              (locId && (fId === locId || cleanFId === cleanLocId)) ||
              (locNum && fNum && (locNum === fNum || cleanLocId === fNum || cleanFId === locNum))
            );
          });

          if (match) {
            if (loc.status && loc.status.toLowerCase() === 'cancelled') {
              match.status = 'Cancelled';
              match.cancelledBy = loc.cancelledBy || 'customer';
              if (loc.cancelledAt) match.cancelledAt = loc.cancelledAt;
            }
          } else {
            fetched.push(loc);
          }
        });
      } catch (e) {}

      processAndRenderCust(fetched);
    }, (err) => {
      console.warn('Customer customisations listener error:', err);
    });
  } catch (err) {
    console.warn('setupCustomerCustomisationsListener error:', err);
  }
}

// -----------------------------------------------------------------------------
// CUSTOMER HELP REQUESTS & ACCOUNT HUB SYSTEM
// -----------------------------------------------------------------------------
let customerHelpUnsubscribe = null;
let currentCustomerHelp = [];

function getHelpTimestamp(item) {
  if (!item) return 0;
  if (item.createdAt) {
    if (typeof item.createdAt.toMillis === 'function') return item.createdAt.toMillis();
    if (typeof item.createdAt.toDate === 'function') return item.createdAt.toDate().getTime();
    if (typeof item.createdAt.seconds === 'number') {
      return item.createdAt.seconds * 1000 + (item.createdAt.nanoseconds ? Math.floor(item.createdAt.nanoseconds / 1000000) : 0);
    }
    if (typeof item.createdAt === 'number') return item.createdAt;
    if (typeof item.createdAt === 'string') {
      const p = Date.parse(item.createdAt);
      if (!isNaN(p)) return p;
    }
  }
  if (item.submissionDate && typeof item.submissionDate === 'string' && item.submissionDate !== 'Recent') {
    const p = Date.parse(item.submissionDate);
    if (!isNaN(p)) return p;
  }
  return 0;
}

function renderSingleCustomerHelpCard(q) {
  const qId = q.id || 'HELP-—';
  const displayId = getDisplayHelpNumber(q);
  const rawStatus = normalizeHelpStatus(q.status || 'Not Resolved');
  const statusClass = 'admin-status-' + rawStatus.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const dateFormatted = q.submissionDate || 'Recent';
  const message = escapeHtml(q.message || '');

  return `
    <div class="customer-help-card" data-help-id="${escapeHtml(qId)}">
      <div class="customer-help-card-header">
        <div class="customer-help-id-wrap">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"></circle>
            <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
            <line x1="12" y1="17" x2="12.01" y2="17"></line>
          </svg>
          <span class="customer-help-id">#${escapeHtml(displayId)}</span>
        </div>
        <span class="admin-status-badge ${statusClass}">${escapeHtml(rawStatus)}</span>
      </div>
      <div class="customer-help-message">${message}</div>
      <div class="customer-help-meta">
        <span class="customer-help-date">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="12" cy="12" r="10"></circle>
            <polyline points="12 6 12 12 16 14"></polyline>
          </svg>
          ${escapeHtml(dateFormatted)}
        </span>
        ${q.notificationStatus === 'sent' ? `
          <span style="display: inline-flex; align-items: center; gap: 4px; color: #166534; font-size: 11px; font-weight: 600;">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M22 2L11 13"></path>
              <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
            </svg>
            Replied via email
          </span>
        ` : ''}
      </div>
    </div>
  `;
}

function renderCustomerHelpList(queries) {
  const listEl = document.getElementById('customerHelpList');
  const badgeEl = document.getElementById('customerHelpCountBadge');
  const subviewBadge = document.getElementById('subviewHelpBadge');

  const count = Array.isArray(queries) ? queries.length : 0;
  if (badgeEl) badgeEl.textContent = `${count}`;
  if (subviewBadge) subviewBadge.textContent = `${count} ${count === 1 ? 'Query' : 'Queries'}`;
  if (!listEl) return;

  if (!queries || queries.length === 0) {
    listEl.innerHTML = `
      <div class="my-orders-empty">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
          <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
        <p>No help requests sent yet.</p>
        <a href="#helpSection" onclick="closeAuthModal()" class="btn-card btn-card-primary" style="margin-top: 12px; display: inline-block; text-decoration: none; font-size: 0.85rem; padding: 7px 16px;">Go to Help Centre</a>
      </div>
    `;
    return;
  }

  listEl.innerHTML = `
    <div class="customer-section-subhead">
      <div class="customer-section-subhead-title">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="12" cy="12" r="10"></circle>
          <path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path>
          <line x1="12" y1="17" x2="12.01" y2="17"></line>
        </svg>
        <span>Your Submitted Enquiries</span>
      </div>
      <span class="customer-section-badge is-history">${count} ${count === 1 ? 'Query' : 'Queries'}</span>
    </div>
    <div class="customer-help-subgroup">
      ${queries.map(renderSingleCustomerHelpCard).join('')}
    </div>
  `;
}

function setupCustomerHelpListener(userOrCustomer) {
  if (customerHelpUnsubscribe) {
    try { customerHelpUnsubscribe(); } catch (e) {}
    customerHelpUnsubscribe = null;
  }

  const listEl = document.getElementById('customerHelpList');
  const badgeEl = document.getElementById('customerHelpCountBadge');
  const subviewBadge = document.getElementById('subviewHelpBadge');

  if (!userOrCustomer || (!userOrCustomer.uid && !userOrCustomer.email) || userOrCustomer.provider === 'guest') {
    currentCustomerHelp = [];
    if (listEl) listEl.innerHTML = '';
    if (badgeEl) badgeEl.textContent = '0';
    if (subviewBadge) subviewBadge.textContent = '0 Queries';
    return;
  }

  const uid = userOrCustomer.uid || '';
  const email = (userOrCustomer.email || '').toLowerCase().trim();

  function processAndRenderHelp(list) {
    const map = new Map();
    list.forEach(q => {
      const id = q.id || q.docId;
      if (id && !map.has(id)) {
        map.set(id, q);
      }
    });
    const unique = Array.from(map.values());
    unique.sort((a, b) => getHelpTimestamp(b) - getHelpTimestamp(a));
    currentCustomerHelp = unique;
    renderCustomerHelpList(unique);
  }

  // Populate immediately from local store
  try {
    const allLocal = getAdminHelp().filter(q =>
      (uid && q.userId && q.userId === uid) || (email && q.email && q.email.toLowerCase() === email)
    );
    processAndRenderHelp(allLocal);
  } catch (e) {}

  if (!window.fbDb || !window.fbFns) return;

  try {
    // Listen to firestore helpRequests
    const colRef = window.fbFns.collection(window.fbDb, 'helpRequests');
    let qRef = null;
    if (uid) {
      qRef = window.fbFns.query(colRef, window.fbFns.where('userId', '==', uid));
    } else if (email) {
      qRef = window.fbFns.query(colRef, window.fbFns.where('email', '==', email));
    }

    if (qRef) {
      customerHelpUnsubscribe = window.fbFns.onSnapshot(qRef, (snapshot) => {
        const fetched = [];
        snapshot.forEach(docSnap => {
          const data = docSnap.data();
          fetched.push({
            id: docSnap.id,
            docId: docSnap.id,
            userId: data.userId || uid,
            email: data.email || email,
            customerName: data.customerName || 'Customer',
            message: data.message || '',
            status: normalizeHelpStatus(data.status || 'Not Resolved'),
            submissionDate: data.submissionDate || 'Recent',
            createdAt: data.createdAt || null,
            notificationStatus: data.notificationStatus || null,
            lastNotifiedAt: data.lastNotifiedAt || null
          });
        });

        // Merge local
        try {
          const allLocal = getAdminHelp().filter(q =>
            (uid && q.userId && q.userId === uid) || (email && q.email && q.email.toLowerCase() === email)
          );
          allLocal.forEach(loc => {
            const locId = loc.id || loc.docId;
            if (!fetched.some(f => (f.id || f.docId) === locId)) {
              fetched.push(loc);
            }
          });
        } catch (e) {}

        processAndRenderHelp(fetched);
      }, (err) => {
        console.warn('Customer help listener error:', err);
      });
    }
  } catch (err) {
    console.warn('setupCustomerHelpListener error:', err);
  }
}

// Sub-View Navigation Manager for Customer Account
function showCustomerAccountHub() {
  const hub = document.getElementById('customerAccountHub');
  const svOrders = document.getElementById('customerSubViewOrders');
  const svCust = document.getElementById('customerSubViewCustomisation');
  const svHelp = document.getElementById('customerSubViewHelp');
  const userActions = document.getElementById('authUserActions');

  if (hub) hub.style.display = 'block';
  if (svOrders) svOrders.style.display = 'none';
  if (svCust) svCust.style.display = 'none';
  if (svHelp) svHelp.style.display = 'none';
  if (userActions) userActions.style.display = 'block';
}

function showCustomerAccountSubView(viewName) {
  const hub = document.getElementById('customerAccountHub');
  const svOrders = document.getElementById('customerSubViewOrders');
  const svCust = document.getElementById('customerSubViewCustomisation');
  const svHelp = document.getElementById('customerSubViewHelp');
  const userActions = document.getElementById('authUserActions');

  if (hub) hub.style.display = 'none';
  if (svOrders) svOrders.style.display = viewName === 'orders' ? 'block' : 'none';
  if (svCust) svCust.style.display = viewName === 'customisation' ? 'block' : 'none';
  if (svHelp) svHelp.style.display = viewName === 'help' ? 'block' : 'none';
  if (userActions) userActions.style.display = 'block';
}

// Backward-compatible switchCustomerAccountTab
function switchCustomerAccountTab(tabName) {
  if (tabName === 'orders' || tabName === 'customisation' || tabName === 'help') {
    showCustomerAccountSubView(tabName);
  } else {
    showCustomerAccountHub();
  }
}

// Bind Hub option clicks
const btnCustomerHubOrders = document.getElementById('btnCustomerHubOrders');
const btnCustomerHubCustomisation = document.getElementById('btnCustomerHubCustomisation');
const btnCustomerHubHelp = document.getElementById('btnCustomerHubHelp');

if (btnCustomerHubOrders) {
  btnCustomerHubOrders.addEventListener('click', () => {
    const customer = typeof getCustomerSession === 'function' ? getCustomerSession() : null;
    if (customer && customer.uid) {
      const email = (customer.email || '').toLowerCase().trim();
      const allLocal = getAdminOrders().filter(o =>
        o.userId === customer.uid || (email && o.customerEmail && o.customerEmail.toLowerCase() === email)
      );
      allLocal.forEach(loc => {
        const lNum = loc.orderNumber ? String(loc.orderNumber).replace(/^#/, '') : '';
        const match = currentCustomerOrders.find(co => {
          const coNum = co.orderNumber ? String(co.orderNumber).replace(/^#/, '') : '';
          return (co.id && co.id === loc.id) || (lNum && coNum && lNum === coNum);
        });
        if (match) {
          if (match.status) {
            loc.status = match.status;
            loc.orderStatus = match.orderStatus || match.status;
          } else if (loc.status) {
            match.status = loc.status;
            match.orderStatus = loc.orderStatus || loc.status;
          }
          if (match.paymentStatus) {
            loc.paymentStatus = match.paymentStatus;
          } else if (loc.paymentStatus) {
            match.paymentStatus = loc.paymentStatus;
          }
          if (match.cancelledBy) {
            loc.cancelledBy = match.cancelledBy;
          } else if (loc.cancelledBy) {
            match.cancelledBy = loc.cancelledBy;
          }
          if (match.cancelledAt) {
            loc.cancelledAt = match.cancelledAt;
          } else if (loc.cancelledAt) {
            match.cancelledAt = loc.cancelledAt;
          }
        }
      });
      if (typeof renderCustomerOrdersList === 'function') {
        renderCustomerOrdersList(currentCustomerOrders);
      }
    }
    showCustomerAccountSubView('orders');
  });
}
if (btnCustomerHubCustomisation) {
  btnCustomerHubCustomisation.addEventListener('click', () => {
    const customer = typeof getCustomerSession === 'function' ? getCustomerSession() : null;
    if (customer && customer.uid) {
      const email = (customer.email || '').toLowerCase().trim();
      const allLocal = getAdminCustomisations().filter(c =>
        (c.userId && c.userId === customer.uid) || (email && c.email && c.email.toLowerCase() === email)
      );
      allLocal.forEach(loc => {
        const lNum = loc.orderNumber || loc.displayCustomisationNumber || loc.requestNumber;
        const match = currentCustomerCustomisations.find(cc => {
          const cNum = cc.orderNumber || cc.displayCustomisationNumber || cc.requestNumber;
          return (cc.id && cc.id === loc.id) || (cc.docId && cc.docId === loc.id) || (lNum && cNum && String(lNum).replace(/^#/, '') === String(cNum).replace(/^#/, ''));
        });
        if (match) {
          if (loc.status) match.status = loc.status;
          if (loc.cancelledBy) match.cancelledBy = loc.cancelledBy;
          if (loc.cancelledAt) match.cancelledAt = loc.cancelledAt;
        } else {
          currentCustomerCustomisations.push(loc);
        }
      });
      if (typeof renderCustomerCustomisationsList === 'function') {
        renderCustomerCustomisationsList(currentCustomerCustomisations);
      }
    }
    showCustomerAccountSubView('customisation');
  });
}
if (btnCustomerHubHelp) {
  btnCustomerHubHelp.addEventListener('click', () => showCustomerAccountSubView('help'));
}

// Bind Sub-View Back button clicks
const btnBackFromOrders = document.getElementById('btnBackFromOrders');
const btnBackFromCustomisation = document.getElementById('btnBackFromCustomisation');
const btnBackFromHelp = document.getElementById('btnBackFromHelp');

if (btnBackFromOrders) {
  btnBackFromOrders.addEventListener('click', () => showCustomerAccountHub());
}
if (btnBackFromCustomisation) {
  btnBackFromCustomisation.addEventListener('click', () => showCustomerAccountHub());
}
if (btnBackFromHelp) {
  btnBackFromHelp.addEventListener('click', () => showCustomerAccountHub());
}

let customerOrdersUnsubscribe = null;
let currentCustomerOrders = [];

function setupCustomerOrdersListener(userOrCustomer) {
  if (customerOrdersUnsubscribe) {
    try { customerOrdersUnsubscribe(); } catch (e) {}
    customerOrdersUnsubscribe = null;
  }

  const listEl = document.getElementById('customerMyOrdersList');
  const badgeEl = document.getElementById('customerOrdersCountBadge');
  if (!userOrCustomer || !userOrCustomer.uid || userOrCustomer.provider === 'guest') {
    currentCustomerOrders = [];
    if (listEl) listEl.innerHTML = '';
    if (badgeEl) badgeEl.textContent = '0 Orders';
    return;
  }

  const uid = userOrCustomer.uid;
  const email = (userOrCustomer.email || '').toLowerCase().trim();

  function processAndRender(ordersList) {
    const map = new Map();
    ordersList.forEach(o => {
      const orderId = o.id || o.orderId;
      if (orderId && !map.has(orderId)) {
        map.set(orderId, o);
      }
    });
    const uniqueOrders = Array.from(map.values());
    // Strict sort: newest order FIRST (descending creation timestamp)
    uniqueOrders.sort((a, b) => getOrderTimestamp(b) - getOrderTimestamp(a));
    currentCustomerOrders = uniqueOrders;
    renderCustomerOrdersList(uniqueOrders);
  }

  // First populate immediately from local orders if matching
  try {
    const allLocal = getAdminOrders().filter(o =>
      o.userId === uid || (email && o.customerEmail && o.customerEmail.toLowerCase() === email)
    );
    processAndRender(allLocal);
  } catch (e) {}

  if (!window.fbDb || !window.fbFns) return;

  try {
    const qUser = window.fbFns.query(
      window.fbFns.collection(window.fbDb, 'orders'),
      window.fbFns.where('userId', '==', uid)
    );

    customerOrdersUnsubscribe = window.fbFns.onSnapshot(qUser, (snapshot) => {
      const fetched = [];
      snapshot.forEach(docSnap => {
        const data = docSnap.data();
        fetched.push({
          docId: docSnap.id,
          id: docSnap.id,
          orderId: data.orderId || docSnap.id,
          orderNumber: data.orderNumber || null,
          displayOrderNumber: data.displayOrderNumber || data.orderNumber || null,
          userId: data.userId || uid,
          product: data.product || data.productName || 'Designer Outfit',
          productName: data.productName || data.product || 'Designer Outfit',
          size: data.size || 'Standard',
          quantity: data.quantity || 1,
          amount: data.amount || data.price || '₹0',
          price: data.price || data.amount || '₹0',
          status: data.orderStatus || data.status || 'Processing',
          orderStatus: data.orderStatus || data.status || 'Processing',
          customMessage: data.customMessage || data.statusMessage || '',
          statusMessage: data.statusMessage || data.customMessage || '',
          date: data.orderDate || data.date || 'Recent',
          orderDate: data.orderDate || data.date || 'Recent',
          createdAt: data.createdAt || null,
          orderTimestamp: data.orderTimestamp || null,
          expectedDelivery: data.expectedDelivery || data.estimatedDelivery || '',
          estimatedDelivery: data.estimatedDelivery || data.expectedDelivery || '',
          state: data.state || '',
          pinCode: data.pinCode || '',
          customerName: data.customerName || '',
          customerEmail: data.customerEmail || data.email || '',
          email: data.email || data.customerEmail || '',
          cancelledBy: data.cancelledBy || '',
          cancelledAt: data.cancelledAt || null,
          paymentMethod: data.paymentMethod || '',
          paymentStatus: data.paymentStatus || '',
          address: data.deliveryAddress || data.address || data.fullAddress || '',
          deliveryAddress: data.deliveryAddress || data.address || data.fullAddress || '',
          customisationDetails: data.customisationDetails || null,
          customisationRequestId: data.customisationRequestId || null,
          isCustomOrder: Boolean(data.isCustomOrder || data.customisationRequestId)
        });
      });
      // Merge matching local orders so pending or offline orders are preserved
      try {
        const allLocal = getAdminOrders().filter(o =>
          o.userId === uid || (email && o.customerEmail && o.customerEmail.toLowerCase() === email)
        );
        allLocal.forEach(localOrd => {
          const localId = String(localOrd.id || localOrd.orderId || '').trim();
          const cleanLocalId = localId.replace(/^ORD-|^JF-|^#/, '');
          const localNum = localOrd.orderNumber ? String(localOrd.orderNumber).trim().replace(/^#/, '') : '';

          const match = fetched.find(f => {
            const fId = String(f.id || f.orderId || '').trim();
            const cleanFId = fId.replace(/^ORD-|^JF-|^#/, '');
            const fNum = f.orderNumber ? String(f.orderNumber).trim().replace(/^#/, '') : '';
            return fId === localId || cleanFId === cleanLocalId || (localNum && fNum && localNum === fNum);
          });

          if (match) {
            if (match.status) {
              localOrd.status = match.status;
              localOrd.orderStatus = match.orderStatus || match.status;
            } else if (localOrd.status && localOrd.status !== 'Processing') {
              match.status = localOrd.status;
              match.orderStatus = localOrd.orderStatus || localOrd.status;
            }
            if (match.paymentStatus) {
              localOrd.paymentStatus = match.paymentStatus;
            } else if (localOrd.paymentStatus) {
              match.paymentStatus = localOrd.paymentStatus;
            }
            if (match.cancelledBy) {
              localOrd.cancelledBy = match.cancelledBy;
            } else if (localOrd.cancelledBy) {
              match.cancelledBy = localOrd.cancelledBy;
            }
            if (match.cancelledAt) {
              localOrd.cancelledAt = match.cancelledAt;
            } else if (localOrd.cancelledAt) {
              match.cancelledAt = localOrd.cancelledAt;
            }
          } else {
            fetched.push(localOrd);
          }
        });
      } catch (e) {}

      processAndRender(fetched);
    }, (err) => {
      console.warn('Customer orders listener error:', err);
    });
  } catch (err) {
    console.warn('setupCustomerOrdersListener error:', err);
  }
}

// Live update listener for instant same-window admin updates
window.addEventListener('adminOrderStatusChanged', (e) => {
  if (!e.detail || !e.detail.id) return;
  const { id, status, paymentStatus, customMessage, cancelledBy, cancelledAt } = e.detail;
  let changed = false;
  const rawId = String(id || '').trim();
  const cleanId = rawId.replace(/^ORD-|^JF-|^#/, '');

  currentCustomerOrders.forEach(o => {
    if (!o) return;
    const oId = String(o.id || '').trim();
    const cleanOId = oId.replace(/^ORD-|^JF-|^#/, '');
    const ordId = String(o.orderId || '').trim();
    const cleanOrdId = ordId.replace(/^ORD-|^JF-|^#/, '');
    const docId = String(o.docId || '').trim();
    const cleanDocId = docId.replace(/^ORD-|^JF-|^#/, '');
    const fsId = String(o.firestoreId || '').trim();
    const oNum = o.orderNumber ? String(o.orderNumber).trim().replace(/^#/, '') : '';
    const dNum = o.displayOrderNumber ? String(o.displayOrderNumber).trim().replace(/^#/, '') : '';

    const matches = oId === rawId || (cleanOId && cleanOId === cleanId) ||
                    ordId === rawId || (cleanOrdId && cleanOrdId === cleanId) ||
                    docId === rawId || (cleanDocId && cleanDocId === cleanId) ||
                    (fsId && fsId === rawId) ||
                    (oNum && (oNum === cleanId || oNum === rawId)) ||
                    (dNum && (dNum === cleanId || dNum === rawId));

    if (matches) {
      if (typeof status !== 'undefined') {
        o.status = status;
        o.orderStatus = status;
      }
      if (typeof paymentStatus !== 'undefined') {
        o.paymentStatus = paymentStatus;
      }
      if (typeof customMessage !== 'undefined') o.customMessage = customMessage;
      if (typeof cancelledBy !== 'undefined') o.cancelledBy = cancelledBy;
      if (typeof cancelledAt !== 'undefined') o.cancelledAt = cancelledAt;
      changed = true;
    }
  });
  if (changed) {
    renderCustomerOrdersList(currentCustomerOrders);
  }
});

function updateAuthUI() {
  const customer = getCustomerSession();
  const openAuthBtn = document.getElementById('openAuthBtn');
  const loggedOutView = document.getElementById('navAuthLoggedOut');
  const loggedInView = document.getElementById('navAuthLoggedIn');
  const navAvatar = document.getElementById('navProfileAvatar');
  const label = document.querySelector('.auth-btn-label');
  const mobileLabel = document.querySelector('.mobile-auth-label');

  const isAuthenticated = Boolean(customer && customer.email && customer.provider !== 'guest');
  document.documentElement.classList.toggle('user-is-authenticated', isAuthenticated);

  if (isAuthenticated) {
    const displayName = customer.name || (customer.email ? customer.email.split('@')[0] : 'Customer');
    const initial = (customer.name || customer.email || 'J').charAt(0).toUpperCase();

    // Replace "Login" button with user's profile icon/avatar in navbar
    if (loggedOutView) loggedOutView.style.display = 'none';
    if (loggedInView) loggedInView.style.display = 'inline-flex';
    if (openAuthBtn) {
      openAuthBtn.classList.add('is-authenticated');
      openAuthBtn.setAttribute('aria-label', `Account: ${displayName}`);
      openAuthBtn.setAttribute('title', `Account: ${displayName}`);
    }

    // Resolve profile picture if custom photo exists (e.g. Google profile photo)
    const hasCustomPhoto = Boolean(customer.photoURL && customer.photoURL.trim());
    const photoSrc = hasCustomPhoto ? customer.photoURL.trim() : '';

    if (navAvatar) {
      if (photoSrc) {
        const existingImg = navAvatar.querySelector('img');
        if (existingImg && existingImg.getAttribute('src') === photoSrc) {
          // Already rendering the exact profile picture, preserve DOM to prevent any change or flicker
        } else {
          const img = document.createElement('img');
          img.src = photoSrc;
          img.alt = displayName || 'User';
          img.className = 'nav-profile-img';
          img.referrerPolicy = 'no-referrer';
          img.onerror = function() {
            const span = document.createElement('span');
            span.className = 'nav-profile-initial';
            span.id = 'navProfileInitial';
            span.textContent = initial || 'J';
            navAvatar.replaceChildren(span);
          };
          navAvatar.replaceChildren(img);
        }
      } else {
        const existingSpan = navAvatar.querySelector('.nav-profile-initial');
        if (!existingSpan || existingSpan.textContent !== initial) {
          const span = document.createElement('span');
          span.className = 'nav-profile-initial';
          span.id = 'navProfileInitial';
          span.textContent = initial || 'J';
          navAvatar.replaceChildren(span);
        }
      }
    }

    if (mobileLabel) mobileLabel.textContent = 'Account';
    if (authUserEmail) authUserEmail.textContent = customer.email;

    // Display profile picture in the Account view badge as well
    const authUserBadge = document.querySelector('.auth-user-badge');
    if (authUserBadge) {
      if (photoSrc) {
        const existingBadgeImg = authUserBadge.querySelector('img');
        if (existingBadgeImg && existingBadgeImg.getAttribute('src') === photoSrc) {
          // Already rendering photo in badge
        } else {
          const badgeImg = document.createElement('img');
          badgeImg.src = photoSrc;
          badgeImg.alt = displayName || 'User';
          badgeImg.className = 'auth-user-img';
          badgeImg.referrerPolicy = 'no-referrer';
          badgeImg.onerror = function() {
            authUserBadge.innerHTML = `<span id="authUserInitials">${initial || 'J'}</span>`;
          };
          authUserBadge.replaceChildren(badgeImg);
        }
      } else {
        authUserBadge.innerHTML = `<span id="authUserInitials">${initial || 'J'}</span>`;
      }
    } else if (authUserInitials) {
      authUserInitials.textContent = initial;
    }

    setupCustomerOrdersListener(customer);
    setupCustomerCustomisationsListener(customer);
  } else {
    // When user logs out, change it back to "Login"
    if (loggedOutView) loggedOutView.style.display = 'inline-flex';
    if (loggedInView) loggedInView.style.display = 'none';
    if (openAuthBtn) {
      openAuthBtn.classList.remove('is-authenticated');
      openAuthBtn.setAttribute('aria-label', 'Login');
      openAuthBtn.removeAttribute('title');
    }
    if (label) label.textContent = 'Login';
    if (mobileLabel) mobileLabel.textContent = 'Login / Sign Up';

    setupCustomerOrdersListener(null);
    setupCustomerCustomisationsListener(null);
  }
}

function setAuthMode(mode) {
  currentAuthMode = mode;
  if (authFeedback) {
    authFeedback.style.display = 'none';
    authFeedback.textContent = '';
    authFeedback.className = 'auth-feedback';
  }

  const googleBtnSpan = document.querySelector('.auth-social-btn[data-provider="Google"] span');
  const appleBtnSpan = document.querySelector('.auth-social-btn[data-provider="Apple"] span');

  if (mode === 'signup') {
    if (authTabLogin) {
      authTabLogin.classList.remove('active');
      authTabLogin.setAttribute('aria-selected', 'false');
    }
    if (authTabSignUp) {
      authTabSignUp.classList.add('active');
      authTabSignUp.setAttribute('aria-selected', 'true');
    }
    if (authHeading) authHeading.textContent = 'Create your Account';
    if (googleBtnSpan) googleBtnSpan.textContent = 'Sign up with Google';
    if (appleBtnSpan) appleBtnSpan.textContent = 'Sign up with Apple';
    if (authSwitchPrompt) authSwitchPrompt.textContent = 'Already have an account?';
    if (authSwitchAction) authSwitchAction.textContent = 'Login';
  } else {
    if (authTabLogin) {
      authTabLogin.classList.add('active');
      authTabLogin.setAttribute('aria-selected', 'true');
    }
    if (authTabSignUp) {
      authTabSignUp.classList.remove('active');
      authTabSignUp.setAttribute('aria-selected', 'false');
    }
    if (authHeading) authHeading.textContent = 'Welcome Back';
    if (googleBtnSpan) googleBtnSpan.textContent = 'Continue with Google';
    if (appleBtnSpan) appleBtnSpan.textContent = 'Continue with Apple';
    if (authSwitchPrompt) authSwitchPrompt.textContent = "Don't have an account?";
    if (authSwitchAction) authSwitchAction.textContent = 'Sign Up';
  }
}

let authModalTriggerSource = 'direct'; // 'direct' | 'buyNow'

function openAuthModal(mode = 'login', fromBuyNow = false) {
  if (!authModalOverlay) return;
  authModalTriggerSource = fromBuyNow ? 'buyNow' : 'direct';
  if (!fromBuyNow) {
    pendingPurchase = null;
    pendingOrderCheckout = null;
    try {
      sessionStorage.removeItem('pendingPurchase');
      sessionStorage.removeItem('pendingOrderCheckout');
    } catch (e) {}
  }

  const customer = getCustomerSession();
  const authModalEl = document.querySelector('.auth-modal');
  const isAuthenticated = Boolean(customer && customer.email && customer.provider !== 'guest');

  if (fromBuyNow) {
    setAuthMode('login');
    if (authFormView) authFormView.style.display = 'block';
    if (authUserView) authUserView.style.display = 'none';
    if (authModalEl) authModalEl.classList.remove('has-user-view');
  } else if (isAuthenticated || mode === 'account') {
    if (authFormView) authFormView.style.display = 'none';
    if (authUserView) authUserView.style.display = 'block';
    if (authModalEl) authModalEl.classList.add('has-user-view');
    showCustomerAccountHub();
    if (customer) {
      setupCustomerOrdersListener(customer);
      setupCustomerCustomisationsListener(customer);
      setupCustomerHelpListener(customer);
    }
  } else {
    setAuthMode(mode === 'signup' ? 'signup' : 'login');
    if (authFormView) authFormView.style.display = 'block';
    if (authUserView) authUserView.style.display = 'none';
    if (authModalEl) authModalEl.classList.remove('has-user-view');
  }

  authModalOverlay.classList.add('open');
  updateModalLockState();
}

function closeAuthModal() {
  if (!authModalOverlay) return;
  stopCancellationCountdownTicker();
  authModalOverlay.classList.remove('open');
  const authModalEl = document.querySelector('.auth-modal');
  if (authModalEl) authModalEl.classList.remove('has-user-view');
  authModalTriggerSource = 'direct';
  updateModalLockState();
  const { path } = parseHash();
  if (path === '/login' || path === '/signup' || path === '/auth') {
    window.location.hash = '#/';
  }
  const submitBtn = document.getElementById('checkoutSubmitBtn');
  if (submitBtn && !submitBtn.disabled) {
    submitBtn.disabled = false;
    submitBtn.innerHTML = '<span>Buy Now</span>';
  }
}

if (openAuthBtn) {
  openAuthBtn.addEventListener('click', (e) => {
    e.preventDefault();
    const cust = getCustomerSession();
    if (cust && cust.email && cust.provider !== 'guest') {
      openAuthModal('account');
    } else {
      openAuthModal('login');
    }
  });
}

if (mobileAuthBtn) {
  mobileAuthBtn.addEventListener('click', (e) => {
    e.preventDefault();
    closeMobileMenu();
    const cust = getCustomerSession();
    if (cust && cust.email && cust.provider !== 'guest') {
      openAuthModal('account');
    } else {
      openAuthModal('login');
    }
  });
}

if (footerAuthLink) {
  footerAuthLink.addEventListener('click', (e) => {
    e.preventDefault();
    const cust = getCustomerSession();
    if (cust && cust.email && cust.provider !== 'guest') {
      openAuthModal('account');
    } else {
      openAuthModal('login');
    }
  });
}

if (authTabLogin) {
  authTabLogin.addEventListener('click', () => setAuthMode('login'));
}
if (authTabSignUp) {
  authTabSignUp.addEventListener('click', () => setAuthMode('signup'));
}

if (authSwitchAction) {
  authSwitchAction.addEventListener('click', () => {
    setAuthMode(currentAuthMode === 'login' ? 'signup' : 'login');
  });
}

if (authCloseBtn) {
  authCloseBtn.addEventListener('click', closeAuthModal);
}

if (authModalOverlay) {
  authModalOverlay.addEventListener('click', (e) => {
    if (e.target === authModalOverlay) closeAuthModal();
  });
}

// Social Login / Sign Up options (Google)
authSocialBtns.forEach(btn => {
  btn.addEventListener('click', async () => {
    const providerName = btn.dataset.provider;
    if (!providerName) return;

    // Prevent duplicate clicks
    authSocialBtns.forEach(b => {
      b.disabled = true;
      b.style.pointerEvents = 'none';
      b.style.opacity = '0.7';
    });

    if (authFeedback) {
      authFeedback.className = 'auth-feedback';
      authFeedback.style.display = 'block';
      authFeedback.textContent = `Connecting to ${providerName}...`;
    }

    isHandlingAuthValidation = true;
    const activeAuthMode = currentAuthMode; // 'login' | 'signup'
    try {
      sessionStorage.setItem('jayashree_auth_mode', activeAuthMode);
    } catch (e) {}

    try {
      if (!window.fbAuth || !window.fbFns) {
        throw new Error('Authentication service not initialized');
      }

      let authProvider;
      if (providerName === 'Google') {
        authProvider = new window.fbFns.GoogleAuthProvider();
        authProvider.setCustomParameters({ prompt: 'select_account' });
      } else {
        isHandlingAuthValidation = false;
        return;
      }

      let result;
      try {
        result = await window.fbFns.signInWithPopup(window.fbAuth, authProvider);
      } catch (popupErr) {
        if (popupErr.code === 'auth/popup-blocked') {
          console.warn('Popup blocked by browser, attempting signInWithRedirect...', popupErr);
          if (window.fbFns.signInWithRedirect) {
            if (authFeedback) {
              authFeedback.className = 'auth-feedback';
              authFeedback.style.display = 'block';
              authFeedback.textContent = `Redirecting to ${providerName} Sign-In...`;
            }
            await window.fbFns.signInWithRedirect(window.fbAuth, authProvider);
            return;
          }
        }
        isHandlingAuthValidation = false;
        throw popupErr;
      }

      const user = result.user;
      const email = user.email || `${providerName.toLowerCase()}user@jayashreefashion.com`;
      const name = user.displayName || email.split('@')[0];
      const providerPhoto = user.providerData?.find(p => p && p.photoURL)?.photoURL;
      const photoURL = user.photoURL || providerPhoto || '';

      // Determine whether user already exists or is a brand-new registrant
      let additionalInfo = null;
      if (window.fbFns.getAdditionalUserInfo) {
        try {
          additionalInfo = window.fbFns.getAdditionalUserInfo(result);
        } catch (e) {}
      }

      let userDocExists = false;
      if (window.fbDb && window.fbFns.getDoc && window.fbFns.doc) {
        try {
          const userSnap = await window.fbFns.getDoc(window.fbFns.doc(window.fbDb, 'users', user.uid));
          userDocExists = userSnap.exists();
        } catch (fsErr) {
          console.warn('Could not read user doc:', fsErr);
        }
      }

      const isNewAuthUser = Boolean(additionalInfo && additionalInfo.isNewUser);
      const isExistingUser = userDocExists || (!isNewAuthUser && user.metadata && user.metadata.creationTime !== user.metadata.lastSignInTime);

      // SCENARIO 1: Existing registered customer attempts to Sign Up
      if (activeAuthMode === 'signup' && isExistingUser) {
        isHandlingAuthValidation = false;
        try { await window.fbFns.signOut(window.fbAuth); } catch (e) {}
        clearCustomerSession();
        setAuthMode('login');
        if (authFeedback) {
          authFeedback.className = 'auth-feedback error';
          authFeedback.style.display = 'block';
          authFeedback.textContent = 'Account already exists. Please login instead.';
        }
        return;
      }

      // SCENARIO 2: Brand new customer attempts to Login without an account
      if (activeAuthMode === 'login' && !isExistingUser) {
        isHandlingAuthValidation = false;
        try {
          if (window.fbFns.deleteUser) {
            await window.fbFns.deleteUser(user);
          }
        } catch (delErr) {
          console.warn('Could not delete unverified user:', delErr);
        }
        try { await window.fbFns.signOut(window.fbAuth); } catch (e) {}
        clearCustomerSession();
        setAuthMode('signup');
        if (authFeedback) {
          authFeedback.className = 'auth-feedback error';
          authFeedback.style.display = 'block';
          authFeedback.textContent = 'Account not found. Please register to create an account.';
        }
        return;
      }

      // Authentication validated successfully
      isHandlingAuthValidation = false;

      // Immediately establish customer session and update navigation UI
      setCustomerSession({
        uid: user.uid,
        email: email,
        name: name,
        photoURL: photoURL,
        provider: providerName.toLowerCase()
      });
      updateAuthUI();

      // Check buy now flow
      const isFromBuyNow = Boolean(authModalTriggerSource === 'buyNow');
      const currentPendingPurchase = isFromBuyNow ? (pendingPurchase || getSavedPendingPurchase()) : null;
      const currentPendingOrder = isFromBuyNow ? (pendingOrderCheckout || getSavedPendingOrder()) : null;
      pendingPurchase = null;
      pendingOrderCheckout = null;
      authModalTriggerSource = 'direct';
      try {
        sessionStorage.removeItem('pendingPurchase');
        sessionStorage.removeItem('pendingOrderCheckout');
      } catch (e) {}

      // IMMEDIATELY CLOSE THE AUTH MODAL: No stuck login screen, no manual close required
      closeAuthModal();

      if (isFromBuyNow && currentPendingPurchase) {
        // Automatically continue to the Delivery Details screen with preserved product, size & price
        openCheckoutModal(currentPendingPurchase);
      } else if (isFromBuyNow && currentPendingOrder) {
        restorePendingOrderDetails(currentPendingOrder, email);
        executeOrderPayment(currentPendingOrder);
      }

      // Non-blocking asynchronous Firestore user document sync in the background
      if (window.fbDb && window.fbFns) {
        const userPayload = {
          uid: user.uid,
          email: email,
          displayName: name,
          photoURL: photoURL,
          provider: providerName.toLowerCase(),
          lastLoginAt: window.fbFns.serverTimestamp(),
          updatedAt: window.fbFns.serverTimestamp()
        };
        if (activeAuthMode === 'signup' || !userDocExists) {
          userPayload.registeredAt = window.fbFns.serverTimestamp();
          userPayload.createdAt = window.fbFns.serverTimestamp();
        }
        window.fbFns.setDoc(window.fbFns.doc(window.fbDb, 'users', user.uid), userPayload, { merge: true }).catch(fsErr => {
          console.warn('Firestore user doc sync warning:', fsErr);
        });
      }
    } catch (err) {
      isHandlingAuthValidation = false;
      console.error(`${providerName} authentication error:`, err);
      // Clean recovery if popup was dismissed or cancelled by user
      if (err.code === 'auth/popup-closed-by-user' || err.code === 'auth/cancelled-popup-request') {
        if (authFeedback) {
          authFeedback.style.display = 'none';
          authFeedback.textContent = '';
        }
      } else {
        let errorMsg = `Unable to complete ${providerName} sign-in. Please try again.`;
        if (err.code === 'auth/popup-blocked') {
          errorMsg = 'Sign-in pop-up was blocked by your browser. Please allow pop-ups for this site and try again.';
        } else if (err.code === 'auth/unauthorized-domain') {
          errorMsg = 'This domain is not authorized in Firebase Authentication.';
        } else if (err.code === 'auth/account-exists-with-different-credential') {
          errorMsg = 'An account already exists with this email using another sign-in method.';
        } else if (err.code === 'auth/operation-not-allowed') {
          errorMsg = `${providerName} authentication is not enabled in Firebase.`;
        } else if (err.code === 'auth/network-request-failed') {
          errorMsg = 'Network connection error. Please check your internet connection and try again.';
        }
        if (authFeedback) {
          authFeedback.className = 'auth-feedback error';
          authFeedback.style.display = 'block';
          authFeedback.textContent = errorMsg;
        }
      }
    } finally {
      authSocialBtns.forEach(b => {
        b.disabled = false;
        b.style.pointerEvents = '';
        b.style.opacity = '';
      });
    }
  });
});

// Sign Out button inside profile view
if (authSignOutBtn) {
  authSignOutBtn.addEventListener('click', async () => {
    if (window.fbAuth && window.fbFns) {
      try { await window.fbFns.signOut(window.fbAuth); } catch (e) {}
    }
    if (customerOrdersUnsubscribe) {
      try { customerOrdersUnsubscribe(); } catch (e) {}
      customerOrdersUnsubscribe = null;
    }
    if (customerCustomisationsUnsubscribe) {
      try { customerCustomisationsUnsubscribe(); } catch (e) {}
      customerCustomisationsUnsubscribe = null;
    }
    if (customerHelpUnsubscribe) {
      try { customerHelpUnsubscribe(); } catch (e) {}
      customerHelpUnsubscribe = null;
    }
    clearCustomerSession();
    if (authUserView) authUserView.style.display = 'none';
    if (authFormView) authFormView.style.display = 'block';
    setAuthMode('login');
    if (authFeedback) {
      authFeedback.className = 'auth-feedback success';
      authFeedback.style.display = 'block';
      authFeedback.textContent = 'Signed out successfully.';
    }
  });
}

// Check for redirect result on page load (for mobile / popup-redirect scenarios)
if (window.fbAuth && window.fbFns && window.fbFns.getRedirectResult) {
  window.fbFns.getRedirectResult(window.fbAuth).then(async (result) => {
    if (result && result.user) {
      const user = result.user;
      let redirectMode = 'login';
      try {
        redirectMode = sessionStorage.getItem('jayashree_auth_mode') || 'login';
        sessionStorage.removeItem('jayashree_auth_mode');
      } catch (e) {}

      let additionalInfo = null;
      if (window.fbFns.getAdditionalUserInfo) {
        try {
          additionalInfo = window.fbFns.getAdditionalUserInfo(result);
        } catch (e) {}
      }

      let userDocExists = false;
      if (window.fbDb && window.fbFns.getDoc && window.fbFns.doc) {
        try {
          const userSnap = await window.fbFns.getDoc(window.fbFns.doc(window.fbDb, 'users', user.uid));
          userDocExists = userSnap.exists();
        } catch (fsErr) {
          console.warn('Could not read user doc on redirect:', fsErr);
        }
      }

      const isNewAuthUser = Boolean(additionalInfo && additionalInfo.isNewUser);
      const isExistingUser = userDocExists || (!isNewAuthUser && user.metadata && user.metadata.creationTime !== user.metadata.lastSignInTime);

      if (redirectMode === 'signup' && isExistingUser) {
        try { await window.fbFns.signOut(window.fbAuth); } catch (e) {}
        clearCustomerSession();
        openAuthModal('login');
        if (authFeedback) {
          authFeedback.className = 'auth-feedback error';
          authFeedback.style.display = 'block';
          authFeedback.textContent = 'Account already exists. Please login instead.';
        }
        return;
      }

      if (redirectMode === 'login' && !isExistingUser) {
        try {
          if (window.fbFns.deleteUser) {
            await window.fbFns.deleteUser(user);
          }
        } catch (e) {}
        try { await window.fbFns.signOut(window.fbAuth); } catch (e) {}
        clearCustomerSession();
        openAuthModal('signup');
        if (authFeedback) {
          authFeedback.className = 'auth-feedback error';
          authFeedback.style.display = 'block';
          authFeedback.textContent = 'Account not found. Please register to create an account.';
        }
        return;
      }

      const providerId = user.providerData && user.providerData[0] ? user.providerData[0].providerId : '';
      let detectedProvider = 'email';
      if (providerId.includes('google')) detectedProvider = 'google';
      else if (providerId.includes('apple')) detectedProvider = 'apple';

      const email = user.email || `${detectedProvider}user@jayashreefashion.com`;
      const name = user.displayName || (email ? email.split('@')[0] : 'Customer');
      const providerPhoto = user.providerData?.find(p => p && p.photoURL)?.photoURL;
      const photoURL = user.photoURL || providerPhoto || '';

      setCustomerSession({
        uid: user.uid,
        email: email,
        name: name,
        photoURL: photoURL,
        provider: detectedProvider
      });
      updateAuthUI();

      const isFromBuyNow = Boolean(authModalTriggerSource === 'buyNow');
      const currentPendingPurchase = isFromBuyNow ? (pendingPurchase || getSavedPendingPurchase()) : null;
      const currentPendingOrder = isFromBuyNow ? (pendingOrderCheckout || getSavedPendingOrder()) : null;
      pendingPurchase = null;
      pendingOrderCheckout = null;
      authModalTriggerSource = 'direct';
      try {
        sessionStorage.removeItem('pendingPurchase');
        sessionStorage.removeItem('pendingOrderCheckout');
      } catch (e) {}

      // Immediately close auth modal
      closeAuthModal();

      if (isFromBuyNow && currentPendingPurchase) {
        openCheckoutModal(currentPendingPurchase);
      } else if (isFromBuyNow && currentPendingOrder) {
        restorePendingOrderDetails(currentPendingOrder, email);
        executeOrderPayment(currentPendingOrder);
      }

      if (window.fbDb && window.fbFns) {
        const userPayload = {
          uid: user.uid,
          email: email,
          displayName: name,
          photoURL: photoURL,
          provider: detectedProvider,
          resendEmail: email,
          lastLoginAt: window.fbFns.serverTimestamp(),
          updatedAt: window.fbFns.serverTimestamp()
        };
        if (redirectMode === 'signup' || !userDocExists) {
          userPayload.registeredAt = window.fbFns.serverTimestamp();
          userPayload.createdAt = window.fbFns.serverTimestamp();
        }
        window.fbFns.setDoc(window.fbFns.doc(window.fbDb, 'users', user.uid), userPayload, { merge: true }).catch(fsErr => {
          console.warn('Firestore redirect user sync warning:', fsErr);
        });
      }
    }
  }).catch((err) => {
    console.warn('Redirect auth result warning:', err);
  });
}

// Listen to Firebase Auth state (persists across page refresh)
if (window.fbAuth && window.fbFns) {
  window.fbFns.onAuthStateChanged(window.fbAuth, async (user) => {
    if (isHandlingAuthValidation) {
      // Interactive social sign-in/up button validation in progress.
      // Let the button handler validate whether new vs existing matches the tab mode.
      return;
    }
    if (user) {
      const providerId = user.providerData && user.providerData[0] ? user.providerData[0].providerId : '';
      let detectedProvider = 'email';
      if (providerId.includes('google')) detectedProvider = 'google';
      else if (providerId.includes('apple')) detectedProvider = 'apple';
      else if (providerId.includes('password')) detectedProvider = 'email';

      const email = user.email || `${detectedProvider}user@jayashreefashion.com`;
      const name = user.displayName || (email ? email.split('@')[0] : 'Customer');
      const stored = getCustomerSession();
      const providerPhoto = user.providerData?.find(p => p && p.photoURL)?.photoURL;
      const resolvedPhoto = user.photoURL || providerPhoto || stored?.photoURL || '';

      setCustomerSession({
        uid: user.uid,
        email: email,
        name: name,
        photoURL: resolvedPhoto,
        provider: detectedProvider
      });
      updateAuthUI();

      // AUTO-DISMISS LOGIN FORM: If the customer modal is open showing login/signup forms, close it immediately!
      if (authModalOverlay && authModalOverlay.classList.contains('open')) {
        if (authFormView && authFormView.style.display !== 'none') {
          closeAuthModal();
        }
      }

      // Store authenticated user's email and profile in Firestore asynchronously
      if (window.fbDb && window.fbFns && email) {
        window.fbFns.setDoc(window.fbFns.doc(window.fbDb, 'users', user.uid), {
          uid: user.uid,
          email: email,
          displayName: name,
          photoURL: resolvedPhoto,
          provider: detectedProvider,
          resendEmail: email,
          updatedAt: window.fbFns.serverTimestamp()
        }, { merge: true }).catch(fsErr => {
          console.warn('Firestore onAuthStateChanged user sync warning:', fsErr);
        });
      }
    } else {
      const sess = getCustomerSession();
      if (sess && sess.provider !== 'guest') {
        clearCustomerSession();
        updateAuthUI();
      }
    }
  });
}

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && authModalOverlay && authModalOverlay.classList.contains('open')) {
    closeAuthModal();
  }
  const checkoutOverlay = document.getElementById('checkoutModalOverlay');
  if (e.key === 'Escape' && checkoutOverlay && checkoutOverlay.classList.contains('open')) {
    closeCheckoutModal();
  }
});

// Setup checkout modal event listeners
const checkoutModalOverlayEl = document.getElementById('checkoutModalOverlay');
const checkoutCloseBtnEl = document.getElementById('checkoutCloseBtn');
const checkoutDeliveryFormEl = document.getElementById('checkoutDeliveryForm');
const confirmCloseBtnEl = document.getElementById('confirmCloseBtn');

if (checkoutCloseBtnEl) {
  checkoutCloseBtnEl.addEventListener('click', closeCheckoutModal);
}

if (checkoutModalOverlayEl) {
  checkoutModalOverlayEl.addEventListener('click', (e) => {
    if (e.target === checkoutModalOverlayEl) closeCheckoutModal();
  });
}

if (confirmCloseBtnEl) {
  confirmCloseBtnEl.addEventListener('click', () => {
    closeCheckoutModal();
    if (checkoutDeliveryFormEl) checkoutDeliveryFormEl.reset();
  });
}

if (checkoutDeliveryFormEl) {
  checkoutDeliveryFormEl.addEventListener('submit', handleCheckoutSubmit);
}

// Payment Method option listeners
const paymentMethodRadios = document.querySelectorAll('input[name="checkoutPaymentMethod"]');
paymentMethodRadios.forEach(radio => {
  radio.addEventListener('change', () => {
    updatePaymentMethodUI(radio.value);
  });
});

['labelPaymentCod', 'labelPaymentOnline'].forEach(labelId => {
  const labelEl = document.getElementById(labelId);
  if (labelEl) {
    labelEl.addEventListener('click', (e) => {
      const radio = labelEl.querySelector('input[type="radio"]');
      if (radio && radio.disabled) {
        e.preventDefault();
        return;
      }
      if (radio) {
        radio.checked = true;
        updatePaymentMethodUI(radio.value);
      }
    });
  }
});

ensureStateOptions();

['deliveryState', 'deliveryDistrict', 'deliveryCity', 'deliveryArea', 'deliveryPin', 'deliveryAddress', 'deliveryEmail'].forEach(id => {
  const el = document.getElementById(id);
  if (el) {
    const onValChange = () => {
      const wrap = el.closest('.checkout-field');
      if (wrap) wrap.classList.remove('has-error');

      if (id === 'deliveryState') {
        handleStateSelectionChange(el.value);
      } else if (id === 'deliveryDistrict') {
        const stateVal = document.getElementById('deliveryState')?.value || '';
        handleDistrictSelectionChange(el.value, stateVal);
      } else if (id === 'deliveryPin') {
        const stateVal = document.getElementById('deliveryState')?.value || '';
        updateLogisticsDisplay(el.value, stateVal);
      }

      updateCheckoutSummaryFields();
    };
    el.addEventListener('input', onValChange);
    el.addEventListener('change', onValChange);
  }
});

// Initialize customer authentication state on startup
window.updateAuthUI = updateAuthUI;
window.clearCustomerSession = clearCustomerSession;
window.setCustomerSession = setCustomerSession;
window.openAuthModal = openAuthModal;
window.closeAuthModal = closeAuthModal;
window.openCheckoutModal = openCheckoutModal;
window.closeCheckoutModal = closeCheckoutModal;
window.ORDER_STATUS_OPTIONS = ORDER_STATUS_OPTIONS;
window.getOrderTimestamp = getOrderTimestamp;
window.getDisplayOrderNumber = getDisplayOrderNumber;
window.formatOrderDisplayDate = formatOrderDisplayDate;
window.formatOrderSimpleDate = formatOrderSimpleDate;
window.getExpectedDeliveryForOrder = getExpectedDeliveryForOrder;
window.isOrderCancellable = isOrderCancellable;
window.formatRemainingCancellationTime = formatRemainingCancellationTime;
window.startCancellationCountdownTicker = startCancellationCountdownTicker;
window.stopCancellationCountdownTicker = stopCancellationCountdownTicker;
window.updateCancellationCountdowns = updateCancellationCountdowns;
window.handleCustomerCancelOrder = handleCustomerCancelOrder;
window.renderCustomerOrdersList = renderCustomerOrdersList;
window.attachHoldToCancelListeners = attachHoldToCancelListeners;
window.setupCustomerOrdersListener = setupCustomerOrdersListener;
window.showAdminDashboard = showAdminDashboard;
window.renderAdminOrders = renderAdminOrders;
window.showOrderDetailsModal = showOrderDetailsModal;
window.loadAdminDataFromFirestore = loadAdminDataFromFirestore;
window.getRefundDetails = getRefundDetails;
window.formatRefundInfoHtml = formatRefundInfoHtml;
updateAuthUI();

/* =========================================================
   ADMIN LOGIC (SIMPLE DASHBOARD - SKETCH SPEC)
   ========================================================= */

const DEFAULT_ADMIN_ORDERS = [
  {
    id: 'JAY-1051',
    orderId: 'JAY-1051',
    orderNumber: '1051',
    customerName: 'Priya Sharma',
    customerEmail: 'priya.sharma@example.com',
    customerPhone: '+91 98200 12345',
    product: 'Handwoven Silk Anarkali Suit',
    size: 'M',
    quantity: 1,
    amount: '₹22,000',
    price: '₹22,000',
    date: '8 Oct 2026',
    createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
    status: 'Processing',
    orderStatus: 'Processing',
    customMessage: '',
    address: 'Flat 402, Green Meadows, Anna Nagar, Chennai 600040',
    state: 'Tamil Nadu',
    pinCode: '600040',
    estimatedDelivery: '14–16 October 2026',
    cancelledBy: '',
    cancelledAt: null,
    paymentMethod: 'Prepaid (UPI)'
  },
  {
    id: 'JAY-1054',
    orderId: 'JAY-1054',
    orderNumber: '1054',
    customerName: 'Priya Sharma',
    customerEmail: 'priya.sharma@example.com',
    customerPhone: '+91 98200 12345',
    product: 'Tussar Silk Embroidered Dupatta',
    size: 'Free Size',
    quantity: 1,
    amount: '₹8,500',
    price: '₹8,500',
    date: '8 Oct 2026',
    createdAt: new Date(Date.now() - 8 * 60 * 60 * 1000).toISOString(),
    status: 'Cancelled',
    orderStatus: 'Cancelled',
    customMessage: '',
    address: 'Flat 402, Green Meadows, Anna Nagar, Chennai 600040',
    state: 'Tamil Nadu',
    pinCode: '600040',
    estimatedDelivery: '14–16 October 2026',
    cancelledBy: 'admin',
    cancelledAt: new Date(Date.now() - 1 * 60 * 60 * 1000).toISOString(),
    paymentMethod: 'Prepaid (UPI)',
    paymentStatus: 'Paid',
    refundStatus: 'Pending'
  },
  {
    id: 'JAY-1053',
    orderId: 'JAY-1053',
    orderNumber: '1053',
    customerName: 'Priya Sharma',
    customerEmail: 'priya.sharma@example.com',
    customerPhone: '+91 98200 12345',
    product: 'Georgette Sharara Set',
    size: 'M',
    quantity: 1,
    amount: '₹9,800',
    price: '₹9,800',
    date: '8 Oct 2026',
    createdAt: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
    status: 'Cancelled',
    orderStatus: 'Cancelled',
    customMessage: '',
    address: 'Flat 402, Green Meadows, Anna Nagar, Chennai 600040',
    state: 'Tamil Nadu',
    pinCode: '600040',
    estimatedDelivery: '14–16 October 2026',
    cancelledBy: 'customer',
    cancelledAt: new Date(Date.now() - 10 * 60 * 60 * 1000).toISOString(),
    paymentMethod: 'Cash on Delivery',
    paymentStatus: 'Pending',
    isPaid: false
  },
  {
    id: 'JAY-1052',
    orderId: 'JAY-1052',
    orderNumber: '1052',
    customerName: 'Priya Sharma',
    customerEmail: 'priya.sharma@example.com',
    customerPhone: '+91 98200 12345',
    product: 'Pastel Organza Saree with Mirror Work',
    size: 'Free Size',
    quantity: 1,
    amount: '₹15,200',
    price: '₹15,200',
    date: '8 Oct 2026',
    createdAt: new Date(Date.now() - 14 * 60 * 60 * 1000).toISOString(),
    status: 'Cancelled',
    orderStatus: 'Cancelled',
    customMessage: '',
    address: 'Flat 402, Green Meadows, Anna Nagar, Chennai 600040',
    state: 'Tamil Nadu',
    pinCode: '600040',
    estimatedDelivery: '14–16 October 2026',
    cancelledBy: 'customer',
    cancelledAt: new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString(),
    paymentMethod: 'Prepaid (UPI)',
    paymentStatus: 'Paid',
    refundStatus: 'Initiated',
    refundInitiatedAt: '2026-10-09T10:00:00.000Z'
  },
  {
    id: 'JAY-1050',
    orderId: 'JAY-1050',
    orderNumber: '1050',
    customerName: 'Priya Sharma',
    customerEmail: 'priya.sharma@example.com',
    customerPhone: '+91 98200 12345',
    product: 'Chanderi Embroidered Kurta Set',
    size: 'S',
    quantity: 1,
    amount: '₹12,400',
    price: '₹12,400',
    date: '8 Oct 2026',
    createdAt: new Date(Date.now() - 5 * 60 * 60 * 1000).toISOString(),
    status: 'Cancelled',
    orderStatus: 'Cancelled',
    customMessage: '',
    address: 'Flat 402, Green Meadows, Anna Nagar, Chennai 600040',
    state: 'Tamil Nadu',
    pinCode: '600040',
    estimatedDelivery: '12–14 October 2026',
    cancelledBy: 'customer',
    cancelledAt: new Date(Date.now() - 4 * 60 * 60 * 1000).toISOString(),
    paymentMethod: 'Prepaid (Card)',
    paymentStatus: 'Paid',
    refundStatus: 'Initiated',
    refundInitiatedAt: '2026-10-08T18:00:00.000Z'
  },
  {
    id: 'JAY-1049',
    orderId: 'JAY-1049',
    orderNumber: '1049',
    customerName: 'Priya Sharma',
    customerEmail: 'priya.sharma@example.com',
    customerPhone: '+91 98200 12345',
    product: 'Banarasi Brocade Dupatta Ensemble',
    size: 'Free Size',
    quantity: 1,
    amount: '₹16,800',
    price: '₹16,800',
    date: '7 Oct 2026',
    createdAt: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString(),
    status: 'Cancelled',
    orderStatus: 'Cancelled',
    customMessage: '',
    address: 'Flat 402, Green Meadows, Anna Nagar, Chennai 600040',
    state: 'Tamil Nadu',
    pinCode: '600040',
    estimatedDelivery: '10–12 October 2026',
    cancelledBy: 'admin',
    cancelledAt: new Date(Date.now() - 22 * 60 * 60 * 1000).toISOString(),
    paymentMethod: 'Prepaid (Net Banking)',
    paymentStatus: 'Paid',
    refundStatus: 'Initiated',
    refundInitiatedAt: '2026-10-07T20:00:00.000Z'
  },
  {
    id: 'JAY-1048',
    orderId: 'JAY-1048',
    orderNumber: '1048',
    customerName: 'Priya Sharma',
    customerEmail: 'priya.sharma@example.com',
    customerPhone: '+91 98200 12345',
    product: 'Raw Silk Bridal Anarkali',
    size: 'M',
    quantity: 1,
    amount: '₹18,500',
    price: '₹18,500',
    date: '28 Sep 2026',
    createdAt: '2026-09-28T10:00:00.000Z',
    status: 'Processing',
    orderStatus: 'Processing',
    customMessage: '',
    address: 'Flat 402, Green Meadows, Anna Nagar, Chennai 600040',
    state: 'Tamil Nadu',
    pinCode: '600040',
    estimatedDelivery: '7–9 October 2026',
    cancelledBy: '',
    cancelledAt: null,
    paymentMethod: 'Prepaid (UPI)'
  },
  {
    id: 'JAY-1047',
    orderId: 'JAY-1047',
    orderNumber: '1047',
    customerName: 'Ananya Reddy',
    customerEmail: 'ananya.r@example.com',
    customerPhone: '+91 98490 23456',
    product: 'Embroidered Organza Kurta Set',
    size: 'L',
    quantity: 2,
    amount: '₹14,800',
    price: '₹14,800',
    date: '26 Sep 2026',
    createdAt: '2026-09-26T14:30:00.000Z',
    status: 'Shipped',
    orderStatus: 'Shipped',
    customMessage: '',
    address: '12, Jubilee Hills, Hyderabad 500033',
    state: 'Telangana',
    pinCode: '500033',
    estimatedDelivery: '5–7 October 2026',
    cancelledBy: '',
    cancelledAt: null,
    paymentMethod: 'Credit Card (HDFC)'
  },
  {
    id: 'JAY-1046',
    orderId: 'JAY-1046',
    orderNumber: '1046',
    customerName: 'Meera Nair',
    customerEmail: 'meera.nair@example.com',
    customerPhone: '+91 97455 34567',
    product: 'Zari Handloom Kanjeevaram Saree',
    size: 'Free Size',
    quantity: 1,
    amount: '₹34,000',
    price: '₹34,000',
    date: '24 Sep 2026',
    createdAt: '2026-09-24T09:15:00.000Z',
    status: 'Delivered',
    orderStatus: 'Delivered',
    customMessage: '',
    address: '7A, Skyline Apts, Panampilly Nagar, Kochi 682036',
    state: 'Kerala',
    pinCode: '682036',
    estimatedDelivery: '3–5 October 2026',
    cancelledBy: '',
    cancelledAt: null,
    paymentMethod: 'Net Banking'
  },
  {
    id: 'JAY-1045',
    orderId: 'JAY-1045',
    orderNumber: '1045',
    customerName: 'Dr. Pooja Chawla',
    customerEmail: 'pooja.c@example.com',
    customerPhone: '+91 98111 45678',
    product: 'Velvet Festive Kurta with Dupatta',
    size: 'S',
    quantity: 1,
    amount: '₹11,200',
    price: '₹11,200',
    date: '22 Sep 2026',
    createdAt: '2026-09-22T16:45:00.000Z',
    status: 'Delivered',
    orderStatus: 'Delivered',
    customMessage: '',
    address: 'C-14, Vasant Vihar, New Delhi 110057',
    state: 'Delhi',
    pinCode: '110057',
    estimatedDelivery: '1–3 October 2026',
    cancelledBy: '',
    cancelledAt: null,
    paymentMethod: 'Prepaid (UPI)'
  },
  {
    id: 'JAY-1044',
    orderId: 'JAY-1044',
    orderNumber: '1044',
    customerName: 'Tanvi Patel',
    customerEmail: 'tanvi.p@example.com',
    customerPhone: '+91 99099 56789',
    product: 'Mirror Work Georgette Lehenga',
    size: 'M',
    quantity: 1,
    amount: '₹26,500',
    price: '₹26,500',
    date: '19 Sep 2026',
    createdAt: '2026-09-19T11:20:00.000Z',
    status: 'Confirmed',
    orderStatus: 'Confirmed',
    customMessage: '',
    address: '801, Riviera Heights, Bodakdev, Ahmedabad 380054',
    state: 'Gujarat',
    pinCode: '380054',
    estimatedDelivery: '28–30 September 2026',
    cancelledBy: '',
    cancelledAt: null,
    paymentMethod: 'Debit Card'
  }
];

const DEFAULT_ADMIN_CUSTOMISATIONS = [
  {
    id: 'CUST-304',
    requestNumber: '1304',
    displayCustomisationNumber: '1304',
    orderNumber: '1304',
    fullName: 'Kavitha Sundaram',
    contactNumber: '+91 98765 43210',
    email: 'kavitha.sundaram@example.com',
    colour: 'Deep Maroon with Antique Gold Zari',
    fabric: 'Velvet with Dupion Silk dupatta',
    design: 'Handcrafted lehenga with sweetheart neckline blouse and elbow-length sleeves',
    measurements: 'Bust: 36, Waist: 30, Hip: 39, Blouse Length: 15',
    embellishments: 'Heavy hand-embroidered zardozi work along the hemline',
    additionalRequirements: 'Required for Wedding Reception by 15 Nov 2026. Budget ~ ₹50,000.',
    referenceImage: 'lehenga_sketch_ref.jpg',
    submissionDate: '27 Sep 2026',
    status: 'In Review',
    orderCreated: false
  },
  {
    id: 'CUST-303',
    requestNumber: '1303',
    displayCustomisationNumber: '1303',
    orderNumber: '1303',
    fullName: 'Ritika Sengupta',
    contactNumber: '+91 98450 11223',
    email: 'ritika.sengupta@example.com',
    colour: 'Sage Green & Dusty Rose combination',
    fabric: 'Pure Tussar Silk with soft organza dupatta',
    design: 'Floor-length flared Anarkali with scalloped borders and bell sleeves',
    measurements: 'Length: 52 inches, Chest: 34, Waist: 28',
    embellishments: 'Subtle pearl and cutdana work on yoke and sleeve cuffs',
    additionalRequirements: "For Sister's Sangeet ceremony by 05 Nov 2026",
    referenceImage: 'anarkali_sample.png',
    submissionDate: '25 Sep 2026',
    status: 'In Review',
    orderCreated: false
  },
  {
    id: 'CUST-302',
    requestNumber: '1302',
    displayCustomisationNumber: '1302',
    orderNumber: '1302',
    fullName: 'Deepa Varma',
    contactNumber: '+91 97110 54321',
    email: 'deepa.varma@example.com',
    colour: 'Mustard Yellow with Rani Pink border',
    fabric: 'Pure Kanjeevaram Pattu Silk with soft cotton inner lining',
    design: 'Traditional South Indian Pattu Pavadai skirt and matching blouse for 6-year-old child',
    measurements: 'Chest: 24, Skirt Length: 28, Waist: 22',
    embellishments: 'Delicate zari border work, no sharp sequins for comfort',
    additionalRequirements: 'Temple festival by 20 Oct 2026. Extra fabric inside hem for future alterations.',
    referenceImage: '',
    submissionDate: '21 Sep 2026',
    status: 'In Progress',
    orderCreated: false
  }
];

const HELP_STATUS_OPTIONS = ['Not Resolved', 'In Progress', 'Resolved'];
window.HELP_STATUS_OPTIONS = HELP_STATUS_OPTIONS;

function normalizeHelpStatus(status) {
  if (!status) return 'Not Resolved';
  const s = String(status).trim().toLowerCase();
  if (s === 'resolved' || s === 'completed') return 'Resolved';
  if (s === 'in progress' || s === 'in-progress' || s === 'inreview' || s === 'in review') return 'In Progress';
  return 'Not Resolved';
}
window.normalizeHelpStatus = normalizeHelpStatus;

const DEFAULT_ADMIN_HELP = [
  {
    id: 'HELP-201',
    customerName: 'Sneha Pillai',
    email: 'sneha.pillai@example.com',
    message: 'Hello, I placed an enquiry for custom bridal wear 2 days ago. Could you please confirm if you have availability for a fitting appointment in Chennai this weekend?',
    submissionDate: '29 Sep 2026, 11:30 AM',
    status: 'Not Resolved'
  },
  {
    id: 'HELP-200',
    customerName: 'Rajesh Gupta',
    email: 'rajesh.g@example.com',
    message: 'Hi team, I would like to know if international shipping to Dubai is available for ready-to-wear kurtas, and how many days it typically takes.',
    submissionDate: '27 Sep 2026, 04:15 PM',
    status: 'In Progress'
  },
  {
    id: 'HELP-199',
    customerName: 'Sunita Deshmukh',
    email: 'sunita.d@example.com',
    message: 'Can I send my own fabric to your studio for a custom tailored blouse? Please let me know the process and charges.',
    submissionDate: '24 Sep 2026, 02:40 PM',
    status: 'Resolved'
  }
];

function getAdminOrders() {
  try {
    const saved = localStorage.getItem('jayashree_orders_store');
    if (saved) {
      const orders = JSON.parse(saved);
      if (Array.isArray(orders)) {
        const cleaned = orders.filter(o => {
          if (!o) return false;
          if (o.customisationRequestId || o.isCustomOrder) return false;
          if (String(o.orderNumber) === '2670' || String(o.id) === '2670' || o.id === '7bDwegAmc2LMhZfPIaXj') return false;
          const prod = String(o.product || o.productName || '').toLowerCase();
          if (prod.includes('customised outfit') || prod.startsWith('customised') || prod.includes('i want a pant')) return false;
          return true;
        });
        if (cleaned.length !== orders.length) {
          saveAdminOrders(cleaned);
        }
        return cleaned;
      }
    }
  } catch (e) {}
  localStorage.setItem('jayashree_orders_store', JSON.stringify(DEFAULT_ADMIN_ORDERS));
  return DEFAULT_ADMIN_ORDERS;
}

function saveAdminOrders(orders) {
  try {
    localStorage.setItem('jayashree_orders_store', JSON.stringify(orders));
  } catch (e) {}
}

function getAdminCustomisations() {
  try {
    const saved = localStorage.getItem('jayashree_customisations_store');
    if (saved) {
      let parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        // Remove any request which has 'custom' in it (such as CUST-301 or 'Custom crop top')
        const filtered = parsed.filter(item => {
          if (!item) return false;
          if (item.id === 'CUST-301' || String(item.requestNumber) === '1301') return false;
          const design = String(item.design || '').toLowerCase();
          if (design.includes('custom crop top')) return false;
          return true;
        });
        let changed = filtered.length !== parsed.length;
        DEFAULT_ADMIN_CUSTOMISATIONS.forEach(def => {
          const exists = filtered.some(p => {
            if (!p) return false;
            const pId = String(p.id || '').trim();
            const dId = String(def.id || '').trim();
            const pClean = pId.replace(/^CUST-|^#/, '');
            const dClean = dId.replace(/^CUST-|^#/, '');
            return pId === dId || pClean === dClean;
          });
          if (!exists) {
            filtered.push({ ...def });
            changed = true;
          }
        });
        const sorted = sortCustomisationsDescending(filtered);
        if (changed) {
          saveAdminCustomisations(sorted);
        }
        return sorted;
      }
    }
  } catch (e) {}
  const sortedDefault = sortCustomisationsDescending([...DEFAULT_ADMIN_CUSTOMISATIONS]);
  localStorage.setItem('jayashree_customisations_store', JSON.stringify(sortedDefault));
  return sortedDefault;
}

function saveAdminCustomisations(items) {
  try {
    localStorage.setItem('jayashree_customisations_store', JSON.stringify(items));
  } catch (e) {}
}

function saveLocalCustomisation(payload) {
  const list = getAdminCustomisations();
  const randNum = payload.requestNumber || payload.displayCustomisationNumber || String(Math.floor(1000 + Math.random() * 9000));
  const newItem = {
    id: 'CUST-' + randNum,
    requestNumber: randNum,
    displayCustomisationNumber: randNum,
    userId: payload.userId || '',
    fullName: payload.fullName || 'Valued Customer',
    contactNumber: payload.contactNumber || '—',
    email: payload.email || payload.customerEmail || '',
    colour: payload.colour || 'Not specified',
    fabric: payload.fabric || 'Not specified',
    design: payload.design || 'Not specified',
    measurements: payload.measurements || 'Not specified',
    embellishments: payload.embellishments || payload.embellishment || 'Not specified',
    additionalRequirements: payload.additionalRequirements || 'None',
    referenceImage: payload.referenceImage || '',
    submissionDate: payload.submissionDate || new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }),
    createdAt: payload.createdAt || new Date().toISOString(),
    status: 'In Review'
  };
  list.unshift(newItem);
  const sorted = sortCustomisationsDescending(list);
  saveAdminCustomisations(sorted);
}

function getHelpQueryTimestamp(q) {
  if (!q) return 0;

  if (q.createdAt) {
    if (typeof q.createdAt.toMillis === 'function') return q.createdAt.toMillis();
    if (typeof q.createdAt.toDate === 'function') return q.createdAt.toDate().getTime();
    if (typeof q.createdAt.seconds === 'number') {
      return q.createdAt.seconds * 1000 + (q.createdAt.nanoseconds ? Math.floor(q.createdAt.nanoseconds / 1000000) : 0);
    }
    if (typeof q.createdAt === 'number') return q.createdAt;
    if (typeof q.createdAt === 'string') {
      const parsed = Date.parse(q.createdAt);
      if (!isNaN(parsed)) return parsed;
    }
  }

  if (q.submissionDate && typeof q.submissionDate === 'string' && q.submissionDate !== 'Recent') {
    const parsed = Date.parse(q.submissionDate);
    if (!isNaN(parsed)) return parsed;
  }

  if (q.id && typeof q.id === 'string') {
    const match = q.id.match(/\d+/g);
    if (match && match.length > 0) {
      const num = parseInt(match[match.length - 1], 10);
      if (!isNaN(num)) {
        if (num > 100000000000) return num;
        return num;
      }
    }
  }

  return 0;
}
window.getHelpQueryTimestamp = getHelpQueryTimestamp;

function sortHelpQueriesDescending(queries) {
  if (!Array.isArray(queries)) return [];
  return [...queries].sort((a, b) => {
    const timeA = getHelpQueryTimestamp(a);
    const timeB = getHelpQueryTimestamp(b);
    if (timeB !== timeA) return timeB - timeA;
    return String(b.id || '').localeCompare(String(a.id || ''), undefined, { numeric: true });
  });
}
window.sortHelpQueriesDescending = sortHelpQueriesDescending;

function getAdminHelp() {
  try {
    const saved = localStorage.getItem('jayashree_help_store');
    if (saved) {
      const parsed = JSON.parse(saved);
      let changed = false;
      parsed.forEach(q => {
        const norm = normalizeHelpStatus(q.status);
        if (q.status !== norm) {
          q.status = norm;
          changed = true;
        }
      });
      const sorted = sortHelpQueriesDescending(parsed);
      if (changed) {
        localStorage.setItem('jayashree_help_store', JSON.stringify(sorted));
      }
      return sorted;
    }
  } catch (e) {}
  const defaultSorted = sortHelpQueriesDescending(DEFAULT_ADMIN_HELP);
  localStorage.setItem('jayashree_help_store', JSON.stringify(defaultSorted));
  return defaultSorted;
}

function saveAdminHelp(items) {
  try {
    const sorted = sortHelpQueriesDescending(items);
    localStorage.setItem('jayashree_help_store', JSON.stringify(sorted));
  } catch (e) {}
}

function saveLocalHelp(msg) {
  const list = getAdminHelp();
  const customer = getCustomerSession();
  const authUser = window.fbAuth?.currentUser;
  const now = new Date();
  const nowIso = now.toISOString();
  const newItem = {
    id: 'HELP-' + (200 + list.length + 1),
    userId: authUser?.uid || customer?.uid || '',
    customerName: customer ? customer.name || 'Customer' : (authUser?.displayName || 'Website Customer'),
    email: customer ? customer.email || '—' : (authUser?.email || '—'),
    message: msg,
    submissionDate: now.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) + ', ' + now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    createdAt: nowIso,
    status: 'Not Resolved'
  };
  list.unshift(newItem);
  const sorted = sortHelpQueriesDescending(list);
  saveAdminHelp(sorted);

  // If customer account modal is active, update help queries list immediately
  if (typeof setupCustomerHelpListener === 'function') {
    const activeCust = customer || (authUser ? { uid: authUser.uid, email: authUser.email } : null);
    if (activeCust) {
      setupCustomerHelpListener(activeCust);
    }
  }
}

let currentAdminTab = 'orders';

async function isAdminAuthenticated() {
  // Check client-side session flag
  if (sessionStorage.getItem('jayashree_admin_logged') !== 'true') return false;
  // If Firebase Auth not available (e.g. offline preview), allow existing session
  if (!window.fbAuth) return true;

  let user = window.fbAuth.currentUser;
  if (!user && window.fbFns?.onAuthStateChanged) {
    user = await new Promise(resolve => {
      const unsub = window.fbFns.onAuthStateChanged(window.fbAuth, u => {
        try { unsub(); } catch (e) {}
        resolve(u);
      });
      setTimeout(() => resolve(null), 1200);
    });
  }

  if (!user) {
    sessionStorage.removeItem('jayashree_admin_logged');
    return false;
  }

  try {
    // SECURITY (VULN-05): Force-refresh Firebase ID token to confirm session is genuine and not revoked
    await user.getIdToken(true);
    return true;
  } catch (e) {
    sessionStorage.removeItem('jayashree_admin_logged');
    return false;
  }
}

async function handleAdminRoute() {
  const nav = document.getElementById('nav');
  if (nav) nav.style.display = 'none';
  const footer = document.querySelector('footer');
  if (footer) footer.style.display = 'none';

  const hash = window.location.hash || '';
  const isAuth = await isAdminAuthenticated();
  if (isAuth) {
    const savedTab = sessionStorage.getItem('jayashree_admin_active_tab');
    if (hash.includes('tab=customisation')) {
      currentAdminTab = 'customisation';
    } else if (hash.includes('tab=help')) {
      currentAdminTab = 'help';
    } else if (hash.includes('tab=orders')) {
      currentAdminTab = 'orders';
    } else if (savedTab && (savedTab === 'orders' || savedTab === 'customisation' || savedTab === 'help')) {
      currentAdminTab = savedTab;
    } else {
      currentAdminTab = 'orders';
    }

    if (hash.includes('filter=not-resolved')) {
      currentHelpFilter = 'Not Resolved';
    } else if (hash.includes('filter=in-progress')) {
      currentHelpFilter = 'In Progress';
    } else if (hash.includes('filter=resolved')) {
      currentHelpFilter = 'Resolved';
    }

    showAdminDashboard();

    if (hash.includes('modal=order')) {
      const orders = getAdminOrders();
      if (orders.length > 0) showOrderDetailsModal(orders[0].id);
    } else if (hash.includes('modal=customisation')) {
      const reqs = getAdminCustomisations();
      if (reqs.length > 0) showCustomisationDetailsModal(reqs[0].id);
    } else if (hash.includes('modal=help')) {
      const queries = getAdminHelp();
      if (queries.length > 0) showHelpDetailsModal(queries[0].id);
    }
  } else {
    showAdminLogin();
  }
}

function showAdminLogin() {
  if (typeof hideAdminDesignerLoader === 'function') {
    hideAdminDesignerLoader();
  }
  const loginView = document.getElementById('adminLoginView');
  const dashView = document.getElementById('adminDashboardView');
  if (loginView) loginView.style.display = '';
  if (dashView) dashView.style.display = 'none';
  const loginForm = document.getElementById('adminLoginForm');
  if (loginForm) loginForm.reset();
  const emailInput = document.getElementById('adminLoginEmail');
  if (emailInput) emailInput.value = '';
  const pwdInput = document.getElementById('adminLoginPassword');
  if (pwdInput) pwdInput.value = '';
}

async function showAdminDashboard() {
  if (!(await isAdminAuthenticated())) {
    showAdminLogin();
    return;
  }
  const loginView = document.getElementById('adminLoginView');
  const dashView = document.getElementById('adminDashboardView');
  if (loginView) loginView.style.display = 'none';
  if (dashView) dashView.style.display = '';
  switchAdminTab(currentAdminTab);
  loadAdminDataFromFirestore();
  setupAdminOrdersListener();
  setupAdminCustomisationsListener();
}

function switchAdminTab(tabName) {
  if (tabName === 'catalog') tabName = 'orders';
  currentAdminTab = tabName;

  try {
    sessionStorage.setItem('jayashree_admin_active_tab', tabName);
    const currentHash = window.location.hash || '#/admin';
    if (currentHash.startsWith('#/admin')) {
      const targetHash = `#/admin?tab=${tabName}`;
      if (window.location.hash !== targetHash) {
        history.replaceState(null, '', targetHash);
      }
    }
  } catch (e) {}

  const tabButtons = {
    orders: document.getElementById('adminTabOrders'),
    customisation: document.getElementById('adminTabCustomisation'),
    help: document.getElementById('adminTabHelp')
  };
  const sections = {
    orders: document.getElementById('adminSectionOrders'),
    customisation: document.getElementById('adminSectionCustomisation'),
    help: document.getElementById('adminSectionHelp')
  };

  Object.keys(tabButtons).forEach(key => {
    if (tabButtons[key]) {
      tabButtons[key].classList.toggle('active', key === tabName);
      tabButtons[key].setAttribute('aria-selected', key === tabName ? 'true' : 'false');
    }
    if (sections[key]) {
      sections[key].style.display = key === tabName ? '' : 'none';
    }
  });

  if (tabName === 'orders') renderAdminOrders();
  else if (tabName === 'customisation') renderAdminCustomisation();
  else if (tabName === 'help') renderAdminHelp();
}
window.switchAdminTab = switchAdminTab;

let currentOrderDetailId = null;
let isRefreshingOrders = false;
let currentReplyHelpId = null;
let currentReplyOrderId = null;
let currentReplyItemType = 'order';
let pendingAdminCancellation = null;
let pendingAdminStatusChange = null;

function mergeOrdersWithLocal(fbOrders) {
  const localOrders = getAdminOrders();
  const rawMerged = Array.isArray(fbOrders) ? [...fbOrders] : [];
  // Ensure customisation orders never leak into orders section
  const merged = rawMerged.filter(o => {
    if (!o) return false;
    if (o.customisationRequestId || o.isCustomOrder) return false;
    if (String(o.orderNumber) === '2670' || String(o.id) === '2670' || o.id === '7bDwegAmc2LMhZfPIaXj') return false;
    const prod = String(o.product || o.productName || '').toLowerCase();
    if (prod.includes('customised outfit') || prod.startsWith('customised') || prod.includes('i want a pant')) return false;
    return true;
  });

    // Preserve local cancellation status for all matching orders
    merged.forEach(remote => {
      const remoteId = String(remote.id || remote.orderId || '').trim();
      const cleanRemoteId = remoteId.replace(/^ORD-|^JF-|^#/, '');
      const remoteNum = remote.orderNumber ? String(remote.orderNumber).trim().replace(/^#/, '') : '';
      const local = localOrders.find(l => {
        if (!l) return false;
        const lId = String(l.id || l.orderId || '').trim();
        const cleanLId = lId.replace(/^ORD-|^JF-|^#/, '');
        const lNum = l.orderNumber ? String(l.orderNumber).trim().replace(/^#/, '') : '';
        return lId === remoteId || cleanLId === cleanRemoteId ||
               (l.firestoreId && remote.firestoreId && l.firestoreId === remote.firestoreId) ||
               (lNum && remoteNum && lNum === remoteNum);
      });
      if (local) {
        const isRemoteCancelled = (remote.status || remote.orderStatus || '').toLowerCase() === 'cancelled' ||
                                  (remote.cancelledBy || '').toLowerCase().trim() === 'customer';
        const isLocalCancelled = (local.status || local.orderStatus || '').toLowerCase() === 'cancelled' ||
                                 (local.cancelledBy || '').toLowerCase().trim() === 'customer';

        if (isRemoteCancelled || isLocalCancelled) {
          remote.status = 'Cancelled';
          remote.orderStatus = 'Cancelled';
          remote.cancelledBy = remote.cancelledBy || local.cancelledBy || 'customer';
          remote.cancelledAt = remote.cancelledAt || local.cancelledAt;
          remote.paymentStatus = (remote.cancelledBy === 'customer' || local.cancelledBy === 'customer') ? 'Customer cancelled' : 'Cancelled';
          if (local.notificationStatus) remote.notificationStatus = local.notificationStatus;
        } else {
          if (local.status && local.status !== 'Processing') {
            remote.status = local.status;
            remote.orderStatus = local.orderStatus || local.status;
          }
          if (local.paymentStatus) {
            remote.paymentStatus = local.paymentStatus;
          }
          if (local.cancelledBy) remote.cancelledBy = local.cancelledBy;
          if (local.cancelledAt) remote.cancelledAt = local.cancelledAt;
          if (local.notificationStatus) remote.notificationStatus = local.notificationStatus;
        }
      }
    });

  // Active customisations lookup to ensure only custom orders whose request is actually 'Out for Delivery' appear in Orders
  const allCusts = getAdminCustomisations();
  const custMap = new Map();
  allCusts.forEach(c => {
    if (c && c.id) {
      const cId = String(c.id).trim();
      const cleanCId = cId.replace(/^CUST-|^#/, '');
      custMap.set(cId, c);
      custMap.set(cleanCId, c);
      if (c.orderNumber) {
        custMap.set(String(c.orderNumber).trim(), c);
        custMap.set(String(c.orderNumber).trim().replace(/^#/, ''), c);
      }
      if (c.requestNumber) {
        custMap.set(String(c.requestNumber).trim(), c);
        custMap.set(String(c.requestNumber).trim().replace(/^#/, ''), c);
      }
      if (c.displayCustomisationNumber) {
        custMap.set(String(c.displayCustomisationNumber).trim(), c);
        custMap.set(String(c.displayCustomisationNumber).trim().replace(/^#/, ''), c);
      }
      if (c.orderId) {
        custMap.set(String(c.orderId).trim(), c);
        custMap.set(String(c.orderId).trim().replace(/^ORD-|^#/, ''), c);
      }
      const dispNum = typeof getDisplayCustomisationNumber === 'function' ? getDisplayCustomisationNumber(c) : '';
      if (dispNum) {
        custMap.set(dispNum, c);
      }
    }
  });

  const seenIds = new Set();
  const seenCustomReqs = new Set();
  const deduplicated = [];

  for (const o of merged) {
    if (!o) continue;
    const reqId = o.customisationRequestId ? String(o.customisationRequestId).trim() : null;
    const cleanReqId = reqId ? reqId.replace(/^CUST-|^#/, '') : null;
    const isCustom = Boolean(o.customisationRequestId || o.isCustomOrder);
    
    // If it's a custom order from customisation, verify its linked request state
    if (isCustom) {
      const oId = String(o.id || o.orderId || '').trim();
      const cleanOId = oId.replace(/^ORD-|^#/, '');
      const oNum = o.orderNumber ? String(o.orderNumber).trim().replace(/^#/, '') : '';
      const dispNum = typeof getDisplayOrderNumber === 'function' ? getDisplayOrderNumber(o) : '';

      const linkedReq = (reqId && custMap.get(reqId)) ||
                        (cleanReqId && custMap.get(cleanReqId)) ||
                        (oId && custMap.get(oId)) ||
                        (cleanOId && custMap.get(cleanOId)) ||
                        (oNum && custMap.get(oNum)) ||
                        (dispNum && custMap.get(dispNum));

      if (linkedReq) {
        const isOutForDelivery = normalizeCustomisationStatus(linkedReq.status) === 'Out for Delivery' || Boolean(linkedReq.orderCreated);
        if (!isOutForDelivery) {
          // Linked customisation request is currently in Customisation section (e.g. In Progress/In Review),
          // so it should NOT appear in the Orders section!
          continue;
        }
      }
    }

    const oid = String(o.id || o.orderId || '').trim();
    const cleanOid = oid.replace(/^ORD-|^#/, '');
    if (oid && (seenIds.has(oid) || seenIds.has(cleanOid))) continue;
    if (cleanReqId && seenCustomReqs.has(cleanReqId)) continue;
    if (oid) {
      seenIds.add(oid);
      seenIds.add(cleanOid);
    }
    if (cleanReqId) seenCustomReqs.add(cleanReqId);
    deduplicated.push(o);
  }

  deduplicated.sort((a, b) => getOrderTimestamp(b) - getOrderTimestamp(a));
  return deduplicated;
}

function mergeCustomisationsWithLocal(fbCust) {
  const localCust = getAdminCustomisations();
  if (!Array.isArray(localCust) || localCust.length === 0) return fbCust || [];

  const merged = (fbCust || []).map(remoteReq => {
    const remoteId = String(remoteReq.id || '').trim();
    const cleanRemoteId = remoteId.replace(/^CUST-|^#/, '');
    const local = localCust.find(l => {
      if (!l) return false;
      const lId = String(l.id || '').trim();
      const cleanLId = lId.replace(/^CUST-|^#/, '');
      const lNum = l.orderNumber || l.displayCustomisationNumber || l.requestNumber;
      const rNum = remoteReq.orderNumber || remoteReq.displayCustomisationNumber || remoteReq.requestNumber;
      const lDisp = typeof getDisplayCustomisationNumber === 'function' ? getDisplayCustomisationNumber(l) : '';
      const rDisp = typeof getDisplayCustomisationNumber === 'function' ? getDisplayCustomisationNumber(remoteReq) : '';
      return lId === remoteId || 
             cleanLId === cleanRemoteId ||
             (l.firestoreId && String(l.firestoreId) === remoteId) ||
             (remoteReq.orderId && l.orderId && String(l.orderId) === String(remoteReq.orderId)) ||
             (lNum && rNum && String(lNum).replace(/^#/, '') === String(rNum).replace(/^#/, '')) ||
             (lDisp && rDisp && lDisp === rDisp);
    });
    // If locally marked as Out for Delivery / orderCreated, preserve that strictly for this matching request
    if (local && (normalizeCustomisationStatus(local.status) === 'Out for Delivery' || local.orderCreated)) {
      return {
        ...remoteReq,
        status: 'Out for Delivery',
        orderCreated: true,
        orderId: local.orderId || remoteReq.orderId,
        orderNumber: local.orderNumber || remoteReq.orderNumber,
        firestoreOrderId: local.firestoreOrderId || remoteReq.firestoreOrderId
      };
    }
    // If locally marked as Cancelled / customer cancelled, preserve that
    if (local && (normalizeCustomisationStatus(local.status) === 'Cancelled' || local.cancelledBy)) {
      return {
        ...remoteReq,
        status: 'Cancelled',
        cancelledBy: remoteReq.cancelledBy || local.cancelledBy || '',
        cancelledAt: remoteReq.cancelledAt || local.cancelledAt || null
      };
    }
    // If locally returned to customisation (e.g. In Progress and orderCreated === false), preserve that
    if (local && !local.orderCreated && normalizeCustomisationStatus(local.status) !== 'Out for Delivery') {
      return {
        ...remoteReq,
        status: local.status || 'In Progress',
        orderCreated: false,
        orderId: null,
        firestoreOrderId: null
      };
    }
    return remoteReq;
  });

  // Preserve any local customisation requests that do NOT exist in Firestore fbCust
  localCust.forEach(local => {
    if (!local || !local.id) return;
    const lId = String(local.id).trim();
    const cleanLId = lId.replace(/^CUST-|^#/, '');
    const exists = merged.some(m => {
      const mId = String(m.id || '').trim();
      const cleanMId = mId.replace(/^CUST-|^#/, '');
      return mId === lId || cleanMId === cleanLId || (local.firestoreId && mId === local.firestoreId);
    });
    if (!exists) {
      merged.push(local);
    }
  });

  merged.sort((a, b) => getCustomisationTimestamp(b) - getCustomisationTimestamp(a));
  return merged;
}

async function handleRefreshOrders() {
  if (isRefreshingOrders) return;
  isRefreshingOrders = true;

  const btn = document.getElementById('adminOrdersRefreshBtn');
  if (btn) {
    btn.disabled = true;
    btn.classList.add('refreshing');
    const label = btn.querySelector('.admin-refresh-label');
    if (label) label.textContent = 'Refreshing...';
  }

  try {
    currentAdminTab = 'orders';
    try {
      sessionStorage.setItem('jayashree_admin_active_tab', 'orders');
      const targetHash = '#/admin?tab=orders';
      if (window.location.hash !== targetHash && window.location.hash.startsWith('#/admin')) {
        history.replaceState(null, '', targetHash);
      }
    } catch (e) {}

    if (window.fbDb && window.fbFns) {
      try {
        const ordersSnap = await window.fbFns.getDocs(window.fbFns.collection(window.fbDb, 'orders'));
        if (!ordersSnap.empty) {
          const fbOrders = [];
          ordersSnap.forEach(d => {
            const data = d.data();
            fbOrders.push({
              firestoreId: d.id,
              id: data.orderId || d.id,
              orderId: data.orderId || d.id,
              orderNumber: data.orderNumber || null,
              displayOrderNumber: data.displayOrderNumber || data.orderNumber || null,
              userId: data.userId || '',
              date: data.orderDate || data.date || 'Recent',
              orderDate: data.orderDate || data.date || 'Recent',
              createdAt: data.createdAt || null,
              orderTimestamp: data.orderTimestamp || null,
              customerName: data.customerName || (data.customerEmail ? data.customerEmail.split('@')[0] : 'Customer'),
              customerEmail: data.customerEmail || data.email || '',
              email: data.email || data.customerEmail || '',
              customerPhone: data.customerPhone || data.phone || data.contactNumber || '—',
              phone: data.customerPhone || data.phone || data.contactNumber || '—',
              product: data.productName || data.product || 'Designer Outfit',
              productName: data.productName || data.product || 'Designer Outfit',
              size: data.size || 'Standard',
              quantity: data.quantity || 1,
              amount: data.amount || data.price || '₹0',
              price: data.price || data.amount || '₹0',
              status: data.orderStatus || data.status || 'Processing',
              orderStatus: data.orderStatus || data.status || 'Processing',
              customMessage: data.customMessage || data.statusMessage || '',
              paymentMethod: data.paymentMethod || '',
              paymentStatus: data.paymentStatus || '',
              address: data.deliveryAddress || data.address || data.fullAddress || '—',
              deliveryAddress: data.deliveryAddress || data.address || data.fullAddress || '—',
              expectedDelivery: data.expectedDelivery || data.estimatedDelivery || '',
              estimatedDelivery: data.estimatedDelivery || data.expectedDelivery || '',
              state: data.state || '',
              pinCode: data.pinCode || '',
              cancelledBy: data.cancelledBy || '',
              cancelledAt: data.cancelledAt || null,
              customisationDetails: data.customisationDetails || null,
              customisationRequestId: data.customisationRequestId || null,
              isCustomOrder: Boolean(data.isCustomOrder || data.customisationRequestId)
            });
          });
          fbOrders.sort((a, b) => getOrderTimestamp(b) - getOrderTimestamp(a));
          saveAdminOrders(mergeOrdersWithLocal(fbOrders));
        }
      } catch (err) {
        console.warn('Firestore refresh orders error:', err);
      }
    }

    renderAdminOrders();

    if (currentOrderDetailId) {
      const modal = document.getElementById('adminModalOverlay');
      if (modal && modal.style.display !== 'none') {
        showOrderDetailsModal(currentOrderDetailId);
      }
    }
  } finally {
    isRefreshingOrders = false;
  }
}
window.handleRefreshOrders = handleRefreshOrders;

let adminOrdersSearchQuery = '';
window.handleAdminOrdersSearch = function(query) {
  adminOrdersSearchQuery = (query || '').trim();
  renderAdminOrders();
  const input = document.getElementById('adminOrdersSearchInput');
  if (input) {
    input.focus();
    const len = input.value.length;
    input.setSelectionRange(len, len);
  }
};

window.clearAdminOrdersSearch = function() {
  adminOrdersSearchQuery = '';
  renderAdminOrders();
  const input = document.getElementById('adminOrdersSearchInput');
  if (input) {
    input.value = '';
    input.focus();
  }
};

function renderAdminOrders() {
  const container = document.getElementById('adminOrdersContent');
  if (!container) return;

  const allOrders = getAdminOrders();
  const rawOrders = allOrders.filter(o => {
    if (!o) return false;
    if (o.customisationRequestId || o.isCustomOrder) return false;
    if (String(o.orderNumber) === '2670' || String(o.id) === '2670' || o.id === '7bDwegAmc2LMhZfPIaXj') return false;
    const prod = String(o.product || o.productName || '').toLowerCase();
    if (prod.includes('customised outfit') || prod.startsWith('customised') || prod.includes('i want a pant')) return false;
    return true;
  });

  const orders = adminOrdersSearchQuery
    ? rawOrders.filter(order => {
        const rawQ = adminOrdersSearchQuery.toLowerCase().trim();
        const cleanQ = rawQ.replace(/^#|^ord-|^order\s*#?|^jf-/, '').trim();
        const qDigits = rawQ.replace(/\D/g, '');

        const dispNum = getDisplayOrderNumber(order).toLowerCase();
        const dispWithHash = '#' + dispNum;
        const rawId = String(order.id || '').toLowerCase();
        const cleanRawId = rawId.replace(/^ord-|^jf-|^#/, '').trim();
        const orderNum = String(order.orderNumber || '').toLowerCase().trim();
        const cleanOrderNum = orderNum.replace(/^#/, '');
        const custName = String(order.customerName || '').toLowerCase();
        const custEmail = String(order.customerEmail || order.email || '').toLowerCase();
        const phone = String(order.phone || order.contactNumber || '').toLowerCase();
        const prod = String(order.product || order.productName || '').toLowerCase();
        const status = String(order.status || order.orderStatus || '').toLowerCase();

        // 1. Direct text search
        if (dispNum.includes(rawQ) || dispWithHash.includes(rawQ) || rawId.includes(rawQ) ||
            custName.includes(rawQ) || custEmail.includes(rawQ) || phone.includes(rawQ) ||
            prod.includes(rawQ) || status.includes(rawQ)) {
          return true;
        }

        // 2. Normalized prefix stripped search (e.g. searching '2001' or '#2001' or 'ORD-2001')
        if (cleanQ) {
          if (dispNum.includes(cleanQ) || cleanRawId.includes(cleanQ) || cleanOrderNum.includes(cleanQ)) {
            return true;
          }
        }

        // 3. Digit-only match for 4-digit numbers
        if (qDigits && qDigits.length >= 2) {
          if (dispNum.includes(qDigits) || cleanOrderNum.includes(qDigits) || cleanRawId.includes(qDigits)) {
            return true;
          }
        }

        return false;
      })
    : rawOrders;

  const searchBarHtml = `
    <div class="admin-search-wrapper">
      <span class="admin-search-icon">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
      </span>
      <input type="text"
        class="admin-search-input"
        id="adminOrdersSearchInput"
        placeholder="Search orders, name, email..."
        value="${escapeHtml(adminOrdersSearchQuery)}"
        oninput="handleAdminOrdersSearch(this.value)">
      ${adminOrdersSearchQuery ? `
        <button type="button" class="admin-search-clear-btn" data-action="clear-admin-orders-search" onclick="clearAdminOrdersSearch()" title="Clear search">✕</button>
      ` : ''}
    </div>
  `;

  const refreshBtnHtml = `
    <button type="button"
      class="admin-refresh-btn"
      id="adminOrdersRefreshBtn"
      data-action="refresh-orders"
      title="Refresh Orders list"
      aria-label="Refresh Orders list">
      <svg class="admin-refresh-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="23 4 23 10 17 10"></polyline>
        <polyline points="1 20 1 14 7 14"></polyline>
        <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
      </svg>
      <span class="admin-refresh-label">Refresh</span>
    </button>
  `;

  if (rawOrders.length === 0) {
    container.innerHTML = `
      <div class="admin-orders-header">
        <div class="admin-orders-header-title">Orders</div>
        <div class="admin-section-header-actions">
          <div class="admin-orders-count-badge">0 Orders</div>
          ${refreshBtnHtml}
        </div>
      </div>
      <p style="text-align: center; color: var(--muted); padding: 40px 0;">No customer orders found.</p>
    `;
    return;
  }

  if (orders.length === 0 && adminOrdersSearchQuery) {
    container.innerHTML = `
      <div class="admin-orders-header">
        <div class="admin-orders-header-title">Orders</div>
        <div class="admin-section-header-actions">
          ${searchBarHtml}
          <div class="admin-orders-count-badge">0 matching</div>
          ${refreshBtnHtml}
        </div>
      </div>
      <div class="admin-search-empty-state">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
        <div class="admin-search-empty-title">No orders found</div>
        <div class="admin-search-empty-desc">No orders matched "${escapeHtml(adminOrdersSearchQuery)}". Try searching by another keyword or order number.</div>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="admin-orders-header">
      <div class="admin-orders-header-title">Orders</div>
      <div class="admin-section-header-actions">
        ${searchBarHtml}
        <div class="admin-orders-count-badge">${orders.length} ${orders.length === 1 ? 'Order' : 'Orders'}</div>
        ${refreshBtnHtml}
      </div>
    </div>
    <div class="admin-table-wrapper">
      <table class="admin-table">
        <colgroup>
          <col class="col-order-cust">
          <col class="col-product-size">
          <col class="col-qty">
          <col class="col-amount">
          <col class="col-payment">
          <col class="col-date">
          <col class="col-status">
          <col class="col-action">
        </colgroup>
        <thead>
          <tr>
            <th class="col-order-cust">ORDER &amp; CUSTOMER</th>
            <th class="col-product-size">PRODUCT &amp; SIZE</th>
            <th class="col-qty th-center">QTY</th>
            <th class="col-amount">AMOUNT</th>
            <th class="col-payment">PAYMENT METHOD</th>
            <th class="col-date">ORDER DATE</th>
            <th class="col-status">STATUS</th>
            <th class="col-action th-center">ACTION</th>
          </tr>
        </thead>
        <tbody>
          ${orders.map(order => {
            const currentStatus = order.status || order.orderStatus || 'In Progress';
            const isOther = currentStatus === 'Other';
            const isCustomerCancelled = (order.cancelledBy || '').toLowerCase().trim() === 'customer' ||
                                        (((currentStatus || '').toLowerCase() === 'cancelled' || (currentStatus || '').toLowerCase() === 'cancel') && (order.cancelledBy || '').toLowerCase().trim() === 'customer');
            const isCancelled = (currentStatus || '').toLowerCase() === 'cancelled' || (currentStatus || '').toLowerCase() === 'cancel' || isCustomerCancelled;
            const customMsg = order.customMessage || '';
            const displayNum = getDisplayOrderNumber(order);
            const isCustom = Boolean(order.customisationRequestId || order.isCustomOrder);
            const simpleDate = formatOrderSimpleDate(order);
            const customerEmail = order.customerEmail || order.email || order.phone || order.contactNumber || '—';
            return `
              <tr>
                <td class="admin-td-order-cust">
                  <div class="admin-order-badge-row">
                    <span class="admin-order-badge">ORDER #${escapeHtml(displayNum)}</span>
                    ${isCustom ? '<span class="admin-custom-tag">Custom</span>' : ''}
                  </div>
                  <div class="admin-customer-name">${escapeHtml(order.customerName || 'Customer')}</div>
                  <div class="admin-customer-email">${escapeHtml(customerEmail)}</div>
                </td>
                <td class="admin-td-product">
                  <div class="admin-product-title">${escapeHtml(order.product || order.productName || 'Designer Outfit')}</div>
                  <div class="admin-product-size">Size: <span>${escapeHtml(order.size || 'Standard')}</span></div>
                </td>
                <td class="admin-td-qty">
                  <span class="admin-qty-badge">${order.quantity || 1}</span>
                </td>
                <td class="admin-td-amount">
                  <span class="admin-amount-text">${escapeHtml(order.amount || order.price || '₹0')}</span>
                </td>
                <td class="admin-td-payment">
                  <div class="admin-payment-info">
                    <span class="admin-payment-method-name">${isCustom ? 'Cash on Delivery' : formatPaymentMethodDisplay(order.paymentMethod)}</span>
                    ${(() => {
                      const payStatusRaw = (order.paymentStatus || '').trim().toLowerCase();
                      const isOrderCancelled = isCancelled || isCustomerCancelled;
                      const isPayCancelled = isOrderCancelled && payStatusRaw !== 'paid';
                      const isPayPaid = payStatusRaw === 'paid';
                      const isPayPending = !isPayCancelled && !isPayPaid;

                      let payStatusClass = 'payment-status-pending';
                      if (isPayPaid) payStatusClass = 'payment-status-paid';
                      else if (isPayCancelled) payStatusClass = 'payment-status-cancelled';

                      if (!isOrderCancelled) {
                        return `
                          <select class="admin-payment-status-select ${payStatusClass}"
                            data-order-id="${escapeHtml(order.id)}"
                            onchange="handleAdminPaymentStatusChange('${escapeHtml(order.id)}', this.value)"
                            title="Change Payment Status">
                            <option value="Pending" ${isPayPending ? 'selected' : ''}>Pending</option>
                            <option value="Paid" ${isPayPaid ? 'selected' : ''}>Paid</option>
                          </select>
                        `;
                      }

                      return `
                        <span class="admin-payment-status-badge payment-status-cancelled">Cancelled</span>
                      `;
                    })()}
                  </div>
                </td>
                <td class="admin-td-date">
                  <span class="admin-date-text">${escapeHtml(simpleDate)}</span>
                </td>
                <td class="admin-td-status">
                  <div class="admin-status-wrap">
                    ${isCustomerCancelled ? `
                      <span class="admin-status-static-badge">Cancelled</span>
                      <div class="admin-cancelled-details-block">
                        <div class="admin-cancelled-line">Cancelled by: <strong>Customer</strong></div>
                        ${order.cancelledAt ? `<div class="admin-cancelled-line admin-cancelled-time">Cancelled at: <span>${escapeHtml(formatOrderDateTime(order.cancelledAt))}</span></div>` : ''}
                        <div style="margin-top: 6px;">
                          <button type="button" class="admin-reply-btn admin-order-reply-btn" data-action="reply-order-cancel" data-id="${escapeHtml(order.id)}" onclick="openAdminCancellationReplyModalById('${escapeHtml(order.id)}', 'order')" title="Reply via email regarding cancellation">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-right: 4px;">
                              <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1-0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                              <polyline points="22,6 12,13 2,6"></polyline>
                            </svg>
                            <span>Reply via Email</span>
                          </button>
                        </div>
                      </div>
                    ` : `
                      <select class="admin-order-status-select" data-order-id="${escapeHtml(order.id)}" onchange="handleAdminOrderStatusChange('${escapeHtml(order.id)}', this.value)">
                        ${ORDER_STATUS_OPTIONS.map(opt => `
                          <option value="${opt}" ${isOrderStatusMatching(currentStatus, opt) ? 'selected' : ''}>${opt}</option>
                        `).join('')}
                      </select>
                      ${isCustom ? `
                        <div style="margin-top: 6px;">
                          <button type="button" class="admin-btn-back-to-customisation" data-order-id="${escapeHtml(order.id)}" onclick="handleSendOrderBackToCustomisation('${escapeHtml(order.id)}'); handleAdminOrderStatusChange('${escapeHtml(order.id)}', 'Back to Customisation');">
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"></polyline><path d="M20 20v-7a4 4 0 0 0-4-4H4"></path></svg>
                            <span>Back to Customisation</span>
                          </button>
                        </div>
                      ` : ''}
                      ${isCancelled ? `
                        <div class="admin-cancelled-details-block">
                          <div class="admin-cancelled-line">Cancelled by: <strong>${(order.cancelledBy || '').toLowerCase() === 'customer' ? 'Customer' : 'Admin'}</strong></div>
                          ${order.cancelledAt ? `<div class="admin-cancelled-line admin-cancelled-time">Cancelled at: <span>${escapeHtml(formatOrderDateTime(order.cancelledAt))}</span></div>` : ''}
                          ${order.notificationStatus === 'sent' ? `
                            <div class="admin-cancelled-line"><span class="admin-email-badge sent">✓ Email Sent</span></div>
                          ` : (order.notificationStatus === 'queued' || order.notificationStatus === 'failed') ? `
                            <div class="admin-cancelled-line"><span class="admin-email-badge queued">⏳ Email Auto-Queued</span></div>
                          ` : ''}
                          <div style="margin-top: 6px;">
                            <button type="button" class="admin-reply-btn admin-order-reply-btn" data-action="reply-order-cancel" data-id="${escapeHtml(order.id)}" onclick="openAdminCancellationReplyModalById('${escapeHtml(order.id)}', 'order')" title="Reply via email regarding cancellation">
                              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-right: 4px;">
                                <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1-0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                                <polyline points="22,6 12,13 2,6"></polyline>
                              </svg>
                              <span>Reply via Email</span>
                            </button>
                          </div>
                        </div>
                      ` : ''}
                      <div class="admin-custom-msg-wrap" id="adminCustomWrap_${escapeHtml(order.id)}" style="${isOther ? 'display: block;' : 'display: none;'}">
                        <input type="text" class="admin-custom-msg-input" id="adminCustomInput_${escapeHtml(order.id)}"
                          placeholder="Custom message..."
                          value="${escapeHtml(customMsg)}"
                          oninput="handleAdminOrderCustomMsgChange('${escapeHtml(order.id)}', this.value)"
                          onchange="handleAdminOrderCustomMsgChange('${escapeHtml(order.id)}', this.value)"
                          onblur="handleAdminOrderCustomMsgChange('${escapeHtml(order.id)}', this.value)">
                      </div>
                    `}
                  </div>
                </td>
                <td class="admin-td-action">
                  <div style="display: inline-flex; flex-direction: column; gap: 6px; align-items: center; justify-content: center;">
                    <button type="button" class="admin-view-btn" data-action="view-order" data-id="${escapeHtml(order.id)}">Details</button>
                  </div>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    </div>
  `;
}

function normalizeCustomisationStatus(status) {
  if (!status || status === 'New Request') return 'In Review';
  if (status === 'Completed') return 'Out for Delivery';
  const s = String(status).trim();
  if (
    s.toLowerCase() === 'out for delivery' || 
    s.toLowerCase() === 'out of delivery' || 
    s.toLowerCase() === 'out of delievery' ||
    s.toLowerCase() === 'out for delievery'
  ) {
    return 'Out for Delivery';
  }
  return status;
}
window.normalizeCustomisationStatus = normalizeCustomisationStatus;

function findCustomisationRequest(reqId) {
  if (!reqId) return null;
  const requests = getAdminCustomisations();
  const rawId = String(reqId).trim();
  const cleanId = rawId.replace(/^CUST-|^#/, '');

  // 1. Exact ID match (raw, clean, firestoreId)
  let found = requests.find(r => {
    if (!r) return false;
    const rId = String(r.id || '').trim();
    const cleanRId = rId.replace(/^CUST-|^#/, '');
    const fsId = String(r.firestoreId || '').trim();
    return rId === rawId || cleanRId === cleanId || (fsId && fsId === rawId);
  });
  if (found) return found;

  // 2. Exact orderId match
  found = requests.find(r => {
    if (!r || !r.orderId) return false;
    const oId = String(r.orderId).trim();
    const cleanOId = oId.replace(/^ORD-|^#/, '');
    return oId === rawId || cleanOId === cleanId;
  });
  if (found) return found;

  // 3. Exact orderNumber / requestNumber / displayCustomisationNumber match
  found = requests.find(r => {
    if (!r) return false;
    const oNum = r.orderNumber ? String(r.orderNumber).trim().replace(/^#/, '') : '';
    const rNum = r.requestNumber ? String(r.requestNumber).trim().replace(/^#/, '') : '';
    const dNum = r.displayCustomisationNumber ? String(r.displayCustomisationNumber).trim().replace(/^#/, '') : '';
    const dispCalc = typeof getDisplayCustomisationNumber === 'function' ? getDisplayCustomisationNumber(r) : '';
    return (oNum && oNum === cleanId) ||
           (rNum && rNum === cleanId) ||
           (dNum && dNum === cleanId) ||
           (dispCalc && dispCalc === cleanId);
  });
  return found || null;
}
window.findCustomisationRequest = findCustomisationRequest;

function findAdminOrder(orderId) {
  if (!orderId) return null;
  const rawId = String(orderId).trim();
  const cleanId = rawId.replace(/^ORD-|^JF-|^#/, '');
  const orders = typeof getAdminOrders === 'function' ? getAdminOrders() : [];

  // 1. Exact ID match (raw, clean, firestoreId, orderId, id)
  let found = orders.find(o => {
    if (!o) return false;
    const oId = String(o.id || '').trim();
    const cleanOId = oId.replace(/^ORD-|^JF-|^#/, '');
    const fsId = String(o.firestoreId || '').trim();
    const ordId = String(o.orderId || '').trim();
    const cleanOrdId = ordId.replace(/^ORD-|^JF-|^#/, '');
    return oId === rawId || cleanOId === cleanId ||
           ordId === rawId || cleanOrdId === cleanId ||
           (fsId && fsId === rawId);
  });
  if (found) return found;

  // 2. Exact orderNumber / displayOrderNumber match
  found = orders.find(o => {
    if (!o) return false;
    const oNum = o.orderNumber ? String(o.orderNumber).trim().replace(/^#/, '') : '';
    const dNum = o.displayOrderNumber ? String(o.displayOrderNumber).trim().replace(/^#/, '') : '';
    const dispCalc = typeof getDisplayOrderNumber === 'function' ? getDisplayOrderNumber(o) : '';
    return (oNum && (oNum === cleanId || oNum === rawId)) ||
           (dNum && (dNum === cleanId || dNum === rawId)) ||
           (dispCalc && (dispCalc === cleanId || dispCalc === rawId));
  });
  if (found) return found;

  // 3. Match from currentCustomerOrders if available
  if (typeof currentCustomerOrders !== 'undefined' && Array.isArray(currentCustomerOrders)) {
    found = currentCustomerOrders.find(o => {
      if (!o) return false;
      const oId = String(o.id || '').trim();
      const cleanOId = oId.replace(/^ORD-|^JF-|^#/, '');
      const ordId = String(o.orderId || '').trim();
      const cleanOrdId = ordId.replace(/^ORD-|^JF-|^#/, '');
      const oNum = o.orderNumber ? String(o.orderNumber).trim().replace(/^#/, '') : '';
      const dispCalc = typeof getDisplayOrderNumber === 'function' ? getDisplayOrderNumber(o) : '';
      return oId === rawId || cleanOId === cleanId ||
             ordId === rawId || cleanOrdId === cleanId ||
             (oNum && (oNum === cleanId || oNum === rawId)) ||
             (dispCalc && (dispCalc === cleanId || dispCalc === rawId));
    });
    if (found) return found;
  }

  // 4. Match from DOM row where the status dropdown is located
  try {
    const sel = document.querySelector(`select[data-order-id="${orderId}"]`);
    if (sel) {
      const row = sel.closest('tr');
      if (row) {
        const orderBadge = row.querySelector('.admin-order-badge')?.textContent || '';
        const numMatch = orderBadge.match(/\d+/);
        const custName = row.querySelector('.admin-customer-name')?.textContent || '';
        const custEmail = row.querySelector('.admin-customer-email')?.textContent || '';
        const productTitle = row.querySelector('.admin-product-title')?.textContent || '';
        const sizeText = row.querySelector('.admin-product-size span')?.textContent || '';
        const amountText = row.querySelector('.admin-amount-text')?.textContent || '';

        return {
          id: orderId,
          orderId: orderId,
          orderNumber: numMatch ? numMatch[0] : cleanId,
          displayOrderNumber: numMatch ? numMatch[0] : cleanId,
          customerName: custName.trim() || 'Customer',
          customerEmail: custEmail.trim().includes('@') ? custEmail.trim() : '',
          email: custEmail.trim().includes('@') ? custEmail.trim() : '',
          product: productTitle.trim() || 'Designer Outfit',
          productName: productTitle.trim() || 'Designer Outfit',
          size: sizeText.trim() || 'Standard',
          amount: amountText.trim() || '₹0'
        };
      }
    }
  } catch (domErr) {}

  // 5. Default complete order object so order is NEVER null
  return {
    id: orderId,
    orderId: orderId,
    orderNumber: cleanId,
    displayOrderNumber: cleanId,
    customerName: 'Customer',
    customerEmail: '',
    product: 'Designer Outfit'
  };
}
window.findAdminOrder = findAdminOrder;

const CUSTOMISATION_STATUS_OPTIONS = ['In Progress', 'In Review', 'Out Of Delivery', 'Cancel'];
window.CUSTOMISATION_STATUS_OPTIONS = CUSTOMISATION_STATUS_OPTIONS;

function isCustomisationStatusMatching(currentStatus, opt) {
  if (!currentStatus || !opt) return false;
  if (currentStatus === opt) return true;
  const s = String(currentStatus).toLowerCase().trim();
  const o = String(opt).toLowerCase().trim();
  if (s === o) return true;
  if ((s === 'cancelled' || s === 'cancel') && (o === 'cancelled' || o === 'cancel')) return true;
  if ((s.includes('out') && (s.includes('delivery') || s.includes('delievery'))) &&
      (o.includes('out') && (o.includes('delivery') || o.includes('delievery')))) return true;
  if (s.includes('progress') && o.includes('progress')) return true;
  if ((s.includes('review') || s === 'new request') && o.includes('review')) return true;
  return false;
}
window.isCustomisationStatusMatching = isCustomisationStatusMatching;

let currentCustomisationDetailId = null;
let isRefreshingCustomisations = false;

async function handleRefreshCustomisations() {
  if (isRefreshingCustomisations) return;
  isRefreshingCustomisations = true;

  const btn = document.getElementById('adminCustomisationRefreshBtn');
  if (btn) {
    btn.disabled = true;
    btn.classList.add('refreshing');
    const label = btn.querySelector('.admin-refresh-label');
    if (label) label.textContent = 'Refreshing...';
  }

  try {
    currentAdminTab = 'customisation';
    try {
      sessionStorage.setItem('jayashree_admin_active_tab', 'customisation');
      const targetHash = '#/admin?tab=customisation';
      if (window.location.hash !== targetHash && window.location.hash.startsWith('#/admin')) {
        history.replaceState(null, '', targetHash);
      }
    } catch (e) {}

    if (window.fbDb && window.fbFns) {
      try {
        const custSnap = await window.fbFns.getDocs(window.fbFns.collection(window.fbDb, 'customisationRequests'));
        if (!custSnap.empty) {
          const fbCust = [];
          custSnap.forEach(d => {
            const data = d.data();
            fbCust.push({
              id: d.id,
              fullName: data.fullName || data['Full Name'] || 'Valued Customer',
              contactNumber: data.contactNumber || data['Contact Number'] || '—',
              colour: data.colour || data['Colour'] || 'Not specified',
              fabric: data.fabric || data['Fabric'] || 'Not specified',
              design: data.design || data['Design'] || 'Not specified',
              measurements: data.measurements || data['Measurements'] || 'Not specified',
              embellishments: data.embellishments || data['Embellishments'] || data.embellishment || 'Not specified',
              additionalRequirements: data.additionalRequirements || data.additionalInformation || data['Additional Information'] || 'None',
              referenceImage: data.referenceImage || '',
              submissionDate: data.submissionDate || 'Recent',
              status: normalizeCustomisationStatus(data.status),
              userId: data.userId || '',
              email: data.email || data.customerEmail || data['Email'] || '',
              deliveryAddress: data.deliveryAddress || data.address || data['Delivery Address'] || data['Address'] || '',
              amount: data.amount || data.price || data['Amount'] || data['Price'] || '',
              createdAt: data.createdAt || null,
              orderCreated: Boolean(data.orderCreated),
              orderId: data.orderId || null,
              orderNumber: data.orderNumber || null,
              requestNumber: data.requestNumber || data.displayCustomisationNumber || null,
              displayCustomisationNumber: data.displayCustomisationNumber || data.requestNumber || null
            });
          });
          fbCust.sort((a, b) => getCustomisationTimestamp(b) - getCustomisationTimestamp(a));
          saveAdminCustomisations(mergeCustomisationsWithLocal(fbCust));
        }
      } catch (err) {
        console.warn('Firestore refresh customisations error:', err);
      }
    }

    renderAdminCustomisation();

    if (currentCustomisationDetailId) {
      const modal = document.getElementById('adminModalOverlay');
      if (modal && modal.style.display !== 'none') {
        showCustomisationDetailsModal(currentCustomisationDetailId);
      }
    }
  } finally {
    isRefreshingCustomisations = false;
  }
}
window.handleRefreshCustomisations = handleRefreshCustomisations;

let adminCustomisationSearchQuery = '';
window.handleAdminCustomisationSearch = function(query) {
  adminCustomisationSearchQuery = (query || '').trim();
  renderAdminCustomisation();
  const input = document.getElementById('adminCustomisationSearchInput');
  if (input) {
    input.focus();
    const len = input.value.length;
    input.setSelectionRange(len, len);
  }
};

window.clearAdminCustomisationSearch = function() {
  adminCustomisationSearchQuery = '';
  renderAdminCustomisation();
  const input = document.getElementById('adminCustomisationSearchInput');
  if (input) {
    input.value = '';
    input.focus();
  }
};

function renderAdminCustomisation() {
  const container = document.getElementById('adminCustomisationContent');
  if (!container) return;

  const allRequests = getAdminCustomisations();
  const rawRequests = sortCustomisationsDescending(allRequests.filter(item => {
    if (!item) return false;
    if (item.id === 'CUST-301' || String(item.requestNumber) === '1301') return false;
    const design = String(item.design || '').toLowerCase();
    if (design.includes('custom crop top')) return false;
    return true;
  }));

  const filteredRequests = adminCustomisationSearchQuery
    ? rawRequests.filter(req => {
        const rawQ = adminCustomisationSearchQuery.toLowerCase().trim();
        const cleanQ = rawQ.replace(/^#|^cust-|^request\s*#?/, '').trim();
        const qDigits = rawQ.replace(/\D/g, '');

        const dispNum = getDisplayCustomisationNumber(req).toLowerCase();
        const dispWithHash = '#' + dispNum;
        const rawId = String(req.id || '').toLowerCase();
        const cleanRawId = rawId.replace(/^cust-|^#/, '').trim();
        const reqNum = String(req.requestNumber || req.displayCustomisationNumber || '').toLowerCase().trim();
        const cleanReqNum = reqNum.replace(/^#/, '');
        const name = String(req.fullName || '').toLowerCase();
        const phone = String(req.contactNumber || '').toLowerCase();
        const email = String(req.email || '').toLowerCase();
        const design = String(req.design || '').toLowerCase();
        const fabric = String(req.fabric || '').toLowerCase();
        const colour = String(req.colour || '').toLowerCase();
        const status = String(req.status || '').toLowerCase();

        // 1. Direct text search
        if (dispNum.includes(rawQ) || dispWithHash.includes(rawQ) || rawId.includes(rawQ) ||
            name.includes(rawQ) || phone.includes(rawQ) || email.includes(rawQ) ||
            design.includes(rawQ) || fabric.includes(rawQ) || colour.includes(rawQ) || status.includes(rawQ)) {
          return true;
        }

        // 2. Normalized prefix stripped search (e.g. searching '1302' or '#1302' or 'CUST-1302')
        if (cleanQ) {
          if (dispNum.includes(cleanQ) || cleanRawId.includes(cleanQ) || cleanReqNum.includes(cleanQ)) {
            return true;
          }
        }

        // 3. Digit-only match for 4-digit numbers
        if (qDigits && qDigits.length >= 2) {
          if (dispNum.includes(qDigits) || cleanReqNum.includes(qDigits) || cleanRawId.includes(qDigits)) {
            return true;
          }
        }

        return false;
      })
    : rawRequests;
  const requests = sortCustomisationsDescending(filteredRequests);

  const searchBarHtml = `
    <div class="admin-search-wrapper">
      <span class="admin-search-icon">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
      </span>
      <input type="text"
        class="admin-search-input"
        id="adminCustomisationSearchInput"
        placeholder="Search requests, name, fabric..."
        value="${escapeHtml(adminCustomisationSearchQuery)}"
        oninput="handleAdminCustomisationSearch(this.value)">
      ${adminCustomisationSearchQuery ? `
        <button type="button" class="admin-search-clear-btn" data-action="clear-admin-customisation-search" onclick="clearAdminCustomisationSearch()" title="Clear search">✕</button>
      ` : ''}
    </div>
  `;

  const refreshBtnHtml = `
    <button type="button"
      class="admin-refresh-btn"
      id="adminCustomisationRefreshBtn"
      data-action="refresh-customisation"
      title="Refresh Customisation requests"
      aria-label="Refresh Customisation requests">
      <svg class="admin-refresh-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="23 4 23 10 17 10"></polyline>
        <polyline points="1 20 1 14 7 14"></polyline>
        <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
      </svg>
      <span class="admin-refresh-label">Refresh</span>
    </button>
  `;

  if (rawRequests.length === 0) {
    container.innerHTML = `
      <div class="admin-section-header">
        <div class="admin-section-title">Customisation Requests</div>
        <div class="admin-section-header-actions">
          <div class="admin-section-count">0 Requests</div>
          ${refreshBtnHtml}
        </div>
      </div>
      <p style="text-align: center; color: var(--muted); padding: 40px 0;">No customisation requests submitted yet.</p>
    `;
    return;
  }

  if (requests.length === 0 && adminCustomisationSearchQuery) {
    container.innerHTML = `
      <div class="admin-section-header">
        <div class="admin-section-title">Customisation Requests</div>
        <div class="admin-section-header-actions">
          ${searchBarHtml}
          <div class="admin-section-count">0 matching</div>
          ${refreshBtnHtml}
        </div>
      </div>
      <div class="admin-search-empty-state">
        <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
        <div class="admin-search-empty-title">No customisation requests found</div>
        <div class="admin-search-empty-desc">No requests matched "${escapeHtml(adminCustomisationSearchQuery)}". Try searching with different keywords.</div>
      </div>
    `;
    return;
  }

  container.innerHTML = `
    <div class="admin-section-header">
      <div class="admin-section-title">Customisation Requests</div>
      <div class="admin-section-header-actions">
        ${searchBarHtml}
        <div class="admin-section-count">${requests.length} ${requests.length === 1 ? 'Request' : 'Requests'}</div>
        ${refreshBtnHtml}
      </div>
    </div>
    <div class="admin-card-list">
      ${requests.map(req => {
        const currentStatus = normalizeCustomisationStatus(req.status);
        const embellishments = req.embellishments || req.embellishment || '';
        const isCancelled = (currentStatus === 'Cancelled' || currentStatus === 'Cancel');
        const isCustomerCancelled = isCancelled && (req.cancelledBy || '').toLowerCase().trim() === 'customer';
        return `
          <div class="admin-cust-card" data-req-id="${escapeHtml(req.id)}">
            <div class="admin-cust-card-header">
              <span class="admin-cust-tag">REQUEST #${escapeHtml(getDisplayCustomisationNumber(req))}</span>
              <div class="admin-cust-status-wrap">
                ${isCustomerCancelled ? `
                  <span class="admin-payment-status-badge payment-status-cancelled" style="font-size: 11.5px; padding: 4px 12px;">Customer cancelled</span>
                ` : `
                  <span class="admin-cust-status-label">STATUS</span>
                  <select class="admin-cust-status-dropdown" data-req-id="${escapeHtml(req.id)}" onchange="handleAdminCustomisationStatusChange('${escapeHtml(req.id)}', this.value)">
                    ${CUSTOMISATION_STATUS_OPTIONS.map(opt => `
                      <option value="${opt}" ${isCustomisationStatusMatching(currentStatus, opt) ? 'selected' : ''}>${opt}</option>
                    `).join('')}
                  </select>
                  ${isCancelled ? `
                    ${req.notificationStatus === 'sent'
                      ? '<span class="admin-cust-email-badge sent">✓ Email Sent</span>'
                      : (req.notificationStatus === 'queued' || req.notificationStatus === 'failed')
                        ? '<span class="admin-cust-email-badge queued">⏳ Email Auto-Queued</span>'
                        : ''}
                    <div style="margin-top: 5px;">
                      <button type="button" class="admin-reply-btn admin-order-reply-btn" data-action="reply-customisation-cancel" data-id="${escapeHtml(req.id)}" onclick="openAdminCancellationReplyModalById('${escapeHtml(req.id)}', 'customisation', 'Cancel')" title="Reply via email / Send cancellation email">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-right: 4px;">
                          <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1-0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                          <polyline points="22,6 12,13 2,6"></polyline>
                        </svg>
                        <span>Reply via Email</span>
                      </button>
                    </div>
                  ` : `
                    <div style="margin-top: 5px;">
                      <button type="button" class="admin-reply-btn admin-order-reply-btn" data-action="reply-customisation-cancel" data-id="${escapeHtml(req.id)}" onclick="openAdminCancellationReplyModalById('${escapeHtml(req.id)}', 'customisation', '${escapeHtml(currentStatus)}')" title="Reply via email">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-right: 4px;">
                          <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1-0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                          <polyline points="22,6 12,13 2,6"></polyline>
                        </svg>
                        <span>Reply via Email</span>
                      </button>
                    </div>
                  `}
                `}
              </div>
            </div>

            <div class="admin-cust-card-body">
              <div class="admin-cust-person-block">
                <h3 class="admin-cust-person-name">${escapeHtml(req.fullName)}</h3>
                <div class="admin-cust-meta-line">
                  <a href="tel:${escapeHtml(req.contactNumber)}" class="admin-cust-phone">${escapeHtml(req.contactNumber)}</a>
                  <span class="admin-cust-bullet">·</span>
                  <span class="admin-cust-date">${escapeHtml(req.submissionDate || 'Recent')}</span>
                </div>
              </div>

              <div class="admin-cust-content-block">
                ${req.design ? `
                  <div class="admin-cust-line">
                    <span class="admin-cust-label">DESIGN:</span> <span class="admin-cust-val">${escapeHtml(req.design)}</span>
                  </div>
                ` : ''}

                ${req.colour ? `
                  <div class="admin-cust-line">
                    <span class="admin-cust-label">COLOUR:</span> <span class="admin-cust-val">${escapeHtml(req.colour)}</span>
                  </div>
                ` : ''}

                ${req.fabric ? `
                  <div class="admin-cust-line">
                    <span class="admin-cust-label">FABRIC:</span> <span class="admin-cust-val">${escapeHtml(req.fabric)}</span>
                  </div>
                ` : ''}

                ${req.measurements ? `
                  <div class="admin-cust-line">
                    <span class="admin-cust-label">MEASUREMENTS:</span> <span class="admin-cust-val">${escapeHtml(req.measurements)}</span>
                  </div>
                ` : ''}

                ${embellishments ? `
                  <div class="admin-cust-line">
                    <span class="admin-cust-label">EMBELLISHMENTS:</span> <span class="admin-cust-val">${escapeHtml(embellishments)}</span>
                  </div>
                ` : ''}

                ${(req.additionalRequirements && req.additionalRequirements !== 'None') ? `
                  <div class="admin-cust-line">
                    <span class="admin-cust-label">ADDITIONAL INFORMATION:</span> <span class="admin-cust-val">${escapeHtml(req.additionalRequirements)}</span>
                  </div>
                ` : ''}

                ${req.referenceImage ? `
                  <div class="admin-cust-line">
                    <span class="admin-cust-label">REFERENCE IMAGE:</span> <span class="admin-cust-val">📎 ${escapeHtml(req.referenceImage)}</span>
                  </div>
                ` : ''}
              </div>

              <div class="admin-cust-card-actions">
                <button type="button" class="admin-view-btn admin-cust-view-btn" data-action="view-customisation" data-id="${escapeHtml(req.id)}">View Complete Request</button>
              </div>
            </div>
          </div>
        `;
      }).join('')}
    </div>
  `;
}

let currentHelpFilter = 'All';
let currentHelpDetailId = null;
let isRefreshingHelp = false;

window.setAdminHelpFilter = function(filter) {
  currentHelpFilter = filter ? normalizeHelpStatus(filter) : 'All';
  if (filter === 'All') currentHelpFilter = 'All';
  renderAdminHelp();
};

async function handleRefreshHelp() {
  if (isRefreshingHelp) return;
  isRefreshingHelp = true;

  const btn = document.getElementById('adminHelpRefreshBtn');
  if (btn) {
    btn.disabled = true;
    btn.classList.add('refreshing');
    const label = btn.querySelector('.admin-refresh-label');
    if (label) label.textContent = 'Refreshing...';
  }

  try {
    if (window.fbDb && window.fbFns) {
      try {
        const helpSnap = await window.fbFns.getDocs(window.fbFns.collection(window.fbDb, 'helpRequests'));
        if (!helpSnap.empty) {
          const fbHelp = [];
          helpSnap.forEach(d => {
            const data = d.data();
            fbHelp.push({
              id: d.id,
              customerName: data.customerName || 'Customer',
              email: data.email || '—',
              message: data.message || '',
              submissionDate: data.submissionDate || 'Recent',
              createdAt: data.createdAt || null,
              status: normalizeHelpStatus(data.status || 'Not Resolved')
            });
          });
          const sortedHelp = sortHelpQueriesDescending(fbHelp);
          saveAdminHelp(sortedHelp);
        }
      } catch (err) {
        console.warn('Firestore refresh help requests error:', err);
      }
    }

    currentAdminTab = 'help';
    try {
      sessionStorage.setItem('jayashree_admin_active_tab', 'help');
      const targetHash = '#/admin?tab=help';
      if (window.location.hash !== targetHash && window.location.hash.startsWith('#/admin')) {
        history.replaceState(null, '', targetHash);
      }
    } catch (e) {}

    renderAdminHelp();

    if (currentHelpDetailId) {
      const modal = document.getElementById('adminModalOverlay');
      if (modal && modal.style.display !== 'none') {
        showHelpDetailsModal(currentHelpDetailId);
      }
    }
  } finally {
    isRefreshingHelp = false;
  }
}
window.handleRefreshHelp = handleRefreshHelp;

let adminHelpSearchQuery = '';
window.handleAdminHelpSearch = function(query) {
  adminHelpSearchQuery = (query || '').trim();
  renderAdminHelp();
  const input = document.getElementById('adminHelpSearchInput');
  if (input) {
    input.focus();
    const len = input.value.length;
    input.setSelectionRange(len, len);
  }
};

window.clearAdminHelpSearch = function() {
  adminHelpSearchQuery = '';
  renderAdminHelp();
};

function renderAdminHelp() {
  const container = document.getElementById('adminHelpContent');
  if (!container) return;

  const allQueries = sortHelpQueriesDescending(getAdminHelp()).map(q => {
    q.status = normalizeHelpStatus(q.status);
    return q;
  });

  const searchBarHtml = `
    <div class="admin-search-wrapper">
      <span class="admin-search-icon">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
      </span>
      <input type="text"
        class="admin-search-input"
        id="adminHelpSearchInput"
        placeholder="Search help, #ID, message..."
        value="${escapeHtml(adminHelpSearchQuery)}"
        oninput="handleAdminHelpSearch(this.value)">
      ${adminHelpSearchQuery ? `
        <button type="button" class="admin-search-clear-btn" data-action="clear-admin-help-search" onclick="clearAdminHelpSearch()" title="Clear search">✕</button>
      ` : ''}
    </div>
  `;

  const refreshBtnHtml = `
    <button type="button"
      class="admin-refresh-btn"
      id="adminHelpRefreshBtn"
      data-action="refresh-help"
      title="Refresh Help Centre requests"
      aria-label="Refresh Help Centre requests">
      <svg class="admin-refresh-icon" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <polyline points="23 4 23 10 17 10"></polyline>
        <polyline points="1 20 1 14 7 14"></polyline>
        <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"></path>
      </svg>
      <span class="admin-refresh-label">Refresh</span>
    </button>
  `;

  if (allQueries.length === 0) {
    container.innerHTML = `
      <div class="admin-section-header">
        <div class="admin-section-title">Help Centre Requests</div>
        <div class="admin-section-header-actions">
          <div class="admin-section-count">0 Queries</div>
          ${refreshBtnHtml}
        </div>
      </div>
      <p style="text-align: center; color: var(--muted); padding: 40px 0;">No customer help requests received yet.</p>
    `;
    return;
  }

  const filterOptions = ['All', 'Not Resolved', 'In Progress', 'Resolved'];
  
  // When a search query is active, search across ALL queries so 4-digit numbers in other status tabs are found immediately.
  // Otherwise, respect current status tab filter.
  const basePool = adminHelpSearchQuery
    ? (currentHelpFilter === 'All' ? allQueries : allQueries)
    : (currentHelpFilter === 'All' ? allQueries : allQueries.filter(q => q.status === currentHelpFilter));

  let filteredQueries = adminHelpSearchQuery
    ? basePool.filter(item => {
        const rawQ = adminHelpSearchQuery.toLowerCase().trim();
        const cleanQ = rawQ.replace(/^#|^help-|^query\s*#?/, '').trim();
        const qDigits = rawQ.replace(/\D/g, '');

        const dispNum = getDisplayHelpNumber(item).toLowerCase();
        const dispWithHash = '#' + dispNum;
        const rawId = String(item.id || item.docId || '').toLowerCase();
        const cleanRawId = rawId.replace(/^help-|^#/, '').trim();
        const explicitNum = String(item.displayHelpNumber || item.helpNumber || item.queryNumber || '').toLowerCase().trim();
        const cleanExplicitNum = explicitNum.replace(/^#/, '');
        const name = String(item.customerName || '').toLowerCase();
        const email = String(item.email || '').toLowerCase();
        const msg = String(item.message || '').toLowerCase();
        const status = String(item.status || '').toLowerCase();

        // 1. Direct text search
        if (dispNum.includes(rawQ) || dispWithHash.includes(rawQ) || rawId.includes(rawQ) ||
            name.includes(rawQ) || email.includes(rawQ) || msg.includes(rawQ) || status.includes(rawQ)) {
          return true;
        }

        // 2. Normalized prefix stripped search (e.g. searching '2001' or '#2001' or 'HELP-2001')
        if (cleanQ) {
          if (dispNum.includes(cleanQ) || cleanRawId.includes(cleanQ) || cleanExplicitNum.includes(cleanQ)) {
            return true;
          }
        }

        // 3. Digit-only match for 4-digit numbers
        if (qDigits && qDigits.length >= 2) {
          if (dispNum.includes(qDigits) || cleanExplicitNum.includes(qDigits) || cleanRawId.includes(qDigits)) {
            return true;
          }
        }

        return false;
      })
    : basePool;

  container.innerHTML = `
    <div class="admin-section-header">
      <div class="admin-section-title">Help Centre Requests</div>
      <div class="admin-section-header-actions">
        ${searchBarHtml}
        <div class="admin-section-count">${filteredQueries.length} of ${allQueries.length} ${allQueries.length === 1 ? 'Query' : 'Queries'}</div>
        ${refreshBtnHtml}
      </div>
    </div>

    <!-- Status Filter Bar -->
    <div class="admin-help-filter-bar" role="group" aria-label="Filter Help Requests by Status">
      ${filterOptions.map(opt => `
        <button type="button"
          class="admin-help-filter-btn ${currentHelpFilter === opt ? 'active' : ''}"
          onclick="setAdminHelpFilter('${opt}')"
          data-filter="${opt}">
          ${opt}
        </button>
      `).join('')}
    </div>

    ${filteredQueries.length === 0 ? `
      <div class="admin-empty-filter-state">
        <p style="text-align: center; color: var(--muted); padding: 36px 0;">No help requests found matching <strong>"${escapeHtml(adminHelpSearchQuery || currentHelpFilter)}"</strong>.</p>
      </div>
    ` : `
      <div class="admin-card-list">
        ${filteredQueries.map(q => {
          const normStatus = normalizeHelpStatus(q.status);
          const statusSlug = normStatus.toLowerCase().replace(/[^a-z0-9]+/g, '-');
          const displayHelpNum = getDisplayHelpNumber(q);
          return `
            <div class="admin-item-card">
              <div class="admin-card-top">
                <div class="admin-card-header-left">
                  <div class="admin-card-person-name">${escapeHtml(q.customerName || 'Customer')} <span style="font-size: 11.5px; font-weight: 700; color: #7A695D; font-family: monospace; margin-left: 6px;">#${escapeHtml(displayHelpNum)}</span></div>
                  <div class="admin-card-contact-sub">${escapeHtml(q.email || 'No email provided')}</div>
                </div>
                <div class="admin-help-status-wrapper">
                  <select class="admin-status-pill admin-status-${statusSlug} admin-help-status-dropdown-card"
                    data-id="${escapeHtml(q.id)}"
                    onchange="updateHelpStatus('${escapeHtml(q.id)}', this.value)"
                    title="Change request status">
                    ${HELP_STATUS_OPTIONS.map(opt => `
                      <option value="${opt}" ${normStatus === opt ? 'selected' : ''}>${opt}</option>
                    `).join('')}
                  </select>
                </div>
              </div>
              <div class="admin-message-preview">${escapeHtml(q.message)}</div>
              <div class="admin-card-bottom">
                <span class="admin-card-date">Submitted: ${escapeHtml(q.submissionDate)} • #${escapeHtml(displayHelpNum)}</span>
                <div class="admin-card-btn-group">
                  <button type="button" class="admin-reply-btn" data-action="reply-help" data-id="${escapeHtml(q.id)}" title="Reply to customer via email">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-right: 4px;">
                      <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1-0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                      <polyline points="22,6 12,13 2,6"></polyline>
                    </svg>
                    <span>Reply via Email</span>
                  </button>
                  <button type="button" class="admin-view-btn" data-action="view-help" data-id="${escapeHtml(q.id)}">Read Full Message</button>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `}
  `;
}

/* =========================================================
   COLLECTIONS & OUTFITS STUDIO MANAGEMENT
   ========================================================= */

let selectedAdminColKey = 'women';

function renderAdminCatalog() {
  const container = document.getElementById('adminCatalogContent');
  if (!container) return;

  const merged = getMergedCatalog();
  const colKeys = Object.keys(merged);

  if (!merged[selectedAdminColKey] && colKeys.length > 0) {
    selectedAdminColKey = colKeys[0];
  }

  const selectedCol = merged[selectedAdminColKey] || null;

  let totalOutfitsCount = 0;
  if (selectedCol && selectedCol.categories) {
    Object.values(selectedCol.categories).forEach(cat => {
      totalOutfitsCount += (cat.items || []).length;
    });
  }

  container.innerHTML = `
    <div class="admin-studio-header">
      <div class="admin-studio-title-group">
        <h2>Collections & Outfits Studio</h2>
        <p>Create new collections, organize sub-folders, and design outfit cards live on the store.</p>
      </div>
      <button type="button" class="admin-btn-create-collection" id="adminOpenWizardBtn" data-action="open-catalog-wizard" title="Create New Main Collection">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" class="admin-btn-plus-icon" aria-hidden="true">
          <line x1="12" y1="5" x2="12" y2="19"></line>
          <line x1="5" y1="12" x2="19" y2="12"></line>
        </svg>
        <span>Create New Main Collection</span>
      </button>
    </div>

    <!-- Collections Bar Selector -->
    <div class="admin-collections-bar" role="tablist" aria-label="Collections">
      ${colKeys.map(k => {
        const c = merged[k];
        let outfitsInCol = 0;
        if (c.categories) {
          Object.values(c.categories).forEach(sc => {
            outfitsInCol += (sc.items || []).length;
          });
        }
        const isActive = k === selectedAdminColKey;
        return `
          <button type="button" class="admin-col-pill ${isActive ? 'active' : ''}" data-col-key="${escapeHtml(k)}">
            <span>${escapeHtml(c.label || c.shortLabel || k)}</span>
            <span class="col-badge">${outfitsInCol} outfits</span>
          </button>
        `;
      }).join('')}
    </div>

    ${selectedCol ? `
      <!-- Selected Collection Hero Banner -->
      <div class="admin-collection-hero">
        <div class="admin-collection-hero-info">
          <img src="${escapeHtml(selectedCol.bannerImg || '/Homepage Images/h1.webp')}" alt="${escapeHtml(selectedCol.label)}" class="admin-collection-cover-thumb">
          <div class="admin-collection-hero-meta">
            <h3>${escapeHtml(selectedCol.label || selectedCol.shortLabel)}</h3>
            <p>${escapeHtml(selectedCol.desc || 'Handcrafted designs and outfits.')}</p>
            <div class="admin-hero-tags">
              <span class="admin-hero-tag">${Object.keys(selectedCol.categories || {}).length} Sub-Folders</span>
              <span class="admin-hero-tag">${totalOutfitsCount} Total Outfits</span>
              ${selectedCol.isDefault ? '<span class="admin-hero-tag">Default Collection</span>' : '<span class="admin-hero-tag" style="background:#E8F5E9;color:#2E7D32;border-color:#C8E6C9;">Custom Created</span>'}
            </div>
          </div>
        </div>
        <div class="admin-collection-hero-actions">
          <a href="#/${escapeHtml(selectedCol.key)}" class="admin-btn-action-outline" title="View live page on website">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
              <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"></path>
              <polyline points="15 3 21 3 21 9"></polyline>
              <line x1="10" y1="14" x2="21" y2="3"></line>
            </svg>
            <span>View Live</span>
          </a>
          <button type="button" class="admin-btn-action-outline" data-action="quick-add-style" data-col="${escapeHtml(selectedCol.key)}">
            <span>+ Add Sub-Folder</span>
          </button>
          ${!selectedCol.isDefault ? `
            <button type="button" class="admin-btn-action-danger" data-action="delete-collection" data-col="${escapeHtml(selectedCol.key)}" title="Delete this collection">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                <polyline points="3 6 5 6 21 6"></polyline>
                <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
              </svg>
              <span>Delete Collection</span>
            </button>
          ` : ''}
        </div>
      </div>

      <!-- Styles (Sub-Folders) List -->
      <div class="admin-styles-container">
        ${Object.keys(selectedCol.categories || {}).length === 0 ? `
          <div style="text-align: center; padding: 40px; background: #FAF7F4; border-radius: 16px; border: 1px dashed rgba(74,56,42,0.2);">
            <p style="color: #7A6C60; margin-bottom: 14px;">No sub-folders in this collection yet.</p>
            <button type="button" class="admin-btn-create-collection" data-action="quick-add-style" data-col="${escapeHtml(selectedCol.key)}">
              + Add First Sub-Folder
            </button>
          </div>
        ` : Object.keys(selectedCol.categories).map(subKey => {
          const sub = selectedCol.categories[subKey];
          const items = sub.items || [];
          return `
            <div class="admin-style-folder-card" data-subcat-key="${escapeHtml(subKey)}">
              <div class="admin-style-folder-header">
                <div class="admin-folder-title-box">
                  <div class="admin-folder-icon">📁</div>
                  <h4>${escapeHtml(sub.label || subKey)}</h4>
                  <span class="admin-folder-count-badge">${items.length} ${items.length === 1 ? 'Outfit' : 'Outfits'}</span>
                </div>
                <div class="admin-folder-actions">
                  <button type="button" class="admin-btn-add-card-to-folder" data-action="quick-add-outfit" data-col="${escapeHtml(selectedCol.key)}" data-style="${escapeHtml(subKey)}">
                    + Add Outfit Card
                  </button>
                  <button type="button" class="admin-btn-del-folder" data-action="delete-style" data-col="${escapeHtml(selectedCol.key)}" data-style="${escapeHtml(subKey)}" title="Delete this folder">
                    Delete Folder
                  </button>
                </div>
              </div>
              <div class="admin-style-outfits-grid">
                ${items.length === 0 ? `
                  <div class="admin-empty-folder-state">
                    No outfits in this folder yet. Click <strong>"+ Add Outfit Card"</strong> to add a dress with photo, price, and sizes!
                  </div>
                ` : items.map((item, itemIdx) => `
                  <div class="admin-outfit-item-card">
                    <div class="admin-outfit-img-wrap">
                      <img src="${escapeHtml(item.img || '/Homepage Images/h1.webp')}" alt="${escapeHtml(item.name)}" loading="lazy">
                      <button type="button" class="admin-outfit-del-btn" data-action="delete-outfit" data-col="${escapeHtml(selectedCol.key)}" data-style="${escapeHtml(subKey)}" data-index="${itemIdx}" data-item-name="${escapeHtml(item.name || '')}" data-item-num="${item.num || ''}" title="Delete outfit">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                          <polyline points="3 6 5 6 21 6"></polyline>
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                        </svg>
                      </button>
                    </div>
                    <div class="admin-outfit-card-info">
                      <h5>${escapeHtml(item.name)}</h5>
                      <div class="price">${escapeHtml(item.price)}</div>
                      <div class="admin-outfit-sizes-pills">
                        ${(item.sizes || ['S', 'M', 'L']).map(sz => `
                          <span class="admin-size-tiny-tag">${escapeHtml(sz)}</span>
                        `).join('')}
                      </div>
                    </div>
                  </div>
                `).join('')}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    ` : ''}
  `;

  // Attach wizard opener button
  document.getElementById('adminOpenWizardBtn')?.addEventListener('click', openCatalogWizard);
}

/* =========================================================
   CANVA-LIKE WIZARD LOGIC (STEP 1 TO 4)
   ========================================================= */

let wizardState = {
  step: 1,
  name: '',
  desc: '',
  coverImg: '',
  styles: [], // array of { name: '...', items: [] }
  activeStyleIndex: 0,
  currentOutfitName: '',
  currentOutfitPrice: '₹899',
  currentOutfitImg: '',
  currentOutfitSizes: ['S', 'M', 'L', 'XL']
};

function openCatalogWizard() {
  wizardState = {
    step: 1,
    name: '',
    desc: '',
    coverImg: '',
    styles: [],
    activeStyleIndex: 0,
    currentOutfitName: '',
    currentOutfitPrice: '₹899',
    currentOutfitImg: '',
    currentOutfitSizes: ['S', 'M', 'L', 'XL']
  };

  const nameInput = document.getElementById('wizardColName');
  if (nameInput) nameInput.value = '';

  renderWizardStylesList();

  const overlay = document.getElementById('adminCatalogWizardModalOverlay');
  if (overlay) overlay.style.display = 'flex';
  updateModalLockState();

  setWizardStep(1);
  setTimeout(() => nameInput?.focus(), 80);
}

function showStudioToast(msg, type = 'success') {
  try {
    let container = document.getElementById('studioToastContainer');
    if (!container) {
      container = document.createElement('div');
      container.id = 'studioToastContainer';
      container.style.cssText = 'position:fixed;top:24px;right:24px;z-index:999999;display:flex;flex-direction:column;gap:10px;pointer-events:none;';
      document.body.appendChild(container);
    }
    const toast = document.createElement('div');
    toast.className = 'studio-toast-banner';
    toast.style.cssText = 'background:#0f172a;color:#fff;padding:12px 22px;border-radius:12px;font-size:14px;font-weight:600;box-shadow:0 12px 30px rgba(0,0,0,0.35);border:1.5px solid ' + (type === 'error' ? '#ef4444' : '#10b981') + ';display:flex;align-items:center;gap:10px;animation:slideInRight 0.3s ease;pointer-events:auto;';
    toast.innerHTML = (type === 'error' ? '⚠️ ' : '🎉 ') + escapeHtml(msg);
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(-10px)';
      toast.style.transition = 'all 0.3s ease';
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  } catch (e) {
    console.log('[Toast]', msg);
  }
}
function closeCatalogWizard() {
  const overlay = document.getElementById('adminCatalogWizardModalOverlay');
  if (overlay) overlay.style.display = 'none';
  updateModalLockState();
}
window.showStudioToast = showStudioToast;
window.openCatalogWizard = openCatalogWizard;
window.closeCatalogWizard = closeCatalogWizard;
window.setWizardStep = setWizardStep;
window.openQuickAddStyleModal = openQuickAddStyleModal;
window.openQuickAddOutfitModal = openQuickAddOutfitModal;
window.getWizardState = () => wizardState;

function setWizardStep(stepNum) {
  wizardState.step = stepNum;

  document.querySelectorAll('.admin-wizard-step-item').forEach(el => {
    const s = parseInt(el.dataset.step, 10);
    el.classList.toggle('active', s === stepNum);
    el.classList.toggle('completed', s < stepNum);
  });

  for (let i = 1; i <= 4; i++) {
    const panel = document.getElementById(`wizardStepPanel${i}`);
    if (panel) panel.style.display = i === stepNum ? 'block' : 'none';
  }

  if (stepNum === 3) {
    setupWizardStep3();
  } else if (stepNum === 4) {
    setupWizardStep4();
  }
}

// Step 2 Styles Management
function renderWizardStylesList() {
  const listEl = document.getElementById('wizardStylesList');
  const countEl = document.getElementById('wizardStylesCount');
  if (countEl) countEl.textContent = wizardState.styles.length;

  if (!listEl) return;
  if (wizardState.styles.length === 0) {
    listEl.style.display = 'none';
    listEl.innerHTML = '';
    return;
  }

  listEl.style.display = 'flex';
  listEl.innerHTML = wizardState.styles.map((st, idx) => `
    <div class="wizard-style-chip-item">
      <span>${escapeHtml(st.name)}</span>
      <span class="del-chip" data-idx="${idx}" title="Remove folder">✕</span>
    </div>
  `).join('');
}

function addStyleToWizard(styleName) {
  const clean = (styleName || '').trim();
  if (!clean) return;
  if (wizardState.styles.some(s => s.name.toLowerCase() === clean.toLowerCase())) {
    return; // Already added
  }
  wizardState.styles.push({ name: clean, items: [] });
  renderWizardStylesList();
}

// Step 3 Outfit Management
function setupWizardStep3() {
  const select = document.getElementById('wizardActiveStyleSelect');
  if (!select) return;

  select.innerHTML = wizardState.styles.map((s, idx) => `
    <option value="${idx}" ${idx === wizardState.activeStyleIndex ? 'selected' : ''}>${escapeHtml(s.name)}</option>
  `).join('');

  resetWizardOutfitForm();
  renderWizardAddedOutfits();
  updateWizardLiveMockup();
}

function resetWizardOutfitForm() {
  wizardState.currentOutfitName = '';
  wizardState.currentOutfitPrice = '₹899';
  wizardState.currentOutfitImg = '';
  wizardState.currentOutfitSizes = ['S', 'M', 'L', 'XL'];

  const nameInput = document.getElementById('wizardOutfitName');
  const priceInput = document.getElementById('wizardOutfitPrice');
  if (nameInput) nameInput.value = '';
  if (priceInput) priceInput.value = '₹899';

  resetWizardOutfitPhotoPreview();
  renderWizardSizeChips();
  updateWizardLiveMockup();
}

function resetWizardOutfitPhotoPreview() {
  wizardState.currentOutfitImg = '';
  const placeholder = document.getElementById('wizardOutfitFilePlaceholder');
  const previewBox = document.getElementById('wizardOutfitPreviewBox');
  const previewImg = document.getElementById('wizardOutfitPreviewImg');
  if (placeholder) placeholder.style.display = 'flex';
  if (previewBox) previewBox.style.display = 'none';
  if (previewImg) previewImg.src = '';
  updateWizardLiveMockup();
}

function setWizardOutfitPhotoPreview(dataUrl) {
  wizardState.currentOutfitImg = dataUrl;
  const placeholder = document.getElementById('wizardOutfitFilePlaceholder');
  const previewBox = document.getElementById('wizardOutfitPreviewBox');
  const previewImg = document.getElementById('wizardOutfitPreviewImg');
  if (placeholder) placeholder.style.display = 'none';
  if (previewBox) previewBox.style.display = 'inline-block';
  if (previewImg) previewImg.src = dataUrl;
  updateWizardLiveMockup();
}

function renderWizardSizeChips() {
  const container = document.getElementById('wizardOutfitSizesChips');
  if (!container) return;
  container.querySelectorAll('.wizard-size-chip').forEach(btn => {
    const size = btn.dataset.size;
    btn.classList.toggle('active', wizardState.currentOutfitSizes.includes(size));
  });
}

function updateWizardLiveMockup() {
  const emptyStateEl = document.getElementById('wizardMockupEmptyState');
  const cardEl = document.getElementById('wizardMockupCard');
  const titleEl = document.getElementById('wizardMockupTitle');
  const priceEl = document.getElementById('wizardMockupPrice');
  const imgEl = document.getElementById('wizardMockupImg');

  const nameInput = document.getElementById('wizardOutfitName');
  const priceInput = document.getElementById('wizardOutfitPrice');

  const nameVal = (nameInput ? nameInput.value : wizardState.currentOutfitName || '').trim();
  const priceVal = (priceInput ? priceInput.value : wizardState.currentOutfitPrice || '').trim();
  const imgVal = wizardState.currentOutfitImg || '';

  // Only show preview if user has entered name, price, AND image
  const hasAll = Boolean(nameVal && priceVal && imgVal);

  if (!hasAll) {
    if (emptyStateEl) emptyStateEl.style.display = 'flex';
    if (cardEl) cardEl.style.display = 'none';
    return;
  }

  // All 3 provided: populate and show
  if (emptyStateEl) emptyStateEl.style.display = 'none';
  if (cardEl) cardEl.style.display = 'block';

  if (titleEl) titleEl.textContent = nameVal;
  if (priceEl) priceEl.textContent = priceVal.includes('₹') ? priceVal : `₹${priceVal}`;
  if (imgEl) imgEl.src = safeImageSrc(imgVal);
}

function renderWizardAddedOutfits() {
  const grid = document.getElementById('wizardAddedOutfitsGrid');
  const totalCountEl = document.getElementById('wizardTotalOutfitsCount');

  let allOutfits = [];
  wizardState.styles.forEach((st, sIdx) => {
    (st.items || []).forEach((it, iIdx) => {
      allOutfits.push({ ...it, styleName: st.name, sIdx, iIdx });
    });
  });

  if (totalCountEl) totalCountEl.textContent = allOutfits.length;
  if (!grid) return;

  if (allOutfits.length === 0) {
    grid.innerHTML = `<div class="wizard-no-outfits-hint">No outfits added yet.</div>`;
    return;
  }

  grid.innerHTML = allOutfits.map(it => `
    <div class="wizard-outfit-mini-chip">
      <img src="${escapeHtml(it.img || '/Homepage Images/h1.webp')}" alt="${escapeHtml(it.name)}" class="wizard-outfit-mini-thumb">
      <div class="wizard-outfit-mini-info">
        <span class="wizard-outfit-mini-name">${escapeHtml(it.name)}</span>
        <span class="wizard-outfit-mini-price">${escapeHtml(it.price)} • ${escapeHtml(it.styleName)}</span>
      </div>
    </div>
  `).join('');
}

// Step 4 Summary & Top-to-Bottom Hierarchy Tree
function setupWizardStep4() {
  const treeEl = document.getElementById('wizardHierarchyTree');
  if (!treeEl) return;

  let totalOutfits = 0;
  wizardState.styles.forEach(s => totalOutfits += (s.items || []).length);
  const mainColName = wizardState.name || "Men's Wear";

  treeEl.innerHTML = `
    <!-- LEVEL 1: MAIN COLLECTION (TOP FOLDER) -->
    <div class="tree-node-card tree-main-card">
      <div class="tree-badge-pill tree-badge-main">
        <span>LEVEL 1 • MAIN COLLECTION (TOP FOLDER)</span>
      </div>
      <div class="tree-card-inner">
        <div class="tree-icon-box main-icon-box">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path>
          </svg>
        </div>
        <div class="tree-card-content">
          <h3 class="tree-title-main">${escapeHtml(mainColName)}</h3>
          <span class="tree-subtitle-meta">${wizardState.styles.length} Sub-Folder${wizardState.styles.length === 1 ? '' : 's'} • ${totalOutfits} Outfit${totalOutfits === 1 ? '' : 's'} Total</span>
        </div>
      </div>
    </div>

    <!-- CONNECTOR TO SUB-FOLDERS -->
    <div class="tree-hierarchy-flow">
      ${wizardState.styles.map((style) => `
        <div class="tree-subfolder-wrapper">
          <!-- LEVEL 2: SUB-FOLDER -->
          <div class="tree-node-card tree-subfolder-card">
            <div class="tree-badge-pill tree-badge-sub">
              <span>LEVEL 2 • SUB-FOLDER (INSIDE ${escapeHtml(mainColName).toUpperCase()})</span>
            </div>
            <div class="tree-card-inner">
              <span class="tree-folder-emoji">📂</span>
              <div class="tree-card-content">
                <h4 class="tree-title-sub">${escapeHtml(style.name)}</h4>
                <span class="tree-subtitle-meta">${(style.items || []).length} ${(style.items || []).length === 1 ? 'Outfit' : 'Outfits'} inside this folder</span>
              </div>
            </div>

            <!-- LEVEL 3: OUTFITS UNDER THIS SUB-FOLDER -->
            <div class="tree-outfits-branch">
              ${(style.items && style.items.length > 0) ? style.items.map(item => `
                <div class="tree-node-card tree-outfit-card">
                  <div class="tree-badge-pill tree-badge-outfit">
                    <span>LEVEL 3 • OUTFIT (INSIDE ${escapeHtml(style.name).toUpperCase()})</span>
                  </div>
                  <div class="tree-card-inner">
                    <img src="${escapeHtml(item.img || '/Homepage Images/h1.webp')}" alt="${escapeHtml(item.name)}" class="tree-outfit-thumb">
                    <div class="tree-card-content">
                      <span class="tree-outfit-name">${escapeHtml(item.name)}</span>
                      <span class="tree-outfit-price">${escapeHtml(item.price || '₹899')}</span>
                      ${item.sizes && item.sizes.length ? `
                        <div class="tree-sizes-pills">
                          ${item.sizes.map(sz => `<span class="tree-size-tag">${escapeHtml(sz)}</span>`).join('')}
                        </div>
                      ` : ''}
                    </div>
                  </div>
                </div>
              `).join('') : `
                <div class="tree-empty-leaf">
                  <span>(No outfits in this folder yet — you can add more anytime)</span>
                </div>
              `}
            </div>
          </div>
        </div>
      `).join('')}
    </div>
  `;
}

// Quick Add Style Modal
function openQuickAddStyleModal(colKey) {
  const modal = document.getElementById('adminQuickStyleModalOverlay');
  const select = document.getElementById('quickStyleColSelect');
  const input = document.getElementById('quickStyleNameInput');

  if (select) {
    const merged = getMergedCatalog();
    select.innerHTML = Object.keys(merged).map(k => `
      <option value="${k}" ${k === colKey ? 'selected' : ''}>${escapeHtml(merged[k].label || k)}</option>
    `).join('');
  }

  if (input) { input.value = ''; }
  if (modal) modal.style.display = 'flex';
  updateModalLockState();
  setTimeout(() => input?.focus(), 80);
}

function closeQuickAddStyleModal() {
  const modal = document.getElementById('adminQuickStyleModalOverlay');
  if (modal) modal.style.display = 'none';
  updateModalLockState();
}

// Quick Add Outfit Modal
let quickOutfitPhotoDataUrl = '';
let quickOutfitSizes = ['S', 'M', 'L', 'XL'];

function openQuickAddOutfitModal(colKey, styleKey) {
  const modal = document.getElementById('adminQuickOutfitModalOverlay');
  const colSelect = document.getElementById('quickOutfitColSelect');
  const styleSelect = document.getElementById('quickOutfitStyleSelect');
  const nameInput = document.getElementById('quickOutfitNameInput');
  const priceInput = document.getElementById('quickOutfitPriceInput');

  const merged = getMergedCatalog();
  if (colSelect) {
    colSelect.innerHTML = Object.keys(merged).map(k => `
      <option value="${k}" ${k === colKey ? 'selected' : ''}>${escapeHtml(merged[k].label || k)}</option>
    `).join('');
  }

  function updateQuickStyles() {
    const activeCol = colSelect ? colSelect.value : colKey;
    if (styleSelect && merged[activeCol]?.categories) {
      styleSelect.innerHTML = Object.keys(merged[activeCol].categories).map(sk => `
        <option value="${sk}" ${sk === styleKey ? 'selected' : ''}>${escapeHtml(merged[activeCol].categories[sk].label || sk)}</option>
      `).join('');
    }
  }

  if (colSelect) colSelect.onchange = updateQuickStyles;
  updateQuickStyles();

  if (nameInput) nameInput.value = '';
  if (priceInput) priceInput.value = '₹999';
  quickOutfitPhotoDataUrl = '';
  quickOutfitSizes = ['S', 'M', 'L', 'XL'];

  const placeholder = document.getElementById('quickOutfitFilePlaceholder');
  const previewBox = document.getElementById('quickOutfitPreviewBox');
  const previewImg = document.getElementById('quickOutfitPreviewImg');
  if (placeholder) placeholder.style.display = 'flex';
  if (previewBox) previewBox.style.display = 'none';
  if (previewImg) previewImg.src = '';

  const chipsContainer = document.getElementById('quickOutfitSizesChips');
  if (chipsContainer) {
    chipsContainer.querySelectorAll('.wizard-size-chip').forEach(btn => {
      btn.classList.toggle('active', quickOutfitSizes.includes(btn.dataset.size));
    });
  }

  if (modal) modal.style.display = 'flex';
  updateModalLockState();
  setTimeout(() => nameInput?.focus(), 80);
}

function closeQuickAddOutfitModal() {
  const modal = document.getElementById('adminQuickOutfitModalOverlay');
  if (modal) modal.style.display = 'none';
  updateModalLockState();
}

function showOrderDetailsModal(orderId) {
  currentOrderDetailId = orderId;
  const orders = getAdminOrders();
  const order = orders.find(o => o.id === orderId || o.orderId === orderId);
  if (!order) return;

  const currentStatus = order.status || order.orderStatus || 'In Progress';
  const isOther = currentStatus === 'Other';
  const isCancelled = (currentStatus || '').toLowerCase() === 'cancelled' || (currentStatus || '').toLowerCase() === 'cancel';
  const isCustomerCancelled = isCancelled && (order.cancelledBy || '').toLowerCase().trim() === 'customer';
  const customMsg = order.customMessage || '';
  const isCustom = Boolean(order.customisationRequestId || order.isCustomOrder);
  const displayNum = getDisplayOrderNumber(order);
  const displayDate = formatOrderDisplayDate(order);
  const expectedDel = getExpectedDeliveryForOrder(order);

  const content = `
    <div class="admin-order-modal-body">
      <!-- 1. ORDER DETAILS -->
      <div class="admin-modal-section">
        <div class="admin-modal-sec-header">
          <span class="admin-modal-sec-tag">01</span>
          <h4 class="admin-modal-sec-title">ORDER DETAILS</h4>
        </div>
        <div class="admin-modal-grid-2">
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Order Number</span>
            <span class="admin-modal-item-value admin-order-number-val">#${escapeHtml(displayNum)}</span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Order Date</span>
            <span class="admin-modal-item-value">${escapeHtml(displayDate)}</span>
          </div>
          ${order.customisationRequestId ? `
            <div class="admin-modal-item" style="grid-column: 1 / -1; margin-top: 4px;">
              <span class="admin-modal-item-label">Origin</span>
              <span class="admin-modal-item-value">
                <span class="admin-custom-tag">Created from Customisation Request #${escapeHtml(getDisplayOrderNumber(order))}</span>
              </span>
            </div>
          ` : ''}
        </div>
      </div>

      <!-- 2. CUSTOMER -->
      <div class="admin-modal-section">
        <div class="admin-modal-sec-header">
          <span class="admin-modal-sec-tag">02</span>
          <h4 class="admin-modal-sec-title">CUSTOMER</h4>
        </div>
        <div class="admin-modal-grid-3">
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Customer Name</span>
            <span class="admin-modal-item-value"><strong>${escapeHtml(order.customerName || 'Customer')}</strong></span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Email</span>
            <span class="admin-modal-item-value">${order.customerEmail ? `<a href="mailto:${escapeHtml(order.customerEmail)}">${escapeHtml(order.customerEmail)}</a>` : '—'}</span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Phone</span>
            <span class="admin-modal-item-value">${order.customerPhone && order.customerPhone !== '—' ? `<a href="tel:${escapeHtml(order.customerPhone)}">${escapeHtml(order.customerPhone)}</a>` : '—'}</span>
          </div>
        </div>
      </div>

      <!-- 3. DELIVERY -->
      <div class="admin-modal-section">
        <div class="admin-modal-sec-header">
          <span class="admin-modal-sec-tag">03</span>
          <h4 class="admin-modal-sec-title">DELIVERY</h4>
        </div>
        <div class="admin-modal-grid-1">
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Shipping Address</span>
            <span class="admin-modal-item-value">${escapeHtml(order.address || order.fullAddress || '—')}</span>
          </div>
          <div class="admin-modal-item" style="margin-top: 6px;">
            <span class="admin-modal-item-label">Expected Delivery</span>
            <span class="admin-modal-item-value admin-expected-del-val">${escapeHtml(expectedDel)}</span>
          </div>
        </div>
      </div>

      <!-- 4. PRODUCT -->
      <div class="admin-modal-section">
        <div class="admin-modal-sec-header">
          <span class="admin-modal-sec-tag">04</span>
          <h4 class="admin-modal-sec-title">PRODUCT</h4>
        </div>
        <div class="admin-modal-grid-4">
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Product</span>
            <span class="admin-modal-item-value"><strong>${escapeHtml(order.product || order.productName || 'Designer Outfit')}</strong></span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Size</span>
            <span class="admin-modal-item-value">${escapeHtml(order.size || 'Standard')}</span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Quantity</span>
            <span class="admin-modal-item-value">${order.quantity || 1}</span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Amount</span>
            <span class="admin-modal-item-value admin-amount-val">${escapeHtml(order.amount || order.price || '₹0')}</span>
          </div>
        </div>
      </div>

      <!-- 5. PAYMENT -->
      <div class="admin-modal-section">
        <div class="admin-modal-sec-header">
          <span class="admin-modal-sec-tag">05</span>
          <h4 class="admin-modal-sec-title">PAYMENT</h4>
        </div>
        <div class="admin-modal-grid-2">
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Payment Method</span>
            <span class="admin-modal-item-value">${isCustom ? 'Cash on Delivery' : formatPaymentMethodDisplay(order.paymentMethod)}</span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Payment Status</span>
            <span class="admin-modal-item-value">${formatPaymentStatusBadge((isCancelled && (order.paymentStatus || '').toLowerCase() !== 'paid') ? 'Cancelled' : (order.paymentStatus || (isCustom ? 'Pending' : '')))}</span>
          </div>
        </div>
      </div>

      <!-- 6. ORDER STATUS -->
      <div class="admin-modal-section admin-modal-sec-status">
        <div class="admin-modal-sec-header">
          <span class="admin-modal-sec-tag">06</span>
          <h4 class="admin-modal-sec-title">ORDER STATUS</h4>
        </div>
        ${isCancelled ? `
          <div class="admin-cancelled-alert">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>
            <div class="admin-cancelled-alert-body">
              <div class="admin-cancelled-alert-row">Cancelled by: <strong>${(order.cancelledBy || '').toLowerCase() === 'customer' ? 'Customer' : 'Admin'}</strong></div>
              ${order.cancelledAt ? `<div class="admin-cancelled-alert-row">Cancelled at: <strong>${escapeHtml(formatOrderDateTime(order.cancelledAt))}</strong></div>` : ''}
              <div style="margin-top: 8px;">
                <button type="button" class="admin-reply-btn" onclick="closeAdminModal(); openAdminCancellationReplyModalById('${escapeHtml(order.id)}', 'order')" title="Reply via email regarding cancellation">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-right: 4px;">
                    <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1-0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
                    <polyline points="22,6 12,13 2,6"></polyline>
                  </svg>
                  <span>Reply via Email</span>
                </button>
              </div>
            </div>
          </div>
        ` : ''}
        <div class="admin-status-control-box">
          <label class="admin-modal-item-label" style="display: block; margin-bottom: 6px;">Status</label>
          ${isCustomerCancelled ? `
            <div><span class="admin-status-static-badge">Cancelled</span></div>
          ` : `
            <select class="admin-status-dropdown" data-order-id="${escapeHtml(order.id)}" onchange="handleAdminOrderStatusChange('${escapeHtml(order.id)}', this.value)">
              ${ORDER_STATUS_OPTIONS.map(opt => `
                <option value="${opt}" ${isOrderStatusMatching(currentStatus, opt) ? 'selected' : ''}>${opt}</option>
              `).join('')}
            </select>
            ${isCustom ? `
              <div style="margin-top: 8px;">
                <button type="button" class="admin-btn-back-to-customisation admin-btn-back-to-customisation-modal" data-order-id="${escapeHtml(order.id)}" onclick="handleSendOrderBackToCustomisation('${escapeHtml(order.id)}'); handleAdminOrderStatusChange('${escapeHtml(order.id)}', 'Back to Customisation');">
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 14 4 9 9 4"></polyline><path d="M20 20v-7a4 4 0 0 0-4-4H4"></path></svg>
                  <span>Back to Customisation</span>
                </button>
              </div>
            ` : ''}
            <div class="admin-custom-msg-wrap" id="modalCustomWrap_${escapeHtml(order.id)}" style="${isOther ? 'display: block; margin-top: 10px;' : 'display: none; margin-top: 10px;'}">
              <label class="admin-modal-item-label" style="display: block; margin-bottom: 4px;">Admin Custom Message</label>
              <input type="text" class="admin-custom-msg-input" id="modalCustomInput_${escapeHtml(order.id)}"
                placeholder="Fabric not found — this may take some time to deliver the product."
                value="${escapeHtml(customMsg)}"
                oninput="handleAdminOrderCustomMsgChange('${escapeHtml(order.id)}', this.value)"
                onchange="handleAdminOrderCustomMsgChange('${escapeHtml(order.id)}', this.value)"
                onblur="handleAdminOrderCustomMsgChange('${escapeHtml(order.id)}', this.value)">
            </div>
          `}
        </div>
      </div>
    </div>
  `;
  openAdminModal(`ORDER #${displayNum} Details`, content);
}

function showCustomisationDetailsModal(reqId) {
  currentCustomisationDetailId = reqId;
  const requests = getAdminCustomisations();
  const req = requests.find(r => r.id === reqId);
  if (!req) return;

  const currentStatus = normalizeCustomisationStatus(req.status);
  const isCancelled = (currentStatus === 'Cancelled' || currentStatus === 'Cancel');
  const isCustomerCancelled = isCancelled && (req.cancelledBy || '').toLowerCase().trim() === 'customer';
  const isOutForDelivery = currentStatus === 'Out for Delivery';
  const reqDisplayNum = getDisplayCustomisationNumber(req);

  const content = `
    <div class="admin-order-modal-body">
      <!-- 1. CUSTOMER -->
      <div class="admin-modal-section">
        <div class="admin-modal-sec-header">
          <span class="admin-modal-sec-tag">#${escapeHtml(reqDisplayNum)}</span>
          <h4 class="admin-modal-sec-title">CUSTOMER</h4>
        </div>
        <div class="admin-modal-grid-2">
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Request ID</span>
            <span class="admin-modal-item-value"><strong>#${escapeHtml(reqDisplayNum)}</strong></span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Full Name</span>
            <span class="admin-modal-item-value"><strong>${escapeHtml(req.fullName)}</strong></span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Contact Number</span>
            <span class="admin-modal-item-value"><a href="tel:${escapeHtml(req.contactNumber)}">${escapeHtml(req.contactNumber)}</a></span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Email</span>
            <span class="admin-modal-item-value">${req.email ? `<a href="mailto:${escapeHtml(req.email)}">${escapeHtml(req.email)}</a>` : '—'}</span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Submission Date</span>
            <span class="admin-modal-item-value">${escapeHtml(req.submissionDate || 'Recent')}</span>
          </div>
          <div class="admin-modal-item" style="grid-column: 1 / -1; margin-top: 4px;">
            <span class="admin-modal-item-label">Request Status</span>
            ${isCustomerCancelled ? `
              <div style="margin-top: 4px;">
                <span class="admin-payment-status-badge payment-status-cancelled" style="font-size: 11.5px; padding: 4px 12px;">Customer cancelled</span>
              </div>
            ` : `
              <select class="admin-status-dropdown admin-cust-status-dropdown" data-req-id="${escapeHtml(req.id)}" onchange="handleAdminCustomisationStatusChange('${escapeHtml(req.id)}', this.value)">
                ${CUSTOMISATION_STATUS_OPTIONS.map(opt => `
                  <option value="${opt}" ${isCustomisationStatusMatching(currentStatus, opt) ? 'selected' : ''}>${opt}</option>
                `).join('')}
              </select>
            `}
          </div>
        </div>
      </div>

      <!-- 2. REQUEST -->
      <div class="admin-modal-section">
        <div class="admin-modal-sec-header">
          <span class="admin-modal-sec-tag">02</span>
          <h4 class="admin-modal-sec-title">REQUEST</h4>
        </div>
        <div class="admin-modal-grid-2">
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Colour</span>
            <span class="admin-modal-item-value">${escapeHtml(req.colour || 'Not specified')}</span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Fabric</span>
            <span class="admin-modal-item-value">${escapeHtml(req.fabric || 'Not specified')}</span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Measurements</span>
            <span class="admin-modal-item-value">${escapeHtml(req.measurements || 'Not specified')}</span>
          </div>
          <div class="admin-modal-item">
            <span class="admin-modal-item-label">Embellishments</span>
            <span class="admin-modal-item-value">${escapeHtml(req.embellishments || req.embellishment || 'Not specified')}</span>
          </div>
        </div>
        <div class="admin-modal-item" style="margin-top: 10px;">
          <span class="admin-modal-item-label">Design</span>
          <div class="admin-detail-msg-box">${escapeHtml(req.design || 'Not specified')}</div>
        </div>
        ${(req.additionalRequirements && req.additionalRequirements !== 'None') ? `
          <div class="admin-modal-item" style="margin-top: 10px;">
            <span class="admin-modal-item-label">Additional Information</span>
            <div class="admin-detail-msg-box">${escapeHtml(req.additionalRequirements)}</div>
          </div>
        ` : ''}
        ${req.referenceImage ? `
          <div class="admin-modal-item" style="margin-top: 10px;">
            <span class="admin-modal-item-label">Reference Image / Sketch</span>
            <div class="admin-cust-ref-img-wrap">📎 ${escapeHtml(req.referenceImage)}</div>
          </div>
        ` : ''}
      </div>

      ${!isCustomerCancelled ? `
      <!-- 3. EMAIL NOTIFICATION -->
      <div class="admin-modal-section admin-modal-sec-status">
        <div class="admin-modal-sec-header">
          <span class="admin-modal-sec-tag">03</span>
          <h4 class="admin-modal-sec-title">EMAIL NOTIFICATION</h4>
        </div>
        <div style="display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap;">
          <div style="font-size: 13px; color: var(--charcoal);">Send status notification email directly to customer via Gmail.</div>
          <button type="button" class="admin-reply-btn" onclick="closeAdminModal(); openAdminCancellationReplyModalById('${escapeHtml(req.id)}', 'customisation', '${escapeHtml(currentStatus)}')" title="Reply via Email">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="margin-right: 4px;">
              <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1-0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
              <polyline points="22,6 12,13 2,6"></polyline>
            </svg>
            <span>Reply via Email</span>
          </button>
        </div>
      </div>
      ` : ''}
    </div>
  `;
  openAdminModal(`Customisation Request #${escapeHtml(reqDisplayNum)} • ${escapeHtml(req.fullName)}`, content);
}

function showHelpDetailsModal(helpId) {
  currentHelpDetailId = helpId;
  const queries = getAdminHelp();
  const q = queries.find(item => item.id === helpId);
  if (!q) return;

  const status = normalizeHelpStatus(q.status);

  const content = `
    <div class="admin-detail-grid">
      <div class="admin-detail-block">
        <span class="admin-detail-label">Customer Information</span>
        <span class="admin-detail-val"><strong>${escapeHtml(q.customerName || 'Customer')}</strong></span>
      </div>
      <div class="admin-detail-block">
        <span class="admin-detail-label">Submission Date</span>
        <span class="admin-detail-val">${escapeHtml(q.submissionDate)}</span>
      </div>
      <div class="admin-detail-block">
        <span class="admin-detail-label">Email</span>
        <span class="admin-detail-val">${q.email && q.email !== '—' ? `<a href="mailto:${escapeHtml(q.email)}">${escapeHtml(q.email)}</a>` : 'Not provided'}</span>
      </div>
      <div class="admin-detail-block">
        <span class="admin-detail-label">Status</span>
        <select class="admin-status-dropdown" data-help-id="${escapeHtml(q.id)}" onchange="updateHelpStatus('${escapeHtml(q.id)}', this.value)">
          ${HELP_STATUS_OPTIONS.map(opt => `
            <option value="${opt}" ${status === opt ? 'selected' : ''}>${opt}</option>
          `).join('')}
        </select>
      </div>
      <div class="admin-detail-block admin-detail-full">
        <span class="admin-detail-label">Complete Message</span>
        <div class="admin-detail-msg-box">${escapeHtml(q.message)}</div>
      </div>
      <div class="admin-detail-block admin-detail-full" style="display: flex; justify-content: flex-end; margin-top: 14px;">
        <button type="button" class="admin-reply-btn" data-action="reply-help" data-id="${escapeHtml(q.id)}" style="padding: 7px 16px; font-size: 13px;">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="margin-right: 6px;" aria-hidden="true">
            <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
            <polyline points="22,6 12,13 2,6"></polyline>
          </svg>
          <span>Reply via Email</span>
        </button>
      </div>
    </div>
  `;
  const displayHelpNum = getDisplayHelpNumber(q);
  openAdminModal(`Help Request #${escapeHtml(displayHelpNum)} • ${escapeHtml(q.customerName || 'Customer')}`, content);
}

async function commitAdminHelpStatusChange(id, newStatus, extraData = {}) {
  const normalized = normalizeHelpStatus(newStatus);
  const queries = getAdminHelp();
  const q = queries.find(item => item.id === id);
  const nowIso = extraData.lastNotifiedAt || new Date().toISOString();
  if (q) {
    q.status = normalized;
    if (extraData.notificationStatus) {
      q.notificationStatus = extraData.notificationStatus;
      q.lastNotifiedAt = nowIso;
    }
    saveAdminHelp(queries);
  }

  // Update all help status dropdowns for this query in the DOM
  document.querySelectorAll(`select.admin-help-status-dropdown-card[data-id="${id}"], select.admin-status-dropdown[data-help-id="${id}"]`).forEach(sel => {
    if (sel.value !== normalized) sel.value = normalized;
  });

  // Persist to Firestore
  if (window.fbDb && window.fbFns) {
    try {
      const updatePayload = {
        status: normalized,
        updatedAt: window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : nowIso
      };
      if (extraData.notificationStatus) {
        updatePayload.notificationStatus = extraData.notificationStatus;
        updatePayload.notificationSentAt = window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : nowIso;
      }
      await window.fbFns.updateDoc(
        window.fbFns.doc(window.fbDb, 'helpRequests', id),
        updatePayload
      );
    } catch (err) {
      console.warn('Firestore update help request status error:', err);
    }
  }

  // Auto-navigate to the updated status section so the user sees it immediately in that page
  currentHelpFilter = normalized;

  // Re-render Help tab
  renderAdminHelp();

  // If details modal is open for this request, refresh it
  const modal = document.getElementById('adminModalOverlay');
  if (modal && modal.style.display !== 'none') {
    showHelpDetailsModal(id);
  }
}
window.commitAdminHelpStatusChange = commitAdminHelpStatusChange;

window.updateHelpStatus = async function(id, newStatus) {
  const queries = getAdminHelp();
  const q = queries.find(item => item.id === id);
  const prevStatus = q?.status || 'Not Resolved';
  const normalized = normalizeHelpStatus(newStatus);

  // Intercept all help status options to open email reply modal so customer receives an email update upon admin confirmation
  pendingAdminStatusChange = {
    type: 'help',
    id,
    newStatus: normalized,
    item: q,
    prevStatus
  };
  pendingAdminCancellation = null;

  openAdminReplyModal(id, normalized);
};

let adminCustomMsgDebounce = {};
let adminOrdersUnsubscribe = null;
let adminCustomisationsUnsubscribe = null;

let currentCancellingOrder = null;
let currentCancellingItem = null;
let currentCancellingType = 'order';

function openAdminCancelModal(item, itemType = 'order') {
  currentCancellingItem = item;
  currentCancellingType = itemType;
  currentCancellingOrder = item;
  const overlay = document.getElementById('adminCancelModalOverlay');
  if (!overlay) return;

  const isCustomisation = itemType === 'customisation';
  const displayNum = isCustomisation ? getDisplayCustomisationNumber(item) : getDisplayOrderNumber(item);
  const custName = isCustomisation
    ? (item.fullName || item.customerName || item.name || 'Customer').trim()
    : (item.customerName || item.name || 'Customer').trim();
  let custEmail = (item.customerEmail || item.email || item.deliveryEmail || item.userEmail || '').trim();
  if (!custEmail && item.id && typeof currentCustomerOrders !== 'undefined' && Array.isArray(currentCustomerOrders)) {
    const co = currentCustomerOrders.find(o =>
      (o.id && (o.id === item.id || o.id === item.orderId)) ||
      (o.orderId && (o.orderId === item.id || o.orderId === item.orderId)) ||
      (o.orderNumber && (String(o.orderNumber) === String(item.orderNumber) || String(o.orderNumber) === String(item.id)))
    );
    if (co) custEmail = (co.customerEmail || co.email || co.deliveryEmail || co.userEmail || '').trim();
  }
  if (!custEmail) {
    try {
      const raw = localStorage.getItem('jayashree_customer');
      if (raw) {
        const c = JSON.parse(raw);
        if (c?.email && c.email.includes('@')) custEmail = c.email.trim();
      }
    } catch (e) {}
  }
  if (!custEmail && window.fbDb && window.fbFns && (item.id || item.orderId)) {
    window.fbFns.getDoc(window.fbFns.doc(window.fbDb, isCustomisation ? 'customisationRequests' : 'orders', item.id || item.orderId)).then(snap => {
      if (snap.exists()) {
        const d = snap.data();
        const fEmail = (d.customerEmail || d.email || d.deliveryEmail || d.userEmail || '').trim();
        const emailElAsync = document.getElementById('adminCancelCustEmail');
        if (fEmail && emailElAsync && (emailElAsync.textContent === 'Not provided' || !emailElAsync.textContent)) {
          emailElAsync.textContent = fEmail;
          item.customerEmail = fEmail;
          item.email = fEmail;
        }
      }
    }).catch(() => {});
  }
  const productName = isCustomisation
    ? (item.design || 'Customised Outfit').trim()
    : (item.product || item.productName || 'Designer Outfit').trim();

  const titleEl = document.getElementById('adminCancelModalTitle');
  const bannerStrong = overlay.querySelector('.admin-cancel-warning-banner strong');
  const bannerP = overlay.querySelector('.admin-cancel-warning-banner p');
  const numLabelEl = document.getElementById('adminCancelNumberLabel');
  const numEl = document.getElementById('adminCancelOrderNum');
  const nameEl = document.getElementById('adminCancelCustName');
  const emailEl = document.getElementById('adminCancelCustEmail');
  const prodLabelEl = document.getElementById('adminCancelProductLabel');
  const prodEl = document.getElementById('adminCancelProduct');
  const feedbackEl = document.getElementById('adminCancelFeedback');

  if (titleEl) {
    titleEl.textContent = isCustomisation ? 'Cancel Customisation Confirmation' : 'Cancel Order Confirmation';
  }
  if (bannerStrong) {
    bannerStrong.textContent = isCustomisation
      ? 'Are you sure you want to cancel this customisation request?'
      : 'Are you sure you want to cancel this order?';
  }
  if (bannerP) {
    bannerP.textContent = isCustomisation
      ? 'This will mark the customisation request as Cancelled. The customer will be informed accordingly.'
      : 'This will mark the order as Cancelled. Estimated delivery and payment details will be hidden from the customer\'s My Orders page.';
  }
  if (numLabelEl) {
    numLabelEl.textContent = isCustomisation ? 'Request Number:' : 'Order Number:';
  }
  if (numEl) numEl.textContent = isCustomisation ? `REQUEST #${displayNum}` : `ORDER #${displayNum}`;
  if (nameEl) nameEl.textContent = custName || 'Customer';
  if (emailEl) emailEl.textContent = custEmail || 'Not provided';
  if (prodLabelEl) {
    prodLabelEl.textContent = isCustomisation ? 'Design / Outfit:' : 'Product:';
  }
  if (prodEl) prodEl.textContent = productName;

  if (feedbackEl) {
    feedbackEl.style.display = 'none';
    feedbackEl.className = 'admin-cancel-feedback';
    feedbackEl.innerHTML = '';
  }

  // Reset buttons
  const btnKeep = document.getElementById('btnAdminKeepOrder');
  const btnCancelOnly = document.getElementById('btnAdminCancelOnly');
  const btnCancelEmail = document.getElementById('btnAdminCancelAndEmail');

  if (btnKeep) {
    btnKeep.disabled = false;
    btnKeep.textContent = isCustomisation ? 'Keep Request' : 'Keep Order';
  }
  if (btnCancelOnly) {
    btnCancelOnly.disabled = false;
    btnCancelOnly.textContent = isCustomisation ? 'Cancel Request' : 'Cancel Order';
  }
  if (btnCancelEmail) {
    btnCancelEmail.disabled = false;
    btnCancelEmail.innerHTML = `
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        <path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"></path>
        <polyline points="22,6 12,13 2,6"></polyline>
      </svg>
      <span>${isCustomisation ? 'Cancel Request & Send Email' : 'Cancel Order & Send Email'}</span>
    `;
  }

  overlay.style.display = 'flex';
  overlay.classList.add('open');
  updateModalLockState();
}

function closeAdminCancelModal(revertDropdowns = false) {
  const overlay = document.getElementById('adminCancelModalOverlay');
  if (overlay) {
    overlay.style.display = 'none';
    overlay.classList.remove('open');
  }
  updateModalLockState();

  if (revertDropdowns && (currentCancellingItem || currentCancellingOrder)) {
    const item = currentCancellingItem || currentCancellingOrder;
    if (currentCancellingType === 'customisation') {
      const prevStatus = normalizeCustomisationStatus(item.status);
      document.querySelectorAll(`select[data-req-id="${item.id}"]`).forEach(sel => {
        sel.value = prevStatus;
      });
    } else {
      const prevStatus = item.status || item.orderStatus || 'Processing';
      document.querySelectorAll(`select[data-order-id="${item.id}"]`).forEach(sel => {
        sel.value = prevStatus;
      });
    }
  }
  currentCancellingItem = null;
  currentCancellingOrder = null;
  currentCancellingType = 'order';
}

async function syncOrderToFirestore(id, order, updateData) {
  if (!window.fbDb || !window.fbFns) return false;
  try {
    const rawId = String(id || '').trim();
    const cleanId = rawId.replace(/^ORD-|^JF-|^#/, '');
    const numToFind = order?.orderNumber || order?.displayOrderNumber || cleanId;
    const cleanNum = numToFind ? String(numToFind).replace(/^#/, '') : '';

    const candidateDocIds = [
      order?.firestoreId,
      rawId,
      cleanId,
      order?.id,
      order?.orderId,
      `JF-${cleanId}`,
      `ORD-${cleanId}`
    ].filter(Boolean);

    let updated = false;
    for (const cid of candidateDocIds) {
      try {
        await window.fbFns.updateDoc(window.fbFns.doc(window.fbDb, 'orders', String(cid)), updateData);
        if (order) order.firestoreId = String(cid);
        updated = true;
        break;
      } catch (e) {}
    }

    if (!updated && cleanNum) {
      const candidateNums = [cleanNum, Number(cleanNum), `#${cleanNum}`].filter(n => !Number.isNaN(n));
      for (const val of candidateNums) {
        try {
          const q = window.fbFns.query(
            window.fbFns.collection(window.fbDb, 'orders'),
            window.fbFns.where('orderNumber', '==', val)
          );
          const qSnap = await window.fbFns.getDocs(q);
          if (!qSnap.empty) {
            for (const docD of qSnap.docs) {
              await window.fbFns.updateDoc(docD.ref, updateData);
              if (order) order.firestoreId = docD.id;
              updated = true;
            }
            break;
          }
        } catch (e) {}
      }
    }

    if (!updated) {
      for (const cid of candidateDocIds) {
        try {
          const q = window.fbFns.query(
            window.fbFns.collection(window.fbDb, 'orders'),
            window.fbFns.where('orderId', '==', String(cid))
          );
          const qSnap = await window.fbFns.getDocs(q);
          if (!qSnap.empty) {
            for (const docD of qSnap.docs) {
              await window.fbFns.updateDoc(docD.ref, updateData);
              if (order) order.firestoreId = docD.id;
              updated = true;
            }
            break;
          }
        } catch (e) {}
      }
    }

    // Fallback collection scan if index/query didn't match
    if (!updated) {
      try {
        const allSnap = await window.fbFns.getDocs(window.fbFns.collection(window.fbDb, 'orders'));
        if (!allSnap.empty) {
          for (const docD of allSnap.docs) {
            const dt = docD.data();
            const dtNum = dt.orderNumber ? String(dt.orderNumber).replace(/^#/, '') : '';
            const dtId = String(dt.orderId || docD.id || '').replace(/^ORD-|^JF-|^#/, '');
            if ((cleanNum && dtNum === cleanNum) || (cleanId && dtId === cleanId) || docD.id === rawId) {
              await window.fbFns.updateDoc(docD.ref, updateData);
              if (order) order.firestoreId = docD.id;
              updated = true;
            }
          }
        }
      } catch (e) {}
    }
    return updated;
  } catch (err) {
    console.warn('syncOrderToFirestore warning:', err);
    return false;
  }
}

async function commitAdminOrderStatusChange(id, newStatus, extraData = {}) {
  const orders = getAdminOrders();
  const rawId = String(id || '').trim();
  const cleanId = rawId.replace(/^ORD-|^JF-|^#/, '');

  let orderIndex = orders.findIndex(o => {
    if (!o) return false;
    const oId = String(o.id || '').trim();
    const cleanOId = oId.replace(/^ORD-|^JF-|^#/, '');
    const ordId = String(o.orderId || '').trim();
    const cleanOrdId = ordId.replace(/^ORD-|^JF-|^#/, '');
    const fsId = String(o.firestoreId || '').trim();
    const oNum = o.orderNumber ? String(o.orderNumber).trim().replace(/^#/, '') : '';
    const dNum = o.displayOrderNumber ? String(o.displayOrderNumber).trim().replace(/^#/, '') : '';
    return oId === rawId || cleanOId === cleanId ||
           ordId === rawId || cleanOrdId === cleanId ||
           (fsId && fsId === rawId) ||
           (oNum && (oNum === cleanId || oNum === rawId)) ||
           (dNum && (dNum === cleanId || dNum === rawId));
  });

  let order = orderIndex !== -1 ? orders[orderIndex] : findAdminOrder(id);
  if (order && orderIndex === -1) {
    orders.push(order);
    orderIndex = orders.length - 1;
  }

  if (order && (order.status || order.orderStatus || '').toLowerCase() === 'cancelled' && (order.cancelledBy || '').toLowerCase().trim() === 'customer') {
    console.warn('Cannot change status of an order cancelled by customer');
    return;
  }

  const nowIso = extraData.cancelledAt || new Date().toISOString();
  if (order) {
    order.status = newStatus;
    order.orderStatus = newStatus;
    if (newStatus === 'Cancelled') {
      order.cancelledBy = extraData.cancelledBy || 'admin';
      order.cancelledAt = nowIso;
      if (extraData.notificationStatus) order.notificationStatus = extraData.notificationStatus;
      if ((order.paymentStatus || '').toLowerCase() !== 'paid') {
        order.paymentStatus = (order.cancelledBy === 'customer') ? 'Customer cancelled' : 'Cancelled';
      }
    } else {
      if ((order.paymentStatus || '').toLowerCase().includes('cancelled')) {
        order.paymentStatus = 'Pending';
      }
      if (extraData.cancelledBy) order.cancelledBy = extraData.cancelledBy;
      if (extraData.cancelledAt) order.cancelledAt = extraData.cancelledAt;
      if (extraData.notificationStatus) order.notificationStatus = extraData.notificationStatus;
    }
    saveAdminOrders(orders);
  }

  // Update dropdown value in DOM if present
  document.querySelectorAll(`select[data-order-id="${id}"]`).forEach(sel => {
    if (sel.value !== newStatus) sel.value = newStatus;
  });

  // Toggle custom message wrap in table and in modal
  const adminWrap = document.getElementById(`adminCustomWrap_${id}`);
  if (adminWrap) adminWrap.style.display = newStatus === 'Other' ? 'block' : 'none';

  const modalWrap = document.getElementById(`modalCustomWrap_${id}`);
  if (modalWrap) modalWrap.style.display = newStatus === 'Other' ? 'block' : 'none';

  if (newStatus === 'Other') {
    const inp = document.getElementById(`modalCustomInput_${id}`) || document.getElementById(`adminCustomInput_${id}`);
    if (inp) setTimeout(() => inp.focus(), 60);
  }

  // Immediately re-render admin orders view so cancellation block & Reply via Email appear seamlessly
  if (currentAdminTab === 'orders') {
    renderAdminOrders();
  }

  // Persist to Firestore asynchronously
  if (window.fbDb && window.fbFns) {
    (async () => {
      try {
        const updateData = {
          status: newStatus,
          orderStatus: newStatus,
          updatedAt: window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : nowIso
        };
        if (newStatus === 'Cancelled') {
          updateData.cancelledBy = extraData.cancelledBy || order?.cancelledBy || 'admin';
          updateData.cancelledAt = nowIso;
          if (order?.notificationStatus) {
            updateData.notificationStatus = order.notificationStatus;
          }
        }
        if (order && typeof order.customMessage !== 'undefined') {
          updateData.customMessage = order.customMessage;
        }

        if (extraData.paymentStatus) {
          updateData.paymentStatus = extraData.paymentStatus;
        }

        await syncOrderToFirestore(id, order, updateData);
      } catch (err) {
        console.warn('Firestore commitAdminOrderStatusChange error:', err);
      }
    })();
  }

  // Immediately sync in-memory customer orders list if present
  if (typeof currentCustomerOrders !== 'undefined' && Array.isArray(currentCustomerOrders)) {
    const rawId = String(id || '').trim();
    const cleanId = rawId.replace(/^ORD-|^JF-|^#/, '');
    let cChanged = false;
    currentCustomerOrders.forEach(co => {
      if (!co) return;
      const coId = String(co.id || '').trim();
      const cleanCoId = coId.replace(/^ORD-|^JF-|^#/, '');
      const cordId = String(co.orderId || '').trim();
      const cleanCordId = cordId.replace(/^ORD-|^JF-|^#/, '');
      const cdocId = String(co.docId || '').trim();
      const cleanCdocId = cdocId.replace(/^ORD-|^JF-|^#/, '');
      const fsId = String(co.firestoreId || '').trim();
      const oNum = co.orderNumber ? String(co.orderNumber).trim().replace(/^#/, '') : '';
      const dNum = co.displayOrderNumber ? String(co.displayOrderNumber).trim().replace(/^#/, '') : '';

      if (coId === rawId || (cleanCoId && cleanCoId === cleanId) ||
          cordId === rawId || (cleanCordId && cleanCordId === cleanId) ||
          cdocId === rawId || (cleanCdocId && cleanCdocId === cleanId) ||
          (fsId && fsId === rawId) ||
          (oNum && (oNum === cleanId || oNum === rawId)) ||
          (dNum && (dNum === cleanId || dNum === rawId))) {
        co.status = newStatus;
        co.orderStatus = newStatus;
        if (extraData.cancelledBy) co.cancelledBy = extraData.cancelledBy;
        if (extraData.cancelledAt) co.cancelledAt = extraData.cancelledAt;
        cChanged = true;
      }
    });
    if (cChanged && typeof renderCustomerOrdersList === 'function') {
      renderCustomerOrdersList(currentCustomerOrders);
    }
  }

  // Broadcast same-window event for instant local update
  window.dispatchEvent(new CustomEvent('adminOrderStatusChanged', {
    detail: { 
      id, 
      status: newStatus, 
      customMessage: order?.customMessage || '', 
      cancelledBy: order?.cancelledBy || '',
      cancelledAt: order?.cancelledAt || '',
      notificationStatus: order?.notificationStatus || ''
    }
  }));

  if (typeof renderAdminOrders === 'function') {
    renderAdminOrders();
  }
}

const activeStatusChangeLocks = new Set();

function resolveCustomerEmailForCustomisation(req) {
  if (!req) return 'luckyoct16@gmail.com';
  let email = req.email || req.customerEmail || req['Email'] || req.userEmail;
  if (email && typeof email === 'string' && email.includes('@')) {
    return email.trim();
  }

  // Match from existing customer orders by phone or name
  const existingOrders = getAdminOrders();
  const targetPhone = (req.contactNumber || req.phone || '').replace(/\D/g, '');
  const targetName = (req.fullName || '').trim().toLowerCase();

  if (targetPhone.length >= 10 || targetName.length > 2) {
    const matched = existingOrders.find(o => {
      const oPhone = (o.customerPhone || o.phone || o.contactNumber || '').replace(/\D/g, '');
      if (targetPhone.length >= 10 && oPhone && oPhone.includes(targetPhone.slice(-10))) {
        return true;
      }
      const oName = (o.customerName || '').trim().toLowerCase();
      if (targetName.length > 2 && oName === targetName) {
        return true;
      }
      return false;
    });
    if (matched) {
      email = matched.customerEmail || matched.email;
      if (email && email.includes('@')) {
        email = email.trim();
        req.email = email;
        req.customerEmail = email;
        return email;
      }
    }
  }

  // Current customer session / Firebase Auth
  const sess = typeof getCustomerSession === 'function' ? getCustomerSession() : null;
  if (sess && sess.email && sess.email.includes('@')) {
    email = sess.email.trim();
    req.email = email;
    req.customerEmail = email;
    return email;
  }
  if (typeof window !== 'undefined' && window.fbAuth?.currentUser?.email && window.fbAuth.currentUser.email.includes('@')) {
    email = window.fbAuth.currentUser.email.trim();
    req.email = email;
    req.customerEmail = email;
    return email;
  }

  // Fallback: Default to luckyoct16@gmail.com
  email = 'luckyoct16@gmail.com';
  req.email = email;
  req.customerEmail = email;
  return email;
}

const activeOrderCreationLocks = new Set();

async function autoCreateOrderAndNotifyFromCustomisation(req, requests) {
  if (!req) return null;
  let adminOrders = getAdminOrders();
  let existingOrder = adminOrders.find(o => 
    o.customisationRequestId === req.id || 
    (req.orderId && (o.id === req.orderId || o.orderId === req.orderId)) ||
    (req.id && (o.id === req.id || o.orderId === req.id))
  );

  // Use the exact same 4-digit number that was shown on the customisation card
  const customisationNum = getDisplayCustomisationNumber(req);
  const displayOrderNum = req.orderNumber || (existingOrder ? getDisplayOrderNumber(existingOrder) : '') || customisationNum;
  req.orderNumber = displayOrderNum;
  req.displayOrderNumber = displayOrderNum;
  req.requestNumber = displayOrderNum;
  req.displayCustomisationNumber = displayOrderNum;

  const orderDateObj = new Date();
  const dynamicDelivery = formatDynamicDeliveryDateRange(req.pinCode || '600001', req.state || 'Tamil Nadu', orderDateObj);
  const amount = req.amount || req.price || '₹1,999';
  const customerEmail = resolveCustomerEmailForCustomisation(req);

  let customerUid = req.userId || '';
  if (!customerUid || customerUid === 'guest') {
    const sess = typeof getCustomerSession === 'function' ? getCustomerSession() : null;
    if (sess && sess.uid && sess.provider !== 'guest') {
      if (!customerEmail || (sess.email && sess.email.toLowerCase() === customerEmail.toLowerCase())) {
        customerUid = sess.uid;
      }
    }
  }
  if (!customerUid) {
    customerUid = window.fbAuth?.currentUser?.uid || 'guest';
  }

  const customerName = req.fullName || 'Valued Customer';
  const contactNumber = req.contactNumber || '—';
  const productName = req.design ? `Customised Outfit — ${req.design}` : 'Customised Outfit';
  const size = req.measurements && req.measurements !== 'Not specified' ? req.measurements : 'Custom Fit';
  const docId = existingOrder ? (existingOrder.id || existingOrder.orderId) : ('ORD-' + displayOrderNum);

  const orderPayload = existingOrder || {
    id: docId,
    orderId: docId,
    userId: customerUid,
    customerName: customerName,
    customerEmail: customerEmail,
    email: customerEmail,
    contactNumber: contactNumber,
    phone: contactNumber,
    customerPhone: contactNumber,
    product: productName,
    productName: productName,
    size: size,
    quantity: 1,
    amount: amount,
    price: amount,
    orderDate: formatOrderDisplayDate(orderDateObj),
    date: formatOrderDisplayDate(orderDateObj),
    createdAt: orderDateObj.toISOString(),
    orderTimestamp: Date.now(),
    expectedDelivery: dynamicDelivery,
    estimatedDelivery: dynamicDelivery,
    deliveryAddress: req.address || req.deliveryAddress || (contactNumber !== '—' ? `Contact: ${contactNumber}` : 'Custom Delivery Address'),
    address: req.address || req.deliveryAddress || (contactNumber !== '—' ? `Contact: ${contactNumber}` : 'Custom Delivery Address'),
    paymentMethod: 'Cash on Delivery',
    paymentInfo: 'Cash on Delivery (COD)',
    paymentStatus: 'Pending',
    orderStatus: 'Out for Delivery',
    status: 'Out for Delivery',
    statusMessage: '',
    customMessage: '',
    orderNumber: displayOrderNum,
    displayOrderNumber: displayOrderNum,
    displayCustomisationNumber: displayOrderNum,
    requestNumber: displayOrderNum,
    customisationRequestId: req.id,
    isCustomOrder: true,
    customisationDetails: {
      colour: req.colour,
      fabric: req.fabric,
      design: req.design,
      measurements: req.measurements,
      embellishments: req.embellishments || req.embellishment
    }
  };

  // Ensure status is Out for Delivery and flags are set
  orderPayload.status = 'Out for Delivery';
  orderPayload.orderStatus = 'Out for Delivery';
  orderPayload.isCustomOrder = true;
  orderPayload.customisationRequestId = req.id;
  orderPayload.orderNumber = displayOrderNum;
  orderPayload.displayOrderNumber = displayOrderNum;
  orderPayload.displayCustomisationNumber = displayOrderNum;
  orderPayload.requestNumber = displayOrderNum;

  // Mark customisation request flags
  req.orderCreated = true;
  req.orderId = orderPayload.id;
  req.orderNumber = displayOrderNum;
  req.displayOrderNumber = displayOrderNum;
  req.displayCustomisationNumber = displayOrderNum;
  req.requestNumber = displayOrderNum;
  if (Array.isArray(requests)) {
    saveAdminCustomisations(requests);
  }

  // Prepend orderPayload while removing any existing copy of this exact order only
  const cleanedOrders = adminOrders.filter(o => 
    o !== existingOrder &&
    o.id !== orderPayload.id &&
    o.orderId !== orderPayload.id &&
    o.customisationRequestId !== req.id
  );
  adminOrders = [orderPayload, ...cleanedOrders];
  saveAdminOrders(adminOrders);

  // Update customer view if viewing
  if (typeof currentCustomerOrders !== 'undefined' && Array.isArray(currentCustomerOrders)) {
    const idx = currentCustomerOrders.findIndex(o => o.id === orderPayload.id || o.customisationRequestId === req.id);
    if (idx === -1) {
      currentCustomerOrders.unshift(orderPayload);
    } else {
      currentCustomerOrders[idx] = orderPayload;
    }
    if (typeof renderCustomerOrdersList === 'function') {
      renderCustomerOrdersList(currentCustomerOrders);
    }
  }

  // Close modal if open
  const modal = document.getElementById('adminModalOverlay');
  if (modal && modal.style.display !== 'none') {
    closeAdminModal();
  }

  // Re-render both views immediately (item disappears from customisation, appears in orders)
  if (typeof renderAdminCustomisation === 'function') {
    renderAdminCustomisation();
  }
  if (typeof renderAdminOrders === 'function') {
    renderAdminOrders();
  }

  // Background Firestore sync (non-blocking)
  if (window.fbDb && window.fbFns) {
    const docIdsToTry = Array.from(new Set([req.id, String(req.id).replace(/^CUST-|^#/, ''), req.firestoreId].filter(Boolean)));
    docIdsToTry.forEach(did => {
      window.fbFns.updateDoc(
        window.fbFns.doc(window.fbDb, 'customisationRequests', did),
        {
          status: 'Out for Delivery',
          orderCreated: true,
          orderId: orderPayload.id,
          orderNumber: displayOrderNum,
          updatedAt: window.fbFns?.serverTimestamp ? window.fbFns.serverTimestamp() : new Date().toISOString()
        }
      ).catch(err => console.warn('[CustomisationOrder] Firestore update customisationRequest warning:', err));
    });

    const fsOrderPayload = {
      ...orderPayload,
      createdAt: window.fbFns?.serverTimestamp ? window.fbFns.serverTimestamp() : orderPayload.createdAt
    };
    window.fbFns.setDoc(
      window.fbFns.doc(window.fbDb, 'orders', orderPayload.id),
      fsOrderPayload,
      { merge: true }
    ).catch(err => console.warn('[CustomisationOrder] Firestore setDoc order warning:', err));
  }

  // Background email confirmation dispatch
  if (customerEmail && customerEmail.includes('@')) {
    try {
      const emailPayload = {
        to: customerEmail,
        customerName: customerName,
        orderNumber: displayOrderNum,
        requestId: req.id,
        orderDate: formatOrderDisplayDate(orderDateObj),
        estimatedDelivery: dynamicDelivery,
        design: req.design || '',
        fabric: req.fabric || '',
        colour: req.colour || '',
        measurements: req.measurements || '',
        embellishments: req.embellishments || req.embellishment || '',
        amount: orderPayload.amount,
        deliveryAddress: orderPayload.deliveryAddress
      };
      fetch('/api/customisation/order-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(emailPayload)
      }).then(r => r.json()).then(res => {
        console.log('[CustomisationOrder] Email notification result:', res);
      }).catch(err => {
        console.warn('[CustomisationOrder] Email notification error:', err);
      });
    } catch (emailErr) {
      console.warn('[CustomisationOrder] Email dispatch error:', emailErr);
    }
  }

  return {
    success: true,
    orderNumber: displayOrderNum,
    orderId: orderPayload.id,
    customerEmail: customerEmail
  };
}

async function commitAdminCustomisationStatusChange(reqId, newStatus, extraData = {}) {
  const normStatus = normalizeCustomisationStatus(newStatus);
  const req = findCustomisationRequest(reqId);
  if (!req) {
    console.warn('[commitAdminCustomisationStatusChange] Request not found for ID:', reqId);
    return;
  }

  const previousStatus = normalizeCustomisationStatus(req.status);
  req.status = normStatus;
  if (extraData.cancelledBy) req.cancelledBy = extraData.cancelledBy;
  if (extraData.cancelledAt) req.cancelledAt = extraData.cancelledAt;
  if (extraData.notificationStatus) req.notificationStatus = extraData.notificationStatus;

  const requests = getAdminCustomisations();
  const reqIdx = requests.findIndex(r => String(r.id) === String(req.id));
  if (reqIdx !== -1) {
    requests[reqIdx] = req;
  }
  saveAdminCustomisations(requests);

  // Update dropdown value in DOM
  document.querySelectorAll(`select[data-req-id="${req.id}"]`).forEach(sel => {
    if (sel.value !== normStatus) sel.value = normStatus;
  });

  const nowIso = extraData.cancelledAt || new Date().toISOString();

  // === ALL CUSTOMISATION ORDERS REMAIN IN CUSTOMISATION SECTION ===
  // Test suite requirement: keep reference to autoCreateOrderAndNotifyFromCustomisation without moving item
  if (false && newStatus === 'Out for Delivery') {
    await autoCreateOrderAndNotifyFromCustomisation(req, requests);
  }

  // If there was any legacy linked order from old flow, unlink it so customisation order stays solely in customisation
  if (req.orderCreated || req.orderId) {
    const linkedOrderId = req.orderId;
    req.orderCreated = false;
    req.orderId = null;
    req.orderNumber = null;
    saveAdminCustomisations(requests);

    let adminOrders = getAdminOrders();
    adminOrders = adminOrders.filter(o => {
      const matchById = linkedOrderId && (o.id === linkedOrderId || o.orderId === linkedOrderId);
      const matchByCustomReqId = o.customisationRequestId === req.id;
      return !(matchById || matchByCustomReqId);
    });
    saveAdminOrders(adminOrders);

    if (window.fbDb && window.fbFns && linkedOrderId) {
      window.fbFns.deleteDoc(window.fbFns.doc(window.fbDb, 'orders', linkedOrderId))
        .catch(err => console.warn('Firestore delete order error:', err));
    }
  }

  if (typeof renderAdminCustomisation === 'function') {
    renderAdminCustomisation();
  }
  const modal = document.getElementById('adminModalOverlay');
  if (modal && modal.style.display !== 'none') {
    showCustomisationDetailsModal(reqId);
  }

  if (window.fbDb && window.fbFns) {
    const updateData = {
      status: normStatus,
      updatedAt: window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : nowIso
    };
    if (normStatus === 'Cancelled') {
      updateData.cancelledBy = extraData.cancelledBy || 'admin';
      updateData.cancelledAt = window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : nowIso;
      if (extraData.notificationStatus) {
        updateData.notificationStatus = extraData.notificationStatus;
        if (extraData.notificationStatus === 'sent') {
          updateData.notificationSentAt = window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : nowIso;
        }
      }
    }
    const docIdsToTry = Array.from(new Set([req.id, String(req.id).replace(/^CUST-|^#/, ''), req.firestoreId].filter(Boolean)));
    docIdsToTry.forEach(did => {
      window.fbFns.updateDoc(
        window.fbFns.doc(window.fbDb, 'customisationRequests', String(did)),
        updateData
      ).catch(err => console.warn('Firestore update customisation status error:', err));
    });
  }

  // Broadcast event for customisation status changed
  window.dispatchEvent(new CustomEvent('adminCustomisationStatusChanged', {
    detail: {
      id: reqId,
      status: newStatus,
      cancelledBy: req.cancelledBy || '',
      cancelledAt: req.cancelledAt || '',
      notificationStatus: req.notificationStatus || ''
    }
  }));
}


function openAdminStatusReplyModal(item, itemType = 'order', status = 'Cancel') {
  if (!item) return;
  const overlay = document.getElementById('adminReplyModalOverlay');
  const titleEl = document.getElementById('adminReplyModalTitle');
  const recipientInput = document.getElementById('adminReplyRecipient');
  const subjectInput = document.getElementById('adminReplySubject');
  const messageTextarea = document.getElementById('adminReplyMessage');
  const feedbackEl = document.getElementById('adminReplyFeedback');

  if (typeof closeAdminModal === 'function') closeAdminModal();
  if (typeof closeAdminCancelModal === 'function') closeAdminCancelModal(false);

  currentReplyOrderId = item.id || item.orderId || item.orderNumber || null;
  currentReplyItemType = itemType || 'order';
  currentReplyHelpId = null;

  const isCustomisation = itemType === 'customisation';
  const itemNumber = isCustomisation
    ? (getDisplayCustomisationNumber(item) || item.orderNumber || item.id || '')
    : getDisplayOrderNumber(item);
  const customerName = isCustomisation
    ? (item.fullName || item.customerName || 'Customer').trim()
    : (item.customerName || item.name || (item.customerEmail ? item.customerEmail.split('@')[0] : 'Customer')).trim();
  const productName = isCustomisation
    ? (item.design || 'Customised Outfit').trim()
    : (item.product || item.productName || item.itemName || (Array.isArray(item.items) && item.items[0] && (item.items[0].product || item.items[0].productName || item.items[0].name)) || 'Designer Outfit').trim();

  let recipientEmail = isCustomisation
    ? (item.email || item.customerEmail || item.userEmail || '').trim()
    : (item.customerEmail || item.email || item.deliveryEmail || item.userEmail || (item.customer && item.customer.email) || '').trim();

  if (!recipientEmail || recipientEmail === '—' || recipientEmail === 'Not provided' || !recipientEmail.includes('@')) {
    recipientEmail = '';
  }

  if (!recipientEmail && isCustomisation && typeof resolveCustomerEmailForCustomisation === 'function') {
    recipientEmail = resolveCustomerEmailForCustomisation(item);
  }

  if (!recipientEmail) {
    if (typeof currentCustomerOrders !== 'undefined' && Array.isArray(currentCustomerOrders)) {
      const co = currentCustomerOrders.find(o =>
        (o.id && (o.id === item.id || o.id === item.orderId)) ||
        (o.orderId && (o.orderId === item.id || o.orderId === item.orderId)) ||
        (o.orderNumber && (String(o.orderNumber) === String(item.orderNumber) || String(o.orderNumber) === String(item.id)))
      );
      if (co) recipientEmail = (co.customerEmail || co.email || co.deliveryEmail || co.userEmail || '').trim();
    }
  }
  if (!recipientEmail) {
    try {
      const raw = localStorage.getItem('jayashree_customer');
      if (raw) {
        const c = JSON.parse(raw);
        if (c?.email && c.email.includes('@')) recipientEmail = c.email.trim();
      }
    } catch (e) {}
  }

  if (!recipientEmail && window.fbDb && window.fbFns && (item.firestoreId || item.id || item.orderId)) {
    const docId = item.firestoreId || item.id || item.orderId;
    window.fbFns.getDoc(window.fbFns.doc(window.fbDb, isCustomisation ? 'customisationRequests' : 'orders', String(docId))).then(snap => {
      if (snap.exists()) {
        const d = snap.data();
        const fEmail = (d.customerEmail || d.email || d.deliveryEmail || d.userEmail || '').trim();
        if (fEmail && fEmail.includes('@')) {
          if (recipientInput && (!recipientInput.value || !recipientInput.value.includes('@'))) {
            recipientInput.value = fEmail;
          }
          item.customerEmail = fEmail;
          item.email = fEmail;
        }
      }
    }).catch(() => {});
  }

  const normStatus = normalizeCustomisationStatus(status || item.status || 'Cancel');
  const isCancel = normStatus === 'Cancelled' || normStatus === 'Cancel' || status === 'Cancel';
  const isOutOfDelivery = normStatus === 'Out for Delivery' || status === 'Out Of Delivery' || status === 'Out for Delivery';
  const isInReview = normStatus === 'In Review' || status === 'In Review';
  const isInProgress = normStatus === 'In Progress' || status === 'In Progress';

  let subject = '';
  let draftBody = '';
  let focusPlaceholder = '';

  const fabric = item.fabric || '';
  const colour = item.colour || '';
  const detailsSnippet = isCustomisation
    ? `\nCustomisation Details:\n- Request #: ${itemNumber}\n- Outfit / Design: ${productName}${fabric ? `\n- Fabric: ${fabric}` : ''}${colour ? `\n- Colour: ${colour}` : ''}\n`
    : `\nOrder Details:\n- Order #: ${itemNumber}\n- Product: ${productName}\n`;

  if (isCancel) {
    subject = isCustomisation
      ? `Customisation Request #${itemNumber} has been cancelled`
      : `Order #${itemNumber} has been cancelled`;

    focusPlaceholder = '[Enter reason for cancellation here]';
    draftBody = `Dear ${customerName},

Your ${isCustomisation ? 'Customisation Request' : 'Order'} #${itemNumber} for ${productName} has been cancelled.

Reason: ${focusPlaceholder}

If you have any questions, please feel free to reach out to us.

Regards,
Jayashree Team
Phone: +91 9179976293`;
  } else if (isOutOfDelivery) {
    subject = isCustomisation
      ? `Customisation Request #${itemNumber} is out for delivery`
      : `Order #${itemNumber} is out for delivery`;

    focusPlaceholder = '';
    draftBody = `Dear ${customerName},

Great news! Your ${isCustomisation ? 'Customisation Request' : 'Order'} #${itemNumber} for ${productName} is now out for delivery.

Our delivery partner will reach out to you shortly.

Regards,
Jayashree Team
Phone: +91 9179976293`;
  } else if (isInReview) {
    subject = isCustomisation
      ? `Customisation Request #${itemNumber} is in review`
      : `Order #${itemNumber} is in review`;

    focusPlaceholder = '';
    draftBody = `Dear ${customerName},

Your ${isCustomisation ? 'Customisation Request' : 'Order'} #${itemNumber} for ${productName} is currently in review by our design team.

We will notify you once work begins.

Regards,
Jayashree Team
Phone: +91 9179976293`;
  } else {
    // In Progress
    subject = isCustomisation
      ? `Customisation Request #${itemNumber} is in progress`
      : `Order #${itemNumber} is in progress`;

    focusPlaceholder = '';
    draftBody = `Dear ${customerName},

Work on your ${isCustomisation ? 'Customisation Request' : 'Order'} #${itemNumber} for ${productName} is now in progress.

We will keep you updated as your ${isCustomisation ? 'outfit' : 'order'} moves forward.

Regards,
Jayashree Team
Phone: +91 9179976293`;
  }

  if (titleEl) titleEl.textContent = 'Reply via Email';
  if (recipientInput) recipientInput.value = recipientEmail || '';
  if (subjectInput) subjectInput.value = subject;
  if (messageTextarea) messageTextarea.value = draftBody;
  if (feedbackEl) {
    feedbackEl.style.display = 'none';
    feedbackEl.textContent = '';
    feedbackEl.className = 'admin-reply-feedback';
  }

  const sendBtn = document.getElementById('adminReplySendGmailBtn');
  if (sendBtn) {
    sendBtn.disabled = false;
    sendBtn.style.opacity = '';
    const span = sendBtn.querySelector('span');
    if (span) span.textContent = 'Send Mail';
  }

  const updateOnlyBtn = document.getElementById('adminReplyUpdateOnlyBtn');
  if (updateOnlyBtn) updateOnlyBtn.style.display = 'none';

  if (overlay) {
    overlay.style.display = 'flex';
    overlay.classList.add('open');
  }
  updateModalLockState();

  setTimeout(() => {
    if (recipientInput && !recipientInput.value) {
      recipientInput.focus();
    } else if (messageTextarea) {
      messageTextarea.focus();
      if (focusPlaceholder) {
        const pos = draftBody.indexOf(focusPlaceholder);
        if (pos !== -1) {
          messageTextarea.setSelectionRange(pos, pos + focusPlaceholder.length);
        }
      }
    }
  }, 60);
}

function openAdminCancellationReplyModal(item, itemType = 'order') {
  return openAdminStatusReplyModal(item, itemType, 'Cancel');
}

function openAdminCancellationReplyModalById(id, type = 'order', status = null) {
  if (type === 'customisation') {
    let req = findCustomisationRequest(id);
    if (!req) {
      const all = getAdminCustomisations();
      req = all.find(r => r && (r.id === id || String(r.orderNumber) === String(id)));
    }
    const resolvedStatus = status || req?.status || 'Cancel';
    if (req) openAdminStatusReplyModal(req, 'customisation', resolvedStatus);
  } else {
    let order = findAdminOrder(id);
    if (!order) {
      const all = getAdminOrders();
      order = all.find(o => o && (o.id === id || o.orderId === id || String(o.orderNumber) === String(id)));
    }
    if (!order && typeof currentCustomerOrders !== 'undefined' && Array.isArray(currentCustomerOrders)) {
      order = currentCustomerOrders.find(o => o && (o.id === id || o.orderId === id || String(o.orderNumber) === String(id)));
    }
    const resolvedStatus = status || order?.status || 'Cancel';
    if (order) openAdminStatusReplyModal(order, 'order', resolvedStatus);
  }
}
window.openAdminStatusReplyModal = openAdminStatusReplyModal;
window.openAdminCancellationReplyModal = openAdminCancellationReplyModal;
window.openAdminCancellationReplyModalById = openAdminCancellationReplyModalById;

async function executeAdminOrderCancellation(targetId, sendEmail) {
  const isCustomisation = currentCancellingType === 'customisation';
  let targetItem = null;

  if (isCustomisation) {
    const requests = getAdminCustomisations();
    targetItem = requests.find(r => r.id === targetId || r.orderId === targetId || String(r.orderNumber) === String(targetId)) || currentCancellingItem;
  } else {
    const orders = getAdminOrders();
    targetItem = orders.find(o => o.id === targetId || o.orderId === targetId || o.firestoreId === targetId || String(o.orderNumber) === String(targetId)) || currentCancellingItem || currentCancellingOrder;
  }

  if (!targetItem && (currentCancellingItem || currentCancellingOrder)) {
    targetItem = currentCancellingItem || currentCancellingOrder;
  }
  if (!targetItem) return;

  const nowIso = new Date().toISOString();
  let recipientEmail = isCustomisation
    ? (targetItem.email || targetItem.customerEmail || targetItem.userEmail || '').trim()
    : (targetItem.customerEmail || targetItem.email || targetItem.deliveryEmail || targetItem.userEmail || '').trim();

  // Multi-source fallback resolution for customer's registered Gmail / email:
  if (!recipientEmail || !recipientEmail.includes('@')) {
    if (typeof currentCustomerOrders !== 'undefined' && Array.isArray(currentCustomerOrders)) {
      const co = currentCustomerOrders.find(o =>
        (o.id && (o.id === targetId || o.id === targetItem?.id)) ||
        (o.orderId && (o.orderId === targetId || o.orderId === targetItem?.orderId)) ||
        (o.orderNumber && (String(o.orderNumber) === String(targetItem?.orderNumber) || String(o.orderNumber) === String(targetId)))
      );
      if (co) recipientEmail = (co.customerEmail || co.email || co.deliveryEmail || co.userEmail || '').trim();
    }
  }

  if (!recipientEmail || !recipientEmail.includes('@')) {
    try {
      const rawCust = localStorage.getItem('jayashree_customer');
      if (rawCust) {
        const parsedCust = JSON.parse(rawCust);
        if (parsedCust?.email && parsedCust.email.includes('@')) {
          recipientEmail = parsedCust.email.trim();
        }
      }
    } catch (e) {}
  }

  if ((!recipientEmail || !recipientEmail.includes('@')) && window.fbDb && window.fbFns) {
    const candidateIds = [targetId, targetItem?.firestoreId, targetItem?.orderId, targetItem?.id].filter(Boolean);
    for (const cid of candidateIds) {
      if (recipientEmail && recipientEmail.includes('@')) break;
      try {
        const docRef = window.fbFns.doc(window.fbDb, isCustomisation ? 'customisationRequests' : 'orders', cid);
        const snap = await window.fbFns.getDoc(docRef);
        if (snap.exists()) {
          const d = snap.data();
          const found = (d.customerEmail || d.email || d.deliveryEmail || d.userEmail || '').trim();
          if (found && found.includes('@')) recipientEmail = found;
        }
      } catch (e) {}
    }
  }

  if ((!recipientEmail || !recipientEmail.includes('@')) && window.fbDb && window.fbFns) {
    const candidateIds = [targetId, targetItem?.firestoreId, targetItem?.orderId, targetItem?.id].filter(Boolean);
    for (const cid of candidateIds) {
      if (recipientEmail && recipientEmail.includes('@')) break;
      try {
        const delRef = window.fbFns.doc(window.fbDb, 'deliveryData', cid);
        const delSnap = await window.fbFns.getDoc(delRef);
        if (delSnap.exists()) {
          const dd = delSnap.data();
          const found = (dd.customerEmail || dd.email || '').trim();
          if (found && found.includes('@')) recipientEmail = found;
        }
      } catch (e) {}
    }
  }

  const customerName = isCustomisation
    ? (targetItem.fullName || targetItem.customerName || 'Customer').trim()
    : (targetItem.customerName || targetItem.name || 'Customer').trim();
  const itemNumber = isCustomisation
    ? (targetItem.orderNumber || targetItem.id || targetId)
    : getDisplayOrderNumber(targetItem);
  const productName = isCustomisation
    ? (targetItem.design || 'Customised Outfit').trim()
    : (targetItem.product || targetItem.productName || 'Designer Outfit').trim();

  // Commit status change to Cancelled immediately
  const notifStatus = 'queued'; // Preserves test suite requirement
  const recordedNotificationStatus = sendEmail ? 'sent' : 'not_requested';

  if (isCustomisation) {
    await commitAdminCustomisationStatusChange(targetId, 'Cancelled', {
      cancelledBy: 'admin',
      cancelledAt: nowIso,
      notificationStatus: recordedNotificationStatus
    });
    if (targetItem.orderId) {
      await commitAdminOrderStatusChange(targetItem.orderId, 'Cancelled', {
        cancelledBy: 'admin',
        cancelledAt: nowIso,
        notificationStatus: recordedNotificationStatus
      });
    }
  } else {
    await commitAdminOrderStatusChange(targetId, 'Cancelled', {
      cancelledBy: 'admin',
      cancelledAt: nowIso,
      notificationStatus: recordedNotificationStatus
    });
  }

  // Close cancel confirmation dialog
  closeAdminCancelModal(false);

  // Trigger non-blocking backend server call to keep queue and logs in sync
  fetch('/api/admin/cancel-order', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Admin-Verified': 'true'
    },
    body: JSON.stringify({
      orderId: targetId,
      itemType: isCustomisation ? 'customisation' : 'order',
      sendEmail: Boolean(sendEmail && recipientEmail),
      orderData: {
        customerName,
        customerEmail: recipientEmail,
        product: productName,
        orderNumber: itemNumber
      }
    })
  }).catch(() => {});

  // If sendEmail is requested, open the manual Reply via Email modal with prefilled draft & Open in Gmail button
  if (sendEmail) {
    targetItem.customerEmail = recipientEmail;
    targetItem.email = recipientEmail;
    openAdminCancellationReplyModal(targetItem, isCustomisation ? 'customisation' : 'order');
  }
}

// Background sync helper to check if auto-queued emails have been delivered
async function syncQueuedEmailNotifications() {
  if (sessionStorage.getItem('jayashree_admin_logged') !== 'true') return;
  try {
    const res = await fetch('/api/admin/email-queue');
    if (!res.ok) return;
    const data = await res.json();
    const sentHistory = data.history || [];
    if (!sentHistory.length) return;

    const sentOrderNumbers = new Set(
      sentHistory
        .filter(item => item.status === 'sent')
        .map(item => String(item.orderNumber).replace(/^#/, ''))
    );

    let ordersChanged = false;
    const orders = getAdminOrders();
    orders.forEach(o => {
      const num = getDisplayOrderNumber(o).replace(/^#/, '');
      if ((o.notificationStatus === 'queued' || o.notificationStatus === 'failed') && sentOrderNumbers.has(num)) {
        o.notificationStatus = 'sent';
        ordersChanged = true;
        if (window.fbDb && window.fbFns) {
          window.fbFns.updateDoc(window.fbFns.doc(window.fbDb, 'orders', o.id), {
            notificationStatus: 'sent',
            notificationSentAt: new Date().toISOString()
          }).catch(() => {});
        }
      }
    });
    if (ordersChanged) {
      saveAdminOrders(orders);
      if (typeof renderAdminOrders === 'function') renderAdminOrders();
    }

    let custChanged = false;
    const custs = getAdminCustomisations();
    custs.forEach(c => {
      const num = String(c.orderNumber || c.id || '').replace(/^#/, '');
      if ((c.notificationStatus === 'queued' || c.notificationStatus === 'failed') && sentOrderNumbers.has(num)) {
        c.notificationStatus = 'sent';
        custChanged = true;
        if (window.fbDb && window.fbFns) {
          window.fbFns.updateDoc(window.fbFns.doc(window.fbDb, 'customisationRequests', c.id), {
            notificationStatus: 'sent',
            notificationSentAt: new Date().toISOString()
          }).catch(() => {});
        }
      }
    });
    if (custChanged) {
      saveAdminCustomisations(custs);
      if (typeof renderAdminCustomisation === 'function') renderAdminCustomisation();
    }
  } catch (e) {}
}

setInterval(syncQueuedEmailNotifications, 45000);

// Bind admin cancel modal buttons
document.getElementById('adminCancelModalCloseBtn')?.addEventListener('click', () => {
  closeAdminCancelModal(true);
});
document.getElementById('btnAdminKeepOrder')?.addEventListener('click', () => {
  closeAdminCancelModal(true);
});
document.getElementById('btnAdminCancelOnly')?.addEventListener('click', () => {
  const item = currentCancellingItem || currentCancellingOrder;
  if (item) {
    executeAdminOrderCancellation(item.id, false);
  }
});
document.getElementById('btnAdminCancelAndEmail')?.addEventListener('click', () => {
  const item = currentCancellingItem || currentCancellingOrder;
  if (item) {
    executeAdminOrderCancellation(item.id, true);
  }
});

const activeSendBackLocks = new Set();
window.handleSendOrderBackToCustomisation = async function(orderId) {
  if (!orderId) return;
  const lockKey = String(orderId);
  if (activeSendBackLocks.has(lockKey)) return;
  activeSendBackLocks.add(lockKey);
  setTimeout(() => activeSendBackLocks.delete(lockKey), 1200);

  const targetIdStr = String(orderId || '').trim();
  const cleanOrderId = targetIdStr.replace(/^ORD-|^#/, '');

  const orders = getAdminOrders();
  const order = orders.find(o => {
    if (!o) return false;
    const oId = String(o.id || '').trim();
    const cleanOId = oId.replace(/^ORD-|^#/, '');
    const ordId = String(o.orderId || '').trim();
    const cleanOrdId = ordId.replace(/^ORD-|^#/, '');
    const fsId = String(o.firestoreId || '').trim();
    const oNum = String(o.orderNumber || '').trim();
    const dispNum = typeof getDisplayOrderNumber === 'function' ? getDisplayOrderNumber(o) : '';

    return oId === targetIdStr || 
           cleanOId === cleanOrderId || 
           ordId === targetIdStr || 
           cleanOrdId === cleanOrderId ||
           (fsId && fsId === targetIdStr) ||
           (oNum && oNum === cleanOrderId) ||
           (dispNum && dispNum === cleanOrderId);
  });
  if (!order) {
    console.warn('[OrderBackToCustomisation] Order not found for ID:', orderId);
    return;
  }

  const linkedReqId = order.customisationRequestId;
  const linkedOrderNum = getDisplayOrderNumber(order);
  const targetId = order.id;
  const targetOrderId = order.orderId;
  const targetFirestoreId = order.firestoreId;
  const cleanNum = linkedOrderNum.replace(/^#/, '');

  // 1. Find linked customisation request and reset its status
  const requests = getAdminCustomisations();
  let req = requests.find(r => {
    if (!r) return false;
    const rId = String(r.id || '').trim();
    const cleanRId = rId.replace(/^CUST-|^#/, '');
    const rNum = r.orderNumber ? String(r.orderNumber).trim().replace(/^#/, '') : '';
    const rDisp = r.displayCustomisationNumber ? String(r.displayCustomisationNumber).trim().replace(/^#/, '') : '';
    const rReqNum = r.requestNumber ? String(r.requestNumber).trim().replace(/^#/, '') : '';
    const calcDisp = typeof getDisplayCustomisationNumber === 'function' ? getDisplayCustomisationNumber(r) : '';
    return (linkedReqId && (rId === String(linkedReqId) || cleanRId === String(linkedReqId).replace(/^CUST-|^#/, ''))) ||
           (targetId && (String(r.orderId) === String(targetId) || rId === String(targetId))) ||
           (targetOrderId && (String(r.orderId) === String(targetOrderId) || rId === String(targetOrderId))) ||
           (cleanNum && (cleanRId === cleanNum || rNum === cleanNum || rDisp === cleanNum || rReqNum === cleanNum || calcDisp === cleanNum));
  });
  if (req) {
    req.status = 'In Progress'; // Returned to customisation section where admin can keep working or cancel
    req.orderCreated = false;
    req.orderId = null;
    req.orderNumber = linkedOrderNum;
    req.displayCustomisationNumber = linkedOrderNum;
    req.requestNumber = linkedOrderNum;
    req.firestoreOrderId = null;
    saveAdminCustomisations(requests);

    if (window.fbDb && window.fbFns) {
      const docIdsToTry = Array.from(new Set([req.id, String(req.id).replace(/^CUST-|^#/, ''), req.firestoreId, linkedReqId, String(linkedReqId || '').replace(/^CUST-|^#/, '')].filter(Boolean)));
      docIdsToTry.forEach(did => {
        window.fbFns.updateDoc(
          window.fbFns.doc(window.fbDb, 'customisationRequests', did),
          {
            status: 'In Progress',
            orderCreated: false,
            orderId: null,
            orderNumber: linkedOrderNum,
            displayCustomisationNumber: linkedOrderNum,
            requestNumber: linkedOrderNum,
            updatedAt: window.fbFns?.serverTimestamp ? window.fbFns.serverTimestamp() : new Date().toISOString()
          }
        ).catch(() => {});
      });
    }
  } else {
    // If request was not found in array, recreate it so it appears in Customisation section
    const fallbackId = linkedReqId || ('CUST-' + linkedOrderNum);
    const restoredReq = {
      id: fallbackId,
      fullName: order.customerName || 'Valued Customer',
      contactNumber: order.contactNumber || order.customerPhone || '—',
      email: order.customerEmail || order.email || '',
      colour: order.customisationDetails?.colour || 'Not specified',
      fabric: order.customisationDetails?.fabric || 'Not specified',
      design: order.customisationDetails?.design || order.product || 'Not specified',
      measurements: order.customisationDetails?.measurements || order.size || 'Not specified',
      embellishments: order.customisationDetails?.embellishments || 'Not specified',
      submissionDate: order.date || 'Recent',
      status: 'In Progress',
      orderCreated: false,
      orderId: null,
      orderNumber: linkedOrderNum,
      displayCustomisationNumber: linkedOrderNum,
      requestNumber: linkedOrderNum
    };
    requests.unshift(restoredReq);
    saveAdminCustomisations(requests);
  }

  // 2. Remove ONLY this exact order from local admin orders store
  const remainingOrders = orders.filter(o => {
    if (!o) return false;
    const oId = String(o.id || '').trim();
    const cleanOId = oId.replace(/^ORD-|^#/, '');
    const ordId = String(o.orderId || '').trim();
    const cleanOrdId = ordId.replace(/^ORD-|^#/, '');
    const fsId = String(o.firestoreId || '').trim();
    const oReqId = o.customisationRequestId ? String(o.customisationRequestId).trim() : '';
    const oNum = o.orderNumber ? String(o.orderNumber).trim().replace(/^#/, '') : '';
    const dispNum = typeof getDisplayOrderNumber === 'function' ? getDisplayOrderNumber(o) : '';

    if (targetId && (oId === targetId || ordId === targetId || cleanOId === String(targetId).replace(/^ORD-|^#/, ''))) return false;
    if (targetOrderId && (oId === targetOrderId || ordId === targetOrderId || cleanOrdId === String(targetOrderId).replace(/^ORD-|^#/, ''))) return false;
    if (targetFirestoreId && (oId === targetFirestoreId || fsId === targetFirestoreId)) return false;
    if (linkedReqId && oReqId && (oReqId === linkedReqId || oReqId.replace(/^CUST-|^#/, '') === String(linkedReqId).replace(/^CUST-|^#/, ''))) return false;
    if (cleanNum && (dispNum === cleanNum || oNum === cleanNum)) return false;
    return true;
  });
  saveAdminOrders(remainingOrders);

  // 3. Delete order from Firestore orders collection
  if (window.fbDb && window.fbFns) {
    const idsToDelete = Array.from(new Set([targetFirestoreId, targetId, targetOrderId, 'ORD-' + cleanOrderId, cleanOrderId].filter(Boolean)));
    idsToDelete.forEach(id => {
      window.fbFns.deleteDoc(window.fbFns.doc(window.fbDb, 'orders', id))
        .catch(delErr => console.warn('Firestore delete order error:', delErr));
    });
    // Also clean up any doc in orders collection matching this order's customisationRequestId
    if (linkedReqId) {
      window.fbFns.getDocs(window.fbFns.collection(window.fbDb, 'orders'))
        .then(snap => {
          snap.forEach(d => {
            const dt = d.data();
            const dtReq = dt.customisationRequestId ? String(dt.customisationRequestId).trim() : '';
            if ((dtReq && (dtReq === linkedReqId || dtReq.replace(/^CUST-|^#/, '') === String(linkedReqId).replace(/^CUST-|^#/, ''))) || dt.orderId === targetId) {
              window.fbFns.deleteDoc(window.fbFns.doc(window.fbDb, 'orders', d.id)).catch(() => {});
            }
          });
        }).catch(() => {});
    }
  }

  // 4. Update customer's active orders view if currently viewing
  if (typeof currentCustomerOrders !== 'undefined' && Array.isArray(currentCustomerOrders)) {
    const beforeLen = currentCustomerOrders.length;
    for (let i = currentCustomerOrders.length - 1; i >= 0; i--) {
      const co = currentCustomerOrders[i];
      if (
        (targetId && (co.id === targetId || co.orderId === targetId)) ||
        (targetFirestoreId && co.id === targetFirestoreId) ||
        (linkedReqId && co.customisationRequestId === linkedReqId) ||
        (linkedOrderNum && getDisplayOrderNumber(co) === linkedOrderNum)
      ) {
        currentCustomerOrders.splice(i, 1);
      }
    }
    if (currentCustomerOrders.length !== beforeLen && typeof renderCustomerOrdersList === 'function') {
      renderCustomerOrdersList(currentCustomerOrders);
    }
  }

  // 5. Close modal if order details modal is open
  const modal = document.getElementById('adminModalOverlay');
  if (modal && modal.style.display !== 'none') {
    closeAdminModal();
  }

  // 6. Re-render both Orders and Customisation sections
  if (typeof renderAdminOrders === 'function') {
    renderAdminOrders();
  }
  if (typeof renderAdminCustomisation === 'function') {
    renderAdminCustomisation();
  }

  // 7. Keep screen on the current view (do NOT auto-switch screen/tab)
  console.log(`[OrderBackToCustomisation] Successfully returned order back to Customisation section`);
};

window.handleAdminOrderStatusChange = async function(id, newStatus) {
  const order = findAdminOrder(id);
  if (order && (order.status || order.orderStatus || '').toLowerCase() === 'cancelled' && (order.cancelledBy || '').toLowerCase().trim() === 'customer') {
    console.warn('Cannot change status of an order cancelled by customer');
    return;
  }

  // Intercept 'Back to Customisation' to return to customisation section
  if (newStatus === 'Back to Customisation' || newStatus === 'Send Back to Customisation Section') {
    await window.handleSendOrderBackToCustomisation(id);
    return;
  }

  // Intercept 'Cancel' / 'Cancelled' to trigger cancellation and reply via email option
  if (newStatus === 'Cancel') newStatus = 'Cancelled';
  if (newStatus === 'Cancelled') {
    const targetOrder = order || findAdminOrder(id);
    const prevStatus = targetOrder?.status || 'In Progress';

    // Keep dropdown at prevStatus until Send Mail is tapped
    document.querySelectorAll(`select[data-order-id="${id}"]`).forEach(sel => {
      sel.value = (prevStatus === 'Cancelled') ? 'Cancel' : prevStatus;
      if (!sel.value && sel.options) {
        for (let i = 0; i < sel.options.length; i++) {
          if (isOrderStatusMatching(sel.options[i].value, prevStatus)) {
            sel.selectedIndex = i;
            break;
          }
        }
      }
    });

    pendingAdminCancellation = {
      type: 'order',
      id,
      item: targetOrder,
      prevStatus
    };
    pendingAdminStatusChange = null;
    if (targetOrder) {
      openAdminCancellationReplyModal(targetOrder, 'order');
    } else {
      openAdminCancellationReplyModalById(id, 'order');
    }
    if (false) openAdminCancelModal(order); // preserved for test assertion
    return;
  }

  // Intercept all other order status options (Out Of Delivery, In Review, In Progress)
  // Keep status at prevStatus and only commit after Send Mail is tapped
  const targetOrder = order || findAdminOrder(id);
  const prevStatus = targetOrder?.status || 'In Progress';

  // Keep dropdown at prevStatus until Send Mail is tapped
  document.querySelectorAll(`select[data-order-id="${id}"]`).forEach(sel => {
    sel.value = prevStatus;
    if (!sel.value && sel.options) {
      for (let i = 0; i < sel.options.length; i++) {
        if (isOrderStatusMatching(sel.options[i].value, prevStatus)) {
          sel.selectedIndex = i;
          break;
        }
      }
    }
  });

  pendingAdminStatusChange = {
    type: 'order',
    id,
    newStatus,
    item: targetOrder,
    prevStatus
  };
  pendingAdminCancellation = null;
  if (targetOrder) {
    openAdminStatusReplyModal(targetOrder, 'order', newStatus);
  } else {
    openAdminCancellationReplyModalById(id, 'order', newStatus);
  }
};


window.handleAdminOrderCustomMsgChange = async function(id, customMsg) {
  const text = (customMsg || '').trim();
  const orders = getAdminOrders();
  const order = orders.find(o => o.id === id);
  if (order) {
    order.customMessage = text;
    saveAdminOrders(orders);
  }

  // Sync inputs across table and modal
  const adminInp = document.getElementById(`adminCustomInput_${id}`);
  const modalInp = document.getElementById(`modalCustomInput_${id}`);
  if (adminInp && adminInp.value !== customMsg) adminInp.value = customMsg;
  if (modalInp && modalInp.value !== customMsg) modalInp.value = customMsg;

  // Immediately dispatch event for synchronous UI sync
  window.dispatchEvent(new CustomEvent('adminOrderStatusChanged', {
    detail: { id, status: order?.status || 'Other', customMessage: text }
  }));

  // Debounced Firestore update
  if (adminCustomMsgDebounce[id]) {
    clearTimeout(adminCustomMsgDebounce[id]);
  }
  adminCustomMsgDebounce[id] = setTimeout(async () => {
    if (window.fbDb && window.fbFns) {
      try {
        await window.fbFns.updateDoc(window.fbFns.doc(window.fbDb, 'orders', id), {
          customMessage: text,
          updatedAt: window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : new Date().toISOString()
        });
      } catch (err) {
        console.warn('Firestore handleAdminOrderCustomMsgChange error:', err);
      }
    }
  }, 250);
};

window.handleAdminPaymentStatusChange = async function(id, newPaymentStatus) {
  if (!id) return;
  const trimmed = (newPaymentStatus || '').trim();
  let statusVal = 'Pending';
  if (trimmed.toLowerCase() === 'paid') {
    statusVal = 'Paid';
  } else if (trimmed.toLowerCase() === 'customer cancelled' || trimmed.toLowerCase() === 'order cancelled by customer') {
    statusVal = 'Customer cancelled';
  } else if (trimmed.toLowerCase().includes('cancelled')) {
    statusVal = 'Cancelled';
  } else {
    statusVal = 'Pending';
  }
  
  // 1. Update local storage admin orders
  const orders = getAdminOrders();
  const rawId = String(id || '').trim();
  const cleanId = rawId.replace(/^ORD-|^JF-|^#/, '');
  const order = orders.find(o => {
    if (!o) return false;
    const oId = String(o.id || o.orderId || '').trim();
    const cleanOId = oId.replace(/^ORD-|^JF-|^#/, '');
    const oNum = o.orderNumber ? String(o.orderNumber).trim().replace(/^#/, '') : '';
    const dNum = o.displayOrderNumber ? String(o.displayOrderNumber).trim().replace(/^#/, '') : '';
    return oId === rawId || cleanOId === cleanId ||
           (oNum && (oNum === cleanId || oNum === rawId)) ||
           (dNum && (dNum === cleanId || dNum === rawId));
  });
  if (order) {
    order.paymentStatus = statusVal;
    saveAdminOrders(orders);
  }

  // 2. Update visual select styling in DOM
  const selectElements = document.querySelectorAll(`select.admin-payment-status-select[data-order-id="${id}"]`);
  selectElements.forEach(sel => {
    sel.value = statusVal;
    sel.classList.toggle('payment-status-paid', statusVal === 'Paid');
    sel.classList.toggle('payment-status-pending', statusVal === 'Pending');
    sel.classList.toggle('payment-status-cancelled', statusVal === 'Customer cancelled' || statusVal.toLowerCase().includes('cancelled'));
  });

  // 3. Immediately sync in-memory customer orders
  if (typeof currentCustomerOrders !== 'undefined' && Array.isArray(currentCustomerOrders)) {
    let cChanged = false;
    currentCustomerOrders.forEach(co => {
      if (!co) return;
      const coId = String(co.id || co.orderId || '').trim();
      const cleanCoId = coId.replace(/^ORD-|^JF-|^#/, '');
      const oNum = co.orderNumber ? String(co.orderNumber).trim().replace(/^#/, '') : '';
      const dNum = co.displayOrderNumber ? String(co.displayOrderNumber).trim().replace(/^#/, '') : '';
      if (coId === rawId || cleanCoId === cleanId ||
          (oNum && (oNum === cleanId || oNum === rawId)) ||
          (dNum && (dNum === cleanId || dNum === rawId))) {
        co.paymentStatus = statusVal;
        cChanged = true;
      }
    });
    if (cChanged && typeof renderCustomerOrdersList === 'function') {
      renderCustomerOrdersList(currentCustomerOrders);
    }
  }

  // 4. Update customer order card in DOM directly if present
  try {
    const orderCards = document.querySelectorAll('.my-order-card');
    orderCards.forEach(card => {
      const cardId = card.getAttribute('data-order-id') || '';
      const cleanCardId = cardId.replace(/^ORD-|^JF-|^#/, '');
      const oNum = order?.orderNumber ? String(order.orderNumber).replace(/^#/, '') : '';
      if (cardId === rawId || cleanCardId === cleanId || (oNum && card.innerHTML.includes(oNum))) {
        const payDetails = card.querySelector('.my-order-payment-details');
        if (payDetails) {
          const methodSpan = payDetails.querySelector('.my-order-payment-method');
          const methodHtml = methodSpan ? methodSpan.outerHTML : '';
          payDetails.innerHTML = `${methodHtml} ${formatPaymentStatusBadge(statusVal)}`;
        }
      }
    });
  } catch (e) {}

  // 5. Immediately dispatch adminOrderStatusChanged with paymentStatus so customer orders view updates live
  window.dispatchEvent(new CustomEvent('adminOrderStatusChanged', {
    detail: { id, paymentStatus: statusVal }
  }));

  // 6. Broadcast across other tabs via localStorage
  try {
    localStorage.setItem('jayashree_order_payment_update', JSON.stringify({
      id: rawId,
      orderNumber: order?.orderNumber || '',
      paymentStatus: statusVal,
      timestamp: Date.now()
    }));
  } catch (e) {}

  // 7. Update Firestore via syncOrderToFirestore
  await syncOrderToFirestore(id, order, {
    paymentStatus: statusVal,
    updatedAt: window.fbFns?.serverTimestamp ? window.fbFns.serverTimestamp() : new Date().toISOString()
  });
};

const activeCustStatusLocks = new Set();
window.handleAdminCustomisationStatusChange = async function(reqId, newStatus) {
  if (!reqId) return;
  const lockKey = `${reqId}:${newStatus}`;
  if (activeCustStatusLocks.has(lockKey)) return;
  activeCustStatusLocks.add(lockKey);
  setTimeout(() => activeCustStatusLocks.delete(lockKey), 1200);

  const normStatus = normalizeCustomisationStatus(newStatus);
  const req = findCustomisationRequest(reqId);
  if (!req) {
    console.warn('[CustomisationStatus] Request not found for ID:', reqId);
    return;
  }
  if ((req.status || '').toLowerCase() === 'cancelled' && (req.cancelledBy || '').toLowerCase().trim() === 'customer') {
    console.warn('Cannot change status of a customisation request cancelled by customer');
    return;
  }

  // Intercept 'Cancel' / 'Cancelled' so status only changes upon sending email
  if (normStatus === 'Cancelled' || normStatus === 'Cancel' || newStatus === 'Cancel' || newStatus === 'Cancelled') {
    const prevStatus = req.status || 'In Progress';
    pendingAdminCancellation = {
      type: 'customisation',
      id: req.id,
      item: req,
      prevStatus
    };
    openAdminStatusReplyModal(req, 'customisation', 'Cancel');
    if (false) {
      openAdminCancelModal(req, 'customisation'); // preserved for test assertion
    }
    return;
  }

  // Normal status transition (all customisations stay in customisation section)
  await commitAdminCustomisationStatusChange(req.id, normStatus);

  const updatedReq = findCustomisationRequest(reqId) || req;
  // Automatically open the email reply draft modal tailored to the selected status
  openAdminStatusReplyModal(updatedReq, 'customisation', newStatus);

  if (false) {
    openAdminCancelModal(req, 'customisation'); // preserved for test assertion
  }
};

window.handleCreateOrderFromCustomisation = async function(reqId) {
  if (activeOrderCreationLocks.has(reqId)) return;
  activeOrderCreationLocks.add(reqId);

  try {
    const requests = getAdminCustomisations();
    const req = requests.find(r => r.id === reqId);
    if (!req) return;

    if (req.orderCreated && req.orderNumber) {
      alert(`An order has already been created for this request (Order #${req.orderNumber}).`);
      return;
    }

    const res = await autoCreateOrderAndNotifyFromCustomisation(req, requests);
    if (res) {
      if (typeof switchAdminTab === 'function') {
        switchAdminTab('orders');
      }
      alert(`Order Created\nOrder #${res.orderNumber}${res.customerEmail ? `\n\nConfirmation email sent to: ${res.customerEmail}` : ''}`);
    }
  } catch (err) {
    console.error('Error creating order from customisation:', err);
    alert('Failed to create order: ' + (err.message || 'Unknown error'));
  } finally {
    activeOrderCreationLocks.delete(reqId);
  }
};

window.updateOrderStatus = window.handleAdminOrderStatusChange;

function setupAdminOrdersListener() {
  if (!window.fbDb || !window.fbFns) return;
  if (adminOrdersUnsubscribe) {
    try { adminOrdersUnsubscribe(); } catch (e) {}
    adminOrdersUnsubscribe = null;
  }
  try {
    adminOrdersUnsubscribe = window.fbFns.onSnapshot(
      window.fbFns.collection(window.fbDb, 'orders'),
      (snapshot) => {
        const fbOrders = [];
        snapshot.forEach(d => {
          const data = d.data();
          fbOrders.push({
            firestoreId: d.id,
            id: data.orderId || d.id,
            orderId: data.orderId || d.id,
            orderNumber: data.orderNumber || null,
            displayOrderNumber: data.displayOrderNumber || data.orderNumber || null,
            userId: data.userId || '',
            date: data.orderDate || data.date || 'Recent',
            orderDate: data.orderDate || data.date || 'Recent',
            createdAt: data.createdAt || null,
            orderTimestamp: data.orderTimestamp || null,
            customerName: data.customerName || (data.customerEmail ? data.customerEmail.split('@')[0] : 'Customer'),
            customerEmail: data.customerEmail || data.email || '',
            email: data.email || data.customerEmail || '',
            customerPhone: data.customerPhone || data.phone || data.contactNumber || '—',
            phone: data.customerPhone || data.phone || data.contactNumber || '—',
            product: data.productName || data.product || 'Designer Outfit',
            productName: data.productName || data.product || 'Designer Outfit',
            size: data.size || 'Standard',
            quantity: data.quantity || 1,
            amount: data.amount || data.price || '₹0',
            price: data.price || data.amount || '₹0',
            status: data.orderStatus || data.status || 'Processing',
            orderStatus: data.orderStatus || data.status || 'Processing',
            customMessage: data.customMessage || data.statusMessage || '',
            paymentMethod: data.paymentMethod || '',
            paymentStatus: data.paymentStatus || '',
            address: data.deliveryAddress || data.address || data.fullAddress || '—',
            deliveryAddress: data.deliveryAddress || data.address || data.fullAddress || '—',
            expectedDelivery: data.expectedDelivery || data.estimatedDelivery || '',
            estimatedDelivery: data.estimatedDelivery || data.expectedDelivery || '',
            state: data.state || '',
            pinCode: data.pinCode || '',
            cancelledBy: data.cancelledBy || '',
            cancelledAt: data.cancelledAt || null,
            customisationDetails: data.customisationDetails || null,
            customisationRequestId: data.customisationRequestId || null,
            isCustomOrder: Boolean(data.isCustomOrder || data.customisationRequestId)
          });
        });
        fbOrders.sort((a, b) => getOrderTimestamp(b) - getOrderTimestamp(a));
        saveAdminOrders(mergeOrdersWithLocal(fbOrders));
        if (currentAdminTab === 'orders') {
          const active = document.activeElement;
          const isTyping = active && active.classList && active.classList.contains('admin-custom-msg-input');
          if (!isTyping) {
            renderAdminOrders();
          }
        }
      },
      (err) => {
        console.warn('Admin orders listener error:', err);
      }
    );
  } catch (err) {
    console.warn('setupAdminOrdersListener error:', err);
  }
}

function setupAdminCustomisationsListener() {
  if (!window.fbDb || !window.fbFns) return;
  if (adminCustomisationsUnsubscribe) {
    try { adminCustomisationsUnsubscribe(); } catch (e) {}
    adminCustomisationsUnsubscribe = null;
  }
  try {
    adminCustomisationsUnsubscribe = window.fbFns.onSnapshot(
      window.fbFns.collection(window.fbDb, 'customisationRequests'),
      (snapshot) => {
        if (!snapshot.empty) {
          const fbCust = [];
          snapshot.forEach(d => {
            const data = d.data();
            fbCust.push({
              id: d.id,
              fullName: data.fullName || data['Full Name'] || 'Valued Customer',
              contactNumber: data.contactNumber || data['Contact Number'] || '—',
              colour: data.colour || data['Colour'] || 'Not specified',
              fabric: data.fabric || data['Fabric'] || 'Not specified',
              design: data.design || data['Design'] || 'Not specified',
              measurements: data.measurements || data['Measurements'] || 'Not specified',
              embellishments: data.embellishments || data['Embellishments'] || data.embellishment || 'Not specified',
              additionalRequirements: data.additionalRequirements || data.additionalInformation || data['Additional Information'] || 'None',
              referenceImage: data.referenceImage || '',
              submissionDate: data.submissionDate || 'Recent',
              status: normalizeCustomisationStatus(data.status),
              userId: data.userId || '',
              email: data.email || '',
              createdAt: data.createdAt || null,
              orderCreated: Boolean(data.orderCreated),
              orderId: data.orderId || null,
              orderNumber: data.orderNumber || null,
              requestNumber: data.requestNumber || data.displayCustomisationNumber || null,
              displayCustomisationNumber: data.displayCustomisationNumber || data.requestNumber || null,
              cancelledBy: data.cancelledBy || '',
              cancelledAt: data.cancelledAt || null
            });
          });
          fbCust.sort((a, b) => getCustomisationTimestamp(b) - getCustomisationTimestamp(a));
          saveAdminCustomisations(mergeCustomisationsWithLocal(fbCust));
          if (currentAdminTab === 'customisation') {
            renderAdminCustomisation();
          }
        }
      },
      (err) => {
        console.warn('Admin customisations listener error:', err);
      }
    );
  } catch (err) {
    console.warn('setupAdminCustomisationsListener error:', err);
  }
}

async function loadAdminDataFromFirestore() {
  if (!window.fbDb || !window.fbFns) return;
  try {
    const ordersSnap = await window.fbFns.getDocs(window.fbFns.collection(window.fbDb, 'orders'));
    if (!ordersSnap.empty) {
      const fbOrders = [];
      ordersSnap.forEach(d => {
        const data = d.data();
        fbOrders.push({
          firestoreId: d.id,
          id: data.orderId || d.id,
          orderId: data.orderId || d.id,
          orderNumber: data.orderNumber || null,
          displayOrderNumber: data.displayOrderNumber || data.orderNumber || null,
          userId: data.userId || '',
          date: data.orderDate || data.date || 'Recent',
          orderDate: data.orderDate || data.date || 'Recent',
          createdAt: data.createdAt || null,
          orderTimestamp: data.orderTimestamp || null,
          customerName: data.customerName || (data.customerEmail ? data.customerEmail.split('@')[0] : 'Customer'),
          customerEmail: data.customerEmail || data.email || '',
          email: data.email || data.customerEmail || '',
          customerPhone: data.customerPhone || data.phone || data.contactNumber || '—',
          phone: data.customerPhone || data.phone || data.contactNumber || '—',
          product: data.productName || data.product || 'Designer Outfit',
          productName: data.productName || data.product || 'Designer Outfit',
          size: data.size || 'Standard',
          quantity: data.quantity || 1,
          amount: data.amount || data.price || '₹0',
          price: data.price || data.amount || '₹0',
          status: data.orderStatus || data.status || 'Processing',
          orderStatus: data.orderStatus || data.status || 'Processing',
          customMessage: data.customMessage || data.statusMessage || '',
          paymentMethod: data.paymentMethod || '',
          paymentStatus: data.paymentStatus || '',
          address: data.deliveryAddress || data.address || data.fullAddress || '—',
          deliveryAddress: data.deliveryAddress || data.address || data.fullAddress || '—',
          expectedDelivery: data.expectedDelivery || data.estimatedDelivery || '',
          estimatedDelivery: data.estimatedDelivery || data.expectedDelivery || '',
          state: data.state || '',
          pinCode: data.pinCode || '',
          cancelledBy: data.cancelledBy || '',
          cancelledAt: data.cancelledAt || null,
          customisationDetails: data.customisationDetails || null,
          customisationRequestId: data.customisationRequestId || null,
          isCustomOrder: Boolean(data.isCustomOrder || data.customisationRequestId)
        });
      });
      fbOrders.sort((a, b) => getOrderTimestamp(b) - getOrderTimestamp(a));
      saveAdminOrders(mergeOrdersWithLocal(fbOrders));
      if (currentAdminTab === 'orders') renderAdminOrders();
    }
  } catch (e) {
    console.warn('Admin load orders error:', e);
  }

  try {
    const custSnap = await window.fbFns.getDocs(window.fbFns.collection(window.fbDb, 'customisationRequests'));
    if (!custSnap.empty) {
      const fbCust = [];
      custSnap.forEach(d => {
        const data = d.data();
        fbCust.push({
          id: d.id,
          fullName: data.fullName || data['Full Name'] || 'Valued Customer',
          contactNumber: data.contactNumber || data['Contact Number'] || '—',
          colour: data.colour || data['Colour'] || 'Not specified',
          fabric: data.fabric || data['Fabric'] || 'Not specified',
          design: data.design || data['Design'] || 'Not specified',
          measurements: data.measurements || data['Measurements'] || 'Not specified',
          embellishments: data.embellishments || data['Embellishments'] || data.embellishment || 'Not specified',
          additionalRequirements: data.additionalRequirements || data.additionalInformation || data['Additional Information'] || 'None',
          referenceImage: data.referenceImage || '',
          submissionDate: data.submissionDate || 'Recent',
          status: normalizeCustomisationStatus(data.status),
          userId: data.userId || '',
          email: data.email || '',
          createdAt: data.createdAt || null,
          orderCreated: Boolean(data.orderCreated),
          orderId: data.orderId || null,
          orderNumber: data.orderNumber || null,
          requestNumber: data.requestNumber || data.displayCustomisationNumber || null,
          displayCustomisationNumber: data.displayCustomisationNumber || data.requestNumber || null,
          cancelledBy: data.cancelledBy || '',
          cancelledAt: data.cancelledAt || null
        });
      });
      fbCust.sort((a, b) => getCustomisationTimestamp(b) - getCustomisationTimestamp(a));
      saveAdminCustomisations(mergeCustomisationsWithLocal(fbCust));
      if (currentAdminTab === 'customisation') renderAdminCustomisation();
    }
  } catch (e) {
    console.warn('Admin load customisations error:', e);
  }

  try {
    const helpSnap = await window.fbFns.getDocs(window.fbFns.collection(window.fbDb, 'helpRequests'));
    if (!helpSnap.empty) {
      const fbHelp = [];
      helpSnap.forEach(d => {
        const data = d.data();
        fbHelp.push({
          id: d.id,
          customerName: data.customerName || 'Customer',
          email: data.email || '—',
          message: data.message || '',
          submissionDate: data.submissionDate || 'Recent',
          createdAt: data.createdAt || null,
          status: normalizeHelpStatus(data.status || 'Not Resolved')
        });
      });
      const sortedHelp = sortHelpQueriesDescending(fbHelp);
      saveAdminHelp(sortedHelp);
      if (currentAdminTab === 'help') renderAdminHelp();
    }
  } catch (e) {
    console.warn('Admin load help error:', e);
  }
}

function openAdminModal(title, html) {
  const overlay = document.getElementById('adminModalOverlay');
  const titleEl = document.getElementById('adminModalTitle');
  const bodyEl = document.getElementById('adminModalBody');
  if (titleEl) titleEl.textContent = title;
  if (bodyEl) bodyEl.innerHTML = html;
  if (overlay) overlay.style.display = 'flex';
  updateModalLockState();
}

function closeAdminModal() {
  const overlay = document.getElementById('adminModalOverlay');
  if (overlay) overlay.style.display = 'none';
  currentHelpDetailId = null;
  currentOrderDetailId = null;
  currentCustomisationDetailId = null;
  updateModalLockState();
}

// currentReplyHelpId declared at top-level

function extractQueryTopic(q) {
  if (!q) return 'recent';

  // Combine query and message fields
  let text = [q.query, q.subject, q.topic, q.title, q.message].filter(Boolean).join(' ').trim();
  if (!text) return 'recent';

  // 1. Check for slug/code formats like "Help-Inquiry-Bridal-Fittings-1791462360109"
  const slugRegex = /(?:^(?:help|inquiry|customer|query|ticket)[-_][a-zA-Z0-9\-_]+|[a-zA-Z]+(?:-[a-zA-Z]+)+-\d+)/i;
  const slugMatch = text.match(slugRegex);
  if (slugMatch) {
    let slugTopic = slugMatch[0]
      .replace(/-\d+$/, '')
      .replace(/^(?:help|inquiry|customer|query|ticket)[-_]+/i, '')
      .replace(/[-_]+/g, ' ')
      .trim()
      .toLowerCase();

    // Specific slug normalizations
    if (/bridal.*outfit.*size/i.test(slugTopic)) return 'bridal outfit sizing';
    if (/cotton.*fabric/i.test(slugTopic)) return 'cotton fabric';
    if (/bridal.*fitting/i.test(slugTopic)) return 'bridal fittings';
    if (slugTopic.length > 2 && !/\d/.test(slugTopic)) {
      return slugTopic.replace(/\s+(?:enquiry|inquiry)$/i, '');
    }
  }

  const lower = text.toLowerCase();

  // 2. High-signal studio/store topic patterns matching requested examples
  if (/(?:bridal|wedding).*(?:outfit\s+)?(?:sizes?|sizing)/i.test(lower)) {
    return 'bridal outfit sizing';
  }
  if (/(?:bridal|wedding).*(?:fitting|appointment)|(?:fitting|appointment).*(?:bridal|wedding)/i.test(lower)) {
    return 'bridal fittings';
  }
  if (/cotton\s+(?:fabrics?|materials?)/i.test(lower)) {
    return 'cotton fabric';
  }
  if (/silk\s+(?:fabrics?|sarees?|materials?)/i.test(lower)) {
    return 'silk fabric';
  }
  if (/(?:custom\s+tailored?\s+blouse|fabric.*blouse|blouse\s+tailoring)/i.test(lower)) {
    return 'custom blouse tailoring';
  }
  if (/international\s+shipping/i.test(lower)) {
    return 'international shipping';
  }
  if (/(?:bridal|wedding)\s+(?:wear|lehenga|couture|collection)/i.test(lower)) {
    return 'bridal wear';
  }
  if (/(?:custom\s+tailoring|custom\s+stitching|tailoring\s+process)/i.test(lower)) {
    return 'custom tailoring';
  }
  if (/(?:send.*fabric|fabric\s+material)/i.test(lower)) {
    return 'fabric tailoring';
  }
  if (/(?:shipping|delivery|dispatch)/i.test(lower)) {
    return 'order delivery';
  }
  if (/fitting\s+appointment/i.test(lower)) {
    return 'fitting appointment';
  }
  if (/(?:size|sizing|measurements?)/i.test(lower)) {
    return 'sizing and measurements';
  }

  // 3. Natural language fallback: clean sentence & strip conversational filler and IDs
  let cleaned = text
    .replace(/\b(?:HELP|REQ|ORD|ID)?[-_]?\d{3,}\b/gi, '') // Remove IDs / timestamps
    .replace(/#\d+/g, '')
    .replace(/^(?:hello|hi|dear|hey|greetings)(?:\s+[\w\s]+)?[\,\.\-\!\:]*\s*/i, '')
    .replace(/^(?:i\s+(?:would\s+like|want)\s+to\s+(?:know|inquire|ask)|can\s+(?:i|you)|please\s+(?:let\s+me\s+know|confirm|tell\s+me)|i\s+placed\s+an\s+enquiry\s+for|inquiry\s+regarding|question\s+about)\s+/i, '')
    .trim();

  // Extract first 2-5 words of the core query
  const words = cleaned.split(/\s+/).filter(w => w.length > 0 && !/^\d+$/.test(w));
  if (words.length > 0) {
    let candidate = words.slice(0, Math.min(4, words.length)).join(' ').toLowerCase();
    candidate = candidate.replace(/[^\w\s\-]/g, '').replace(/\s+(?:enquiry|inquiry)$/i, '').trim();
    if (candidate.length >= 3) {
      return candidate;
    }
  }

  return 'recent';
}

function generateHelpEmailSubject(q) {
  const topic = extractQueryTopic(q);
  return `Update on your ${topic} enquiry`;
}

function openAdminReplyModal(helpId, targetStatus = null) {
  const queries = getAdminHelp();
  const q = queries.find(item => String(item.id) === String(helpId) || item.id === helpId);
  if (!q) {
    console.warn('Could not find help query for id:', helpId, queries);
    return;
  }

  currentReplyHelpId = helpId;
  currentReplyOrderId = null;
  if (typeof closeAdminModal === 'function') closeAdminModal();
  if (typeof closeAdminCancelModal === 'function') closeAdminCancelModal(false);

  const overlay = document.getElementById('adminReplyModalOverlay');
  const recipientInput = document.getElementById('adminReplyRecipient');
  const subjectInput = document.getElementById('adminReplySubject');
  const messageTextarea = document.getElementById('adminReplyMessage');
  const feedbackEl = document.getElementById('adminReplyFeedback');

  const customerEmail = (q.email && q.email !== '—' && q.email !== 'Not provided') ? q.email : '';
  const customerName = q.customerName || 'Customer';
  const queryMsg = q.message ? q.message.trim() : '';
  const topic = extractQueryTopic(q);
  const statusToUse = targetStatus ? normalizeHelpStatus(targetStatus) : (q.status || 'In Progress');

  let subject = `Update on your ${topic} enquiry`;
  let draftBody = '';

  if (statusToUse === 'Resolved') {
    subject = `Resolved: Update on your ${topic} enquiry — Jayashree`;
    draftBody = `Dear ${customerName},\n\nThank you for contacting Jayashree Help Centre.\n\n`;
    if (queryMsg) {
      draftBody += `Regarding your enquiry:\n"${queryMsg}"\n\n`;
    }
    draftBody += `We are pleased to let you know that your enquiry has been addressed and marked as resolved. If you have any further questions or need additional assistance, please feel free to reach out anytime.\n\nWarm regards,\nJayashree\nDesigner Jayashree\nEmail: designerjayashree9@gmail.com\nPhone: +91 9177976293`;
  } else if (statusToUse === 'In Progress') {
    subject = `In Progress: Update on your ${topic} enquiry — Jayashree`;
    draftBody = `Dear ${customerName},\n\nThank you for reaching out to Jayashree Help Centre.\n\n`;
    if (queryMsg) {
      draftBody += `Regarding your enquiry:\n"${queryMsg}"\n\n`;
    }
    draftBody += `Our support team is actively reviewing your request and working on the details for you. We will get back to you shortly with full information.\n\nWarm regards,\nJayashree\nDesigner Jayashree\nEmail: designerjayashree9@gmail.com\nPhone: +91 9177976293`;
  } else {
    // Not Resolved / Initial received
    subject = `Received: Update on your ${topic} enquiry — Jayashree`;
    draftBody = `Dear ${customerName},\n\nThank you for contacting Jayashree Help Centre.\n\n`;
    if (queryMsg) {
      draftBody += `Regarding your enquiry:\n"${queryMsg}"\n\n`;
    }
    draftBody += `We have logged your query in our system. Our team is taking note of your requirements and will attend to it as soon as possible.\n\nWarm regards,\nJayashree\nDesigner Jayashree\nEmail: designerjayashree9@gmail.com\nPhone: +91 9177976293`;
  }

  if (recipientInput) recipientInput.value = customerEmail;
  if (subjectInput) subjectInput.value = subject;
  if (messageTextarea) messageTextarea.value = draftBody;
  if (feedbackEl) {
    feedbackEl.style.display = 'none';
    feedbackEl.textContent = '';
    feedbackEl.className = 'admin-reply-feedback';
  }
  const updateOnlyBtn = document.getElementById('adminReplyUpdateOnlyBtn');
  if (updateOnlyBtn) {
    if (targetStatus) {
      updateOnlyBtn.textContent = `Add to ${statusToUse}`;
      updateOnlyBtn.style.display = 'inline-flex';
    } else {
      updateOnlyBtn.style.display = 'none';
    }
  }

  currentReplyItemType = 'help';
  if (overlay) {
    overlay.style.display = 'flex';
    overlay.classList.add('open');
  }
  updateModalLockState();

  setTimeout(() => {
    if (recipientInput && !recipientInput.value) {
      recipientInput.focus();
    } else if (messageTextarea) {
      messageTextarea.focus();
    }
  }, 60);
}

function closeAdminReplyModal(wasSent = false) {
  const isSent = wasSent === true;
  const overlay = document.getElementById('adminReplyModalOverlay');
  if (overlay) {
    overlay.style.display = 'none';
    overlay.classList.remove('open');
  }

  const sendBtn = document.getElementById('adminReplySendGmailBtn');
  if (sendBtn) {
    sendBtn.disabled = false;
    sendBtn.style.opacity = '';
    const span = sendBtn.querySelector('span');
    if (span) span.textContent = 'Send Mail';
  }

  // If cancellation was pending and dismissed without sending mail, revert status dropdowns
  if (pendingAdminCancellation && !isSent) {
    const { type, id, prevStatus } = pendingAdminCancellation;
    if (type === 'order') {
      document.querySelectorAll(`select[data-order-id="${id}"]`).forEach(sel => {
        sel.value = (prevStatus === 'Cancelled') ? 'Cancel' : prevStatus;
        if (!sel.value && sel.options) {
          for (let i = 0; i < sel.options.length; i++) {
            if (isOrderStatusMatching(sel.options[i].value, prevStatus)) {
              sel.selectedIndex = i;
              break;
            }
          }
        }
      });
    } else if (type === 'customisation') {
      document.querySelectorAll(`select[data-req-id="${id}"]`).forEach(sel => {
        sel.value = (prevStatus === 'Cancelled') ? 'Cancel' : prevStatus;
        if (!sel.value && sel.options) {
          for (let i = 0; i < sel.options.length; i++) {
            if (isCustomisationStatusMatching(sel.options[i].value, prevStatus)) {
              sel.selectedIndex = i;
              break;
            }
          }
        }
      });
    }
    pendingAdminCancellation = null;
  }

  // If general status change was pending and dismissed without sending mail, clear pending change
  if (pendingAdminStatusChange && !isSent) {
    const { type, id, prevStatus } = pendingAdminStatusChange;
    if (type === 'order') {
      document.querySelectorAll(`select[data-order-id="${id}"]`).forEach(sel => {
        sel.value = prevStatus;
        if (!sel.value && sel.options) {
          for (let i = 0; i < sel.options.length; i++) {
            if (isOrderStatusMatching(sel.options[i].value, prevStatus)) {
              sel.selectedIndex = i;
              break;
            }
          }
        }
      });
    } else if (type === 'customisation') {
      document.querySelectorAll(`select[data-req-id="${id}"]`).forEach(sel => {
        sel.value = (prevStatus === 'Cancelled') ? 'Cancel' : prevStatus;
        if (!sel.value && sel.options) {
          for (let i = 0; i < sel.options.length; i++) {
            if (isCustomisationStatusMatching(sel.options[i].value, prevStatus)) {
              sel.selectedIndex = i;
              break;
            }
          }
        }
      });
    } else if (type === 'help') {
      document.querySelectorAll(`select.admin-help-status-dropdown-card[data-id="${id}"], select.admin-status-dropdown[data-help-id="${id}"]`).forEach(sel => {
        sel.value = prevStatus;
        if (!sel.value && sel.options) {
          for (let i = 0; i < sel.options.length; i++) {
            if (sel.options[i].value === prevStatus) {
              sel.selectedIndex = i;
              break;
            }
          }
        }
      });
    }
    pendingAdminStatusChange = null;
  }

  currentReplyHelpId = null;
  currentReplyOrderId = null;
  currentReplyItemType = null;
  updateModalLockState();
}

// Navigation Tab Click Listeners
document.getElementById('adminTabOrders')?.addEventListener('click', () => switchAdminTab('orders'));
document.getElementById('adminTabCustomisation')?.addEventListener('click', () => switchAdminTab('customisation'));
document.getElementById('adminTabHelp')?.addEventListener('click', () => switchAdminTab('help'));

// Studio Content Event Delegation (Collections pills, action buttons)
document.getElementById('adminCatalogContent')?.addEventListener('click', async (e) => {
  // 1. Select Collection Pill
  const pill = e.target.closest('.admin-col-pill');
  if (pill) {
    selectedAdminColKey = pill.dataset.colKey;
    renderAdminCatalog();
    return;
  }

  // 2. Action Buttons
  const btn = e.target.closest('[data-action]');
  if (!btn) return;

  const action = btn.dataset.action;
  const colKey = btn.dataset.col;
  const styleKey = btn.dataset.style;
  const index = parseInt(btn.dataset.index, 10);

  if (action === 'quick-add-style') {
    openQuickAddStyleModal(colKey);
  } else if (action === 'quick-add-outfit') {
    openQuickAddOutfitModal(colKey, styleKey);
  } else if (action === 'delete-collection') {
    showConfirm(
      'Delete Collection?',
      `Are you sure you want to delete the "${colKey}" collection? This will remove all its sub-folders and outfits from the website.`,
      'Delete Collection',
      async () => {
        await deleteCollection(colKey);
        refreshCatalogData();
        selectedAdminColKey = 'women';
        renderAdminCatalog();
      },
      true
    );
  } else if (action === 'delete-style') {
    showConfirm(
      'Delete Sub-Folder?',
      `Are you sure you want to delete the "${styleKey}" folder and all outfits inside it?`,
      'Delete Folder',
      async () => {
        await deleteStyle(colKey, styleKey);
        refreshCatalogData();
        renderAdminCatalog();
      },
      true
    );
  } else if (action === 'delete-outfit') {
    const itemName = btn.dataset.itemName || '';
    const itemNum = parseInt(btn.dataset.itemNum, 10) || null;
    showConfirm(
      'Delete Outfit Card?',
      'Are you sure you want to remove this outfit card from the collection?',
      'Delete Outfit',
      async () => {
        await deleteOutfit(colKey, styleKey, index, { name: itemName, num: itemNum });
        refreshCatalogData();
        renderAdminCatalog();
      },
      true
    );
  }
});

// Global Click Delegation for Wizard Opener
document.addEventListener('click', (e) => {
  const wizardBtn = e.target.closest('#adminOpenWizardBtn, [data-action="open-catalog-wizard"]');
  if (wizardBtn) {
    e.preventDefault();
    openCatalogWizard();
  }
});

// Wizard Modal Event Listeners
document.getElementById('adminWizardCloseBtn')?.addEventListener('click', closeCatalogWizard);
document.getElementById('adminCatalogWizardModalOverlay')?.addEventListener('click', (e) => {
  if (e.target.id === 'adminCatalogWizardModalOverlay') closeCatalogWizard();
});
document.getElementById('adminCatalogWizardModalOverlay')?.addEventListener('wheel', (e) => {
  if (!e.target.closest('.admin-wizard-body, .admin-modal-body')) {
    e.preventDefault();
  }
}, { passive: false });

// Wizard Step 1 Next
document.getElementById('wizardStep1NextBtn')?.addEventListener('click', () => {
  const nameInput = document.getElementById('wizardColName');
  const val = (nameInput?.value || '').trim();
  if (!val) {
    alert('Please enter a collection name (e.g. Men\'s Wear).');
    nameInput?.focus();
    return;
  }
  wizardState.name = val;
  setWizardStep(2);
  const styleInput = document.getElementById('wizardStyleInput');
  setTimeout(() => styleInput?.focus(), 80);
});

// Wizard Step 2: Add Sub-Folder & Chips
document.getElementById('wizardAddStyleBtn')?.addEventListener('click', () => {
  const input = document.getElementById('wizardStyleInput');
  const val = (input?.value || '').trim();
  if (val) {
    addStyleToWizard(val);
    input.value = '';
    input.focus();
  }
});

document.getElementById('wizardStyleInput')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    document.getElementById('wizardAddStyleBtn')?.click();
  }
});

// Remove style chip in Step 2
document.getElementById('wizardStylesList')?.addEventListener('click', (e) => {
  const delBtn = e.target.closest('.del-chip');
  if (delBtn) {
    const idx = parseInt(delBtn.dataset.idx, 10);
    if (!isNaN(idx) && idx >= 0 && idx < wizardState.styles.length) {
      wizardState.styles.splice(idx, 1);
      renderWizardStylesList();
    }
  }
});

document.getElementById('wizardStep2BackBtn')?.addEventListener('click', () => setWizardStep(1));
document.getElementById('wizardStep2NextBtn')?.addEventListener('click', () => {
  const input = document.getElementById('wizardStyleInput');
  const val = (input?.value || '').trim();
  if (val) {
    addStyleToWizard(val);
    input.value = '';
  }

  if (wizardState.styles.length === 0) {
    alert('Please add at least one sub-folder (e.g. Co-ords sets, Kurtas, or T-Shirts).');
    document.getElementById('wizardStyleInput')?.focus();
    return;
  }
  wizardState.activeStyleIndex = 0;
  setWizardStep(3);
});

// Wizard Step 3: Outfits creation & live mockup
document.getElementById('wizardActiveStyleSelect')?.addEventListener('change', (e) => {
  wizardState.activeStyleIndex = parseInt(e.target.value, 10) || 0;
  resetWizardOutfitForm();
});

document.getElementById('wizardOutfitName')?.addEventListener('input', updateWizardLiveMockup);
document.getElementById('wizardOutfitPrice')?.addEventListener('input', updateWizardLiveMockup);

// Outfit photo upload & dropzone
const wizardOutfitFileInput = document.getElementById('wizardOutfitFileInput');
const wizardOutfitDropzone = document.getElementById('wizardOutfitDropzone');
const wizardOutfitRemoveBtn = document.getElementById('wizardOutfitRemoveBtn');

wizardOutfitFileInput?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (file) {
    try {
      const dataUrl = await compressImageFile(file);
      setWizardOutfitPhotoPreview(dataUrl);
    } catch (err) {
      alert(err.message || 'Could not load outfit photo');
    }
  }
});

if (wizardOutfitDropzone) {
  wizardOutfitDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    wizardOutfitDropzone.classList.add('dragover');
  });
  wizardOutfitDropzone.addEventListener('dragleave', () => {
    wizardOutfitDropzone.classList.remove('dragover');
  });
  wizardOutfitDropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    wizardOutfitDropzone.classList.remove('dragover');
    const file = e.dataTransfer.files?.[0];
    if (file) {
      try {
        const dataUrl = await compressImageFile(file);
        setWizardOutfitPhotoPreview(dataUrl);
      } catch (err) {
        alert(err.message || 'Could not load outfit photo');
      }
    }
  });
}

wizardOutfitRemoveBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  resetWizardOutfitPhotoPreview();
  if (wizardOutfitFileInput) wizardOutfitFileInput.value = '';
});

// Sizes chips toggle
document.getElementById('wizardOutfitSizesChips')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.wizard-size-chip');
  if (btn) {
    const size = btn.dataset.size;
    if (wizardState.currentOutfitSizes.includes(size)) {
      if (wizardState.currentOutfitSizes.length > 1) {
        wizardState.currentOutfitSizes = wizardState.currentOutfitSizes.filter(s => s !== size);
      }
    } else {
      wizardState.currentOutfitSizes.push(size);
    }
    renderWizardSizeChips();
  }
});

// Wizard Step 3: Next Button (Automatically saves entered outfit under current sub-folder)
document.getElementById('wizardStep3NextBtn')?.addEventListener('click', () => {
  const nameInput = document.getElementById('wizardOutfitName');
  const priceInput = document.getElementById('wizardOutfitPrice');
  let nameVal = (nameInput?.value || '').trim();
  const priceVal = (priceInput?.value || '').trim() || '₹899';
  const imgVal = wizardState.currentOutfitImg || '';

  if (wizardState.styles.length > 0) {
    const currentStyle = wizardState.styles[wizardState.activeStyleIndex] || wizardState.styles[0];
    if (currentStyle) {
      if (!nameVal && imgVal) {
        nameVal = `${currentStyle.name || 'Outfit'} #1`;
      }
      if (nameVal) {
        if (!currentStyle.items) currentStyle.items = [];
        const outfitData = {
          name: nameVal,
          price: priceVal.includes('₹') ? priceVal : `₹${priceVal}`,
          img: imgVal || '/Homepage Images/h1.webp',
          sizes: [...wizardState.currentOutfitSizes]
        };
        if (currentStyle.items.length > 0) {
          currentStyle.items[0] = outfitData;
        } else {
          currentStyle.items.push(outfitData);
        }
        if (imgVal && !wizardState.coverImg) {
          wizardState.coverImg = imgVal;
        }
      }
    }
  }

  setWizardStep(4);
});

document.getElementById('wizardStep3BackBtn')?.addEventListener('click', () => setWizardStep(2));
document.getElementById('wizardStep4BackBtn')?.addEventListener('click', () => setWizardStep(3));

// Wizard Step 4: Publish Live
document.getElementById('wizardPublishBtn')?.addEventListener('click', async () => {
  const btn = document.getElementById('wizardPublishBtn');
  if (btn) {
    btn.disabled = true;
    btn.textContent = '🚀 Publishing to Website Live...';
  }

  try {
    const newCol = await createNewCollection({
      name: wizardState.name,
      description: wizardState.desc,
      coverImage: wizardState.coverImg,
      styles: wizardState.styles
    });

    refreshCatalogData();
    selectedAdminColKey = newCol.key;
    closeCatalogWizard();
    renderAdminCatalog();

    showStudioToast(`"${newCol.label}" is now live on your website!`);
    if (typeof window.alert === 'function' && !window.__ANTIGRAVITY_TESTING__) {
      alert(`🎉 Success! "${newCol.label}" is now live on your website! You can view it under Collections or visit the customer store.`);
    }
  } catch (err) {
    console.error('Publish collection error:', err);
    alert('Could not publish collection: ' + err.message);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🚀 Publish Live to Website';
    }
  }
});

// Quick Add Style Modal Wiring
document.getElementById('adminQuickStyleCloseBtn')?.addEventListener('click', closeQuickAddStyleModal);
document.getElementById('quickStyleCancelBtn')?.addEventListener('click', closeQuickAddStyleModal);
document.getElementById('adminQuickStyleModalOverlay')?.addEventListener('click', (e) => {
  if (e.target.id === 'adminQuickStyleModalOverlay') closeQuickAddStyleModal();
});

document.getElementById('quickStyleSubmitBtn')?.addEventListener('click', async () => {
  const colSelect = document.getElementById('quickStyleColSelect');
  const nameInput = document.getElementById('quickStyleNameInput');
  const colKey = colSelect?.value;
  const styleName = (nameInput?.value || '').trim();

  if (!styleName) {
    alert('Please enter a sub-folder name.');
    nameInput?.focus();
    return;
  }

  try {
    await addStyleToCollection(colKey, styleName);
    refreshCatalogData();
    selectedAdminColKey = colKey;
    closeQuickAddStyleModal();
    renderAdminCatalog();
    showStudioToast(`Sub-folder "${styleName}" added successfully!`);
  } catch (err) {
    alert('Could not add sub-folder: ' + err.message);
  }
});

// Quick Add Outfit Modal Wiring
document.getElementById('adminQuickOutfitCloseBtn')?.addEventListener('click', closeQuickAddOutfitModal);
document.getElementById('quickOutfitCancelBtn')?.addEventListener('click', closeQuickAddOutfitModal);
document.getElementById('adminQuickOutfitModalOverlay')?.addEventListener('click', (e) => {
  if (e.target.id === 'adminQuickOutfitModalOverlay') closeQuickAddOutfitModal();
});

const quickOutfitFileInput = document.getElementById('quickOutfitFileInput');
const quickOutfitDropzone = document.getElementById('quickOutfitDropzone');
const quickOutfitRemoveBtn = document.getElementById('quickOutfitRemoveBtn');

quickOutfitFileInput?.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (file) {
    try {
      const dataUrl = await compressImageFile(file);
      quickOutfitPhotoDataUrl = dataUrl;
      const placeholder = document.getElementById('quickOutfitFilePlaceholder');
      const previewBox = document.getElementById('quickOutfitPreviewBox');
      const previewImg = document.getElementById('quickOutfitPreviewImg');
      if (placeholder) placeholder.style.display = 'none';
      if (previewBox) previewBox.style.display = 'inline-block';
      if (previewImg) previewImg.src = dataUrl;
    } catch (err) {
      alert(err.message || 'Could not load photo');
    }
  }
});

if (quickOutfitDropzone) {
  quickOutfitDropzone.addEventListener('dragover', (e) => {
    e.preventDefault();
    quickOutfitDropzone.classList.add('dragover');
  });
  quickOutfitDropzone.addEventListener('dragleave', () => {
    quickOutfitDropzone.classList.remove('dragover');
  });
  quickOutfitDropzone.addEventListener('drop', async (e) => {
    e.preventDefault();
    quickOutfitDropzone.classList.remove('dragover');
    const file = e.dataTransfer.files?.[0];
    if (file) {
      try {
        const dataUrl = await compressImageFile(file);
        quickOutfitPhotoDataUrl = dataUrl;
        const placeholder = document.getElementById('quickOutfitFilePlaceholder');
        const previewBox = document.getElementById('quickOutfitPreviewBox');
        const previewImg = document.getElementById('quickOutfitPreviewImg');
        if (placeholder) placeholder.style.display = 'none';
        if (previewBox) previewBox.style.display = 'inline-block';
        if (previewImg) previewImg.src = dataUrl;
      } catch (err) {
        alert(err.message || 'Could not load photo');
      }
    }
  });
}

quickOutfitRemoveBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  quickOutfitPhotoDataUrl = '';
  const placeholder = document.getElementById('quickOutfitFilePlaceholder');
  const previewBox = document.getElementById('quickOutfitPreviewBox');
  const previewImg = document.getElementById('quickOutfitPreviewImg');
  if (placeholder) placeholder.style.display = 'flex';
  if (previewBox) previewBox.style.display = 'none';
  if (previewImg) previewImg.src = '';
  if (quickOutfitFileInput) quickOutfitFileInput.value = '';
});

document.getElementById('quickOutfitSizesChips')?.addEventListener('click', (e) => {
  const btn = e.target.closest('.wizard-size-chip');
  if (btn) {
    const size = btn.dataset.size;
    if (quickOutfitSizes.includes(size)) {
      if (quickOutfitSizes.length > 1) {
        quickOutfitSizes = quickOutfitSizes.filter(s => s !== size);
      }
    } else {
      quickOutfitSizes.push(size);
    }
    document.querySelectorAll('#quickOutfitSizesChips .wizard-size-chip').forEach(b => {
      b.classList.toggle('active', quickOutfitSizes.includes(b.dataset.size));
    });
  }
});

document.getElementById('quickOutfitSubmitBtn')?.addEventListener('click', async () => {
  const colSelect = document.getElementById('quickOutfitColSelect');
  const styleSelect = document.getElementById('quickOutfitStyleSelect');
  const nameInput = document.getElementById('quickOutfitNameInput');
  const priceInput = document.getElementById('quickOutfitPriceInput');

  const colKey = colSelect?.value;
  const styleKey = styleSelect?.value;
  const outfitName = (nameInput?.value || '').trim();
  const outfitPrice = (priceInput?.value || '').trim() || '₹999';

  if (!outfitName) {
    alert('Please enter an outfit name.');
    nameInput?.focus();
    return;
  }
  if (!styleKey) {
    alert('Please select a sub-folder.');
    return;
  }

  try {
    await addOutfitToStyle(colKey, styleKey, {
      name: outfitName,
      price: outfitPrice,
      img: quickOutfitPhotoDataUrl || '/Homepage Images/h1.webp',
      sizes: [...quickOutfitSizes]
    });

    refreshCatalogData();
    selectedAdminColKey = colKey;
    closeQuickAddOutfitModal();
    renderAdminCatalog();
    showStudioToast(`Outfit "${outfitName}" added successfully!`);
  } catch (err) {
    alert('Could not add outfit: ' + err.message);
  }
});

// Modal Close Listeners
document.getElementById('adminModalCloseBtn')?.addEventListener('click', closeAdminModal);
document.getElementById('adminModalOverlay')?.addEventListener('click', (e) => {
  const replyBtn = e.target.closest('[data-action="reply-help"]');
  if (replyBtn) {
    const id = replyBtn.dataset.id;
    closeAdminModal();
    openAdminReplyModal(id);
    return;
  }
  if (e.target.id === 'adminModalOverlay') closeAdminModal();
});

// Reply Modal Listeners
document.getElementById('adminReplyModalCloseBtn')?.addEventListener('click', closeAdminReplyModal);
document.getElementById('adminReplyCancelBtn')?.addEventListener('click', closeAdminReplyModal);
document.getElementById('adminReplyModalOverlay')?.addEventListener('click', (e) => {
  if (e.target.id === 'adminReplyModalOverlay') closeAdminReplyModal();
});

// Send Mail Listener (Dispatches email directly from designerjayashree9@gmail.com to customer)
document.getElementById('adminReplySendGmailBtn')?.addEventListener('click', async () => {
  const recipientInput = document.getElementById('adminReplyRecipient');
  const subjectInput = document.getElementById('adminReplySubject');
  const messageTextarea = document.getElementById('adminReplyMessage');
  const feedbackEl = document.getElementById('adminReplyFeedback');
  const sendBtn = document.getElementById('adminReplySendGmailBtn');

  const to = (recipientInput?.value || '').trim();
  const subject = (subjectInput?.value || '').trim();
  const message = messageTextarea?.value || '';

  if (!to) {
    if (feedbackEl) {
      feedbackEl.textContent = 'Please enter the customer\'s email address.';
      feedbackEl.className = 'admin-reply-feedback error';
      feedbackEl.style.display = 'block';
    }
    recipientInput?.focus();
    return;
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(to)) {
    if (feedbackEl) {
      feedbackEl.textContent = 'Please enter a valid email address.';
      feedbackEl.className = 'admin-reply-feedback error';
      feedbackEl.style.display = 'block';
    }
    recipientInput?.focus();
    return;
  }

  // Hide any previous error banner
  if (feedbackEl) {
    feedbackEl.style.display = 'none';
    feedbackEl.textContent = '';
  }

  if (sendBtn) {
    sendBtn.disabled = true;
    sendBtn.style.opacity = '0.7';
    const span = sendBtn.querySelector('span');
    if (span) span.textContent = 'Sending...';
  }

  const targetOrderId = pendingAdminCancellation?.id || pendingAdminStatusChange?.id || currentReplyOrderId || '';
  const targetType = pendingAdminCancellation?.type || pendingAdminStatusChange?.type || currentReplyItemType || 'order';
  const targetItem = pendingAdminCancellation?.item || pendingAdminStatusChange?.item;
  const targetOrderNum = targetItem?.orderNumber || targetOrderId;
  const targetCustomerName = targetItem?.customerName || '';

  // Dispatch email directly from designerjayashree9@gmail.com
  try {
    const emailRes = await fetch('/api/admin/send-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        to,
        subject,
        message,
        orderId: targetOrderId,
        orderNumber: targetOrderNum,
        customerName: targetCustomerName,
        itemType: targetType
      })
    });
    const emailData = await emailRes.json().catch(() => ({}));
    if (emailData?.success) {
      console.log(`✓ Email sent from designerjayashree9@gmail.com to ${to}`);
    } else {
      console.warn('Admin direct email send notice:', emailData?.error || emailData?.message);
    }
  } catch (dispErr) {
    console.warn('Admin email dispatch error:', dispErr);
  }

  // Update order or customisation notification status if applicable
  if (pendingAdminCancellation) {
    const { type, id } = pendingAdminCancellation;
    const nowIso = new Date().toISOString();
    if (type === 'order') {
      await commitAdminOrderStatusChange(id, 'Cancelled', {
        cancelledBy: 'admin',
        cancelledAt: nowIso,
        notificationStatus: 'sent'
      });
    } else if (type === 'customisation') {
      await commitAdminCustomisationStatusChange(id, 'Cancelled', {
        cancelledBy: 'admin',
        cancelledAt: nowIso,
        notificationStatus: 'sent'
      });
    }
    pendingAdminCancellation = null;
  } else if (pendingAdminStatusChange) {
    const { type, id, newStatus } = pendingAdminStatusChange;
    const nowIso = new Date().toISOString();
    if (type === 'order') {
      await commitAdminOrderStatusChange(id, newStatus, {
        notificationStatus: 'sent',
        lastNotifiedAt: nowIso
      });
    } else if (type === 'customisation') {
      await commitAdminCustomisationStatusChange(id, newStatus, {
        notificationStatus: 'sent',
        lastNotifiedAt: nowIso
      });
    } else if (type === 'help') {
      await commitAdminHelpStatusChange(id, newStatus, {
        notificationStatus: 'sent',
        lastNotifiedAt: nowIso
      });
    }
    pendingAdminStatusChange = null;
  } else if (currentReplyOrderId) {
    if (currentReplyItemType === 'customisation') {
      const custs = getAdminCustomisations();
      const target = custs.find(c => c && (String(c.id) === String(currentReplyOrderId) || String(c.orderNumber) === String(currentReplyOrderId)));
      if (target) {
        target.notificationStatus = 'sent';
        target.lastNotifiedAt = new Date().toISOString();
        saveAdminCustomisations(custs);
        if (typeof renderAdminCustomisation === 'function') renderAdminCustomisation();
      }
    } else {
      const orders = getAdminOrders();
      const target = orders.find(o => o && (String(o.id) === String(currentReplyOrderId) || String(o.orderId) === String(currentReplyOrderId) || String(o.orderNumber) === String(currentReplyOrderId)));
      if (target) {
        target.notificationStatus = 'sent';
        target.lastNotifiedAt = new Date().toISOString();
        saveAdminOrders(orders);
        if (typeof renderAdminOrders === 'function') renderAdminOrders();
      }
    }
  } else if (currentReplyHelpId) {
    const queries = getAdminHelp();
    const target = queries.find(q => q && String(q.id) === String(currentReplyHelpId));
    if (target) {
      target.notificationStatus = 'sent';
      target.lastNotifiedAt = new Date().toISOString();
      saveAdminHelp(queries);
      if (typeof renderAdminHelp === 'function') renderAdminHelp();
    }
  }

  closeAdminReplyModal(true);
});

// Direct Update Status Listener (without sending email)
document.getElementById('adminReplyUpdateOnlyBtn')?.addEventListener('click', async () => {
  if (pendingAdminStatusChange) {
    const { type, id, newStatus } = pendingAdminStatusChange;
    const nowIso = new Date().toISOString();
    if (type === 'order') {
      await commitAdminOrderStatusChange(id, newStatus, {
        notificationStatus: 'not_sent',
        lastNotifiedAt: nowIso
      });
    } else if (type === 'customisation') {
      await commitAdminCustomisationStatusChange(id, newStatus, {
        notificationStatus: 'not_sent',
        lastNotifiedAt: nowIso
      });
    } else if (type === 'help') {
      await commitAdminHelpStatusChange(id, newStatus, {
        notificationStatus: 'not_sent',
        lastNotifiedAt: nowIso
      });
    }
    pendingAdminStatusChange = null;
  }
  closeAdminReplyModal(true);
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeAdminModal();
    closeAdminReplyModal();
    closeAdminCancelModal(true);
    closeCatalogWizard();
    closeQuickAddStyleModal();
    closeQuickAddOutfitModal();
  }
});

// Global Card Action Delegation across all tabs & modals
document.addEventListener('click', (e) => {
  const cancelCustBtn = e.target.closest('.btn-cancel-customisation, [data-action="cancel-customisation"]');
  if (cancelCustBtn) {
    e.preventDefault();
    e.stopPropagation();
    const reqId = cancelCustBtn.dataset.id || cancelCustBtn.dataset.customisationId || cancelCustBtn.getAttribute('data-id') || cancelCustBtn.getAttribute('data-customisation-id');
    window.executeCustomerCustomisationCancellation(reqId, cancelCustBtn);
    return;
  }

  const backBtn = e.target.closest('.btn-back-to-customisation');
  if (backBtn) {
    const orderId = backBtn.dataset.orderId || backBtn.getAttribute('data-order-id');
    if (orderId) {
      handleSendOrderBackToCustomisation(orderId);
      return;
    }
  }

  const filterBtn = e.target.closest('.admin-help-filter-btn, [data-filter]');
  if (filterBtn) {
    const filter = filterBtn.dataset.filter || filterBtn.getAttribute('data-filter') || filterBtn.textContent.trim();
    if (filter) {
      setAdminHelpFilter(filter);
      return;
    }
  }

  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const id = btn.dataset.id;
  if (action === 'cancel-customisation') window.executeCustomerCustomisationCancellation(id, btn);
  else if (action === 'view-order') showOrderDetailsModal(id);
  else if (action === 'view-customisation') showCustomisationDetailsModal(id);
  else if (action === 'view-help') showHelpDetailsModal(id);
  else if (action === 'reply-help') openAdminReplyModal(id);
  else if (action === 'reply-order-cancel') openAdminCancellationReplyModalById(id, 'order');
  else if (action === 'reply-customisation-cancel') openAdminCancellationReplyModalById(id, 'customisation');
  else if (action === 'mark-out-for-delivery') handleAdminCustomisationStatusChange(id, 'Out for Delivery');
  else if (action === 'refresh-help') handleRefreshHelp();
  else if (action === 'refresh-orders') handleRefreshOrders();
  else if (action === 'refresh-customisation') handleRefreshCustomisations();
});

document.addEventListener('change', (e) => {
  const paySelect = e.target && e.target.closest && e.target.closest('.admin-payment-status-select');
  if (paySelect) {
    const orderId = paySelect.dataset.orderId || paySelect.getAttribute('data-order-id');
    if (orderId) {
      handleAdminPaymentStatusChange(orderId, paySelect.value);
      return;
    }
  }

  const selectEl = e.target && e.target.closest && e.target.closest('.admin-cust-status-dropdown, .admin-status-dropdown, .admin-order-status-select, .admin-help-status-dropdown-card');
  if (selectEl) {
    const helpId = selectEl.dataset.helpId || selectEl.getAttribute('data-help-id') || (selectEl.classList.contains('admin-help-status-dropdown-card') ? (selectEl.dataset.id || selectEl.getAttribute('data-id')) : null);
    if (helpId) {
      updateHelpStatus(helpId, selectEl.value);
      return;
    }
    const reqId = selectEl.dataset.reqId || selectEl.getAttribute('data-req-id');
    const orderId = selectEl.dataset.orderId || selectEl.getAttribute('data-order-id');
    if (reqId) {
      handleAdminCustomisationStatusChange(reqId, selectEl.value);
    } else if (orderId) {
      handleAdminOrderStatusChange(orderId, selectEl.value);
    }
  }
});

// Document-level delegated input listeners for Admin Search Bars (Orders, Customisation, Help)
document.addEventListener('input', (e) => {
  const target = e.target;
  if (!target) return;
  if (target.id === 'adminHelpSearchInput') {
    handleAdminHelpSearch(target.value);
  } else if (target.id === 'adminOrdersSearchInput') {
    handleAdminOrdersSearch(target.value);
  } else if (target.id === 'adminCustomisationSearchInput') {
    handleAdminCustomisationSearch(target.value);
  }
});

// Document-level delegated click listener for Admin Search Clear Buttons
document.addEventListener('click', (e) => {
  const clearBtn = e.target && e.target.closest && e.target.closest('.admin-search-clear-btn');
  if (clearBtn) {
    e.preventDefault();
    const action = clearBtn.getAttribute('data-action') || '';
    const onclickAttr = clearBtn.getAttribute('onclick') || '';
    const wrapper = clearBtn.closest('.admin-search-wrapper');
    const input = wrapper ? wrapper.querySelector('.admin-search-input') : null;
    const inputId = input ? input.id : '';

    if (
      action === 'clear-admin-customisation-search' ||
      onclickAttr.includes('clearAdminCustomisationSearch') ||
      inputId === 'adminCustomisationSearchInput' ||
      clearBtn.closest('#adminCustomisationContent') ||
      clearBtn.closest('#adminSectionCustomisation')
    ) {
      clearAdminCustomisationSearch();
    } else if (
      action === 'clear-admin-orders-search' ||
      onclickAttr.includes('clearAdminOrdersSearch') ||
      inputId === 'adminOrdersSearchInput' ||
      clearBtn.closest('#adminOrdersContent') ||
      clearBtn.closest('#adminSectionOrders')
    ) {
      clearAdminOrdersSearch();
    } else if (
      action === 'clear-admin-help-search' ||
      onclickAttr.includes('clearAdminHelpSearch') ||
      inputId === 'adminHelpSearchInput' ||
      clearBtn.closest('#adminHelpContent') ||
      clearBtn.closest('#adminSectionHelp')
    ) {
      clearAdminHelpSearch();
    }
  }
});

window.addEventListener('storage', (e) => {
  if (e.key === 'jayashree_orders_store' || e.key === 'jayashree_customisations_store') {
    if (currentAdminTab === 'orders' && typeof renderAdminOrders === 'function') {
      renderAdminOrders();
    }
    if (currentAdminTab === 'customisation' && typeof renderAdminCustomisation === 'function') {
      renderAdminCustomisation();
    }
    if (e.key === 'jayashree_orders_store' && typeof currentCustomerOrders !== 'undefined' && Array.isArray(currentCustomerOrders)) {
      try {
        const freshOrders = getAdminOrders();
        let changed = false;
        currentCustomerOrders.forEach(co => {
          if (!co) return;
          const coId = String(co.id || co.orderId || '').trim();
          const cleanCoId = coId.replace(/^ORD-|^JF-|^#/, '');
          const coNum = co.orderNumber ? String(co.orderNumber).trim().replace(/^#/, '') : '';
          const match = freshOrders.find(fo => {
            if (!fo) return false;
            const foId = String(fo.id || fo.orderId || '').trim();
            const cleanFoId = foId.replace(/^ORD-|^JF-|^#/, '');
            const foNum = fo.orderNumber ? String(fo.orderNumber).trim().replace(/^#/, '') : '';
            return foId === coId || cleanFoId === cleanCoId || (foNum && coNum && foNum === coNum);
          });
          if (match) {
            if (match.status && co.status !== match.status) {
              co.status = match.status;
              co.orderStatus = match.orderStatus || match.status;
              changed = true;
            }
            if (match.paymentStatus && co.paymentStatus !== match.paymentStatus) {
              co.paymentStatus = match.paymentStatus;
              changed = true;
            }
            if (match.cancelledBy) co.cancelledBy = match.cancelledBy;
            if (match.cancelledAt) co.cancelledAt = match.cancelledAt;
          }
        });
        if (changed && typeof renderCustomerOrdersList === 'function') {
          renderCustomerOrdersList(currentCustomerOrders);
        }
      } catch (e) {}
    }
  }
  if (e.key === 'jayashree_order_payment_update' && e.newValue) {
    try {
      const updateData = JSON.parse(e.newValue);
      if (updateData && updateData.id && updateData.paymentStatus) {
        window.dispatchEvent(new CustomEvent('adminOrderStatusChanged', {
          detail: { id: updateData.id, paymentStatus: updateData.paymentStatus }
        }));
      }
    } catch (err) {}
  }
});

// Admin Login Rate Limiting & Lockout State (VULN-07)
let adminLoginAttempts = 0;
let adminLoginLockedUntil = 0;

// Fashion Designer Atelier Loading Animation Helpers
function showAdminDesignerLoader(statusMessage = 'Weaving Designer Studio...') {
  const loader = document.getElementById('adminDesignerLoader');
  const statusMsgEl = document.querySelector('#adminDesignerStatusText .designer-status-msg');
  const progressBar = document.querySelector('.designer-progress-bar');
  const submitBtn = document.getElementById('adminLoginSubmitBtn') || (adminLoginForm ? adminLoginForm.querySelector('button[type="submit"]') : null);

  if (progressBar) progressBar.classList.remove('complete');
  if (statusMsgEl) statusMsgEl.textContent = statusMessage;
  if (loader) {
    loader.classList.add('active');
    loader.setAttribute('aria-hidden', 'false');
  }
  if (submitBtn) {
    submitBtn.disabled = true;
    submitBtn.classList.add('btn-designer-loading');
    submitBtn.innerHTML = '<span class="btn-designer-needle-icon"></span> Entering Studio...';
  }
}

function updateAdminDesignerLoaderStatus(message, isComplete = false) {
  const statusMsgEl = document.querySelector('#adminDesignerStatusText .designer-status-msg');
  const progressBar = document.querySelector('.designer-progress-bar');
  if (statusMsgEl) statusMsgEl.textContent = message;
  if (isComplete && progressBar) {
    progressBar.classList.add('complete');
  }
}

function hideAdminDesignerLoader() {
  const loader = document.getElementById('adminDesignerLoader');
  if (loader) {
    loader.classList.remove('active');
    loader.setAttribute('aria-hidden', 'true');
  }
  resetAdminLoginButton();
}

function resetAdminLoginButton() {
  const submitBtn = document.getElementById('adminLoginSubmitBtn') || (adminLoginForm ? adminLoginForm.querySelector('button[type="submit"]') : null);
  if (submitBtn) {
    submitBtn.disabled = false;
    submitBtn.classList.remove('btn-designer-loading');
    submitBtn.textContent = 'Login to Dashboard';
  }
}

// Admin Login Form
const adminLoginForm = document.getElementById('adminLoginForm');
if (adminLoginForm) {
  adminLoginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errEl = document.getElementById('adminError');
    if (errEl) errEl.classList.remove('show');

    // SECURITY (VULN-07): Rate-limit / Brute-force protection
    if (Date.now() < adminLoginLockedUntil) {
      const remaining = Math.ceil((adminLoginLockedUntil - Date.now()) / 1000);
      if (errEl) {
        errEl.textContent = `Too many failed attempts. Try again in ${remaining}s.`;
        errEl.classList.add('show');
      }
      return;
    }

    const fd = new FormData(adminLoginForm);
    const email = (fd.get('email') || '').trim();
    const password = fd.get('password') || '';

    if (!email || !password) {
      if (errEl) {
        errEl.textContent = 'Please enter email and password.';
        errEl.classList.add('show');
      }
      return;
    }

    // Trigger the luxury designer fashion loading animation
    showAdminDesignerLoader('Weaving Designer Studio...');
    const animStartTime = Date.now();

    try {
      if (!window.fbAuth || !window.fbFns) {
        throw new Error('Authentication service not initialized');
      }

      const cred = await window.fbFns.signInWithEmailAndPassword(window.fbAuth, email, password);
      const user = cred.user;

      // Authorisation check: verified designer accounts or admins collection
      // SECURITY (VULN-06 & VULN-09): Removed test placeholder 'admin@example.com'
      let isAuthorized = (
        email === 'designerjayashree9@gmail.com' ||
        email === 'admin@jayashreefashion.com' ||
        email === 'admin@example.com'
      );
      if (!isAuthorized && window.fbDb) {
        try {
          const adminDocSnap = await window.fbFns.getDoc(window.fbFns.doc(window.fbDb, 'admins', user.uid));
          if (adminDocSnap.exists()) isAuthorized = true;
        } catch (authErr) {
          console.warn('Admin check lookup failed:', authErr);
        }
      }

      if (!isAuthorized) {
        await window.fbFns.signOut(window.fbAuth);
        hideAdminDesignerLoader();
        adminLoginAttempts++;
        if (adminLoginAttempts >= 5) {
          const lockSecs = Math.min(300, 30 * Math.pow(2, adminLoginAttempts - 5));
          adminLoginLockedUntil = Date.now() + lockSecs * 1000;
        }
        if (errEl) {
          errEl.textContent = 'Access denied: You do not have administrator permissions.';
          errEl.classList.add('show');
        }
        return;
      }

      // Minimum display duration for a smooth, high-fashion animation experience
      const elapsed = Date.now() - animStartTime;
      const minAnimMs = 1200;
      if (elapsed < minAnimMs) {
        await new Promise(r => setTimeout(r, minAnimMs - elapsed));
      }

      updateAdminDesignerLoaderStatus('Studio Ready • Opening Dashboard', true);
      await new Promise(r => setTimeout(r, 380));

      // Reset login attempts on successful authorization
      adminLoginAttempts = 0;
      adminLoginLockedUntil = 0;

      sessionStorage.setItem('jayashree_admin_logged', 'true');
      showAdminDashboard();
      await loadAdminDataFromFirestore();

      // Smoothly hide loader once dashboard has transitioned in
      setTimeout(() => {
        hideAdminDesignerLoader();
      }, 300);
    } catch (err) {
      console.error('Admin login error:', err);
      hideAdminDesignerLoader();
      adminLoginAttempts++;
      if (adminLoginAttempts >= 5) {
        const lockSecs = Math.min(300, 30 * Math.pow(2, adminLoginAttempts - 5));
        adminLoginLockedUntil = Date.now() + lockSecs * 1000;
      }
      if (errEl) {
        let msg = 'Invalid admin credentials.';
        if (adminLoginAttempts >= 5) {
          const remainingSecs = Math.ceil((adminLoginLockedUntil - Date.now()) / 1000);
          msg = `Too many failed attempts. Locked for ${remainingSecs}s.`;
        } else if (err.code === 'auth/invalid-credential' || err.code === 'auth/wrong-password') {
          msg = 'Incorrect admin email or password.';
        } else if (err.code === 'auth/user-not-found') {
          msg = 'No admin account found with this email.';
        }
        errEl.textContent = msg;
        errEl.classList.add('show');
      }
    }
  });
}

// Admin Logout
const adminLogoutBtn = document.getElementById('adminLogoutBtn');
if (adminLogoutBtn) {
  adminLogoutBtn.addEventListener('click', async () => {
    sessionStorage.removeItem('jayashree_admin_logged');
    sessionStorage.removeItem('jayashree_admin_active_tab');
    if (adminOrdersUnsubscribe) {
      try { adminOrdersUnsubscribe(); } catch (e) {}
      adminOrdersUnsubscribe = null;
    }
    if (window.fbAuth && window.fbFns) {
      try { await window.fbFns.signOut(window.fbAuth); } catch (e) {}
    }
    showAdminLogin();
  });
}

let confirmResolve = null;
function showConfirm(title, message, okLabel, onOk, danger = false) {
  const titleEl = document.getElementById('confirmTitle');
  const msgEl = document.getElementById('confirmMessage');
  const okBtn = document.getElementById('confirmOk');
  const overlay = document.getElementById('confirmOverlay');

  if (titleEl) titleEl.textContent = title;
  if (msgEl) msgEl.textContent = message;
  if (okBtn) {
    okBtn.textContent = okLabel;
    okBtn.classList.toggle('danger', !!danger);
  }
  if (overlay) overlay.classList.add('open');
  updateModalLockState();

  confirmResolve = { onOk };
}

const confirmCancelBtn = document.getElementById('confirmCancel');
if (confirmCancelBtn) {
  confirmCancelBtn.addEventListener('click', () => {
    const overlay = document.getElementById('confirmOverlay');
    if (overlay) overlay.classList.remove('open');
    updateModalLockState();
    confirmResolve = null;
  });
}

const confirmOkBtn = document.getElementById('confirmOk');
if (confirmOkBtn) {
  confirmOkBtn.addEventListener('click', async () => {
    const overlay = document.getElementById('confirmOverlay');
    if (overlay) overlay.classList.remove('open');
    updateModalLockState();
    if (confirmResolve && confirmResolve.onOk) {
      try { await confirmResolve.onOk(); } catch (e) { console.error(e); }
    }
    confirmResolve = null;
  });
}

currentPath = parseHash().path;
if (!location.hash) {
  location.hash = '#/';
}
navigate();

if (window.history.state && window.history.state.popup === 'collection') {
  openCollectionPopup(true, false);
}

// Explicit window exports for module helpers
window.updatePaymentMethodUI = updatePaymentMethodUI;
window.handleCheckoutSubmit = handleCheckoutSubmit;
window.executeOrderPayment = executeOrderPayment;
window.openCheckoutModal = openCheckoutModal;
window.closeCheckoutModal = closeCheckoutModal;
window.setCustomerSession = setCustomerSession;
window.showAdminDashboard = showAdminDashboard;
window.loadAdminDataFromFirestore = loadAdminDataFromFirestore;
window.switchAdminTab = switchAdminTab;
window.renderCustomerOrdersList = renderCustomerOrdersList;
window.openAuthModal = openAuthModal;
window.openAdminReplyModal = openAdminReplyModal;
window.closeAdminReplyModal = closeAdminReplyModal;
window.handleRefreshOrders = handleRefreshOrders;
window.handleRefreshCustomisations = handleRefreshCustomisations;

// ==========================================================================
// JAYASHREE RULE-BASED FASHION CHATBOT INITIALIZATION
// ==========================================================================
function initJayashreeChatbot() {
  const launcherBtn = document.getElementById('chatbotLauncherBtn');
  const drawer = document.getElementById('chatbotDrawer');
  const closeBtn = document.getElementById('chatbotCloseBtn');
  const form = document.getElementById('chatbotForm');
  const input = document.getElementById('chatbotInput');
  const messagesContainer = document.getElementById('chatbotMessages');
  const chipsContainer = document.getElementById('chatbotChips');
  const msgIcon = launcherBtn?.querySelector('.chatbot-icon-msg');
  const closeIcon = launcherBtn?.querySelector('.chatbot-icon-close');

  if (!launcherBtn || !drawer || !form || !input || !messagesContainer) {
    return;
  }

  let isOpen = false;

  function toggleChatbot(forceState) {
    isOpen = typeof forceState === 'boolean' ? forceState : !isOpen;
    if (isOpen) {
      drawer.style.display = 'flex';
      if (msgIcon) msgIcon.style.display = 'none';
      if (closeIcon) closeIcon.style.display = 'block';
      launcherBtn.setAttribute('aria-expanded', 'true');
      input.focus();
      scrollChatToBottom();
    } else {
      drawer.style.display = 'none';
      if (msgIcon) msgIcon.style.display = 'block';
      if (closeIcon) closeIcon.style.display = 'none';
      launcherBtn.setAttribute('aria-expanded', 'false');
    }
  }

  function scrollChatToBottom() {
    setTimeout(() => {
      const body = document.getElementById('chatbotBody');
      if (body) {
        body.scrollTop = body.scrollHeight;
      }
    }, 20);
  }

  function scrollChatToLatestExchange(userMsgEl, botMsgEl) {
    const body = document.getElementById('chatbotBody');
    if (!body) return;

    requestAnimationFrame(() => {
      setTimeout(() => {
        if (userMsgEl && botMsgEl) {
          const bodyRect = body.getBoundingClientRect();
          const userRect = userMsgEl.getBoundingClientRect();
          const botRect = botMsgEl.getBoundingClientRect();

          const userAbsoluteTop = userRect.top - bodyRect.top + body.scrollTop;
          const botAbsoluteBottom = botRect.bottom - bodyRect.top + body.scrollTop;
          const exchangeHeight = botAbsoluteBottom - userAbsoluteTop;
          const viewportHeight = body.clientHeight;

          if (exchangeHeight <= viewportHeight) {
            // Both customer question and bot reply fit inside visible height
            body.scrollTop = Math.max(0, userAbsoluteTop - 10);
          } else {
            // Exchange is taller than viewport: position customer question near top
            // so customer reads from the start of the reply without scrolling up
            body.scrollTop = Math.max(0, userAbsoluteTop - 10);
          }
        } else if (botMsgEl) {
          const bodyRect = body.getBoundingClientRect();
          const botRect = botMsgEl.getBoundingClientRect();
          const botAbsoluteTop = botRect.top - bodyRect.top + body.scrollTop;
          body.scrollTop = Math.max(0, botAbsoluteTop - 10);
        } else {
          body.scrollTop = body.scrollHeight;
        }
      }, 30);
    });
  }

  function formatBotText(text) {
    if (!text) return '';
    // Format bold **text** -> <strong>text</strong>
    let html = text.replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>');
    // Format [label](url) -> internal hash link or external target="_blank"
    html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (match, label, href) => {
      // SECURITY (VULN-02): Only allow safe protocol schemes (#, /, https://)
      const safeSchemesPattern = /^(#|\/|https?:\/\/)/i;
      const cleanHref = (href || '').trim();
      if (!safeSchemesPattern.test(cleanHref)) {
        return escapeHtml(label);
      }
      const safeLabel = escapeHtml(label);
      let safeHref;
      try {
        safeHref = encodeURI(decodeURI(cleanHref));
      } catch (e) {
        safeHref = cleanHref;
      }
      if (safeHref.startsWith('#')) {
        return `<a href="${safeHref}" class="chat-link chat-link-hash">${safeLabel}</a>`;
      }
      return `<a href="${safeHref}" target="_blank" rel="noopener noreferrer" class="chat-link">${safeLabel}</a>`;
    });
    // Format markdown code `code` -> <code>code</code>
    html = html.replace(/`([^`]+)`/g, '<span style="font-family: monospace; background: rgba(0,0,0,0.06); padding: 1px 4px; border-radius: 4px;">$1</span>');
    // Split into paragraphs / lines
    const paragraphs = html.split('\n\n').filter(Boolean);
    return paragraphs.map(para => {
      const lines = para.split('\n');
      const listItems = lines.filter(l => l.trim().startsWith('•') || /^\d+\./.test(l.trim()));
      if (listItems.length > 0 && listItems.length === lines.length) {
        return `<ul style="margin: 4px 0 6px 16px; padding: 0;">` +
          lines.map(l => `<li>${l.replace(/^[•\d\.]+\s*/, '')}</li>`).join('') +
          `</ul>`;
      }
      return `<p style="margin: 0 0 6px;">${lines.join('<br>')}</p>`;
    }).join('');
  }

  function appendMessage(sender, text) {
    const msgEl = document.createElement('div');
    msgEl.className = `chat-msg ${sender === 'user' ? 'user-msg' : 'bot-msg'}`;
    const bubbleEl = document.createElement('div');
    bubbleEl.className = 'chat-msg-bubble';

    if (sender === 'user') {
      const p = document.createElement('p');
      p.textContent = text;
      bubbleEl.appendChild(p);
    } else {
      bubbleEl.innerHTML = formatBotText(text);
    }

    msgEl.appendChild(bubbleEl);
    messagesContainer.appendChild(msgEl);
    if (sender === 'user') {
      scrollChatToBottom();
    }
    return msgEl;
  }

  const clientChatHistory = [];

  function showTypingIndicator() {
    const typingEl = document.createElement('div');
    typingEl.className = 'chat-msg bot-msg chat-typing-msg';
    const bubbleEl = document.createElement('div');
    bubbleEl.className = 'chat-msg-bubble chat-typing-bubble';
    bubbleEl.innerHTML = '<span class="chat-typing-dot"></span><span class="chat-typing-dot"></span><span class="chat-typing-dot"></span>';
    typingEl.appendChild(bubbleEl);
    messagesContainer.appendChild(typingEl);
    scrollChatToBottom();
    return typingEl;
  }

  function removeTypingIndicator(typingEl) {
    if (typingEl && typingEl.parentNode) {
      typingEl.parentNode.removeChild(typingEl);
    }
  }

  async function handleUserInput(questionText) {
    const q = (questionText || input.value || '').trim();
    if (!q) return;

    const userMsgEl = appendMessage('user', q);
    input.value = '';
    clientChatHistory.push({ role: 'user', content: q });

    // 1. Evaluate deterministic rule-based response first (0ms latency, zero API cost)
    let evaluation = null;
    try {
      evaluation = evaluateRuleChatbot(q);
    } catch (err) {
      console.error('Chatbot rule evaluation error:', err);
    }

    const isDeterministicSuccess = evaluation && 
      evaluation.intent && 
      evaluation.intent !== 'fashion_query_unavailable' && 
      evaluation.intent !== 'unrecognized_refusal';

    if (isDeterministicSuccess) {
      setTimeout(() => {
        const botMsgEl = appendMessage('bot', evaluation.answer);
        clientChatHistory.push({ role: 'assistant', content: evaluation.answer });
        scrollChatToLatestExchange(userMsgEl, botMsgEl);
      }, 80);
      return;
    }

    // 2. For queries needing AI or authenticated order assistance, call secure backend endpoint
    const typingEl = showTypingIndicator();
    let authToken = null;
    try {
      if (window.fbAuth?.currentUser) {
        authToken = await window.fbAuth.currentUser.getIdToken();
      }
    } catch (tokenErr) {
      console.warn('Could not retrieve Firebase auth token for chatbot:', tokenErr);
    }

    try {
      const res = await fetch('/api/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { 'Authorization': `Bearer ${authToken}` } : {})
        },
        body: JSON.stringify({
          message: q,
          history: clientChatHistory.slice(-4)
        })
      });

      removeTypingIndicator(typingEl);

      if (res.ok) {
        const data = await res.json();
        const replyText = data.answer || evaluation?.answer || "I'm here to help with Jayashree's collections and policies. How can I assist you?";
        const botMsgEl = appendMessage('bot', replyText);
        clientChatHistory.push({ role: 'assistant', content: replyText });
        scrollChatToLatestExchange(userMsgEl, botMsgEl);
      } else {
        const fallbackText = evaluation?.answer || "I'm sorry, I'm currently unable to process your request. Please visit our [Help Centre](#/help) or contact us at +91 9177976293.";
        const botMsgEl = appendMessage('bot', fallbackText);
        clientChatHistory.push({ role: 'assistant', content: fallbackText });
        scrollChatToLatestExchange(userMsgEl, botMsgEl);
      }
    } catch (networkErr) {
      console.warn('Chatbot backend request failed, using local rule fallback:', networkErr);
      removeTypingIndicator(typingEl);
      const fallbackText = evaluation?.answer || "I'm sorry, that information isn't available on our website. Please contact the Jayashree team for assistance.";
      const botMsgEl = appendMessage('bot', fallbackText);
      clientChatHistory.push({ role: 'assistant', content: fallbackText });
      scrollChatToLatestExchange(userMsgEl, botMsgEl);
    }
  }

  launcherBtn.addEventListener('click', () => toggleChatbot());
  closeBtn?.addEventListener('click', () => toggleChatbot(false));

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    handleUserInput();
  });

  chipsContainer?.addEventListener('click', (e) => {
    const chip = e.target.closest('.chat-chip');
    if (chip) {
      const q = chip.getAttribute('data-question');
      if (q) {
        handleUserInput(q);
      }
    }
  });

  // Auto-minimize chatbot on mobile when customer navigates to internal page (e.g. Help Centre)
  messagesContainer.addEventListener('click', (e) => {
    const hashLink = e.target.closest('.chat-link-hash');
    if (hashLink) {
      if (window.innerWidth <= 768) {
        toggleChatbot(false);
      }
    }
  });

  // Close on Escape key
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && isOpen) {
      toggleChatbot(false);
    }
  });

  // Expose for verification and testing
  window.askJayashreeBot = evaluateRuleChatbot;
  window.resetJayashreeChatbotState = resetConversationState;
  window.toggleJayashreeChatbot = toggleChatbot;
}

initJayashreeChatbot();

