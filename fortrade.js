let allGames = [];
let filteredGames = [];
let currentSort = 'name';
let currentViewMode = 'grid';

async function fetchCollection() {
    const loadingEl = document.getElementById('loading');
    const errorEl = document.getElementById('error');
    const controlsEl = document.getElementById('controls');

    try {
        const [tradeGames, buyGames, forTradeRes, designersRes, skippedSellersData] = await Promise.all([
            getCollection('wantintrade'),
            getCollection('wanttobuy'),
            fetch('fortrade.json').then(res => res.ok ? res.json() : { games: {} }).catch(() => ({ games: {} })),
            fetch('designers.json').then(res => res.ok ? res.json() : {}).catch(() => ({})),
            fetch('skipped-sellers.json').then(res => res.ok ? res.json() : []).catch(() => [])
        ]);

        // Same ignore list as the BGG Market sellers.
        if (Array.isArray(skippedSellersData)) {
            skippedSellersData.forEach(s => skippedBggSellers.add(String(s).toLowerCase()));
        }

        // Want in Trade and Want to Buy games, each once.
        const seen = new Set();
        const collection = [...tradeGames, ...buyGames].filter(g => !seen.has(g.objectId) && seen.add(g.objectId));

        allGames = collection.map(game => ({
            ...game,
            forTrade: forTradeRes.games?.[game.objectId] || null,
            designers: designersRes[game.objectId]?.designers || []
        }));
        
        populateDesignerFilter();
        populateSellerFilter();
        filteredGames = [...allGames];
        sortGames(currentSort);
        
        loadingEl.hidden = true;
        controlsEl.hidden = false;
        
        loadDarkModePreference();

    } catch (error) {
        console.error('Error fetching For Trade data:', error);
        loadingEl.hidden = true;
        errorEl.hidden = false;
        errorEl.textContent = `Failed to load For Trade games: ${error.message}`;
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
        getActiveTraders(game).forEach(listing => {
            if (listing.username) {
                const key = listing.username.toLowerCase();
                const existing = sellersCountMap.get(key) || { seller: listing.username, count: 0 };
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
        option.textContent = `${s.seller} (${s.count})`;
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
            case 'traders-desc':
                return getActiveTraders(b).length - getActiveTraders(a).length || a.name.localeCompare(b.name);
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

        const activeListings = getActiveTraders(game);

        let matchesStock = true;
        if (inStockOnly) {
            matchesStock = activeListings.length > 0;
        }

        let matchesSeller = true;
        if (sellerVal !== 'all') {
            matchesSeller = activeListings.some(l => l.username.toLowerCase() === sellerVal.toLowerCase());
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

    const traders = getActiveTraders(game);

    let badgesHtml = '';
    if (game.minPlayers <= 1) badgesHtml += '<span class="kt-badge kt-badge--dark">Solo</span>';
    if (game.rating >= 8) badgesHtml += '<span class="kt-badge kt-badge--dark">Highly Rated</span>';

    // One chip per trader, linking to their BGG profile; location and condition in the tooltip.
    let storeButtonsHtml = '';
    traders.forEach(t => {
        const place = [t.city, t.state].filter(Boolean).join(', ');
        const title = [`Trader ${t.username}`, place, t.condition, t.comment].filter(Boolean).join(' - ');
        storeButtonsHtml += `
            <a href="https://boardgamegeek.com/user/${encodeURIComponent(t.username)}" target="_blank" class="${chipClassFor('bgg')}" title="${escapeHtml(title)}" onclick="event.stopPropagation()">
                <span class="kt-truncate">${escapeHtml(t.username)}</span>
                ${place ? `<span class="kt-ml-auto kt-truncate">${escapeHtml(place)}</span>` : ''}
            </a>
        `;
    });

    let storeHtml = `
        <div class="kt-stack kt-gap-1 kt-mt-2">
            ${storeButtonsHtml}
        </div>
    `;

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

function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Listers in the crawled country, minus users on the ignore list (skipped-sellers.json).
function getActiveTraders(game) {
    const listers = game.forTrade?.listers || [];
    return listers.filter(t => t.username && !skippedBggSellers.has(t.username.toLowerCase()));
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    fetchCollection();
});
