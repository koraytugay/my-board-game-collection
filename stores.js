// stores.js - Store & Seller Availability for Want to Buy & Want in Trade Games

let allGames = [];
let filteredGames = [];
let currentSort = 'name';
let currentViewMode = 'grid';

function populateListTypeFilter() {
    const listSelect = document.getElementById('list-filter');
    if (!listSelect) return;

    const currentVal = listSelect.value;
    const wtbCount = allGames.filter(g => g.isWantToBuy).length;
    const tradeCount = allGames.filter(g => g.isWantInTrade).length;
    const likeCount = allGames.filter(g => g.isLikeToHave).length;
    const allCount = allGames.length;

    listSelect.innerHTML = `
        <option value="all">All (${allCount})</option>
        <option value="wanttobuy">Want to Buy (${wtbCount})</option>
        <option value="wantintrade">Want in Trade (${tradeCount})</option>
        <option value="liketohave">Like to Have (${likeCount})</option>
    `;

    if (['all', 'wanttobuy', 'wantintrade', 'liketohave'].includes(currentVal)) {
        listSelect.value = currentVal;
    } else {
        listSelect.value = 'all';
    }
}

function isGameSoldBySeller(game, sellerName) {
    if (!sellerName || sellerName === 'all') return true;
    const listings = getActiveBggListings(game);
    return listings.some(l => (l.seller || '').toLowerCase() === sellerName.toLowerCase());
}

function populateStoreFilter() {
    const storeSelect = document.getElementById('store-filter');
    if (!storeSelect) return;

    const currentValue = storeSelect.value;
    storeSelect.innerHTML = '<option value="all">All Stores</option>';

    const storesWithStock = [];
    STORES.filter(s => s.key !== 'bggMarket').forEach(store => {
        const inStockCount = allGames.filter(game => isGameInStockAtStore(game, store.key)).length;
        if (inStockCount > 0) {
            storesWithStock.push({
                ...store,
                count: inStockCount
            });
        }
    });

    storesWithStock.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

    storesWithStock.forEach(store => {
        const option = document.createElement('option');
        option.value = store.key;
        option.textContent = `${store.name} (${store.count})`;
        storeSelect.appendChild(option);
    });

    if (storesWithStock.some(s => s.key === currentValue)) {
        storeSelect.value = currentValue;
    } else {
        storeSelect.value = 'all';
    }
}

function populateSellerFilter() {
    const sellerSelect = document.getElementById('seller-filter');
    if (!sellerSelect) return;

    const currentValue = sellerSelect.value;
    sellerSelect.innerHTML = '<option value="all">All Sellers</option>';

    const sellerCountMap = new Map();
    allGames.forEach(game => {
        const listings = getActiveBggListings(game);
        const seenForThisGame = new Set();
        listings.forEach(l => {
            if (l.seller && !seenForThisGame.has(l.seller.toLowerCase())) {
                seenForThisGame.add(l.seller.toLowerCase());
                const existing = sellerCountMap.get(l.seller.toLowerCase()) || { seller: l.seller, count: 0 };
                existing.count++;
                sellerCountMap.set(l.seller.toLowerCase(), existing);
            }
        });
    });

    const sellers = Array.from(sellerCountMap.values());
    sellers.sort((a, b) => {
        if (b.count !== a.count) {
            return b.count - a.count;
        }
        return a.seller.localeCompare(b.seller, undefined, { sensitivity: 'base' });
    });

    sellers.forEach(s => {
        const option = document.createElement('option');
        option.value = s.seller;
        option.textContent = `${s.seller} (${s.count})`;
        sellerSelect.appendChild(option);
    });

    if (sellers.some(s => s.seller.toLowerCase() === currentValue.toLowerCase())) {
        sellerSelect.value = currentValue;
    } else {
        sellerSelect.value = 'all';
    }
}

