let allListings = [];
let currentViewMode = 'grid';
const PLACEHOLDER_IMAGE = 'https://via.placeholder.com/300x300?text=No+Image';

// Rough rates for listings priced in other currencies.
const CAD_RATES = { CAD: 1, USD: 1.40, EUR: 1.65, GBP: 1.90 };

async function loadSellers() {
    const loadingEl = document.getElementById('loading');
    const errorEl = document.getElementById('error');

    try {
        const [sellersData, myGames, games, overrides] = await Promise.all([
            fetch('sellers.json').then(res => {
                if (!res.ok) throw new Error(`sellers.json: HTTP ${res.status}`);
                return res.json();
            }),
            loadMyStatuses(),
            fetch('seller-games.json').then(res => res.ok ? res.json() : {}).catch(() => ({})),
            // Corrections for wrong BGG data, as applied by api.js on the other pages.
            fetch('game-overrides.json').then(res => res.ok ? res.json() : {}).catch(() => ({}))
        ]);

        const sellers = Object.entries(sellersData.sellers || {});
        allListings = sellers.flatMap(([seller, data]) => data.listings.map(listing => ({
            ...listing,
            game: games[listing.objectId] ? withOverrides(games[listing.objectId], overrides[listing.objectId]) : null,
            seller,
            cad: listing.price * (CAD_RATES[listing.currency] || 1),
            inCollection: myGames.has(listing.objectId),
            mine: myGames.get(listing.objectId) || {}
        }))).filter(listing => !listing.mine.own && !listing.mine.dontBuy);

        fillSelect('seller-filter', sellers.map(([name]) => [name, `${name} (${allListings.filter(l => l.seller === name).length})`]));
        const conditions = [...new Set(allListings.map(l => l.condition).filter(Boolean))].sort();
        fillSelect('condition-filter', conditions.map(c => [c, c]));

        // Oldest check, so a seller that keeps failing is visible.
        const checked = sellers.map(([, data]) => data.checked).sort()[0];
        if (checked) {
            document.getElementById('subtitle').textContent += ` · checked ${new Date(checked).toLocaleString()}`;
        }

        loadingEl.hidden = true;
        document.getElementById('controls').hidden = false;
        loadDarkModePreference();
        applyFilters();
    } catch (error) {
        console.error('Error loading seller listings:', error);
        loadingEl.hidden = true;
        errorEl.hidden = false;
        errorEl.textContent = `Failed to load seller listings: ${error.message}`;
    }
}

// objectid -> which of my lists the game is on, from collection.xml. Empty if it cannot be loaded.
async function loadMyStatuses() {
    const statuses = new Map();
    try {
        const res = await fetch('collection.xml');
        if (!res.ok) return statuses;
        const xml = new DOMParser().parseFromString(await res.text(), 'text/xml');
        xml.querySelectorAll('item').forEach(item => {
            const status = item.querySelector('status');
            if (!status) return;
            const id = item.getAttribute('objectid');
            const mine = statuses.get(id) || {};
            const has = name => status.getAttribute(name) === '1';
            mine.own = mine.own || has('own');
            mine.buy = mine.buy || has('wanttobuy');
            mine.trade = mine.trade || has('want');
            mine.play = mine.play || has('wanttoplay');
            mine.wishlist = mine.wishlist || has('wishlist');
            // Wishlist priority 5, "Don't Buy This": left off this page.
            mine.dontBuy = mine.dontBuy || (has('wishlist') && status.getAttribute('wishlistpriority') === '5');
            statuses.set(id, mine);
        });
    } catch (error) {
        console.error('Could not load collection.xml:', error);
    }
    return statuses;
}

function fillSelect(id, options) {
    const select = document.getElementById(id);
    options.forEach(([value, label]) => select.add(new Option(label, value)));
}

function matchesList(mine, filter) {
    if (filter === 'all') return true;
    if (filter === 'wanted') return Boolean(mine.buy || mine.trade || mine.play || mine.wishlist);
    return Boolean(mine[filter]);
}

// Applies game-overrides.json: its addBestAt adds to BGG's best-at counts, like mergeBestAt in api.js.
function withOverrides(game, override = {}) {
    const order = count => count === 'Solo' ? 1 : Number(count);
    const bestAt = [...new Set([...(game.bestAt || []), ...(override.addBestAt || [])])].sort((a, b) => order(a) - order(b));
    return { ...game, ...override, bestAt };
}

