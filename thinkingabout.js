// thinkingabout.js - Thinking About Games (no stock checking of our own; offers come from MeepleTracker)

let allGames = [];
let filteredGames = [];
let currentSort = "name";
let currentViewMode = "grid";

async function fetchCollection() {
    const loadingEl = document.getElementById("loading");
    const errorEl = document.getElementById("error");
    const controlsEl = document.getElementById("controls");

    try {
        const [collection, designersRes, mtGames] = await Promise.all([
            getCollection("thinkingabout"),
            fetch("designers.json").then(res => res.ok ? res.json() : {}).catch(() => ({})),
            loadMeepleTracker()
        ]);

        allGames = collection.map(game => ({
            ...game,
            designers: designersRes[game.objectId]?.designers || [],
            mtOffers: getMeepleTrackerOffers(mtGames, game.objectId)
        }));

        populateDesignerFilter();
        filteredGames = [...allGames];
        sortGames(currentSort);

        loadingEl.hidden = true;
        controlsEl.hidden = false;

        loadDarkModePreference();

    } catch (error) {
        console.error("Error fetching Thinking About collection:", error);
        loadingEl.hidden = true;
        errorEl.hidden = false;
        errorEl.textContent = "Failed to load Thinking About games: " + error.message;
    }
}

function populateDesignerFilter() {
    const designerSelect = document.getElementById("designer-filter");
    if (!designerSelect) return;

    const currentValue = designerSelect.value;
    designerSelect.innerHTML = "<option value=\"all\">All Designers</option>";

    const designerCountMap = new Map();
    allGames.forEach(game => {
        const designers = game.designers || [];
        designers.forEach(d => {
            if (d && d !== "(Uncredited)") {
                const key = d.toLowerCase();
                const existing = designerCountMap.get(key) || { designer: d, count: 0 };
                existing.count++;
                designerCountMap.set(key, existing);
            }
        });
    });

    const designers = Array.from(designerCountMap.values());
    designers.sort((a, b) => a.designer.localeCompare(b.designer, undefined, { sensitivity: "base" }));

    designers.forEach(item => {
        const option = document.createElement("option");
        option.value = item.designer;
        option.textContent = item.designer + " (" + item.count + ")";
        designerSelect.appendChild(option);
    });

    if (designers.some(d => d.designer === currentValue)) {
        designerSelect.value = currentValue;
    } else {
        designerSelect.value = "all";
    }
}

function applyFilters() {
    const searchInput = document.getElementById("search-input");
    const playerCountFilter = document.getElementById("player-count");
    const playTimeFilter = document.getElementById("play-time");
    const ratingFilter = document.getElementById("rating-filter");
    const designerFilter = document.getElementById("designer-filter");

    const searchTerm = (searchInput?.value || "").toLowerCase();
    const playerCount = playerCountFilter ? playerCountFilter.value : "all";
    const playTime = playTimeFilter ? playTimeFilter.value : "all";
    const minRating = ratingFilter ? ratingFilter.value : "all";
    const selectedDesigner = designerFilter ? designerFilter.value : "all";

    const inStockOnly = document.getElementById("in-stock-only")?.checked;

    filteredGames = allGames.filter(game => {
        if (inStockOnly && game.mtOffers.length === 0) return false;

        if (searchTerm && !game.name.toLowerCase().includes(searchTerm)) {
            return false;
        }

        if (playerCount !== "all") {
            if (playerCount === "1-only") {
                if (!(game.minPlayers === 1 && game.maxPlayers === 1)) return false;
            } else if (playerCount === "2-only") {
                if (!(game.minPlayers === 2 && game.maxPlayers === 2)) return false;
            } else {
                const count = parseInt(playerCount);
                if (count === 5) {
                    if (game.maxPlayers < 5) return false;
                } else {
                    if (game.minPlayers > count || game.maxPlayers < count) return false;
                }
            }
        }

        if (playTime !== "all") {
            const [min, max] = playTime.split("-").map(Number);
            if (game.playingTime < min || game.playingTime > max) return false;
        }

        if (minRating !== "all") {
            const min = parseFloat(minRating);
            if (game.rating < min) return false;
        }

        if (selectedDesigner !== "all") {
            const designers = game.designers || [];
            if (!designers.includes(selectedDesigner)) return false;
        }

        return true;
    });

    sortGames(currentSort);
}

