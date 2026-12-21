let allGames = [];
let filteredGames = [];
let currentSort = 'name';
let currentViewMode = 'grid';

async function fetchCollection() {
    const loadingEl = document.getElementById('loading');
    const errorEl = document.getElementById('error');
    const controlsEl = document.getElementById('controls');

    try {
        const [collection, lastPlayDates, designersRes, bestAtRes] = await Promise.all([
            getCollection(),
            getLastPlayDates(),
            fetch('designers.json').then(res => res.ok ? res.json() : {}).catch(() => ({})),
            fetch('best-at.json').then(res => res.ok ? res.json() : {}).catch(() => ({}))
        ]);
        
        allGames = collection.map(game => ({
            ...game,
            lastPlayed: lastPlayDates[game.objectId] || '',
            designers: designersRes[game.objectId]?.designers || [],
            bestAt: mergeBestAt(bestAtRes[game.objectId]?.bestAt, game.addBestAt)
        })).map(game => ({
            ...game,
            // A game best at a count is also recommended at it, overrides included.
            recommendedAt: mergeBestAt(bestAtRes[game.objectId]?.recommendedAt, game.bestAt)
        }));
        
        populateDesignerFilter();
        filteredGames = [...allGames];
        
        sortGames(currentSort);
        
        loadingEl.hidden = true;
        controlsEl.hidden = false;
        
        loadDarkModePreference();

    } catch (error) {
        console.error('Error fetching collection:', error);
        loadingEl.hidden = true;
        errorEl.hidden = false;
        errorEl.textContent = `Failed to load collection: ${error.message}`;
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
            case 'myrating-desc':
                return b.myRating - a.myRating;
            case 'myrating-asc':
                return a.myRating - b.myRating;
            case 'plays-desc':
                return b.numPlays - a.numPlays;
            case 'plays-asc':
                return a.numPlays - b.numPlays;
            case 'recently-played':
                if (!a.lastPlayed && !b.lastPlayed) return 0;
                if (!a.lastPlayed) return 1;
                if (!b.lastPlayed) return -1;
                return b.lastPlayed.localeCompare(a.lastPlayed);
            case 'least-recently-played':
                if (!a.lastPlayed && !b.lastPlayed) return 0;
                if (!a.lastPlayed) return -1;
                if (!b.lastPlayed) return 1;
                return a.lastPlayed.localeCompare(b.lastPlayed);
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
    const searchTerm = document.getElementById('search-input').value.toLowerCase();
    const playerCount = document.getElementById('player-count').value;
    const bestAtFilter = document.getElementById('best-at-filter');
    const bestAtVal = bestAtFilter ? bestAtFilter.value : 'all';
    const recommendedAtVal = document.getElementById('recommended-at-filter').value;
    const playTime = document.getElementById('play-time').value;
    const ratingFilter = document.getElementById('rating-filter').value;
    const designerFilter = document.getElementById('designer-filter');
    const designerVal = designerFilter ? designerFilter.value : 'all';
    const unplayedOnly = document.getElementById('unplayed-only').checked;

    filteredGames = allGames.filter(game => {
        const matchesSearch = game.name.toLowerCase().includes(searchTerm);
        
        let matchesPlayers = true;
        if (playerCount !== 'all') {
            if (playerCount === '1-only') {
                matchesPlayers = game.minPlayers === 1 && game.maxPlayers === 1;
            } else if (playerCount === '2-only') {
                matchesPlayers = game.minPlayers === 2 && game.maxPlayers === 2;
            } else if (playerCount === '5') {
                matchesPlayers = game.maxPlayers >= 5;
            } else {
                const count = parseInt(playerCount);
                matchesPlayers = count >= game.minPlayers && count <= game.maxPlayers;
            }
        }

        let matchesBestAt = true;
        if (bestAtVal !== 'all') {
            const bestAtList = game.bestAt || [];
            matchesBestAt = bestAtList.includes(bestAtVal);
        }

        const matchesRecommendedAt = recommendedAtVal === 'all' || game.recommendedAt.includes(recommendedAtVal);

        let matchesTime = true;
        if (playTime !== 'all') {
            const [min, max] = playTime.split('-').map(Number);
            matchesTime = game.playingTime >= min && game.playingTime <= max;
        }

        let matchesRating = true;
        if (ratingFilter !== 'all') {
            const minRating = parseFloat(ratingFilter);
            matchesRating = game.rating >= minRating;
        }

        let matchesDesigner = true;
        if (designerVal !== 'all') {
            const designers = game.designers || [];
            matchesDesigner = designers.some(d => d.toLowerCase() === designerVal.toLowerCase());
        }

        const matchesUnplayed = !unplayedOnly || game.numPlays === 0;

        return matchesSearch && matchesPlayers && matchesBestAt && matchesRecommendedAt && matchesTime && matchesRating && matchesDesigner && matchesUnplayed;
    });

    renderGames();
}

function renderGames() {
    const gamesGridEl = document.getElementById('games-grid');
    
    // Use the classes defined in styles.css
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
    card.className = 'kt-media-card kt-media-card--top kt-media-card--interactive';
    card.onclick = () => {
        if (typeof showGameDetails === 'function') {
            showGameDetails(game.objectId);
        } else {
            window.open(`https://boardgamegeek.com/boardgame/${game.objectId}`, '_blank');
        }
    };

    let badgesHtml = '';
    if (game.numPlays === 0) badgesHtml += '<span class="kt-badge kt-badge--dark">Unplayed</span>';
    if (game.minPlayers <= 1) badgesHtml += '<span class="kt-badge kt-badge--dark">Solo</span>';
    if (game.rating >= 8) badgesHtml += '<span class="kt-badge kt-badge--dark">Highly Rated</span>';
    if (game.myRating >= 9) badgesHtml += '<span class="kt-badge kt-badge--dark">Favorite</span>';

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
                <div class="kt-meta-item"><span>🎲</span> ${game.numPlays} plays</div>
                ${game.lastPlayed ? `<div class="kt-meta-item"><span>📅</span> ${game.lastPlayed}</div>` : ''}
                ${game.bestAt && game.bestAt.length > 0 ? `<div class="kt-meta-item kt-meta-item--full" title="Community best: ${game.bestAt.join(', ')}"><span>✨</span> Best: ${game.bestAt.join(', ')}</div>` : ''}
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
    if (checked) {
        document.body.classList.add('dark-mode');
    } else {
        document.body.classList.remove('dark-mode');
    }
    localStorage.setItem('darkMode', checked);
}

function loadDarkModePreference() {
    const isDark = localStorage.getItem('darkMode') === 'true';
    document.getElementById('dark-mode').checked = isDark;
    if (isDark) {
        document.body.classList.add('dark-mode');
    }
}

// Random Game Functionality
let currentRandomGame = null;

function pickRandomGame() {
    if (filteredGames.length === 0) return;

    const randomIndex = Math.floor(Math.random() * filteredGames.length);
    currentRandomGame = filteredGames[randomIndex];

    document.getElementById('random-game-img').src = currentRandomGame.image || currentRandomGame.thumbnail || 'https://via.placeholder.com/300x300?text=No+Image';
    document.getElementById('random-game-name').textContent = currentRandomGame.name;
    document.getElementById('random-game-year').textContent = currentRandomGame.yearPublished !== 'N/A' ? `(${currentRandomGame.yearPublished})` : '';

    const metaEl = document.getElementById('random-game-meta');
    metaEl.innerHTML = `
        <div class="kt-meta-item"><span>👥</span> ${currentRandomGame.minPlayers}-${currentRandomGame.maxPlayers} players</div>
        <div class="kt-meta-item"><span>⏱️</span> ${currentRandomGame.playingTime} min</div>
        <div class="kt-meta-item"><span>⭐</span> ${currentRandomGame.rating.toFixed(2)}</div>
        ${currentRandomGame.myRating > 0 ? `<div class="kt-meta-item"><span>💚</span> ${currentRandomGame.myRating.toFixed(2)}</div>` : ''}
        <div class="kt-meta-item"><span>🎲</span> ${currentRandomGame.numPlays} plays</div>
        ${currentRandomGame.lastPlayed ? `<div class="kt-meta-item"><span>📅</span> Last played: ${currentRandomGame.lastPlayed}</div>` : ''}
    `;

    document.getElementById('random-modal').classList.add('is-open');
}

function closeRandomModal() {
    document.getElementById('random-modal').classList.remove('is-open');
}

function openRandomGameBGG() {
    if (currentRandomGame) {
        window.open(`https://boardgamegeek.com/boardgame/${currentRandomGame.objectId}`, '_blank');
    }
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('random-game-btn')?.addEventListener('click', pickRandomGame);
    
    // Keyboard shortcut: 'r' for random
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeRandomModal();
        if (e.key === 'r' && !e.ctrlKey && !e.metaKey && e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT') {
            pickRandomGame();
        }
    });
    
    fetchCollection();
});
