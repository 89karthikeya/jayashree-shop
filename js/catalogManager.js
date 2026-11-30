/**
 * catalogManager.js
 * Dynamic Fashion Collections & Styles Studio Management
 * Enables non-technical fashion designers to create, edit and publish
 * main collections, sub-styles, and outfit cards live to the website.
 */

import {
  BRIDAL_CATEGORIES,
  ETHNIC_CATEGORIES,
  KIDS_CATEGORIES,
  WESTERN_CATEGORIES,
  WOMEN_CATEGORIES
} from './catalogData.js';

const STORAGE_CUSTOM_COLLECTIONS_KEY = 'jayashree_custom_collections';
const STORAGE_OVERRIDES_KEY = 'jayashree_catalog_overrides';
const STORAGE_DELETED_COLLECTIONS_KEY = 'jayashree_deleted_collections';

export function getDeletedCollections() {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_DELETED_COLLECTIONS_KEY);
      if (raw) return new Set(JSON.parse(raw));
    }
  } catch (e) {}
  return new Set();
}

export function markCollectionDeleted(key) {
  try {
    const set = getDeletedCollections();
    set.add(key);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_DELETED_COLLECTIONS_KEY, JSON.stringify([...set]));
    }
  } catch (e) {}
}

export function unmarkCollectionDeleted(key) {
  try {
    const set = getDeletedCollections();
    set.delete(key);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_DELETED_COLLECTIONS_KEY, JSON.stringify([...set]));
    }
  } catch (e) {}
}

// Helper: Slugify names to safe URL keys (e.g. "Men's Wear" -> "mens", "T-Shirts" -> "t-shirts")
export function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'collection';
}

// Default Seed Collections
export function getDefaultCollections() {
  return {
    women: {
      key: 'women',
      label: "Women's Wear",
      shortLabel: "Women",
      folder: "Womens Wear",
      defaultCat: Object.keys(WOMEN_CATEGORIES)[0],
      categories: JSON.parse(JSON.stringify(WOMEN_CATEGORIES)),
      bannerImg: "/Womens Wear/120.webp",
      desc: "Contemporary outfits crafted for comfort, style and effortless elegance.",
      isDefault: true,
      createdAt: "2026-10-01T00:00:00.000Z"
    },
    kids: {
      key: 'kids',
      label: "Kids' Wear",
      shortLabel: "Kids",
      folder: "Kids Wear",
      defaultCat: Object.keys(KIDS_CATEGORIES)[0],
      categories: JSON.parse(JSON.stringify(KIDS_CATEGORIES)),
      bannerImg: "/Kids Wear/53.webp",
      desc: "Comfortable, playful and traditional clothes crafted specially for kids.",
      isDefault: true,
      createdAt: "2026-10-01T00:00:00.000Z"
    },
    bridal: {
      key: 'bridal',
      label: "Bridal Wear",
      shortLabel: "Bridal",
      folder: "Bridal Wear",
      defaultCat: Object.keys(BRIDAL_CATEGORIES)[0],
      categories: JSON.parse(JSON.stringify(BRIDAL_CATEGORIES)),
      bannerImg: "/Bridal Wear/16.webp",
      desc: "Timeless elegance and handcrafted bridal couture for your special moments.",
      isDefault: true,
      createdAt: "2026-10-01T00:00:00.000Z"
    },
    ethnic: {
      key: 'ethnic',
      label: "Ethnic Wear",
      shortLabel: "Ethnic",
      folder: "Ethnic Wear",
      defaultCat: Object.keys(ETHNIC_CATEGORIES)[0],
      categories: JSON.parse(JSON.stringify(ETHNIC_CATEGORIES)),
      bannerImg: "/Ethnic Wear/36.webp",
      desc: "Traditional clothes with a modern touch.",
      isDefault: true,
      createdAt: "2026-10-01T00:00:00.000Z"
    },
    western: {
      key: 'western',
      label: "Western Wear",
      shortLabel: "Western",
      folder: "Western Wear",
      defaultCat: Object.keys(WESTERN_CATEGORIES)[0],
      categories: JSON.parse(JSON.stringify(WESTERN_CATEGORIES)),
      bannerImg: "/Western Wear/100.webp",
      desc: "Modern clothes for everyday wear and special occasions.",
      isDefault: true,
      createdAt: "2026-10-01T00:00:00.000Z"
    }
  };
}