// Same rules as the filters on the collection page. A game without stats only passes unset filters.
function matchesGame(game, { players, bestAt, playTime, rating }) {
    if ([players, bestAt, playTime, rating].every(value => value === 'all')) return true;
    if (!game) return false;
    if (players !== 'all') {
        const count = parseInt(players);
        if (players.endsWith('-only')) {
            if (game.minPlayers !== count || game.maxPlayers !== count) return false;
        } else if (players === '5') {
            if (game.maxPlayers < 5) return false;
        } else if (count < game.minPlayers || count > game.maxPlayers) {
            return false;
        }
    }
    if (bestAt !== 'all' && !game.bestAt.includes(bestAt)) return false;
    if (playTime !== 'all') {
        const [min, max] = playTime.split('-').map(Number);
        if (game.playingTime < min || game.playingTime > max) return false;
    }
    return rating === 'all' || game.rating >= Number(rating);
}

function applyFilters() {
    const value = id => document.getElementById(id).value;
    const search = value('search-input').toLowerCase().trim();
    const seller = value('seller-filter');
    const condition = value('condition-filter');
    const list = value('list-filter');
    const gameFilters = {
        players: value('player-count'),
        bestAt: value('best-at-filter'),
        playTime: value('play-time'),
        rating: value('rating-filter')
    };

    const listings = allListings.filter(l =>
        (!search || l.name.toLowerCase().includes(search)) &&
        (seller === 'all' || l.seller === seller) &&
        (condition === 'all' || l.condition === condition) &&
        matchesList(l.mine, list) &&
        matchesGame(l.game, gameFilters));

    renderGames(groupByGame(listings), value('sort-select'));
}

// One entry per game, with the listings that passed the filters, cheapest first.
function groupByGame(listings) {
    const games = new Map();
    listings.forEach(listing => {
        if (!games.has(listing.objectId)) games.set(listing.objectId, []);
        games.get(listing.objectId).push(listing);
    });
    return [...games.values()].map(group => group.sort((a, b) => a.cad - b.cad));
}

function renderGames(games, sort) {
    const byName = (a, b) => a[0].name.localeCompare(b[0].name);
    const rating = group => (group[0].game && group[0].game.rating) || 0;
    const sorters = {
        'name': byName,
        'rating-desc': (a, b) => rating(b) - rating(a) || byName(a, b),
        'price-asc': (a, b) => a[0].cad - b[0].cad || byName(a, b),
        'price-desc': (a, b) => b[0].cad - a[0].cad || byName(a, b)
    };

    const total = new Set(allListings.map(l => l.objectId)).size;
    document.getElementById('result-count').textContent = `${games.length} of ${total} games`;

    const grid = document.getElementById('games-grid');
    grid.className = { grid: 'kt-grid', compact: 'kt-grid kt-grid--compact', list: 'kt-grid kt-grid--list' }[currentViewMode];

    if (games.length === 0) {
        grid.innerHTML = '<div class="kt-empty">No games match your filters</div>';
        return;
    }

    grid.innerHTML = '';
    games.sort(sorters[sort]).forEach(group => grid.appendChild(createGameCard(group)));
}

// One chip per listing, as on the Want in Trade page: seller and price, linking to the listing.
function listingChip(listing) {
    const original = listing.currency === 'CAD' ? '' : `${listing.symbol}${listing.price.toFixed(2)} ${listing.currency}`;
    const title = [`View listing by ${listing.seller}`, listing.condition, listing.version, original].filter(Boolean).join(' - ');
    return `
        <a href="${escapeHtml(listing.url)}" target="_blank" class="kt-chip store-chip--bgg" title="${escapeHtml(title)}" onclick="event.stopPropagation()">
            <span class="kt-truncate">🏷️ ${escapeHtml(listing.seller)}</span>
            <strong class="kt-ml-auto">$${listing.cad.toFixed(2)}</strong>
        </a>`;
}

