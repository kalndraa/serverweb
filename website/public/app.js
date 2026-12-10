const appRoot = document.querySelector('#app');
const primaryNav = document.querySelector('.primary-nav');
const menuToggle = document.querySelector('.menu-toggle');
const apiNotice = document.querySelector('#api-notice');

const state = {
  botOnline: false,
  apiAvailable: false,
  pageByCategory: { favor: 1, vouches: 1 },
  status: null
};

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[character]);
}

function memberLabel(member) {
  const username = member.username || 'Unknown member';
  const nickname = member.nickname?.trim();
  return nickname && nickname !== username ? `${nickname} (@${username})` : username;
}

async function requestJson(url) {
  const response = await fetch(url, { headers: { Accept: 'application/json' } });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.error || `Request failed (${response.status}).`);
  }
  return body;
}

function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days ? `${days}d ${hours}h` : `${hours}h ${minutes}m`;
}

function formatMemberCount(status) {
  const count = status?.registeredHumanMembers;
  return Number.isSafeInteger(count) && count >= 0 ? count.toLocaleString() : '—';
}

function formatLatency(value) {
  return Number.isFinite(value) && value >= 0 ? `${Math.round(value)} ms` : '—';
}

function showNotice(message) {
  apiNotice.textContent = message;
  apiNotice.hidden = false;
  window.setTimeout(() => { apiNotice.hidden = true; }, 4500);
}

function updateNavigation() {
  const currentPath = window.location.pathname;
  document.querySelectorAll('[data-route]').forEach(link => {
    link.setAttribute('aria-current', link.dataset.route === currentPath ? 'page' : 'false');
    if (link.dataset.route === '/leaderboard' || link.dataset.route === '/statistics') {
      link.hidden = !state.botOnline;
    }
  });
}

function closeMobileNav() {
  primaryNav.classList.remove('is-open');
  menuToggle.setAttribute('aria-expanded', 'false');
}

function renderHome() {
  const memberCount = state.botOnline ? formatMemberCount(state.status) : '—';
  return `
    <section class="page hero">
      <div class="hero-emblem" aria-hidden="true">
        <img src="/assets/misthaven-flower.png" alt="">
      </div>
      <p class="eyebrow">A quiet home for the curious</p>
      <h1 class="hero-title"><span class="sr-only">Misthaven</span><img src="/assets/misthaven-wordmark.png" alt=""></h1>
      <p class="hero-subtitle">Find your place beyond the veil.</p>
      <div class="hero-actions">
        <button class="button button-primary" id="support-link" type="button" disabled title="Support destination is not configured">Support · not configured</button>
        <button class="button" id="invite-link" type="button" disabled title="Discord invitation is not configured">Join community · not configured</button>
        <a class="button button-quiet" href="/owner" data-link>Contact owner <span aria-hidden="true">↗</span></a>
      </div>
      <div class="home-member-stat glass-card" aria-label="Registered human members in Misthaven">
        <strong id="registered-human-members">${memberCount}</strong>
        <span>Members</span>
        <small>registered humans</small>
      </div>
      <p class="hero-note">A community shaped by the people who call it home.</p>
    </section>`;
}