let memoryCustomCols = {};
let memoryOverrides = {};

// Load custom collections from localStorage / sessionStorage / memory
export function getCustomCollections() {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(STORAGE_CUSTOM_COLLECTIONS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          memoryCustomCols = parsed;
          return memoryCustomCols;
        }
      }
    }
  } catch (err) {
    console.warn('Could not read custom collections from localStorage:', err);
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      const raw = sessionStorage.getItem(STORAGE_CUSTOM_COLLECTIONS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          memoryCustomCols = parsed;
          return memoryCustomCols;
        }
      }
    }
  } catch (e) {}
  return memoryCustomCols || {};
}

// Save custom collections to localStorage and Firestore
export async function saveCustomCollections(customCols) {
  memoryCustomCols = customCols;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_CUSTOM_COLLECTIONS_KEY, JSON.stringify(customCols));
    }
  } catch (err) {
    console.warn('Could not write custom collections to localStorage:', err);
  }
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(STORAGE_CUSTOM_COLLECTIONS_KEY, JSON.stringify(customCols));
    }
  } catch (e) {}

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('catalog-updated', { detail: { customCols } }));
    } catch (e) {}
  }

  // Sync to Cloud Firestore if connected (with safe timeout to never freeze user UI)
  if (typeof window !== 'undefined' && window.fbDb && window.fbFns) {
    try {
      const deletedKeys = Array.from(getDeletedCollections());
      const fsPromise = window.fbFns.setDoc(
        window.fbFns.doc(window.fbDb, 'catalog', 'customCollections'),
        {
          collections: customCols,
          deletedKeys: deletedKeys,
          updatedAt: window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : new Date().toISOString()
        }
      );
      await Promise.race([
        fsPromise,
        new Promise(resolve => setTimeout(resolve, 1500))
      ]);
    } catch (fsErr) {
      console.warn('Firestore setDoc customCollections error:', fsErr);
    }
  }
}

// Load overrides for default collections (e.g. items added to Women's Wear)
export function getCatalogOverrides() {
  try {
    if (typeof localStorage === 'undefined') return memoryOverrides;
    const raw = localStorage.getItem(STORAGE_OVERRIDES_KEY);
    return raw ? JSON.parse(raw) : memoryOverrides;
  } catch (err) {
    return memoryOverrides;
  }
}

// Save overrides
export async function saveCatalogOverrides(overrides) {
  memoryOverrides = overrides;
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_OVERRIDES_KEY, JSON.stringify(overrides));
    }
  } catch (err) {
    console.warn('Could not save catalog overrides:', err);
  }

  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent('catalog-updated', { detail: { overrides } }));
    } catch (e) {}
  }

  if (typeof window !== 'undefined' && window.fbDb && window.fbFns) {
    try {
      const fsPromise = window.fbFns.setDoc(
        window.fbFns.doc(window.fbDb, 'catalog', 'catalogOverrides'),
        {
          overrides,
          updatedAt: window.fbFns.serverTimestamp ? window.fbFns.serverTimestamp() : new Date().toISOString()
        }
      );
      await Promise.race([
        fsPromise,
        new Promise(resolve => setTimeout(resolve, 1500))
      ]);
    } catch (fsErr) {
      console.warn('Firestore setDoc catalogOverrides error:', fsErr);
    }
  }
}