// Same card as the collection page, with the sellers' prices below. Clicking the card opens the game on BGG.
function createGameCard(listings) {
    const first = listings[0];
    const card = document.createElement('div');
    card.className = 'kt-media-card kt-media-card--top kt-media-card--interactive kt-media-card--flow';
    card.onclick = () => window.open(`https://boardgamegeek.com/boardgame/${first.objectId}`, '_blank', 'noopener');

    const game = first.game;
    const badges = [['buy', 'Want to Buy'], ['trade', 'Want in Trade'], ['play', 'Want to Play'], ['wishlist', 'Wishlist']]
        .filter(([key]) => first.mine[key])
        .map(([, label]) => label);
    if (game && game.minPlayers <= 1) badges.push('Solo');
    if (game && game.rating >= 8) badges.push('Highly Rated');

    const image = (game && game.image) || first.image || PLACEHOLDER_IMAGE;
    const meta = game ? `
            <div class="kt-media-card__meta">
                <div class="kt-meta-item"><span>👥</span> ${game.minPlayers}-${game.maxPlayers}</div>
                <div class="kt-meta-item"><span>⏱️</span> ${game.playingTime} min</div>
                <div class="kt-meta-item"><span>⭐</span> ${game.rating.toFixed(1)}</div>
                ${game.bestAt.length ? `<div class="kt-meta-item kt-meta-item--full" title="Community best: ${escapeHtml(game.bestAt.join(', '))}"><span>✨</span> Best: ${escapeHtml(game.bestAt.join(', '))}</div>` : ''}
            </div>` : '';

    card.innerHTML = `
        <div class="kt-media-card__media">
            <img src="${escapeHtml(image)}"
             alt="${escapeHtml(first.name)}"
             loading="lazy"
             onerror="this.onerror=null;this.src='${PLACEHOLDER_IMAGE}';">
            <div class="kt-media-card__badges">${badges.map(label => `<span class="kt-badge kt-badge--dark">${label}</span>`).join('')}</div>
        </div>
        <div class="kt-media-card__body">
            <div class="kt-media-card__title">${escapeHtml(first.name)}</div>
            <div class="kt-media-card__subtitle">${escapeHtml(first.year)}</div>
            ${meta}
            <div class="kt-stack kt-gap-1 kt-mt-2">${listings.map(listingChip).join('')}</div>
            <div class="kt-mt-3" data-actions></div>
        </div>
    `;

    // The script adds a new collection entry, so it is only offered for games that have none yet.
    if (!first.inCollection) {
        const button = document.createElement('button');
        button.className = 'kt-btn kt-btn--sm kt-btn--block';
        button.innerHTML = '💻 Copy Console JS (Don\'t Buy)';
        button.onclick = event => copyConsoleScript(event, { objectId: first.objectId, name: first.name }, button);
        card.querySelector('[data-actions]').appendChild(button);
    }
    return card;
}

function changeViewMode(mode) {
    currentViewMode = mode;
    applyFilters();
}

function toggleDarkMode(checked) {
    document.body.classList.toggle('dark-mode', checked);
    localStorage.setItem('darkMode', checked);
}

function loadDarkModePreference() {
    const isDark = localStorage.getItem('darkMode') === 'true';
    document.getElementById('dark-mode').checked = isDark;
    document.body.classList.toggle('dark-mode', isDark);
}

function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// --- "Don't Buy" console script, as on the Recommended Games page ---
function generateConsoleScript(game) {
    const payload = JSON.stringify({
        item: {
            collid: 0,
            pp_currency: "USD",
            cv_currency: "USD",
            objecttype: "thing",
            objectid: String(game.objectId),
            status: { wishlist: true },
            objectname: game.name,
            wishlistpriority: 5,
            acquisitiondate: null,
            invdate: null
        }
    });

    const safeName = game.name.replace(/['"\\]/g, '\\$&');

    return `fetch('https://boardgamegeek.com/api/collectionitem', { method: 'POST', headers: { 'Content-Type': 'application/json;charset=UTF-8', 'Accept': 'application/json, text/plain, */*' }, credentials: 'include', body: JSON.stringify(${payload}) }).then(r => { if(r.ok) console.log('✅ Added "${safeName}" to BGG wishlist (Don\\'t Buy This)!'); else console.error('❌ Failed:', r.status); }).catch(console.error);`;
}

async function copyConsoleScript(event, game, button) {
    if (event) {
        event.stopPropagation();
    }

    const scriptCode = generateConsoleScript(game);

    try {
        if (navigator.clipboard && navigator.clipboard.writeText) {
            await navigator.clipboard.writeText(scriptCode);
        } else {
            const textarea = document.createElement('textarea');
            textarea.value = scriptCode;
            textarea.style.position = 'fixed';
            textarea.style.opacity = '0';
            document.body.appendChild(textarea);
            textarea.select();
            document.execCommand('copy');
            document.body.removeChild(textarea);
        }

        const originalText = button.innerHTML;
                button.innerHTML = '✓ Copied JS!';
        showToast(`Copied console code for <strong>"${escapeHtml(game.name)}"</strong>! Paste & run in your browser console on boardgamegeek.com.`);

        setTimeout(() => {
            button.innerHTML = originalText;
        }, 3500);

    } catch (err) {
        console.error('Failed to copy JS snippet:', err);
        showToast(`Failed to copy to clipboard`, true);
    }
}

function showToast(message, isError = false) {
    let toastContainer = document.getElementById('toast-container');
    if (!toastContainer) {
        toastContainer = document.createElement('div');
        toastContainer.id = 'toast-container';
        toastContainer.className = 'kt-toast-stack';
        document.body.appendChild(toastContainer);
    }

    const toast = document.createElement('div');
    toast.className = `kt-toast${isError ? ' kt-toast--danger' : ''}`;
    toast.setAttribute('role', isError ? 'alert' : 'status');
    toast.innerHTML = message;
    toastContainer.appendChild(toast);

    setTimeout(() => {
        toast.classList.add('is-visible');
    }, 10);

    setTimeout(() => {
        toast.classList.remove('is-visible');
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, 4000);
}

document.addEventListener('DOMContentLoaded', loadSellers);