function populateDesignerFilter() {
    const designerSelect = document.getElementById('designer-filter');
    if (!designerSelect) return;

    const currentValue = designerSelect.value;
    designerSelect.innerHTML = '<option value="all">All Designers</option>';

    const designerCountMap = new Map();
    allGames.forEach(game => {
        const designers = game.designers || [];
        designers.forEach(d => {
            if (d && d !== '(Uncredited)') {
                const key = d.toLowerCase();
                const existing = designerCountMap.get(key) || { designer: d, count: 0 };
                existing.count++;
                designerCountMap.set(key, existing);
            }
        });
    });

    const designers = Array.from(designerCountMap.values());
    designers.sort((a, b) => {
        if (b.count !== a.count) {
            return b.count - a.count;
        }
        return a.designer.localeCompare(b.designer, undefined, { sensitivity: 'base' });
    });

    designers.forEach(d => {
        const option = document.createElement('option');
        option.value = d.designer;
        option.textContent = `${d.designer} (${d.count})`;
        designerSelect.appendChild(option);
    });

    if (designers.some(d => d.designer.toLowerCase() === currentValue.toLowerCase())) {
        designerSelect.value = currentValue;
    } else {
        designerSelect.value = 'all';
    }
}

function onStoreFilterChange() {
    const storeSelect = document.getElementById('store-filter');
    const sellerSelect = document.getElementById('seller-filter');
    if (storeSelect && storeSelect.value !== 'all' && sellerSelect) {
        sellerSelect.value = 'all';
    }
    applyFilters();
}

function onSellerFilterChange() {
    const storeSelect = document.getElementById('store-filter');
    const sellerSelect = document.getElementById('seller-filter');
    if (sellerSelect && sellerSelect.value !== 'all' && storeSelect) {
        storeSelect.value = 'all';
    }
    applyFilters();
}

async function fetchAllStoreGames() {
    const loadingEl = document.getElementById('loading');
    const errorEl = document.getElementById('error');
    const controlsEl = document.getElementById('controls');

    try {
        const [
            allCollection,
            storeAvail,
            likeToHaveAvail,
            designersRes,
            skippedSellersData
        ] = await Promise.all([
            getCollection(false).catch(err => { console.warn('Collection load error:', err); return []; }),
            loadAvailabilityFile('availability.json'),
            loadAvailabilityFile('availability-liketohave.json'),
            fetch('designers.json').then(res => res.ok ? res.json() : {}).catch(() => ({})),
            fetch('skipped-sellers.json').then(res => res.ok ? res.json() : []).catch(() => [])
        ]);

        if (Array.isArray(skippedSellersData)) {
            skippedSellersData.forEach(s => skippedBggSellers.add(String(s).toLowerCase()));
        }

        const gameMap = new Map();

        // Include Want to Buy, Want in Trade, and Like to Have games
        const targetCollection = allCollection.filter(game => game.isWantToBuy || game.isWantInTrade || game.isLikeToHave);

        targetCollection.forEach(game => {
            const id = String(game.objectId);
            const designers = designersRes[id]?.designers || [];
            const avail = { ...(storeAvail[id] || {}), ...(likeToHaveAvail[id] || {}) };

            gameMap.set(id, {
                objectId: id,
                name: game.name || 'Unknown Game',
                yearPublished: game.yearPublished || 'N/A',
                thumbnail: game.thumbnail || '',
                image: game.image || game.thumbnail || '',
                minPlayers: game.minPlayers || 0,
                maxPlayers: game.maxPlayers || 0,
                playingTime: game.playingTime || 0,
                rating: game.rating || 0,
                myRating: game.myRating || 0,
                comment: game.comment || '',
                designers: designers,
                isWantToBuy: !!game.isWantToBuy,
                isWantInTrade: !!game.isWantInTrade,
                isLikeToHave: !!game.isLikeToHave,
                availability: JSON.parse(JSON.stringify(avail))
            });
        });

        // Keep all games that have in-stock availability at at least one store/seller
        allGames = Array.from(gameMap.values()).filter(game => isGameInStockAtAnyStore(game));

        populateListTypeFilter();
        populateStoreFilter();
        populateSellerFilter();
        populateDesignerFilter();

        // Check if list, store or seller is in URL query
        const urlParams = new URLSearchParams(window.location.search);
        const listParam = urlParams.get('list');
        const storeParam = urlParams.get('store');
        const sellerParam = urlParams.get('seller');
        if (listParam) {
            const listSelect = document.getElementById('list-filter');
            if (listSelect) listSelect.value = listParam;
        }
        if (storeParam) {
            const storeSelect = document.getElementById('store-filter');
            if (storeSelect) storeSelect.value = storeParam;
        } else if (sellerParam) {
            const sellerSelect = document.getElementById('seller-filter');
            if (sellerSelect) sellerSelect.value = sellerParam;
        }

        filteredGames = [...allGames];
        sortGames(currentSort);

        loadingEl.hidden = true;
        controlsEl.hidden = false;
        renderStockStatus(storeAvail, likeToHaveAvail);
        renderStoreHealth(storeAvail, likeToHaveAvail);

        loadDarkModePreference();

    } catch (error) {
        console.error('Error fetching store games:', error);
        loadingEl.hidden = true;
        errorEl.hidden = false;
        errorEl.textContent = `Failed to load games: ${error.message}`;
    }
}