// Get the unified catalog merging defaults + overrides + custom collections
export function getMergedCatalog() {
  const defaults = getDefaultCollections();
  const overrides = getCatalogOverrides();
  const customCols = getCustomCollections();
  const deletedKeys = getDeletedCollections();

  // Apply overrides to defaults
  Object.keys(overrides).forEach(colKey => {
    if (defaults[colKey]) {
      const colOverrides = overrides[colKey];
      // Filter out deleted categories from default collection
      if (colOverrides.deletedCategories && Array.isArray(colOverrides.deletedCategories)) {
        colOverrides.deletedCategories.forEach(delKey => {
          delete defaults[colKey].categories[delKey];
        });
      }
      if (colOverrides.categories) {
        Object.keys(colOverrides.categories).forEach(subKey => {
          const subData = colOverrides.categories[subKey];
          if (!defaults[colKey].categories[subKey]) {
            // Newly created sub-folder under default collection
            const baseItems = Array.isArray(subData.items) ? subData.items : [];
            const extraItems = Array.isArray(subData.extraItems) ? subData.extraItems : [];
            const allItems = [...baseItems];
            extraItems.forEach(it => {
              if (!allItems.some(existing => existing.num === it.num || (existing.name === it.name && existing.price === it.price))) {
                allItems.push(it);
              }
            });
            defaults[colKey].categories[subKey] = {
              ...subData,
              label: subData.label || subKey,
              items: allItems
            };
          } else {
            // Default sub-folder with overrides
            if (subData.deletedIndices && Array.isArray(subData.deletedIndices)) {
              const toDelete = new Set(subData.deletedIndices);
              defaults[colKey].categories[subKey].items = defaults[colKey].categories[subKey].items.filter((_, idx) => !toDelete.has(idx));
            }
            // Merge custom items
            const extraItems = Array.isArray(subData.extraItems) ? subData.extraItems : [];
            if (extraItems.length > 0) {
              defaults[colKey].categories[subKey].items = [
                ...defaults[colKey].categories[subKey].items,
                ...extraItems
              ];
            }
          }
        });
      }
    }
  });

  // Merge custom collections (filtering out any deleted collections)
  const merged = { ...defaults };
  Object.keys(customCols).forEach(colKey => {
    if (!deletedKeys.has(colKey)) {
      merged[colKey] = customCols[colKey];
    }
  });

  return merged;
}

/**
 * Create a brand new Main Collection (e.g. "Men's Wear") with sub-styles and initial cards
 */
export async function createNewCollection({
  name,
  description = '',
  coverImage = '',
  styles = [] // Array of { name, items: [...] } or strings
}) {
  let cleanName = (name || '').trim();
  if (!cleanName) throw new Error('Collection name is required');
  // Format to neat Title Case if typed in lowercase (e.g. "women wear" -> "Women Wear")
  if (cleanName === cleanName.toLowerCase()) {
    cleanName = cleanName.replace(/\b\w/g, c => c.toUpperCase());
  }

  let baseKey = slugify(cleanName);
  let key = baseKey;
  const defaults = getDefaultCollections();
  const customCols = getCustomCollections();

  // Ensure key doesn't conflict with default collections
  if (defaults[key]) {
    key = `${key}-collection`;
  }
  let counter = 1;
  while (customCols[key] && (customCols[key].label || '').toLowerCase() !== cleanName.toLowerCase()) {
    counter++;
    key = `${baseKey}-${counter}`;
  }

  const categories = {};
  styles.forEach((st, idx) => {
    const styleName = typeof st === 'string' ? st.trim() : (st.name || '').trim();
    if (!styleName) return;
    const subKey = slugify(styleName);
    const items = (typeof st === 'object' && Array.isArray(st.items)) ? st.items : [];
    categories[subKey] = {
      label: styleName,
      items: items.map((it, itemIdx) => ({
        name: it.name || `Outfit #${itemIdx + 1}`,
        price: it.price ? (String(it.price).includes('₹') ? String(it.price).trim() : `₹${String(it.price).trim()}`) : '₹999',
        img: it.img || coverImage || '/Homepage Images/h1.webp',
        sizes: it.sizes || ['S', 'M', 'L', 'XL', 'Free Size'],
        num: Date.now() + itemIdx,
        folder: cleanName
      }))
    };
  });

  const defaultCatKey = Object.keys(categories)[0] || '';

  const newCol = {
    key,
    label: cleanName,
    catLabel: cleanName,
    shortLabel: cleanName,
    folder: cleanName,
    defaultCat: defaultCatKey,
    categories,
    bannerImg: coverImage || (styles[0]?.items?.[0]?.img) || '/Homepage Images/h1.webp',
    desc: description || `Handcrafted designs and outfits from our ${cleanName} collection.`,
    isDefault: false,
    createdAt: new Date().toISOString()
  };

  unmarkCollectionDeleted(key);
  customCols[key] = newCol;
  await saveCustomCollections(customCols);
  return newCol;
}

