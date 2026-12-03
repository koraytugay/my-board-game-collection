// meepletracker.js - In-stock offers from MeepleTracker (meepletracker.json, written by fetch-meepletracker.js)
// for the Want to Buy, Thinking About, Like to Have and Want in Trade games. Prices are shown without shipping.

const MT_LISTS = {
    wanttobuy: 'Want to Buy',
    thinkingabout: 'Thinking About',
    liketohave: 'Like to Have',
    wantintrade: 'Want in Trade'
};

let allGames = [];
let filteredGames = [];
let currentSort = 'name';
let currentViewMode = 'grid';

function listsOf(game) {
    const lists = [];
    if (game.isWantToBuy) lists.push('wanttobuy');
    if (game.isWishlist && game.wishlistPriority === 4) lists.push('thinkingabout');
    if (game.isLikeToHave) lists.push('liketohave');
    if (game.isWantInTrade) lists.push('wantintrade');
    return lists;
}

// Offers matching the store filters in the toolbar, cheapest first.
function visibleOffers(game) {
    const canadaOnly = document.getElementById('canada-only').checked;
    const store = document.getElementById('store-filter').value;
    return game.offers.filter(offer =>
        (!canadaOnly || offer.country === 'CA')
        && (store === 'all' || offer.store === store))
        .map(offer => ({ ...offer, kind: countryKind(offer.country) }))
        .sort(compareOffers);
}

function populateStoreFilter() {
    const select = document.getElementById('store-filter');
    const current = select.value;
    const canadaOnly = document.getElementById('canada-only').checked;
    const counts = new Map();
    allGames.forEach(game => game.offers
        .filter(offer => !canadaOnly || offer.country === 'CA')
        .forEach(offer => counts.set(offer.store, (counts.get(offer.store) || 0) + 1)));
    select.innerHTML = '<option value="all">All Stores</option>';
    [...counts.keys()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' })).forEach(store => {
        const option = document.createElement('option');
        option.value = store;
        option.textContent = `${store} (${counts.get(store)})`;
        select.appendChild(option);
    });
    select.value = counts.has(current) ? current : 'all';
}

function toggleCanadaOnly() {
    populateStoreFilter();
    applyFilters();
}

async function fetchMeepleTracker() {
    const loadingEl = document.getElementById('loading');
    const errorEl = document.getElementById('error');
    try {
        const [collection, response] = await Promise.all([getCollection(false), fetch('meepletracker.json')]);
        if (!response.ok) throw new Error(`meepletracker.json: HTTP ${response.status}`);
        const data = await response.json();

        allGames = collection
            .map(game => ({ ...game, lists: listsOf(game), mt: data.games[game.objectId] }))
            .filter(game => game.lists.length > 0)
            .map(game => ({ ...game, offers: game.mt?.offers || [] }));

        populateStoreFilter();
        loadingEl.hidden = true;
        document.getElementById('controls').hidden = false;
        renderStockStatus({ meepletracker: { all: { lastChecked: data.checked } } });
        loadDarkModePreference();
        applyFilters();
    } catch (error) {
        console.error('Error loading MeepleTracker data:', error);
        loadingEl.hidden = true;
        errorEl.hidden = false;
        errorEl.textContent = `Failed to load MeepleTracker data: ${error.message}`;
    }
}

function sortGames(criteria) {
    currentSort = criteria;
    applyFilters();
}

function compareGames(a, b) {
    // Games without a visible offer go last in both price orders.
    const price = (game, missing) => {
        const prices = visibleOffers(game).map(offer => offer.price);
        return prices.length > 0 ? Math.min(...prices) : missing;
    };
    switch (currentSort) {
        case 'price-asc':
            return price(a, Number.MAX_VALUE) - price(b, Number.MAX_VALUE) || a.name.localeCompare(b.name);
        case 'price-desc':
            return price(b, -1) - price(a, -1) || a.name.localeCompare(b.name);
        case 'rating-desc':
            return b.rating - a.rating;
        case 'year-desc':
            return (parseInt(b.yearPublished) || 0) - (parseInt(a.yearPublished) || 0);
        default:
            return a.name.localeCompare(b.name);
    }
}