function sortGames(criteria) {
    currentSort = criteria;

    allGames.sort((a, b) => {
        switch (criteria) {
            case 'name':
                return a.name.localeCompare(b.name);
            case 'rating-desc':
                return b.rating - a.rating;
            case 'rating-asc':
                return a.rating - b.rating;
            case 'year-desc':
                return (parseInt(b.yearPublished) || 0) - (parseInt(a.yearPublished) || 0);
            case 'year-asc':
                return (parseInt(a.yearPublished) || 0) - (parseInt(b.yearPublished) || 0);
            default:
                return 0;
        }
    });

    applyFilters();
}

function applyFilters() {
    const searchInput = document.getElementById('search-input');
    const listFilter = document.getElementById('list-filter');
    const storeFilter = document.getElementById('store-filter');
    const sellerFilter = document.getElementById('seller-filter');
    const playerCountFilter = document.getElementById('player-count');
    const ratingFilter = document.getElementById('rating-filter');
    const designerFilter = document.getElementById('designer-filter');
    const majorDealsCheckbox = document.getElementById('major-deals-only');

    const searchTerm = (searchInput?.value || '').toLowerCase();
    const selectedList = listFilter ? listFilter.value : 'all';
    const selectedStore = storeFilter ? storeFilter.value : 'all';
    const selectedSeller = sellerFilter ? sellerFilter.value : 'all';
    const playerCount = playerCountFilter ? playerCountFilter.value : 'all';
    const rating = ratingFilter ? ratingFilter.value : 'all';
    const designer = designerFilter ? designerFilter.value : 'all';
    const majorDealsOnly = majorDealsCheckbox ? majorDealsCheckbox.checked : false;

    filteredGames = allGames.filter(game => {
        // Search filter
        if (searchTerm && !game.name.toLowerCase().includes(searchTerm)) {
            return false;
        }

        // List filter
        if (selectedList === 'wanttobuy' && !game.isWantToBuy) return false;
        if (selectedList === 'wantintrade' && !game.isWantInTrade) return false;
        if (selectedList === 'liketohave' && !game.isLikeToHave) return false;

        // Major deals filter
        if (majorDealsOnly && !hasGameMajorDeal(game)) return false;

        // Store filter
        if (selectedStore !== 'all') {
            if (!isGameInStockAtStore(game, selectedStore)) return false;
        }

        // Seller filter
        if (selectedSeller !== 'all') {
            if (!isGameSoldBySeller(game, selectedSeller)) return false;
        }

        // Player count filter
        if (playerCount !== 'all') {
            if (playerCount === '1-only') {
                if (game.minPlayers !== 1 || game.maxPlayers !== 1) return false;
            } else if (playerCount === '2-only') {
                if (game.minPlayers !== 2 || game.maxPlayers !== 2) return false;
            } else if (playerCount === '5') {
                if (game.maxPlayers < 5) return false;
            } else {
                const count = parseInt(playerCount);
                if (count < game.minPlayers || count > game.maxPlayers) return false;
            }
        }

        // Rating filter
        if (rating === '8+' && game.rating < 8) return false;
        if (rating === '7+' && game.rating < 7) return false;
        if (rating === '6+' && game.rating < 6) return false;

        // Designer filter
        if (designer !== 'all') {
            const hasDesigner = (game.designers || []).some(d => d.toLowerCase() === designer.toLowerCase());
            if (!hasDesigner) return false;
        }

        return true;
    });

    renderGames();
}

function renderGames() {
    const gamesGridEl = document.getElementById('games-grid');
    if (!gamesGridEl) return;

    if (filteredGames.length === 0) {
        gamesGridEl.innerHTML = '<div class="kt-empty">No games match your filters</div>';
        return;
    }

    gamesGridEl.innerHTML = '';
    filteredGames.forEach(game => {
        gamesGridEl.appendChild(createGameCard(game));
    });
}