/**
 * Add a new Style (Sub-Folder) to any collection
 */
export async function addStyleToCollection(collectionKey, styleName) {
  const cleanStyle = (styleName || '').trim();
  if (!cleanStyle) throw new Error('Style name is required');

  const subKey = slugify(cleanStyle);
  const defaults = getDefaultCollections();
  const customCols = getCustomCollections();

  if (customCols[collectionKey]) {
    customCols[collectionKey].categories[subKey] = {
      label: cleanStyle,
      items: []
    };
    if (!customCols[collectionKey].defaultCat) {
      customCols[collectionKey].defaultCat = subKey;
    }
    await saveCustomCollections(customCols);
    return customCols[collectionKey];
  } else if (defaults[collectionKey]) {
    const overrides = getCatalogOverrides();
    if (!overrides[collectionKey]) overrides[collectionKey] = { categories: {} };
    if (!overrides[collectionKey].categories) overrides[collectionKey].categories = {};
    overrides[collectionKey].categories[subKey] = {
      label: cleanStyle,
      items: []
    };
    await saveCatalogOverrides(overrides);
    return overrides[collectionKey];
  }

  throw new Error(`Collection "${collectionKey}" not found`);
}

/**
 * Add an Outfit Card to any style/sub-folder
 */
export async function addOutfitToStyle(collectionKey, subcatKey, outfit) {
  const { name, price, img, sizes } = outfit || {};
  if (!name) throw new Error('Outfit name is required');

  const defaults = getDefaultCollections();
  const customCols = getCustomCollections();

  const newItem = {
    name: name.trim(),
    price: price ? (price.includes('₹') ? price.trim() : `₹${price.trim()}`) : '₹999',
    img: img || '/Homepage Images/h1.webp',
    sizes: Array.isArray(sizes) && sizes.length > 0 ? sizes : ['S', 'M', 'L', 'XL', 'Free Size'],
    num: Date.now(),
    folder: customCols[collectionKey]?.label || defaults[collectionKey]?.label || 'Jayashree'
  };

  if (customCols[collectionKey]) {
    if (!customCols[collectionKey].categories[subcatKey]) {
      customCols[collectionKey].categories[subcatKey] = {
        label: subcatKey.replace(/-/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
        items: []
      };
    }
    customCols[collectionKey].categories[subcatKey].items.push(newItem);
    await saveCustomCollections(customCols);
    return newItem;
  } else if (defaults[collectionKey]) {
    const overrides = getCatalogOverrides();
    if (!overrides[collectionKey]) overrides[collectionKey] = { categories: {} };
    if (!overrides[collectionKey].categories) overrides[collectionKey].categories = {};
    if (!overrides[collectionKey].categories[subcatKey]) {
      overrides[collectionKey].categories[subcatKey] = {
        label: defaults[collectionKey].categories[subcatKey]?.label || subcatKey,
        items: [],
        extraItems: []
      };
    }
    if (!overrides[collectionKey].categories[subcatKey].extraItems) {
      overrides[collectionKey].categories[subcatKey].extraItems = [];
    }
    if (!overrides[collectionKey].categories[subcatKey].items) {
      overrides[collectionKey].categories[subcatKey].items = [];
    }
    overrides[collectionKey].categories[subcatKey].extraItems.push(newItem);
    overrides[collectionKey].categories[subcatKey].items.push(newItem);
    await saveCatalogOverrides(overrides);
    return newItem;
  }

  throw new Error(`Collection "${collectionKey}" not found`);
}

/**
 * Delete a custom collection
 */
export async function deleteCollection(collectionKey) {
  const customCols = getCustomCollections();
  let targetKey = collectionKey;
  if (!customCols[targetKey]) {
    targetKey = Object.keys(customCols).find(k => 
      k.toLowerCase() === (collectionKey || '').toLowerCase() || 
      slugify(customCols[k].label || '') === slugify(collectionKey || '')
    );
  }
  if (targetKey && customCols[targetKey]) {
    markCollectionDeleted(targetKey);
    delete customCols[targetKey];
    await saveCustomCollections(customCols);
    return true;
  }
  return false;
}

/**
 * Delete a style (sub-folder)
 */
export async function deleteStyle(collectionKey, subcatKey) {
  const customCols = getCustomCollections();
  let colKey = collectionKey;
  if (!customCols[colKey]) {
    colKey = Object.keys(customCols).find(k => k.toLowerCase() === (collectionKey || '').toLowerCase());
  }

  if (colKey && customCols[colKey] && customCols[colKey].categories) {
    let targetSubKey = subcatKey;
    if (!customCols[colKey].categories[targetSubKey]) {
      targetSubKey = Object.keys(customCols[colKey].categories).find(k => k.toLowerCase() === (subcatKey || '').toLowerCase());
    }
    if (targetSubKey && customCols[colKey].categories[targetSubKey]) {
      delete customCols[colKey].categories[targetSubKey];
      if (customCols[colKey].defaultCat === targetSubKey) {
        customCols[colKey].defaultCat = Object.keys(customCols[colKey].categories)[0] || '';
      }
      await saveCustomCollections(customCols);
      return true;
    }
  }

  const overrides = getCatalogOverrides();
  if (!overrides[collectionKey]) overrides[collectionKey] = {};
  if (!overrides[collectionKey].deletedCategories) overrides[collectionKey].deletedCategories = [];
  if (!overrides[collectionKey].deletedCategories.includes(subcatKey)) {
    overrides[collectionKey].deletedCategories.push(subcatKey);
  }
  if (overrides[collectionKey].categories && overrides[collectionKey].categories[subcatKey]) {
    delete overrides[collectionKey].categories[subcatKey];
  }
  await saveCatalogOverrides(overrides);
  return true;
}

/**
 * Delete an outfit card from a style
 */
export async function deleteOutfit(collectionKey, subcatKey, itemIndex, itemIdentifier) {
  const customCols = getCustomCollections();
  let colKey = collectionKey;
  if (!customCols[colKey]) {
    colKey = Object.keys(customCols).find(k => k.toLowerCase() === (collectionKey || '').toLowerCase());
  }

  if (colKey && customCols[colKey]?.categories?.[subcatKey]?.items) {
    const items = customCols[colKey].categories[subcatKey].items;
    let targetIdx = itemIndex;
    if (itemIdentifier) {
      const matchIdx = items.findIndex(it => (itemIdentifier.num && it.num === itemIdentifier.num) || (itemIdentifier.name && it.name === itemIdentifier.name));
      if (matchIdx !== -1) targetIdx = matchIdx;
    }
    if (targetIdx >= 0 && targetIdx < items.length) {
      items.splice(targetIdx, 1);
    }
    await saveCustomCollections(customCols);
    return true;
  }

  const overrides = getCatalogOverrides();
  if (!overrides[collectionKey]) overrides[collectionKey] = {};
  if (!overrides[collectionKey].categories) overrides[collectionKey].categories = {};
  if (!overrides[collectionKey].categories[subcatKey]) overrides[collectionKey].categories[subcatKey] = {};

  const defaults = getDefaultCollections();
  const defaultSub = defaults[collectionKey]?.categories?.[subcatKey];

  if (!defaultSub) {
    // Custom sub-folder under default collection
    const items = overrides[collectionKey].categories[subcatKey].items || [];
    const extraItems = overrides[collectionKey].categories[subcatKey].extraItems || [];
    let targetIdx = itemIndex;
    if (itemIdentifier) {
      const matchIdx = items.findIndex(it => (itemIdentifier.num && it.num === itemIdentifier.num) || (itemIdentifier.name && it.name === itemIdentifier.name));
      if (matchIdx !== -1) targetIdx = matchIdx;
    }
    if (targetIdx >= 0 && targetIdx < items.length) {
      items.splice(targetIdx, 1);
    }
    if (targetIdx >= 0 && targetIdx < extraItems.length) {
      extraItems.splice(targetIdx, 1);
    }
    overrides[collectionKey].categories[subcatKey].items = items;
    overrides[collectionKey].categories[subcatKey].extraItems = extraItems;
  } else {
    // Default sub-folder with default items + extraItems
    const defaultItems = defaultSub.items || [];
    const extraItems = overrides[collectionKey].categories[subcatKey].extraItems || [];
    const items = overrides[collectionKey].categories[subcatKey].items || [];

    let extraMatchIdx = -1;
    if (itemIdentifier) {
      extraMatchIdx = extraItems.findIndex(it => (itemIdentifier.num && it.num === itemIdentifier.num) || (itemIdentifier.name && it.name === itemIdentifier.name));
    } else if (itemIndex >= defaultItems.length) {
      extraMatchIdx = itemIndex - defaultItems.length;
    }

    if (extraMatchIdx !== -1 && extraMatchIdx < extraItems.length) {
      extraItems.splice(extraMatchIdx, 1);
      if (items.length > extraMatchIdx) {
        items.splice(extraMatchIdx, 1);
      }
    } else {
      if (!overrides[collectionKey].categories[subcatKey].deletedIndices) {
        overrides[collectionKey].categories[subcatKey].deletedIndices = [];
      }
      overrides[collectionKey].categories[subcatKey].deletedIndices.push(itemIndex);
    }
    overrides[collectionKey].categories[subcatKey].extraItems = extraItems;
    overrides[collectionKey].categories[subcatKey].items = items;
  }

  await saveCatalogOverrides(overrides);
  return true;
}

/**
 * Real-time Firestore sync setup for catalog updates
 */
export function setupFirestoreCatalogListener(onUpdateCallback) {
  const tryAttach = () => {
    if (typeof window === 'undefined' || !window.fbDb || !window.fbFns) return false;

    try {
      // 1. Listen for Custom Collections
      window.fbFns.onSnapshot(
        window.fbFns.doc(window.fbDb, 'catalog', 'customCollections'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            if (data && typeof data === 'object') {
              // Remote deleted keys authoritative sync (across Chrome, Safari, etc.)
              const remoteDeletedKeys = Array.isArray(data.deletedKeys) ? data.deletedKeys : [];
              remoteDeletedKeys.forEach(k => {
                markCollectionDeleted(k);
              });

              const deletedKeys = getDeletedCollections();
              const remoteCols = (data.collections && typeof data.collections === 'object') ? data.collections : {};

              // Authoritative sync: Remote is the single source of truth for published collections
              const authoritativeCols = {};
              Object.keys(remoteCols).forEach(k => {
                if (!deletedKeys.has(k)) {
                  authoritativeCols[k] = remoteCols[k];
                }
              });

              memoryCustomCols = authoritativeCols;
              try {
                localStorage.setItem(STORAGE_CUSTOM_COLLECTIONS_KEY, JSON.stringify(authoritativeCols));
              } catch (e) {}
              try {
                sessionStorage.setItem(STORAGE_CUSTOM_COLLECTIONS_KEY, JSON.stringify(authoritativeCols));
              } catch (e) {}

              if (typeof onUpdateCallback === 'function') {
                onUpdateCallback(getMergedCatalog());
              }
            }
          }
        },
        (err) => {
          console.warn('Firestore catalog listener warning:', err);
        }
      );

      // 2. Listen for Overrides
      window.fbFns.onSnapshot(
        window.fbFns.doc(window.fbDb, 'catalog', 'catalogOverrides'),
        (snap) => {
          if (snap.exists()) {
            const data = snap.data();
            if (data && typeof data.overrides === 'object') {
              const remoteOverrides = data.overrides || {};
              memoryOverrides = remoteOverrides;
              try {
                localStorage.setItem(STORAGE_OVERRIDES_KEY, JSON.stringify(remoteOverrides));
              } catch (e) {}
              if (typeof onUpdateCallback === 'function') {
                onUpdateCallback(getMergedCatalog());
              }
            }
          }
        },
        (err) => {
          console.warn('Firestore overrides listener warning:', err);
        }
      );

      return true;
    } catch (err) {
      console.warn('Error attaching catalog listener:', err);
      return false;
    }
  };

  if (!tryAttach()) {
    const retryInterval = setInterval(() => {
      if (tryAttach()) {
        clearInterval(retryInterval);
      }
    }, 400);
    setTimeout(() => clearInterval(retryInterval), 15000);
  }
}
