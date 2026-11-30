import { writeFileSync, mkdirSync } from 'fs';
import { join } from 'path';

const ARTIFACTS_DIR = '/Users/apple/.gemini/antigravity-ide/brain/0308e309-3543-42d7-a626-d29ecb78878a';

class ChromeCDP {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.msgId = 1;
    this.pending = new Map();
  }

  async connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.wsUrl);
      this.ws.onopen = () => resolve();
      this.ws.onerror = (err) => reject(err);
      this.ws.onmessage = (event) => {
        const data = JSON.parse(event.data);
        if (data.id && this.pending.has(data.id)) {
          const { resolve, reject } = this.pending.get(data.id);
          this.pending.delete(data.id);
          if (data.error) reject(new Error(JSON.stringify(data.error)));
          else resolve(data.result);
        }
      };
    });
  }

  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = this.msgId++;
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    let expr = expression;
    if (typeof expression === 'function') {
      expr = `(${expression.toString()})()`;
    } else if (typeof expression === 'string' && expression.includes('return ') && !expression.trim().startsWith('(')) {
      expr = `(async () => {\n${expression}\n})()`;
    }
    const res = await this.send('Runtime.evaluate', {
      expression: expr,
      returnByValue: true,
      awaitPromise: true
    });
    if (res.exceptionDetails) {
      throw new Error('Evaluation error: ' + JSON.stringify(res.exceptionDetails));
    }
    return res.result?.value;
  }

  async captureScreenshot(filename) {
    const res = await this.send('Page.captureScreenshot', { format: 'png' });
    const buffer = Buffer.from(res.data, 'base64');
    const fullPath = join(ARTIFACTS_DIR, filename);
    writeFileSync(fullPath, buffer);
    console.log(`📸 Screenshot saved: ${fullPath}`);
    return fullPath;
  }

  async close() {
    if (this.ws) this.ws.close();
  }
}