function createGameCard(game) {
    const card = document.createElement('div');
    card.className = 'kt-media-card kt-media-card--top kt-media-card--interactive kt-media-card--flow';
    card.onclick = (e) => {
        if (e.target.closest('a') || e.target.closest('button') || e.target.closest('.kt-chip')) return;
        window.open(`https://boardgamegeek.com/boardgame/${game.objectId}`, '_blank');
    };

    let badgesHtml = '';
    if (game.isWantToBuy) badgesHtml += '<span class="kt-badge kt-badge--dark">Want to Buy</span> ';
    if (game.isWantInTrade) badgesHtml += '<span class="kt-badge kt-badge--dark">Want in Trade</span> ';
    if (game.isLikeToHave) badgesHtml += '<span class="kt-badge kt-badge--dark">Like to Have</span> ';
    badgesHtml = badgesHtml.trim();

    const dealInfo = getGameDealInfo(game);
    if (dealInfo) {
        const prevPriceFormatted = formatPrice(dealInfo.previousPrice, dealInfo.storeKey);
        const currPriceFormatted = formatPrice(dealInfo.currentPrice, dealInfo.storeKey);
        badgesHtml += `<span class="kt-badge kt-badge--success" title="Was ${prevPriceFormatted}, now ${currPriceFormatted}">🔥 -${dealInfo.discountPercent}% Deal</span>`;
    }

    if (game.minPlayers <= 1) badgesHtml += '<span class="kt-badge kt-badge--dark">Solo</span>';
    if (game.rating >= 8) badgesHtml += '<span class="kt-badge kt-badge--dark">Highly Rated</span>';

    // Store availability chips
    const chips = [];
    const activeBggListings = getActiveBggListings(game);

    const renderStoreChip = (store, name, storeKey = null, isBggMarket = false) => {
        if (!store || !store.url || !store.available) return '';
        const priceText = formatPrice(store.price, storeKey);
        const hasDeal = store.deal && store.deal.discountPercent >= 20;
        const prevPriceText = hasDeal ? formatPrice(store.deal.previousPrice, storeKey) : '';
        const stale = isStaleCheck(store.lastChecked);
        const chipClass = chipClassFor(isBggMarket ? 'bgg' : storeKind(storeKey)) + (stale ? ' is-dimmed' : '');
        const dealBadge = hasDeal ? `<span class="kt-badge kt-badge--soft-success">-${store.deal.discountPercent}%</span>` : '';
        const staleNote = stale ? ` · as of ${formatCheckDate(store.lastChecked)}, may be out of date` : '';
        return `
            <a href="${store.url}" target="_blank" class="${chipClass}" title="View on ${name}${hasDeal ? ` (Was ${prevPriceText}, now ${priceText})` : ''}${staleNote}">
                <span class="kt-truncate">${name}</span>
                ${priceText ? `<strong class="kt-ml-auto">${priceText} ${dealBadge}</strong>` : ''}
            </a>
        `;
    };

    STORES.filter(s => s.key !== 'bggMarket').forEach(storeDef => {
        const storeData = game.availability?.[storeDef.key];
        chips.push({ kind: storeKind(storeDef.key), price: cadValue(storeData?.price, storeDef.key), html: renderStoreChip(storeData, storeDef.name, storeDef.key) });
    });

    if (activeBggListings.length > 0) {
        activeBggListings.forEach(listing => {
            const label = listing.seller ? `🏷️ ${listing.seller}` : '🏷️ BGG Market';
            chips.push({ kind: 'bgg', price: cadValue(listing.price, 'bggMarket'), html: renderStoreChip({
                available: true,
                price: listing.price,
                url: listing.url,
                lastChecked: game.availability?.bggMarket?.lastChecked
            }, label, 'bggMarket', true) });
        });
    }

    const storeButtonsHtml = orderedChipsHtml(chips);
    let storeHtml = '';
    if (storeButtonsHtml.trim()) {
        storeHtml = `
            <div class="kt-stack kt-gap-1 kt-mt-2">${storeButtonsHtml}</div>
        `;
    }

    const designersText = (game.designers && game.designers.length > 0 && game.designers[0] !== '(Uncredited)')
        ? game.designers.join(', ')
        : '';

    card.innerHTML = `
        <div class="kt-media-card__media">
            <img src="${game.image || game.thumbnail || 'https://via.placeholder.com/300x300?text=No+Image'}" 
                 alt="${escapeHtml(game.name)}"
            loading="lazy"
            onerror="this.onerror=null;this.src='https://via.placeholder.com/300x300?text=No+Image';">
            <div class="kt-media-card__badges">${badgesHtml}</div>
        </div>
        <div class="kt-media-card__body">
            <div class="kt-media-card__title">${escapeHtml(game.name)}</div>
            <div class="kt-media-card__subtitle">${game.yearPublished !== 'N/A' ? game.yearPublished : ''}</div>
            <div class="kt-media-card__meta">
                <div class="kt-meta-item"><span>👥</span> ${game.minPlayers}-${game.maxPlayers}</div>
                <div class="kt-meta-item"><span>⏱️</span> ${game.playingTime} min</div>
                <div class="kt-meta-item"><span>⭐</span> ${game.rating.toFixed(1)}</div>
                ${designersText ? `<div class="kt-meta-item" title="Designer: ${escapeHtml(designersText)}"><span>✍️</span> ${escapeHtml(designersText)}</div>` : ''}
            </div>
            ${storeHtml}
        </div>
    `;
    return card;
}