function applyFilters() {
    const search = document.getElementById('search-input').value.toLowerCase().trim();
    const list = document.getElementById('list-filter').value;
    const players = document.getElementById('player-count').value;
    // Choosing a store only makes sense for games that have such an offer.
    const needsOffer = document.getElementById('in-stock-only').checked
        || document.getElementById('store-filter').value !== 'all';

    filteredGames = allGames.filter(game => {
        if (search && !game.name.toLowerCase().includes(search)) return false;
        if (list !== 'all' && !game.lists.includes(list)) return false;
        if (players === '1-only' && !(game.minPlayers === 1 && game.maxPlayers === 1)) return false;
        if (players === '2-only' && !(game.minPlayers === 2 && game.maxPlayers === 2)) return false;
        if (players === '5' && game.maxPlayers < 5) return false;
        if (/^[1-4]$/.test(players) && !(Number(players) >= game.minPlayers && Number(players) <= game.maxPlayers)) return false;
        return !needsOffer || visibleOffers(game).length > 0;
    }).sort(compareGames);

    renderGames();
}

function renderGames() {
    const grid = document.getElementById('games-grid');
    grid.className = currentViewMode === 'list' ? 'kt-grid kt-grid--list'
        : currentViewMode === 'compact' ? 'kt-grid kt-grid--compact' : 'kt-grid';
    const inStock = filteredGames.filter(game => visibleOffers(game).length > 0).length;
    document.getElementById('summary').textContent = `${filteredGames.length} games, ${inStock} in stock`;
    if (filteredGames.length === 0) {
        grid.innerHTML = '<div class="kt-empty">No games match your filters</div>';
        return;
    }
    grid.innerHTML = '';
    filteredGames.forEach(game => grid.appendChild(createGameCard(game)));
}

function offerChipHtml(offer) {
    const stale = offer.stale || isStaleCheck(offer.lastSeen);
    const notes = [offer.title, offer.affiliate ? 'affiliate link' : '', `seen ${formatCheckAge(offer.lastSeen)}`].filter(Boolean).join(' · ');
    return `
        <a href="${escapeHtml(offer.url)}" target="_blank" rel="noopener" class="${chipClassFor(countryKind(offer.country))}${stale ? ' is-dimmed' : ''}" title="${escapeHtml(notes)}">
            <span class="kt-truncate">${countryFlag(offer.country)} ${escapeHtml(offer.store)}</span>
            <strong class="kt-ml-auto">$${offer.price.toFixed(2)}</strong>
        </a>`;
}

function createGameCard(game) {
    const card = document.createElement('div');
    card.className = 'kt-media-card kt-media-card--top kt-media-card--interactive kt-media-card--flow';
    card.onclick = event => {
        if (!event.target.closest('a')) showGameDetails(game.objectId);
    };

    const offers = visibleOffers(game);
    const badges = [
        offers.length > 0 ? '<span class="kt-badge kt-badge--success">In Stock</span>' : '',
        ...game.lists.map(list => `<span class="kt-badge kt-badge--dark">${MT_LISTS[list]}</span>`)
    ].join('');

    const notes = [];
    if (!game.mt || !game.mt.checked) notes.push('Not checked yet');
    if (game.mt?.error) notes.push(`Last check failed${game.mt.checked ? `, showing ${formatCheckAge(game.mt.checked)}` : ''}`);
    if (game.mt?.moreOffers) notes.push(`${game.mt.moreOffers} more offers on MeepleTracker`);
    const pageLink = game.mt?.pageUrl
        ? `<a href="${escapeHtml(game.mt.pageUrl)}" target="_blank" rel="noopener" class="kt-fs-xs">All offers on MeepleTracker</a>` : '';

    const name = escapeHtml(game.name);
    card.innerHTML = `
        <div class="kt-media-card__media">
            <img src="${game.image || game.thumbnail}" alt="${name}" loading="lazy">
            <div class="kt-media-card__badges">${badges}</div>
        </div>
        <div class="kt-media-card__body">
            <div class="kt-media-card__title">${name}</div>
            <div class="kt-media-card__subtitle">${game.yearPublished !== 'N/A' ? game.yearPublished : ''}</div>
            <div class="kt-media-card__meta">
                <div class="kt-meta-item"><span>👥</span> ${game.minPlayers}-${game.maxPlayers}</div>
                <div class="kt-meta-item"><span>⏱️</span> ${game.playingTime} min</div>
                <div class="kt-meta-item"><span>⭐</span> ${game.rating.toFixed(1)}</div>
            </div>
            <div class="kt-stack kt-gap-1 kt-mt-2">
                ${offers.map(offerChipHtml).join('')}
                ${notes.map(note => `<div class="kt-fs-xs kt-text-muted">${escapeHtml(note)}</div>`).join('')}
                ${pageLink}
            </div>
        </div>
    `;
    return card;
}

function changeViewMode(mode) {
    currentViewMode = mode;
    renderGames();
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

document.addEventListener('DOMContentLoaded', fetchMeepleTracker);
