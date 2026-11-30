// Synchronous Pre-hydration to eliminate Flash of Unauthenticated Content (FOUC)
(function() {
  try {
    const raw = localStorage.getItem('jayashree_customer');
    if (!raw) return;
    const customer = JSON.parse(raw);
    if (!customer || !customer.email || customer.provider === 'guest') return;

    // Immediately mark document as authenticated before first paint
    document.documentElement.classList.add('user-is-authenticated');

    const displayName = customer.name || customer.displayName || (customer.email ? customer.email.split('@')[0] : 'Customer');
    const initial = (customer.name || customer.displayName || customer.email || 'J').charAt(0).toUpperCase();
    const photoSrc = (customer.photoURL && customer.photoURL.trim()) ? customer.photoURL.trim() : '';

    const hydrateNavbar = function() {
      const openAuthBtn = document.getElementById('openAuthBtn');
      if (openAuthBtn) {
        openAuthBtn.classList.add('is-authenticated');
        openAuthBtn.setAttribute('aria-label', 'Account: ' + displayName);
        openAuthBtn.setAttribute('title', 'Account: ' + displayName);
      }

      const navAvatar = document.getElementById('navProfileAvatar');
      if (navAvatar) {
        if (photoSrc) {
          const existingImg = navAvatar.querySelector('img');
          if (existingImg && existingImg.getAttribute('src') === photoSrc) {
            // Already rendering correct photo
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
          const span = document.createElement('span');
          span.className = 'nav-profile-initial';
          span.id = 'navProfileInitial';
          span.textContent = initial || 'J';
          navAvatar.replaceChildren(span);
        }
      }

      const mobileLabel = document.querySelector('.mobile-auth-label');
      if (mobileLabel) mobileLabel.textContent = 'Account';
    };

    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', hydrateNavbar);
    } else {
      hydrateNavbar();
    }
  } catch (e) {}
})();