async function renderOwner() {
  appRoot.innerHTML = '<section class="page"><p class="loading">Opening the owner profile…</p></section>';
  try {
    const owner = await requestJson('/api/owner');
    const display = owner.displayName || owner.username;
    const fallback = display ? escapeHtml(display.slice(0, 1).toUpperCase()) : '✦';
    const avatar = owner.avatarUrl
      ? `<img src="${escapeHtml(owner.avatarUrl)}" alt="">`
      : fallback;
    const title = display ? escapeHtml(display) : 'Owner profile';
    const handle = owner.username ? `@${escapeHtml(owner.username)}` : 'Profile details have not been configured.';
    const bio = owner.bio
      ? `<p class="profile-bio">${escapeHtml(owner.bio)}</p>`
      : '<p class="profile-bio">Owner information will appear here when it has been provided.</p>';
    const links = Array.isArray(owner.links) ? owner.links : [];

    appRoot.innerHTML = `
      <section class="page">
        <a class="back-link" href="/" data-link>← Back home</a>
        <header class="section-heading">
          <p class="eyebrow">The keeper of the lantern</p>
          <h1>Owner profile</h1>
        </header>
        <article class="glass-card profile-card">
          <div class="avatar" aria-hidden="true">${avatar}</div>
          <div class="profile-copy">
            <h2>${title}</h2>
            <p>${handle}</p>
            ${owner.discordId ? `<p>Discord ID · ${escapeHtml(owner.discordId)}</p>` : ''}
            ${bio}
            <div class="social-links">
              ${links.map(link => `<a class="text-link" href="${escapeHtml(link.url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(link.label)}</a>`).join('')}
            </div>
          </div>
        </article>
      </section>`;
  } catch (error) {
    appRoot.innerHTML = `<section class="page"><a class="back-link" href="/" data-link>← Back home</a><div class="glass-card notice-card"><strong>Profile unavailable</strong>${escapeHtml(error.message)}</div></section>`;
  }
}

function renderStatus() {
  const online = state.botOnline && state.status;
  const statusText = online ? 'Online' : 'Offline';
  const username = online && state.status.username ? escapeHtml(state.status.username) : 'Not available';
  const botAvatar = online && state.status.avatarUrl
    ? `<span class="avatar avatar-small"><img src="${escapeHtml(state.status.avatarUrl)}" alt=""></span>`
    : '';
  const latency = online ? formatLatency(state.status.latencyMs) : '—';
  const uptime = online ? formatDuration(state.status.uptimeSeconds) : '—';
  const heartbeat = state.status?.lastHeartbeatAt
    ? new Date(state.status.lastHeartbeatAt).toLocaleString()
    : 'No heartbeat received';
  const apiText = state.apiAvailable ? 'Available' : 'Unavailable';

  return `
    <section class="page">
      <header class="section-heading">
        <p class="eyebrow">Connected through the mist</p>
        <h1>Bot status</h1>
        <p>Live status is based on the latest bot heartbeat.</p>
      </header>
      <div class="glass-card status-card">
        <div class="status-row"><span class="status-label">Bot</span><span class="status-value ${online ? 'is-online' : 'offline-copy'}"><span class="status-light"></span>${statusText}</span></div>
        <div class="status-row"><span class="status-label">Bot identity</span><span class="status-value">${botAvatar}${username}</span></div>
        <div class="status-row"><span class="status-label">Discord latency</span><span class="status-value">${latency}</span></div>
        <div class="status-row"><span class="status-label">Uptime</span><span class="status-value">${uptime}</span></div>
        <div class="status-row"><span class="status-label">API</span><span class="status-value">${apiText}</span></div>
        <div class="status-row"><span class="status-label">Last heartbeat</span><span class="status-value">${escapeHtml(heartbeat)}</span></div>
      </div>
    </section>`;
}

function renderUnavailable(title, message) {
  return `<section class="page"><header class="section-heading"><p class="eyebrow">Beyond the veil</p><h1>${escapeHtml(title)}</h1></header><div class="glass-card notice-card"><strong>Temporarily unavailable</strong>${escapeHtml(message)}</div></section>`;
}

async function renderLeaderboard() {
  if (!state.botOnline) {
    appRoot.innerHTML = renderUnavailable('Leaderboard', 'The bot is offline. This page will become available automatically when it reconnects.');
    return;
  }

  const requestedCategory = new URLSearchParams(window.location.search).get('category');
  const category = ['favor', 'vouches'].includes(requestedCategory) ? requestedCategory : 'favor';
  const page = state.pageByCategory[category] || 1;
  const renderPage = (result, error = null) => {
    const rows = result?.items.map(item => `
      <div class="leader-row">
        <span class="rank">${item.rank}</span>
        <span class="leader-identity"><span class="avatar leader-avatar" aria-hidden="true">${item.avatarUrl
          ? `<img src="${escapeHtml(item.avatarUrl)}" alt="" loading="lazy" decoding="async" data-fallback="${escapeHtml((item.nickname || item.username || '?').slice(0, 1).toUpperCase())}">`
          : escapeHtml((item.nickname || item.username || '?').slice(0, 1).toUpperCase())}</span><span class="leader-name">${escapeHtml(memberLabel(item))}</span></span>
        <span class="leader-score">${category === 'favor'
          ? `${Number(item.score).toLocaleString()} Favor`
          : `${Number(item.score).toLocaleString()} Staff Points`}</span>
      </div>`).join('');
    const content = error
      ? `<div class="glass-card notice-card"><strong>Leaderboard unavailable</strong>${escapeHtml(error)}</div>`
      : result
        ? `<div class="glass-card leaderboard">${rows || '<div class="notice-card">No public leaderboard entries are available yet.</div>'}</div>
        <div class="pagination">
          <button class="button button-quiet" type="button" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>Previous</button>
          <span class="page-indicator">Page ${result.pages ? page : 0} of ${result.pages}</span>
          <button class="button button-quiet" type="button" data-page="${page + 1}" ${page >= result.pages ? 'disabled' : ''}>Next</button>
        </div>`
        : '<p class="loading">Gathering the latest standings…</p>';
    appRoot.innerHTML = `
      <section class="page">
        <header class="section-heading">
          <p class="eyebrow">Recognizing community contributions</p>
          <h1>Leaderboard</h1>
          <p>Only configured, approved bot data is shown here.</p>
        </header>
        <div class="toolbar"><label for="leaderboard-category">Category
          <select id="leaderboard-category">
            <option value="favor" ${category === 'favor' ? 'selected' : ''}>Favor</option>
            <option value="vouches" ${category === 'vouches' ? 'selected' : ''}>Staff</option>
          </select>
        </label>${result ? `<span class="status-label">${result.total} entr${result.total === 1 ? 'y' : 'ies'}</span>` : ''}</div>
        ${content}
      </section>`;

    appRoot.querySelectorAll('.leader-avatar img').forEach(image => {
      image.addEventListener('error', () => {
        image.parentElement.textContent = image.dataset.fallback || '?';
      }, { once: true });
    });
    appRoot.querySelector('#leaderboard-category').addEventListener('change', event => {
      const nextCategory = event.target.value;
      history.pushState({}, '', `/leaderboard?category=${nextCategory}`);
      renderLeaderboard();
    });
    appRoot.querySelectorAll('[data-page]').forEach(button => {
      button.addEventListener('click', () => {
        const nextPage = Number(button.dataset.page);
        if (nextPage < 1 || nextPage > result.pages) return;
        state.pageByCategory[category] = nextPage;
        renderLeaderboard();
      });
    });
  };

  renderPage(null);
  try {
    const result = await requestJson(`/api/leaderboard/${category}?page=${page}&limit=10`);
    renderPage(result);
  } catch (error) {
    renderPage(null, error.message);
  }
}

async function renderStatistics() {
  if (!state.botOnline) {
    appRoot.innerHTML = renderUnavailable('Statistics', 'The bot is offline. Statistics will return when a fresh heartbeat is received.');
    return;
  }

  const params = new URLSearchParams(window.location.search);
  const selectedId = params.get('userId') || '';
  const initialSearch = params.get('search') || '';
  appRoot.innerHTML = `
    <section class="page">
      <header class="section-heading"><p class="eyebrow">Member profile</p><h1>Statistics</h1><p>Search by server nickname or Discord username, then select a match to view their profile stats.</p></header>
      <label class="member-search-label" for="member-search">Nickname or username</label>
      <input id="member-search" class="member-search" type="search" minlength="2" maxlength="64" autocomplete="off" placeholder="Type a nickname or username" value="${escapeHtml(initialSearch)}">
      <p class="member-search-hint">Matches use the currently enabled bot-synced leaderboard data.</p>
      <div id="member-search-results" class="member-results" aria-live="polite"></div>
      <div id="member-stats-profile"></div>
    </section>`;

  const input = appRoot.querySelector('#member-search');
  const results = appRoot.querySelector('#member-search-results');
  const profileContainer = appRoot.querySelector('#member-stats-profile');
  let searchSequence = 0;
  let searchTimer;
  let selectedProfileActive = Boolean(selectedId);

  const showSearchMessage = message => {
    results.innerHTML = `<div class="glass-card notice-card">${escapeHtml(message)}</div>`;
  };
  const searchMembers = async query => {
    const sequence = ++searchSequence;
    if (query.length < 2) {
      showSearchMessage('Enter at least 2 characters to search for a member.');
      return;
    }

    results.innerHTML = '<p class="loading">Searching member names…</p>';
    try {
      const response = await requestJson(`/api/bot/stats?search=${encodeURIComponent(query)}`);
      if (sequence !== searchSequence || !input.isConnected) return;
      if (!response.available) {
        showSearchMessage(response.message || 'Member search is currently unavailable.');
        return;
      }
      if (!response.results.length) {
        showSearchMessage('No matching members were found.');
        return;
      }
      results.innerHTML = `<div class="member-result-list">${response.results.map(member => `
        <button class="member-result" type="button" data-member-id="${escapeHtml(member.userId)}" aria-label="View stats for ${escapeHtml(memberLabel(member))}">
          <span class="avatar member-result-avatar" aria-hidden="true">${member.avatarUrl
            ? `<img src="${escapeHtml(member.avatarUrl)}" alt="" loading="lazy" decoding="async" data-fallback="${escapeHtml((member.nickname || member.username || '?').slice(0, 1).toUpperCase())}">`
            : escapeHtml((member.nickname || member.username || '?').slice(0, 1).toUpperCase())}</span>
          <span class="member-result-copy"><strong>${escapeHtml(memberLabel(member))}</strong><small>View member stats</small></span>
          <span class="member-result-arrow" aria-hidden="true">→</span>
        </button>`).join('')}</div>`;
      results.querySelectorAll('.member-result-avatar img').forEach(image => {
        image.addEventListener('error', () => {
          image.parentElement.textContent = image.dataset.fallback || '?';
        }, { once: true });
      });
      results.querySelectorAll('[data-member-id]').forEach(button => {
        button.addEventListener('click', () => {
          const nextParams = new URLSearchParams({ userId: button.dataset.memberId });
          if (input.value.trim()) nextParams.set('search', input.value.trim());
          history.pushState({}, '', `/statistics?${nextParams}`);
          renderStatistics();
        });
      });
    } catch (error) {
      if (sequence === searchSequence && input.isConnected) {
        showSearchMessage(error.message);
      }
    }
  };

  input.addEventListener('input', () => {
    const query = input.value.trim();
    const nextParams = new URLSearchParams();
    if (query) nextParams.set('search', query);
    const queryString = nextParams.toString();
    history.replaceState({}, '', `/statistics${queryString ? `?${queryString}` : ''}`);
    selectedProfileActive = false;
    searchSequence += 1;
    profileContainer.replaceChildren();
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => searchMembers(query), 220);
  });

  const renderProfile = profile => {
    const metrics = [];
    if (profile.favor) {
      metrics.push(
        ['Favor', Number(profile.favor.score).toLocaleString()],
        ['Favor rank', `#${profile.favor.rank}`],
        ['Tier', profile.favor.tier]
      );
    }
    if (profile.vouches) {
      metrics.push(
        ['Staff Points', Number(profile.vouches.score).toLocaleString()],
        ['Staff rank', `#${profile.vouches.rank}`]
      );
    }
    const initial = (profile.nickname || profile.username || '?').slice(0, 1).toUpperCase();
    profileContainer.innerHTML = `
      <article class="glass-card member-profile">
        <div class="member-profile-heading">
          <span class="avatar member-profile-avatar" aria-hidden="true">${profile.avatarUrl
            ? `<img src="${escapeHtml(profile.avatarUrl)}" alt="" data-fallback="${escapeHtml(initial)}">`
            : escapeHtml(initial)}</span>
          <div class="profile-copy"><h2>${escapeHtml(memberLabel(profile))}</h2><p>Member profile</p></div>
        </div>
        ${metrics.length
          ? `<div class="stats-grid member-profile-stats">${metrics.map(([label, value]) => `<article class="glass-card stat-card"><p>${escapeHtml(label)}</p><strong>${escapeHtml(value)}</strong></article>`).join('')}</div>`
          : '<div class="notice-card">No public member statistics are available.</div>'}
      </article>`;
    const image = profileContainer.querySelector('.member-profile-avatar img');
    image?.addEventListener('error', () => {
      image.parentElement.textContent = image.dataset.fallback || '?';
    }, { once: true });
  };

  if (initialSearch) searchMembers(initialSearch.trim());
  else showSearchMessage('Enter at least 2 characters to search for a member.');

  if (selectedId) {
    profileContainer.innerHTML = '<p class="loading">Loading member profile…</p>';
    try {
      const response = await requestJson(`/api/bot/stats?userId=${encodeURIComponent(selectedId)}`);
      if (selectedProfileActive && input.isConnected) renderProfile(response.profile);
    } catch (error) {
      if (selectedProfileActive && input.isConnected) {
        profileContainer.innerHTML = `<div class="glass-card notice-card"><strong>Member stats unavailable</strong>${escapeHtml(error.message)}</div>`;
      }
    }
  }
}