function changeViewMode(mode) {
    currentViewMode = mode;
    const grid = document.getElementById('games-grid');
    if (grid) {
        grid.className = 'kt-grid' + (mode === 'compact' ? ' view-compact' : mode === 'list' ? ' view-list' : '');
    }
}

function toggleDarkMode(checked) {
    if (checked) {
        document.body.classList.add('dark-mode');
    } else {
        document.body.classList.remove('dark-mode');
    }
    localStorage.setItem('darkMode', checked);
}

function loadDarkModePreference() {
    const isDark = localStorage.getItem('darkMode') === 'true';
    const checkbox = document.getElementById('dark-mode');
    if (checkbox) checkbox.checked = isDark;
    if (isDark) {
        document.body.classList.add('dark-mode');
    }
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    fetchAllStoreGames();
});

// Per-store check results across both lists, so a store that keeps failing (or stopped being
// checked) stands out. Shown under the stock status line.
function renderStoreHealth(...availabilityMaps) {
    document.getElementById('store-health')?.remove();
    const anchor = document.getElementById('stock-status') || document.getElementById('error');
    if (!anchor) return;

    const health = STORES.map(store => {
        let checks = 0, failures = 0, lastSuccess = null;
        for (const map of availabilityMaps) {
            for (const stores of Object.values(map || {})) {
                const data = stores?.[store.key];
                if (!data) continue;
                checks++;
                if (data.lastCheckSuccess === false) failures++;
                else if (data.lastChecked && (!lastSuccess || data.lastChecked > lastSuccess)) lastSuccess = data.lastChecked;
            }
        }
        const stale = !lastSuccess || isStaleCheck(lastSuccess);
        return { ...store, checks, failures, lastSuccess, needsAttention: checks > 0 && (failures > 0 || stale) };
    }).filter(s => s.checks > 0);

    health.sort((a, b) => (b.needsAttention - a.needsAttention) || (b.failures - a.failures) || a.name.localeCompare(b.name));
    const problemCount = health.filter(s => s.needsAttention).length;

    const rows = health.map(s => {
        const status = !s.needsAttention ? '<span class="kt-text-success kt-fw-semibold">OK</span>'
            : !s.lastSuccess ? '<span class="kt-text-danger kt-fw-semibold">Never succeeded</span>'
            : s.failures > 0 ? `<span class="kt-text-danger kt-fw-semibold">${s.failures} failed</span>`
            : '<span class="kt-text-danger kt-fw-semibold">Out of date</span>';
        return `<tr>
            <td>${escapeHtml(s.name)}</td>
            <td class="kt-num">${s.checks - s.failures} / ${s.checks}</td>
            <td title="${s.lastSuccess ? formatCheckDate(s.lastSuccess) : ''}">${s.lastSuccess ? formatCheckAge(s.lastSuccess) : 'never'}</td>
            <td>${status}</td>
        </tr>`;
    }).join('');

    const el = document.createElement('details');
    el.id = 'store-health';
    el.className = 'kt-disclosure kt-card kt-mb-4';
    el.open = problemCount > 0;
    el.innerHTML = `
        <summary class="kt-card__body kt-fs-sm">Store health: ${health.length - problemCount} OK${problemCount ? ` · <strong>${problemCount} need${problemCount === 1 ? 's' : ''} attention</strong>` : ''}</summary>
        <table class="kt-table kt-table--compact">
            <thead><tr><th>Store</th><th class="kt-num">Latest checks OK</th><th>Last success</th><th>Status</th></tr></thead>
            <tbody>${rows}</tbody>
        </table>`;
    anchor.insertAdjacentElement('afterend', el);
}
