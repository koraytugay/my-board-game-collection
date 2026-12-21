let allGames = [];
let filteredGames = [];
let currentSort = 'name';
const VIEW_MODES = ['large', 'medium', 'small'];
// Cover size, remembered between visits.
let currentViewMode = VIEW_MODES.includes(localStorage.getItem('viewMode')) ? localStorage.getItem('viewMode') : 'medium';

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
            // The game already carries its game-overrides.json fields (addBestAt).
            ...playerCounts(bestAtRes[game.objectId], game)
        }));
        
        populateDesignerFilter();
        filteredGames = [...allGames];
        
        sortGames(currentSort);
        
        loadingEl.hidden = true;
        controlsEl.hidden = false;
        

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
    const value = id => document.getElementById(id).value;
    const searchTerm = value('search-input').toLowerCase();
    const designer = value('designer-filter').toLowerCase();
    const unplayedOnly = document.getElementById('unplayed-only').checked;
    const gameFilters = {
        players: value('player-count'),
        bestAt: value('best-at-filter'),
        recommendedAt: value('recommended-at-filter'),
        playTime: value('play-time'),
        rating: value('rating-filter')
    };

    filteredGames = allGames.filter(game =>
        game.name.toLowerCase().includes(searchTerm) &&
        matchesGameFilters(game, gameFilters) &&
        (designer === 'all' || game.designers.some(d => d.toLowerCase() === designer)) &&
        (!unplayedOnly || game.numPlays === 0));

    renderGames();
}

function renderGames() {
    const gamesGridEl = document.getElementById('games-grid');
    
    // Cover gallery; the view mode picks the row height.
    gamesGridEl.className = `cover-gallery cover-gallery--${currentViewMode}`;

    if (filteredGames.length === 0) {
        gamesGridEl.innerHTML = '<div class="kt-empty">No games match your filters</div>';
        return;
    }

    gamesGridEl.innerHTML = '';
    filteredGames.forEach(game => {
        gamesGridEl.appendChild(createGameCard(game));
    });
}

// A whole, untrimmed cover. Its box takes the image's aspect ratio once loaded, so each row
// of the gallery is one height and is filled edge to edge.
function createGameCard(game) {
    const card = document.createElement('div');
    card.className = 'cover';
    card.title = game.name;
    card.onclick = () => {
        if (typeof showGameDetails === 'function') {
            showGameDetails(game.objectId);
        } else {
            window.open(`https://boardgamegeek.com/boardgame/${game.objectId}`, '_blank');
        }
    };

    const img = document.createElement('img');
    img.alt = game.name;
    img.loading = 'lazy';
    // The small cover first; if it isn't there yet, the full image, then a placeholder.
    const sources = [game.cover, game.image, game.thumbnail, 'https://via.placeholder.com/300x300?text=No+Image'].filter(Boolean);
    img.src = sources.shift();
    img.onload = () => card.style.setProperty('--ratio', img.naturalWidth / img.naturalHeight);
    img.onerror = () => {
        if (sources.length > 0) img.src = sources.shift();
    };
    card.appendChild(img);
    return card;
}

function changeViewMode(mode) {
    currentViewMode = mode;
    localStorage.setItem('viewMode', mode);
    renderGames();
}

// Random game: opens the game details popup for a random game from the current filter.
// Pressing r (or the button) again picks another.
function pickRandomGame() {
    if (filteredGames.length === 0) return;
    const game = filteredGames[Math.floor(Math.random() * filteredGames.length)];
    showGameDetails(game.objectId);
}

// Initialize
document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('view-mode').value = currentViewMode;
    document.getElementById('random-game-btn')?.addEventListener('click', pickRandomGame);
    
    // Keyboard shortcut: 'r' for random
    document.addEventListener('keydown', (e) => {
        if (e.key === 'r' && !e.ctrlKey && !e.metaKey && e.target.tagName !== 'INPUT' && e.target.tagName !== 'SELECT') {
            pickRandomGame();
        }
    });
    
    fetchCollection();
});
