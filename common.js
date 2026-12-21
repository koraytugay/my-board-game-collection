// Helpers shared by the pages (loaded as a plain <script> before the others) and the Node
// scripts (require('./common')). Keep it free of DOM and Node APIs.

function escapeHtml(text) {
    if (text === null || text === undefined) return '';
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Player-count labels sort as numbers, with 'Solo' as 1.
function playerCountOrder(count) {
    return count === 'Solo' ? 1 : Number(count);
}

// BGG's best-at counts plus the extra ones from game-overrides.json (addBestAt), in player order.
function mergeBestAt(bggBestAt = [], extra = []) {
    return [...new Set([...bggBestAt, ...extra])].sort((a, b) => playerCountOrder(a) - playerCountOrder(b));
}

// One list of BGG's player-count poll ("best" or "recommended": [{ min, max }]) as labels.
function parsePlayerCounts(ranges) {
    const counts = [];
    for (const range of Array.isArray(ranges) ? ranges : []) {
        const min = parseInt(range.min, 10);
        const max = parseInt(range.max, 10);
        if (isNaN(min) || isNaN(max)) continue;
        for (let count = min; count <= max; count++) {
            const label = count === 1 ? 'Solo' : String(count);
            if (!counts.includes(label)) counts.push(label);
        }
    }
    return counts;
}

if (typeof module !== 'undefined') {
    module.exports = { escapeHtml, playerCountOrder, mergeBestAt, parsePlayerCounts };
}