async function renderRoute() {
  closeMobileNav();
  updateNavigation();
  const route = window.location.pathname;

  if (route === '/') {
    appRoot.innerHTML = renderHome();
    try {
      const config = await requestJson('/api/site-config');
      const support = document.querySelector('#support-link');
      const invite = document.querySelector('#invite-link');
      if (config.supportUrl) {
        const link = document.createElement('a');
        link.className = 'button button-primary';
        link.id = 'support-link';
        link.href = config.supportUrl;
        link.textContent = 'Support';
        support.replaceWith(link);
      }
      if (config.discordInviteUrl) {
        const link = document.createElement('a');
        link.className = 'button';
        link.id = 'invite-link';
        link.href = config.discordInviteUrl;
        link.textContent = 'Join community';
        invite.replaceWith(link);
      }
    } catch (error) {
      showNotice(`Some links could not be loaded: ${error.message}`);
    }
    return;
  }
  if (route === '/owner') return renderOwner();
  if (route === '/status') {
    appRoot.innerHTML = renderStatus();
    return;
  }
  if (route === '/leaderboard') return renderLeaderboard();
  if (route === '/statistics') return renderStatistics();
  appRoot.innerHTML = renderUnavailable('Page not found', 'This page does not exist.');
}

async function refreshStatus() {
  const wasBotOnline = state.botOnline;
  try {
    const health = await requestJson('/api/health');
    state.apiAvailable = Boolean(health.available);
  } catch {
    state.apiAvailable = false;
    state.status = null;
    state.botOnline = false;
  }

  if (state.apiAvailable) {
    try {
      state.status = await requestJson('/api/bot/status');
      state.botOnline = Boolean(state.status.online);
    } catch {
      state.status = null;
      state.botOnline = false;
    }
  }

  const memberCount = document.querySelector('#registered-human-members');
  if (memberCount) {
    memberCount.textContent = state.botOnline ? formatMemberCount(state.status) : '—';
  }

  updateNavigation();
  if (window.location.pathname === '/status') {
    appRoot.innerHTML = renderStatus();
  } else if (
    wasBotOnline !== state.botOnline &&
    ['/leaderboard', '/statistics'].includes(window.location.pathname)
  ) {
    renderRoute();
  }
}