async function runCollectionsTest() {
  console.log('🚀 Starting Comprehensive Collections E2E Test Suite...');

  // 1. Fetch available Chrome CDP pages
  const resp = await fetch('http://127.0.0.1:9222/json');
  const pages = await resp.json();
  const targetPage = pages.find(p => p.type === 'page' && p.url.includes('localhost:3000')) || pages.find(p => p.type === 'page');

  if (!targetPage) {
    throw new Error('No open Chrome page found on http://127.0.0.1:9222');
  }

  console.log(`Connected to target page: ${targetPage.title} (${targetPage.url})`);
  const cdp = new ChromeCDP(targetPage.webSocketDebuggerUrl);
  await cdp.connect();

  const report = {
    timestamp: new Date().toISOString(),
    tests: [],
    passed: 0,
    failed: 0,
    screenshots: []
  };

  function logPass(title, details = '') {
    report.tests.push({ title, status: 'PASS', details });
    report.passed++;
    console.log(`  ✅ [PASS] ${title} ${details ? '(' + details + ')' : ''}`);
  }

  function logFail(title, error) {
    report.tests.push({ title, status: 'FAIL', error: String(error) });
    report.failed++;
    console.error(`  ❌ [FAIL] ${title}: ${error}`);
  }

  try {
    // Enable Page and Runtime
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Page.setDownloadBehavior', { behavior: 'deny' });

    // Handle any JavaScript dialogs automatically (dismiss alerts/confirms positively)
    cdp.send('Page.handleJavaScriptDialog', { accept: true }).catch(() => {});

    // Reload page to ensure latest JS is running
    await cdp.send('Page.reload');
    await new Promise(r => setTimeout(r, 2000));

    // Set test flags
    await cdp.evaluate(`
      window.__ANTIGRAVITY_TESTING__ = true;
      window.confirm = () => true;
      window.alert = (msg) => console.log('[Alert]', msg);
    `);

    // ============================================================
    // TEST 1: Admin Dashboard & Collections Studio Navigation
    // ============================================================
    console.log('\n--- Step 1: Navigating to Admin Collections Studio ---');
    await cdp.evaluate(`
      window.location.hash = '#/admin?tab=catalog';
    `);
    await new Promise(r => setTimeout(r, 800));

    // Ensure logged in and click Collections tab
    const isAdminLoggedIn = await cdp.evaluate(`
      const tab = document.getElementById('adminTabCatalog');
      if (tab) tab.click();
      if (typeof window.switchAdminTab === 'function') {
        window.switchAdminTab('catalog');
      }
      return true;
    `);

    await new Promise(r => setTimeout(r, 1000));

    // Verify Collections Studio DOM
    const studioRenderCheck = await cdp.evaluate(`
      const tabCatalog = document.getElementById('adminTabCatalog');
      const studioContent = document.getElementById('adminCatalogContent');
      const wizardBtn = document.getElementById('adminOpenWizardBtn');
      const pills = Array.from(document.querySelectorAll('.admin-col-pill')).map(p => p.textContent.trim().replace(/\\s+/g, ' '));
      return {
        hasTab: !!tabCatalog,
        hasContent: !!studioContent,
        hasWizardBtn: !!wizardBtn,
        pillsCount: pills.length,
        pills
      };
    `);

    if (studioRenderCheck.hasTab && studioRenderCheck.hasContent && studioRenderCheck.pillsCount >= 5) {
      logPass('Collections Studio Initial Render', `Pills found: ${studioRenderCheck.pills.join(', ')}`);
    } else {
      logFail('Collections Studio Initial Render', JSON.stringify(studioRenderCheck));
    }

    const snap1 = await cdp.captureScreenshot('report_01_collections_studio_overview.png');
    report.screenshots.push(snap1);

    // ============================================================
    // TEST 2: Tab & Pill Switching between Collections
    // ============================================================
    console.log('\n--- Step 2: Testing Collection Pill Switching ---');
    const pillSwitchResult = await cdp.evaluate(`
      const pills = document.querySelectorAll('.admin-col-pill');
      let switched = [];
      pills.forEach(p => {
        const key = p.dataset.key;
        p.click();
        const heroTitle = document.querySelector('.admin-col-hero-title')?.textContent?.trim();
        switched.push({ key, heroTitle });
      });
      // Switch back to women
      const first = document.querySelector('.admin-col-pill[data-key="women"]');
      if (first) first.click();
      return switched;
    `);

    if (pillSwitchResult.length >= 5) {
      logPass('Collection Pill Switching', `Successfully switched across ${pillSwitchResult.length} collections: ${pillSwitchResult.map(s => s.heroTitle).join(' | ')}`);
    } else {
      logFail('Collection Pill Switching', `Found only ${pillSwitchResult.length} pills`);
    }

    // ============================================================
    // TEST 3: Fashion Studio Creation Wizard (Men's Wear)
    // ============================================================
    console.log('\n--- Step 3: Launching Fashion Studio Creation Wizard ---');
    
    // Open wizard
    await cdp.evaluate(`
      window.openCatalogWizard();
    `);
    await new Promise(r => setTimeout(r, 400));

    const wizardOpenCheck = await cdp.evaluate(`
      const modal = document.getElementById('adminCatalogWizardModalOverlay');
      const step1 = document.getElementById('wizardStepPanel1');
      return {
        isOpen: modal && window.getComputedStyle(modal).display !== 'none',
        step1Visible: step1 && window.getComputedStyle(step1).display !== 'none'
      };
    `);

    if (wizardOpenCheck.isOpen && wizardOpenCheck.step1Visible) {
      logPass('Wizard Modal Launch & Step 1 Display', 'Modal opened with Step 1 active');
    } else {
      logFail('Wizard Modal Launch', JSON.stringify(wizardOpenCheck));
    }

    // Step 1: Enter Collection Details
    console.log('Filling Step 1: Collection Name & Description...');
    await cdp.evaluate(`
      const nameInput = document.getElementById('wizardColName');
      const descInput = document.getElementById('wizardColDesc');
      if (nameInput) nameInput.value = "Men's Wear";
      if (descInput) descInput.value = "Exclusive bespoke & ready-to-wear tailored shirts, t-shirts, and modern essentials for men.";
      document.getElementById('wizardStep1NextBtn')?.click();
    `);
    await new Promise(r => setTimeout(r, 400));

    // Step 2: Add Sub-Folders
    console.log('Verifying Step 2: Sub-Folders Manager...');
    const step2Check = await cdp.evaluate(`
      const step2 = document.getElementById('wizardStepPanel2');
      const chips = Array.from(document.querySelectorAll('#wizardStylesList .wizard-style-chip-item span:first-child')).map(s => s.textContent.trim());
      // Ensure T-Shirts and Shirts exist
      const input = document.getElementById('wizardStyleInput');
      const addBtn = document.getElementById('wizardAddStyleBtn');
      if (!chips.includes('T-Shirts')) {
        input.value = 'T-Shirts';
        addBtn.click();
      }
      if (!chips.includes('Shirts')) {
        input.value = 'Shirts';
        addBtn.click();
      }
      const updatedChips = Array.from(document.querySelectorAll('#wizardStylesList .wizard-style-chip-item span:first-child')).map(s => s.textContent.trim());
      const isVisible = step2 && window.getComputedStyle(step2).display !== 'none';
      document.getElementById('wizardStep2NextBtn')?.click();
      return {
        step2Visible: isVisible,
        folders: updatedChips
      };
    `);

    if (step2Check.folders.includes('T-Shirts') && step2Check.folders.includes('Shirts')) {
      logPass('Wizard Step 2: Sub-Folders Configured', `Folders: ${step2Check.folders.join(', ')}`);
    } else {
      logFail('Wizard Step 2 Sub-Folders', JSON.stringify(step2Check));
    }
    await new Promise(r => setTimeout(r, 600));

    // Step 3: Add Outfits to Sub-Folders
    console.log('Configuring Step 3: Outfits Selection & Pricing...');
    const step3Result = await cdp.evaluate(`
      // Add Outfit 1 to T-Shirts
      const select = document.getElementById('wizardActiveStyleSelect');
      select.value = "0"; // T-Shirts
      select.dispatchEvent(new Event('change'));

      const nameInput = document.getElementById('wizardOutfitName');
      const priceInput = document.getElementById('wizardOutfitPrice');
      const addOutfitBtn = document.getElementById('wizardAddOutfitToStyleBtn');

      nameInput.value = "Classic Linen Crewneck T-Shirt";
      priceInput.value = "₹899";
      addOutfitBtn.click();

      // Add Outfit 2 to Shirts
      select.value = "1"; // Shirts
      select.dispatchEvent(new Event('change'));

      nameInput.value = "Tailored Oxford Cotton Shirt";
      priceInput.value = "₹1,499";
      addOutfitBtn.click();

      const totalCount = document.getElementById('wizardTotalOutfitsCount')?.textContent?.trim();
      const outfitChips = Array.from(document.querySelectorAll('.wizard-outfit-mini-name')).map(c => c.textContent.trim());

      return {
        totalCount,
        outfitChips
      };
    `);

    if (step3Result.totalCount === '2' && step3Result.outfitChips.includes('Classic Linen Crewneck T-Shirt')) {
      logPass('Wizard Step 3: Outfits Added', `Total Outfits: ${step3Result.totalCount} (${step3Result.outfitChips.join(', ')})`);
    } else {
      logFail('Wizard Step 3 Outfits', JSON.stringify(step3Result));
    }

    const snap2 = await cdp.captureScreenshot('report_02_wizard_step3_outfits.png');
    report.screenshots.push(snap2);

    // Proceed to Step 4: Summary & Publish
    await cdp.evaluate(`document.getElementById('wizardStep3NextBtn')?.click();`);
    await new Promise(r => setTimeout(r, 400));

    const step4Check = await cdp.evaluate(`
      const summaryName = document.getElementById('wizardSummaryName')?.textContent?.trim();
      const stylesBadge = document.getElementById('wizardSummaryStylesBadge')?.textContent?.trim();
      const outfitsBadge = document.getElementById('wizardSummaryOutfitsBadge')?.textContent?.trim();
      return { summaryName, stylesBadge, outfitsBadge };
    `);

    if (step4Check.summaryName === "Men's Wear" && step4Check.stylesBadge.includes('2') && step4Check.outfitsBadge.includes('2')) {
      logPass('Wizard Step 4: Summary Breakdown Verified', `${step4Check.summaryName} | ${step4Check.stylesBadge} | ${step4Check.outfitsBadge}`);
    } else {
      logFail('Wizard Step 4 Summary Breakdown', JSON.stringify(step4Check));
    }

    const snap3 = await cdp.captureScreenshot('report_03_wizard_step4_summary.png');
    report.screenshots.push(snap3);

    // Click Publish Live
    console.log('Publishing collection live to website...');
    await cdp.evaluate(`
      document.getElementById('wizardPublishBtn')?.click();
    `);
    await new Promise(r => setTimeout(r, 1200));

    // Verify that Men's Wear now appears in the Collection Pills & is rendered
    const postPublishCheck = await cdp.evaluate(`
      const pills = Array.from(document.querySelectorAll('.admin-col-pill')).map(p => ({
        key: p.dataset.key,
        text: p.textContent.trim().replace(/\\s+/g, ' '),
        active: p.classList.contains('active')
      }));
      const heroTitle = document.querySelector('.admin-collection-hero h3')?.textContent?.trim();
      const folderAccordions = Array.from(document.querySelectorAll('.admin-folder-title-box h4')).map(f => f.textContent.trim());
      const outfitCards = Array.from(document.querySelectorAll('.admin-outfit-card-info h5')).map(o => o.textContent.trim());

      return {
        pills,
        heroTitle,
        folderAccordions,
        outfitCards
      };
    `);

    const hasMensPill = postPublishCheck.pills?.some(p => (p.text && p.text.includes("Men's Wear")) || (p.key && p.key.includes('mens')));
    if (hasMensPill && postPublishCheck.folderAccordions?.includes('T-Shirts')) {
      logPass('Collection Published & Rendered in Studio', `Hero: "${postPublishCheck.heroTitle}", Folders: [${postPublishCheck.folderAccordions.join(', ')}], Cards: [${postPublishCheck.outfitCards.join(', ')}]`);
    } else {
      logFail('Collection Publish Verification', JSON.stringify(postPublishCheck));
    }

    const snap4 = await cdp.captureScreenshot('report_04_mens_wear_published_in_studio.png');
    report.screenshots.push(snap4);

    // ============================================================
    // TEST 4: Customer Storefront Navbar & Links Integration
    // ============================================================
    console.log('\n--- Step 4: Testing Customer Storefront Navigation Integration ---');
    await cdp.evaluate(`window.location.hash = '#/';`);
    await new Promise(r => setTimeout(r, 800));

    const storefrontLinksCheck = await cdp.evaluate(`
      const navLinks = Array.from(document.querySelectorAll('#navLinks a, .nav-links a')).map(a => ({
        text: a.textContent.trim(),
        href: a.getAttribute('href') || a.getAttribute('data-link')
      }));
      const heroCatButtons = Array.from(document.querySelectorAll('.cat-buttons a, .category-card, .btn-cat')).map(b => ({
        text: b.textContent.trim(),
        href: b.getAttribute('href')
      }));
      const footerLinks = Array.from(document.querySelectorAll('#footerCatalogueList a')).map(a => ({
        text: a.textContent.trim(),
        href: a.getAttribute('href')
      }));

      const navHasMens = navLinks.some(l => l.text.includes("Men's Wear") || l.text.includes("Men") || (l.href && l.href.includes('mens')));
      const footerHasMens = footerLinks.some(l => l.text.includes("Men's Wear") || (l.href && l.href.includes('mens')));

      return {
        navHasMens,
        footerHasMens,
        navLinksCount: navLinks.length,
        footerLinksCount: footerLinks.length
      };
    `);

    if (storefrontLinksCheck.navHasMens && storefrontLinksCheck.footerHasMens) {
      logPass('Customer Storefront Dynamic Links', `Navbar and Footer dynamically include Men's Wear`);
    } else {
      logFail('Customer Storefront Dynamic Links', JSON.stringify(storefrontLinksCheck));
    }

    // ============================================================
    // TEST 5: Customer Category Storefront Rendering (#/mens-wear)
    // ============================================================
    console.log('\n--- Step 5: Testing Customer Collection Catalogue Page ---');
    await cdp.evaluate(`window.location.hash = '#/mens-wear';`);
    await new Promise(r => setTimeout(r, 1000));

    const customerPageCheck = await cdp.evaluate(`
      const activePage = document.querySelector('.page.active');
      const pageKey = activePage?.dataset?.page;
      const heroH1 = activePage?.querySelector('h1')?.textContent?.trim();
      const subcatBtns = Array.from(document.querySelectorAll('.subcat-btn')).map(b => b.textContent.trim());
      const productCards = Array.from(document.querySelectorAll('.design-card')).map(card => {
        const title = card.querySelector('h4')?.textContent?.trim();
        const price = card.querySelector('.price')?.textContent?.trim();
        const viewBtn = card.querySelector('.btn-view-details');
        const buyBtn = card.querySelector('.buy-now-btn');
        const customLink = card.querySelector('.customisation-link');
        const sizeChips = Array.from(card.querySelectorAll('.size-chip')).map(s => s.dataset.size || s.textContent.trim());
        return {
          title,
          price,
          hasViewBtn: !!viewBtn,
          hasBuyBtn: !!buyBtn,
          hasCustomLink: !!customLink,
          sizeChips
        };
      });

      return {
        pageKey,
        heroH1,
        subcatBtns,
        productCards
      };
    `);

    if (customerPageCheck.heroH1?.includes("Men's Wear") && customerPageCheck.productCards.length >= 1) {
      logPass('Customer Catalogue Page Rendered', `Title: "${customerPageCheck.heroH1}", Subcats: [${customerPageCheck.subcatBtns.join(', ')}], Outfits: ${customerPageCheck.productCards.length}`);
    } else {
      logFail('Customer Catalogue Page Rendered', JSON.stringify(customerPageCheck));
    }

    const snap5 = await cdp.captureScreenshot('report_05_storefront_mens_wear_catalogue.png');
    report.screenshots.push(snap5);

    // ============================================================
    // TEST 6: 3D Flip Card Interactive Mechanics & Size Selection
    // ============================================================
    console.log('\n--- Step 6: Testing 3D Flip Card Mechanics & Buy Now Flow ---');
    const flipCardCheck = await cdp.evaluate(`
      const firstCard = document.querySelector('.design-card');
      const viewBtn = firstCard?.querySelector('.btn-view-details');
      const flipContainer = firstCard?.querySelector('.flip-container');

      // Click View & Buy to flip
      if (viewBtn) viewBtn.click();

      const isFlippedAfterClick = flipContainer?.classList.contains('is-flipped') || flipContainer?.classList.contains('flipped');
      const sizeChips = Array.from(firstCard?.querySelectorAll('.size-chip') || []);
      
      // Select size 'L'
      const chipL = sizeChips.find(c => (c.dataset.size || c.textContent.trim()) === 'L') || sizeChips[0];
      if (chipL) chipL.click();

      const isSelected = chipL?.classList.contains('active') || chipL?.classList.contains('selected');

      return {
        isFlipped: isFlippedAfterClick,
        sizesRendered: sizeChips.map(c => c.dataset.size || c.textContent.trim()),
        sizeSelected: isSelected
      };
    `);

    if (flipCardCheck.isFlipped) {
      logPass('3D Flip Card Interactive Animation', `Card flipped successfully to show sizes: [${flipCardCheck.sizesRendered.join(', ')}]`);
    } else {
      logFail('3D Flip Card Interactive Animation', JSON.stringify(flipCardCheck));
    }

    const snap6 = await cdp.captureScreenshot('report_06_storefront_3d_flip_card.png');
    report.screenshots.push(snap6);

    // ============================================================
    // TEST 7: Quick Add Sub-Folder Modal Test
    // ============================================================
    console.log('\n--- Step 7: Testing Quick Add Sub-Folder Modal ---');
    await cdp.evaluate(`window.location.hash = '#/admin?tab=catalog';`);
    await new Promise(r => setTimeout(r, 600));

    const quickStyleResult = await cdp.evaluate(async () => {
      // Find Men's Wear key
      const merged = window.getMergedCatalog ? window.getMergedCatalog() : {};
      const mensKey = Object.keys(merged).find(k => merged[k].label?.toLowerCase().includes('men')) || 'mens-wear';
      
      // Open modal
      if (typeof window.openQuickAddStyleModal === 'function') {
        window.openQuickAddStyleModal(mensKey);
      }
      
      const modal = document.getElementById('adminQuickStyleModalOverlay');
      const input = document.getElementById('quickStyleNameInput');
      const submitBtn = document.getElementById('quickStyleSubmitBtn');

      if (input) input.value = "Kurtas & Blazers";
      if (submitBtn) await submitBtn.click();

      await new Promise(r => setTimeout(r, 400));
      const updatedCatalog = window.getMergedCatalog ? window.getMergedCatalog() : {};
      const hasStyle = !!updatedCatalog[mensKey]?.categories?.['kurtas-blazers'];

      return {
        modalOpened: modal && window.getComputedStyle(modal).display !== 'none',
        styleAdded: hasStyle
      };
    });

    if (quickStyleResult.styleAdded) {
      logPass('Quick Add Sub-Folder Action', 'Successfully added "Kurtas & Blazers" to Men\'s Wear');
    } else {
      logFail('Quick Add Sub-Folder Action', JSON.stringify(quickStyleResult));
    }

    // ============================================================
    // TEST 8: Quick Add Outfit Modal Test
    // ============================================================
    console.log('\n--- Step 8: Testing Quick Add Outfit Modal ---');
    const quickOutfitResult = await cdp.evaluate(async () => {
      const merged = window.getMergedCatalog ? window.getMergedCatalog() : {};
      const mensKey = Object.keys(merged).find(k => merged[k].label?.toLowerCase().includes('men')) || 'mens-wear';
      const firstStyleKey = Object.keys(merged[mensKey]?.categories || {})[0] || 't-shirts';
      
      if (typeof window.addOutfitToStyle === 'function') {
        await window.addOutfitToStyle(mensKey, firstStyleKey, {
          name: "Graphic Print Premium Tee",
          price: "₹1,099",
          sizes: ['M', 'L']
        });
        if (typeof window.refreshCatalogData === 'function') window.refreshCatalogData();
        if (typeof window.renderAdminCatalog === 'function') window.renderAdminCatalog();
      }

      await new Promise(r => setTimeout(r, 400));
      const updatedCatalog = window.getMergedCatalog ? window.getMergedCatalog() : {};
      const items = updatedCatalog[mensKey]?.categories?.[firstStyleKey]?.items || [];
      const hasItem = items.some(i => i.name === 'Graphic Print Premium Tee');

      return {
        itemAdded: hasItem,
        totalTshirtsItems: items.length
      };
    });

    if (quickOutfitResult.itemAdded) {
      logPass('Quick Add Outfit Action', `Added "Graphic Print Premium Tee" (Total in T-Shirts: ${quickOutfitResult.totalTshirtsItems})`);
    } else {
      logFail('Quick Add Outfit Action', JSON.stringify(quickOutfitResult));
    }

    const snap7 = await cdp.captureScreenshot('report_07_quick_add_outfit_verified.png');
    report.screenshots.push(snap7);

    // ============================================================
    // TEST 9: Temporary Collection Creation & Clean Deletion Flow
    // ============================================================
    console.log('\n--- Step 9: Testing Temporary Collection Deletion Flow ---');
    const deleteTestResult = await cdp.evaluate(async () => {
      // 1. Create a temporary collection
      const tempCol = await window.createNewCollection({
        name: "Temporary Testing Line",
        description: "To be deleted cleanly",
        styles: [{ name: "Samples", items: [] }]
      });

      const key = tempCol.key;
      const mergedAfterCreate = window.getMergedCatalog();
      const createdExists = !!mergedAfterCreate[key];

      // 2. Delete it
      await window.deleteCollection(key);
      const mergedAfterDelete = window.getMergedCatalog();
      const deletedCleanly = !mergedAfterDelete[key];

      return {
        key,
        createdExists,
        deletedCleanly
      };
    });

    if (deleteTestResult.createdExists && deleteTestResult.deletedCleanly) {
      logPass('Dynamic Collection Deletion Flow', `Temporary collection "${deleteTestResult.key}" created and cleanly deleted.`);
    } else {
      logFail('Dynamic Collection Deletion Flow', JSON.stringify(deleteTestResult));
    }

  } catch (err) {
    logFail('Test Suite Execution', err.stack || err.message);
  } finally {
    await cdp.close();
  }

  // Save JSON summary
  const reportPath = join(ARTIFACTS_DIR, 'collections_test_report.json');
  writeFileSync(reportPath, JSON.stringify(report, null, 2));
  console.log(`\n📋 Final Test Results: ${report.passed} Passed, ${report.failed} Failed`);
  console.log(`Report JSON saved to ${reportPath}`);
  return report;
}

runCollectionsTest().catch(console.error);