function sortGames(criteria) {
    currentSort = criteria;

    filteredGames.sort((a, b) => {
        switch (criteria) {
            case "name":
                return a.name.localeCompare(b.name);
            case "rating-desc":
                return b.rating - a.rating;
            case "rating-asc":
                return a.rating - b.rating;
            case "myrating-desc":
                return (b.myRating || 0) - (a.myRating || 0);
            case "myrating-asc":
                return (a.myRating || 0) - (b.myRating || 0);
            case "year-desc":
                return (b.yearPublished || 0) - (a.yearPublished || 0);
            case "year-asc":
                return (a.yearPublished || 0) - (b.yearPublished || 0);
            default:
                return 0;
        }
    });

    renderGames();
}

function renderGames() {
    const gamesGridEl = document.getElementById("games-grid");
    if (!gamesGridEl) return;

    if (currentViewMode === "grid") {
        gamesGridEl.className = "kt-grid";
    } else if (currentViewMode === "compact") {
        gamesGridEl.className = "kt-grid kt-grid--compact";
    } else if (currentViewMode === "list") {
        gamesGridEl.className = "kt-grid kt-grid--list";
    }

    if (filteredGames.length === 0) {
        gamesGridEl.innerHTML = "<div class=\"kt-empty\">No games match your filters</div>";
        return;
    }

    gamesGridEl.innerHTML = "";
    filteredGames.forEach(game => {
        gamesGridEl.appendChild(createGameCard(game));
    });
}

function createGameCard(game) {
    const card = document.createElement("div");
    card.className = "kt-media-card kt-media-card--top kt-media-card--interactive kt-media-card--flow";
    card.onclick = () => {
        if (typeof showGameDetails === "function") {
            showGameDetails(game.objectId);
        } else {
            window.open("https://boardgamegeek.com/boardgame/" + game.objectId, "_blank");
        }
    };

    let badgesHtml = "";
    if (game.mtOffers.length > 0) badgesHtml += "<span class=\"kt-badge kt-badge--success\">In Stock</span>";
    const storeHtml = game.mtOffers.length > 0 ? `<div class="kt-stack kt-gap-1 kt-mt-2">${orderedChipsHtml(game.mtOffers.map(meepleTrackerChip))}</div>` : "";
    if (game.minPlayers <= 1) badgesHtml += "<span class=\"kt-badge kt-badge--dark\">Solo</span>";
    if (game.rating >= 8) badgesHtml += "<span class=\"kt-badge kt-badge--dark\">Highly Rated</span>";

    const myRatingHtml = game.myRating > 0 ? `<div class="kt-meta-item"><span>💚</span> ${game.myRating.toFixed(1)}</div>` : "";
    const commentHtml = game.comment ? `<div class="kt-fs-sm kt-text-secondary kt-mt-2">${escapeHtml(game.comment)}</div>` : "";

    card.innerHTML = `
        <div class="kt-media-card__media">
            <img src="${game.image || game.thumbnail || "https://via.placeholder.com/300x300?text=No+Image"}" 
             alt="${escapeHtml(game.name)}"
             loading="lazy"
             onerror="this.onerror=null;this.src='https://via.placeholder.com/300x300?text=No+Image';">
            <div class="kt-media-card__badges">${badgesHtml}</div>
        </div>
        <div class="kt-media-card__body">
            <div class="kt-media-card__title">${escapeHtml(game.name)}</div>
            <div class="kt-media-card__subtitle">${game.yearPublished !== "N/A" ? game.yearPublished : ""}</div>
            <div class="kt-media-card__meta">
                <div class="kt-meta-item"><span>👥</span> ${game.minPlayers}-${game.maxPlayers}</div>
                <div class="kt-meta-item"><span>⏱️</span> ${game.playingTime} min</div>
                <div class="kt-meta-item"><span>⭐</span> ${game.rating.toFixed(1)}</div>
                ${myRatingHtml}
            </div>
            ${commentHtml}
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
        document.body.classList.add("dark-mode");
    } else {
        document.body.classList.remove("dark-mode");
    }
    localStorage.setItem("darkMode", checked);
}

function loadDarkModePreference() {
    const isDark = localStorage.getItem("darkMode") === "true";
    const checkbox = document.getElementById("dark-mode");
    if (checkbox) checkbox.checked = isDark;
    if (isDark) {
        document.body.classList.add("dark-mode");
    }
}

document.addEventListener("DOMContentLoaded", () => {
    fetchCollection();
});
