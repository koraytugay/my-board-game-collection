let allGames = [];
let filteredGames = [];
let currentSort = 'name';
let currentViewMode = 'grid';

async function fetchCollection() {
    const loadingEl = document.getElementById('loading');
    const errorEl = document.getElementById('error');
    const controlsEl = document.getElementById('controls');

    try {
        const [collection, availabilityRes, likeToHaveAvailRes, designersRes, mtGames] = await Promise.all([
            getCollection('wantintrade'),
            loadAvailabilityFile('availability.json'),
            loadAvailabilityFile('availability-liketohave.json'),
            fetch('designers.json').then(res => res.ok ? res.json() : {}).catch(() => ({})),
            loadMeepleTracker()
        ]);
        
        allGames = collection.map(game => ({
            ...game,
            availability: { ...(availabilityRes[game.objectId] || {}), ...(likeToHaveAvailRes[game.objectId] || {}) },
            designers: designersRes[game.objectId]?.designers || [],
            mtOffers: getMeepleTrackerOffers(mtGames, game.objectId)
        }));
        
        populateDesignerFilter();
        populateSellerFilter();
        filteredGames = [...allGames];
        sortGames(currentSort);
        
        loadingEl.hidden = true;
        controlsEl.hidden = false;
        renderStockStatus(availabilityRes, likeToHaveAvailRes);
        
        loadDarkModePreference();

    } catch (error) {
        console.error('Error fetching Want in Trade collection:', error);
        loadingEl.hidden = true;
        errorEl.hidden = false;
        errorEl.textContent = `Failed to load Want in Trade games: ${error.message}`;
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

function populateSellerFilter() {
    const sellerSelect = document.getElementById('seller-filter');
    if (!sellerSelect) return;

    const currentValue = sellerSelect.value;
    sellerSelect.innerHTML = '<option value="all">All Sellers</option>';

    const sellersCountMap = new Map();
    allGames.forEach(game => {
        const activeListings = getActiveBggListings(game);
        activeListings.forEach(listing => {
            if (listing.seller && listing.seller !== 'Unknown') {
                const key = listing.seller.toLowerCase();
                const existing = sellersCountMap.get(key) || { seller: listing.seller, count: 0 };
                existing.count++;
                sellersCountMap.set(key, existing);
            }
        });
    });

    const sellers = Array.from(sellersCountMap.values());
    sellers.sort((a, b) => {
        if (b.count !== a.count) {
            return b.count - a.count;
        }
        return a.seller.localeCompare(b.seller, undefined, { sensitivity: 'base' });
    });

    sellers.forEach(s => {
        const option = document.createElement('option');
        option.value = s.seller;
        option.textContent = `🏷️ ${s.seller} (${s.count})`;
        sellerSelect.appendChild(option);
    });

    if (sellers.some(s => s.seller.toLowerCase() === currentValue.toLowerCase())) {
        sellerSelect.value = currentValue;
    } else {
        sellerSelect.value = 'all';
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
    const ratingFilter = document.getElementById('rating-filter');
    const playerCountFilter = document.getElementById('player-count');
    const inStockCheckbox = document.getElementById('in-stock-only');
    const sellerFilter = document.getElementById('seller-filter');
    const designerFilter = document.getElementById('designer-filter');

    const searchTerm = searchInput ? searchInput.value.toLowerCase().trim() : '';
    const ratingVal = ratingFilter ? ratingFilter.value : 'all';
    const playerCountVal = playerCountFilter ? playerCountFilter.value : 'all';
    const inStockOnly = inStockCheckbox ? inStockCheckbox.checked : false;
    const sellerVal = sellerFilter ? sellerFilter.value : 'all';
    const designerVal = designerFilter ? designerFilter.value : 'all';

    filteredGames = allGames.filter(game => {
        const matchesSearch = !searchTerm || game.name.toLowerCase().includes(searchTerm);

        let matchesRating = true;
        if (ratingVal !== 'all') {
            const minRating = parseFloat(ratingVal.replace('+', ''));
            matchesRating = game.rating >= minRating;
        }

        let matchesPlayers = true;
        if (playerCountVal !== 'all') {
            if (playerCountVal === '1-only') {
                matchesPlayers = game.minPlayers === 1 && game.maxPlayers === 1;
            } else if (playerCountVal === '2-only') {
                matchesPlayers = game.minPlayers === 2 && game.maxPlayers === 2;
            } else if (playerCountVal === '5') {
                matchesPlayers = game.maxPlayers >= 5;
            } else {
                const count = parseInt(playerCountVal);
                matchesPlayers = count >= game.minPlayers && count <= game.maxPlayers;
            }
        }

        const activeListings = getActiveBggListings(game);

        let matchesStock = true;
        if (inStockOnly) {
            matchesStock = activeListings.length > 0 || game.mtOffers.length > 0;
        }

        let matchesSeller = true;
        if (sellerVal !== 'all') {
            matchesSeller = activeListings.some(l => l.seller && l.seller.toLowerCase() === sellerVal.toLowerCase());
        }

        let matchesDesigner = true;
        if (designerVal !== 'all') {
            const designers = game.designers || [];
            matchesDesigner = designers.some(d => d.toLowerCase() === designerVal.toLowerCase());
        }

        return matchesSearch && matchesRating && matchesPlayers && matchesStock && matchesSeller && matchesDesigner;
    });

    renderGames();
}

function renderGames() {
    const gamesGridEl = document.getElementById('games-grid');
    
    if (currentViewMode === 'grid') {
        gamesGridEl.className = 'kt-grid';
    } else if (currentViewMode === 'compact') {
        gamesGridEl.className = 'kt-grid kt-grid--compact';
    } else if (currentViewMode === 'list') {
        gamesGridEl.className = 'kt-grid kt-grid--list';
    }
    
    if (filteredGames.length === 0) {
        gamesGridEl.innerHTML = '<div class="kt-empty">No games match your filters</div>';
        return;
    }

    gamesGridEl.innerHTML = '';
    filteredGames.forEach(game => {
        gamesGridEl.appendChild(createGameCard(game));
    });
}

function ownStoreChipHtml(storeKey, data) {
    const name = STORES.find(store => store.key === storeKey).name;
    const stale = isStaleCheck(data.lastChecked);
    return `
        <a href="${data.url}" target="_blank" class="${chipClassFor(storeKind(storeKey))}${stale ? ' is-dimmed' : ''}" title="View on ${name}" onclick="event.stopPropagation()">
            <span class="kt-truncate">${name}</span>
            <strong class="kt-ml-auto">${formatPrice(data.price, storeKey)}</strong>
        </a>
    `;
}

function createGameCard(game) {
    const card = document.createElement('div');
    card.className = 'kt-media-card kt-media-card--top kt-media-card--interactive kt-media-card--flow';
    card.onclick = () => {
        if (typeof showGameDetails === 'function') {
            showGameDetails(game.objectId);
        } else {
            window.open(`https://boardgamegeek.com/boardgame/${game.objectId}`, '_blank');
        }
    };

    const activeBggListings = getActiveBggListings(game);
    const isInStock = activeBggListings.length > 0 || game.mtOffers.length > 0;

    let badgesHtml = '';
    if (isInStock) {
        badgesHtml += '<span class="kt-badge kt-badge--success">In Stock</span>';
    }
    if (game.minPlayers <= 1) badgesHtml += '<span class="kt-badge kt-badge--dark">Solo</span>';
    if (game.rating >= 8) badgesHtml += '<span class="kt-badge kt-badge--dark">Highly Rated</span>';

    // Store availability / BGG Market chips
    const chips = [];
    if (activeBggListings.length > 0) {
        activeBggListings.forEach(listing => {
            const label = listing.seller ? `🏷️ ${listing.seller}` : '🏷️ BGG Market';
            const priceText = formatPrice(listing.price, 'bggMarket');
            chips.push({ kind: 'bgg', price: cadValue(listing.price, 'bggMarket'), html: `
                <a href="${listing.url}" target="_blank" class="${chipClassFor('bgg')}" title="View listing by ${listing.seller || 'BGG Market'}" onclick="event.stopPropagation()">
                    <span class="kt-truncate">${label}</span>
                    ${priceText ? `<strong class="kt-ml-auto">${priceText}</strong>` : ''}
                </a>
            ` });
        });
    }

    // Retail stores from MeepleTracker; where our own check has the same store in stock, ours is shown instead.
    chips.push(...game.mtOffers.map(offer => offer.key && isGameInStockAtStore(game, offer.key)
        ? { kind: storeKind(offer.key), price: cadValue(game.availability[offer.key].price, offer.key), html: ownStoreChipHtml(offer.key, game.availability[offer.key]) }
        : meepleTrackerChip(offer)));
    const storeButtonsHtml = orderedChipsHtml(chips);

    let storeHtml = '';
    if (storeButtonsHtml.trim()) {
        storeHtml = `
            <div class="kt-stack kt-gap-1 kt-mt-2">${storeButtonsHtml}</div>
        `;
    }

    card.innerHTML = `
        <div class="kt-media-card__media">
            <img src="${game.image || game.thumbnail || 'https://via.placeholder.com/300x300?text=No+Image'}" 
             alt="${game.name}"
             loading="lazy"
             onerror="this.onerror=null;this.src='https://via.placeholder.com/300x300?text=No+Image';">
            <div class="kt-media-card__badges">${badgesHtml}</div>
        </div>
        <div class="kt-media-card__body">
            <div class="kt-media-card__title">${game.name}</div>
            <div class="kt-media-card__subtitle">${game.yearPublished !== 'N/A' ? game.yearPublished : ''}</div>
            <div class="kt-media-card__meta">
                <div class="kt-meta-item"><span>👥</span> ${game.minPlayers}-${game.maxPlayers}</div>
                <div class="kt-meta-item"><span>⏱️</span> ${game.playingTime} min</div>
                <div class="kt-meta-item"><span>⭐</span> ${game.rating.toFixed(1)}</div>
                ${game.myRating > 0 ? `<div class="kt-meta-item"><span>💚</span> ${game.myRating.toFixed(1)}</div>` : ''}
            </div>
            ${storeHtml}
        </div>
    `;
    return card;
}

function changeViewMode(mode) {
    currentViewMode = mode;
    renderGames();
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
    fetchCollection();
});