function createFloatingSymbols() {
  const field = document.querySelector('.symbol-field');
  const symbols = [
    '☾', '☽', '★', '☆', '✦', '✧', '✶', '✷', '✵', '⛧', '⛤', '⛥',
    '†', '‡', '✝', '✞', '✟', '♱', '♰', '☩', '☦', '☨', '✛', '✠',
    '☼', '☀', '☉', '☪', '◐', '◑', '◒', '◓', '♡', '♥', 'ღ', '❦',
    '❧', 'ꨄ', '୨୧', '𖹭', '☥', '⚚', '⚝', '⚜', '⚕', '∞', '⊙', '◎',
    '◉', '○', '●', '༺', '༻', '۞', '⊕', '⊗', '⊛', '⊙', '666', '☠',
    '♡', '♆', '♇', '⚰', '⚱', '⛓', '⚔', '⚖', '☯', '⚘', '❀', '❁',
    '✿', '❋', '❈', '❉', '❊'
  ];
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  symbols.forEach(symbol => {
    const element = document.createElement('span');
    element.className = 'float-symbol';
    element.textContent = symbol === '666' ? symbol : `${symbol}\uFE0E`;
    element.style.left = `${3 + Math.random() * 94}%`;
    element.style.fontSize = `${13 + Math.random() * 27}px`;
    element.style.setProperty('--duration', `${20 + Math.random() * 22}s`);
    element.style.setProperty('--delay', `${-Math.random() * 42}s`);
    element.style.setProperty('--drift', `${Math.random() * 180 - 90}px`);
    element.style.setProperty('--rotation', `${Math.random() * 100 - 50}deg`);
    element.style.setProperty('--particle-opacity', `${0.08 + Math.random() * 0.15}`);
    if (reducedMotion) {
      element.style.top = `${Math.random() * 92}%`;
      element.style.bottom = 'auto';
      element.style.opacity = '0.12';
      element.style.animation = 'none';
    }
    field.append(element);
  });
}

document.addEventListener('click', event => {
  const link = event.target.closest('a[data-link]');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  const url = new URL(link.href, window.location.origin);
  if (url.origin !== window.location.origin) return;
  event.preventDefault();
  history.pushState({}, '', url.pathname);
  renderRoute();
  appRoot.focus({ preventScroll: true });
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

window.addEventListener('popstate', renderRoute);
menuToggle.addEventListener('click', () => {
  const open = menuToggle.getAttribute('aria-expanded') !== 'true';
  menuToggle.setAttribute('aria-expanded', String(open));
  primaryNav.classList.toggle('is-open', open);
});

createFloatingSymbols();
renderRoute();
refreshStatus();
window.setInterval(refreshStatus, 15000);
