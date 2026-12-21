const fs = require('fs');
const { execSync } = require('child_process');
const nodemailer = require('nodemailer');
const { STORE_REGISTRY, buildStoreKeyAliases } = require('./store-registry');

const isLikeToHave = process.argv.includes('--like-to-have') || process.argv.includes('--liketohave') || process.env.CHECK_TYPE === 'liketohave';
const AVAILABILITY_FILE = isLikeToHave ? 'availability-liketohave.json' : 'availability.json';
const NOTIFIED_SNAPSHOT_FILE = isLikeToHave ? 'last-notified-availability-liketohave.json' : 'last-notified-availability.json';
const COLLECTION_FILE = 'collection.xml';

const STORE_META = Object.fromEntries(
    STORE_REGISTRY.map(store => [store.key, { name: store.name, icon: store.flag }])
);

const path = require('path');

let skippedMatches = [];
try {
    const skippedMatchesFile = path.join(__dirname, 'skipped-matches.js');
    if (fs.existsSync(skippedMatchesFile)) {
        skippedMatches = require(skippedMatchesFile);
    }
} catch (e) {
    console.error('Error reading skipped-matches.js:', e);
}
if (!Array.isArray(skippedMatches)) skippedMatches = [];

function decodeXmlEntities(str) {
    if (!str) return '';
    return str
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#039;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&#x27;/g, "'")
        .replace(/&#(\d+);/g, (match, dec) => String.fromCharCode(dec));
}

const STORE_KEY_ALIASES = buildStoreKeyAliases();

function resolveStoreKey(storeInput) {
    if (!storeInput) return '';
    const clean = String(storeInput).toLowerCase().replace(/[^a-z0-9]/g, '');
    return STORE_KEY_ALIASES[clean] || clean;
}

function normalizeGameTitle(str) {
    if (!str) return '';
    return decodeXmlEntities(String(str))
        .toLowerCase()
        .replace(/['’`]/g, '')
        .replace(/[^a-z0-9]/g, '');
}

function isMatchSkipped(skippedList, storeKey, gameName, gameObjectId = null) {
    if (!Array.isArray(skippedList) || skippedList.length === 0) return false;
    const resolvedTargetStore = resolveStoreKey(storeKey);
    const normGame = normalizeGameTitle(gameName);
    const idStr = gameObjectId ? String(gameObjectId).trim() : null;

    for (const item of skippedList) {
        let s = null;
        let g = null;
        if (Array.isArray(item)) {
            s = item[0];
            g = item[1];
        } else if (item && typeof item === 'object') {
            s = item.store || item.storeKey || item.storeName;
            g = item.game || item.gameName || item.name || item.objectId;
        }
        if (!s || !g) continue;

        const resolvedEntryStore = resolveStoreKey(s);
        if (resolvedEntryStore.toLowerCase() !== resolvedTargetStore.toLowerCase()) {
            continue;
        }

        if (idStr && String(g).trim() === idStr) {
            return true;
        }

        if (normalizeGameTitle(g) === normGame) {
            return true;
        }
    }
    return false;
}

function getGameDetailsMap() {
    const map = {};
    if (fs.existsSync(COLLECTION_FILE)) {
        try {
            const content = fs.readFileSync(COLLECTION_FILE, 'utf8');
            const itemRegex = /<item objecttype="thing" objectid="(\d+)"[^>]*>([\s\S]*?)<\/item>/g;
            let match;
            while ((match = itemRegex.exec(content)) !== null) {
                const objectId = match[1];
                const itemContent = match[2];
                const nameMatch = /<name[^>]*>([^<]+)<\/name>/.exec(itemContent);
                const imageMatch = /<image>([^<]+)<\/image>/.exec(itemContent);
                const thumbMatch = /<thumbnail>([^<]+)<\/thumbnail>/.exec(itemContent);
                const yearMatch = /<yearpublished>([^<]+)<\/yearpublished>/.exec(itemContent);
                if (!map[objectId]) {
                    map[objectId] = {
                        name: nameMatch ? decodeXmlEntities(nameMatch[1].trim()) : `Game #${objectId}`,
                        image: imageMatch ? imageMatch[1] : (thumbMatch ? thumbMatch[1] : ''),
                        thumbnail: thumbMatch ? thumbMatch[1] : (imageMatch ? imageMatch[1] : ''),
                        year: yearMatch ? yearMatch[1] : ''
                    };
                }
            }
        } catch (e) {
            console.error('Error parsing collection.xml:', e.message);
        }
    }
    return map;
}

function getPreviousAvailability() {
    if (fs.existsSync(NOTIFIED_SNAPSHOT_FILE)) {
        try {
            const content = fs.readFileSync(NOTIFIED_SNAPSHOT_FILE, 'utf8');
            if (content && content.trim()) {
                return JSON.parse(content);
            }
        } catch (e) {
            console.error(`[WARN] Could not parse ${NOTIFIED_SNAPSHOT_FILE}:`, e.message);
        }
    }

    // Fallback if snapshot file does not exist yet
    try {
        const stdout = execSync(`git show HEAD:${AVAILABILITY_FILE}`, {
            encoding: 'utf8',
            stdio: ['pipe', 'pipe', 'ignore'],
            maxBuffer: 10 * 1024 * 1024
        });
        if (stdout && stdout.trim()) {
            return JSON.parse(stdout);
        }
    } catch (e) {}

    return getCurrentAvailability();
}

function saveNotifiedSnapshot(data) {
    try {
        const tempFile = `${NOTIFIED_SNAPSHOT_FILE}.tmp.${Date.now()}`;
        fs.writeFileSync(tempFile, JSON.stringify(data, null, 2), 'utf8');
        fs.renameSync(tempFile, NOTIFIED_SNAPSHOT_FILE);
        console.log(`[INFO] Saved notification snapshot to ${NOTIFIED_SNAPSHOT_FILE}`);
    } catch (e) {
        console.error(`[ERROR] Failed to save snapshot ${NOTIFIED_SNAPSHOT_FILE}:`, e.message);
    }
}

function getCurrentAvailability() {
    if (fs.existsSync(AVAILABILITY_FILE)) {
        try {
            return JSON.parse(fs.readFileSync(AVAILABILITY_FILE, 'utf8'));
        } catch (e) {
            console.error('Error reading current availability.json:', e.message);
        }
    }
    return {};
}

function normalizePrice(price) {
    if (!price && price !== 0) return null;
    const clean = String(price).replace(/[^0-9.]/g, '').trim();
    return clean || null;
}

function formatPrice(price, storeKey = null) {
    if (!price && price !== 0) return '';
    const str = String(price).trim();
    if (!str) return '';

    const clean = str.replace(/,/g, '');
    const match = clean.match(/[0-9]+(?:\.[0-9]+)?/);
    if (!match) return str;
    const num = parseFloat(match[0]);
    if (isNaN(num)) return str;

    const storeCurrency = STORE_REGISTRY.find(store => store.key === storeKey)?.currency || null;
    let cadPrice;
    if (str.includes('€') || /\bEUR\b/i.test(str) || storeCurrency === 'EUR') {
        cadPrice = num * 1.65;
    } else if (str.includes('£') || /\bGBP\b/i.test(str) || storeCurrency === 'GBP') {
        cadPrice = num * 1.90;
    } else if (/\bUSD\b/i.test(str) || /\$US\b/i.test(str) || /US\$/i.test(str) || storeCurrency === 'USD') {
        cadPrice = num * 1.40;
    } else {
        cadPrice = num;
    }

    return `$${cadPrice.toFixed(2)}`;
}

function extractNumericPrice(priceStr) {
    if (!priceStr) return null;
    const clean = String(priceStr).replace(/,/g, '');
    const match = clean.match(/[0-9]+(?:\.[0-9]+)?/);
    return match ? parseFloat(match[0]) : null;
}

function isStoreAvailable(storeData, storeKey = null, gameName = null, gameId = null) {
    if (!storeData || !storeData.available) return false;
    if (storeKey && isMatchSkipped(skippedMatches, storeKey, gameName, gameId)) return false;
    const num = extractNumericPrice(storeData.price);
    if (num !== null && num <= 5.0) return false;
    return true;
}

const MIN_PRICE_CHANGE_THRESHOLD = 5.0;

function computeDiff(prevData, currData, gamesMap) {
    const newlyAvailable = [];
    const noLongerAvailable = [];
    const majorDeals = [];
    const priceChanges = [];
    const bggMarketNewListings = [];

    const allGameIds = new Set([...Object.keys(prevData), ...Object.keys(currData)]);

    for (const gameId of allGameIds) {
        const prevStores = prevData[gameId] || {};
        const currStores = currData[gameId] || {};

        // If a game was completely removed from the monitored list (no longer in currData),
        // do not trigger false "out of stock" alerts.
        if (!currData[gameId] || Object.keys(currStores).length === 0) {
            continue;
        }

        const gameInfo = gamesMap[gameId] || { name: `Game #${gameId}`, bggUrl: `https://boardgamegeek.com/boardgame/${gameId}` };
        const gameName = gameInfo.name;
        const bggUrl = `https://boardgamegeek.com/boardgame/${gameId}`;

        const allStoreKeys = new Set([...Object.keys(prevStores), ...Object.keys(currStores)]);

        // Check overall availability across all stores
        const wasInStockAnywhere = Object.entries(prevStores).some(([key, data]) => {
            if (key === 'bggMarket') {
                const active = (Array.isArray(data?.listings) ? data.listings : []).filter(l => !l.ignored && (extractNumericPrice(l.price) === null || extractNumericPrice(l.price) > 5.0));
                return active.length > 0;
            }
            return isStoreAvailable(data, key, gameName, gameId);
        });

        const isInStockAnywhere = Object.entries(currStores).some(([key, data]) => {
            if (key === 'bggMarket') {
                const active = (Array.isArray(data?.listings) ? data.listings : []).filter(l => !l.ignored && (extractNumericPrice(l.price) === null || extractNumericPrice(l.price) > 5.0));
                return active.length > 0;
            }
            return isStoreAvailable(data, key, gameName, gameId);
        });

        for (const storeKey of allStoreKeys) {
            const prev = prevStores[storeKey] || {};
            const curr = currStores[storeKey] || {};
            const storeMeta = STORE_META[storeKey] || { name: storeKey, icon: '🏪' };
            const storeName = `${storeMeta.icon} ${storeMeta.name}`;

            if (storeKey === 'bggMarket') {
                // Compare BGG Market listings (only active, non-ignored listings > $5.0)
                const prevListings = (Array.isArray(prev.listings) ? prev.listings : []).filter(l => !l.ignored && (extractNumericPrice(l.price) === null || extractNumericPrice(l.price) > 5.0));
                const currListings = (Array.isArray(curr.listings) ? curr.listings : []).filter(l => !l.ignored && (extractNumericPrice(l.price) === null || extractNumericPrice(l.price) > 5.0));

                // Detect new listings in BGG Market
                for (const currItem of currListings) {
                    const existsInPrev = prevListings.some(p => p.seller && p.seller.toLowerCase() === currItem.seller.toLowerCase() && p.price === currItem.price);
                    if (!existsInPrev) {
                        bggMarketNewListings.push({
                            gameId,
                            gameName,
                            bggUrl,
                            seller: currItem.seller || 'Unknown',
                            price: formatPrice(currItem.price, 'bggMarket'),
                            condition: currItem.condition || '',
                            url: currItem.url || bggUrl
                        });
                    }
                }
                continue;
            }

            const wasAvail = isStoreAvailable(prev, storeKey, gameName, gameId);
            const isAvail = isStoreAvailable(curr, storeKey, gameName, gameId);

            // 1. Newly in stock
            if (!wasAvail && isAvail) {
                newlyAvailable.push({
                    gameId,
                    gameName,
                    bggUrl,
                    storeKey,
                    storeName,
                    price: formatPrice(curr.price, storeKey),
                    url: curr.url || bggUrl,
                    wasInStockAnywhere
                });
            }
            // 2. No longer in stock (only if check succeeded and store was actively checked to avoid network glitch false alarms)
            else if (wasAvail && !isAvail && curr && curr.lastCheckSuccess === true) {
                noLongerAvailable.push({
                    gameId,
                    gameName,
                    bggUrl,
                    storeKey,
                    storeName,
                    wasPrice: formatPrice(prev.price, storeKey),
                    url: prev.url || curr.url || bggUrl,
                    isNowCompletelyOutOfStock: !isInStockAnywhere
                });
            }
            // 3. Price change / Major Deal for an in-stock game (only if URL is identical to avoid comparing different editions)
            else if (wasAvail && isAvail && prev.price && curr.price && (!prev.url || !curr.url || prev.url === curr.url)) {
                const normPrev = parseFloat(normalizePrice(prev.price));
                const normCurr = parseFloat(normalizePrice(curr.price));
                if (!isNaN(normPrev) && !isNaN(normCurr)) {
                    const priceDrop = normPrev - normCurr;
                    const discountPercent = normPrev > 0 ? Math.round((priceDrop / normPrev) * 100) : 0;
                    if (discountPercent >= 20) {
                        majorDeals.push({
                            gameId,
                            gameName,
                            bggUrl,
                            storeKey,
                            storeName,
                            oldPrice: formatPrice(prev.price, storeKey),
                            newPrice: formatPrice(curr.price, storeKey),
                            discountPercent,
                            url: curr.url || bggUrl
                        });
                    } else if (Math.abs(normCurr - normPrev) >= 1.0) {
                        priceChanges.push({
                            gameId,
                            gameName,
                            bggUrl,
                            storeKey,
                            storeName,
                            oldPrice: formatPrice(prev.price, storeKey),
                            newPrice: formatPrice(curr.price, storeKey),
                            priceDiff: Math.abs(normCurr - normPrev).toFixed(2),
                            url: curr.url || bggUrl
                        });
                    }
                }
            }
        }
    }

    return {
        newlyAvailable,
        noLongerAvailable,
        majorDeals,
        priceChanges,
        bggMarketNewListings,
        totalDiffs: newlyAvailable.length + noLongerAvailable.length + majorDeals.length + priceChanges.length + bggMarketNewListings.length
    };
}

function getOverallInStockSummary(currData, gamesMap) {
    let inStockCount = 0;
    const inStockGames = [];

    for (const [gameId, stores] of Object.entries(currData)) {
        const inStockStores = [];
        const gameInfo = gamesMap[gameId] || { name: `Game #${gameId}` };
        for (const [storeKey, storeData] of Object.entries(stores)) {
            if (storeKey === 'bggMarket') {
                const active = (Array.isArray(storeData?.listings) ? storeData.listings : []).filter(l => !l.ignored && (extractNumericPrice(l.price) === null || extractNumericPrice(l.price) > 5.0));
                if (active.length > 0) {
                    inStockStores.push(STORE_META[storeKey]?.name || storeKey);
                }
            } else if (isStoreAvailable(storeData, storeKey, gameInfo.name, gameId)) {
                inStockStores.push(STORE_META[storeKey]?.name || storeKey);
            }
        }
        if (inStockStores.length > 0) {
            inStockCount++;
            inStockGames.push({
                name: gameInfo.name,
                stores: inStockStores
            });
        }
    }
    return { inStockCount, inStockGames, totalGames: Object.keys(currData).length };
}

// Every in-stock retail deal (20%+ below the store's baseline) right now, including ones
// already announced, so a missed alert still shows up in the next email.
function getCurrentDeals(currData, gamesMap) {
    const deals = [];
    for (const [gameId, stores] of Object.entries(currData)) {
        const gameName = gamesMap[gameId]?.name || `Game #${gameId}`;
        for (const [storeKey, data] of Object.entries(stores || {})) {
            if (storeKey === 'bggMarket') continue;
            if (!isStoreAvailable(data, storeKey, gameName, gameId)) continue;
            if (!data.deal || data.deal.discountPercent < 20) continue;
            const storeMeta = STORE_META[storeKey] || { name: storeKey, icon: '🏪' };
            deals.push({
                gameName,
                bggUrl: `https://boardgamegeek.com/boardgame/${gameId}`,
                storeName: `${storeMeta.icon} ${storeMeta.name}`,
                price: formatPrice(data.price, storeKey),
                previousPrice: formatPrice(data.deal.previousPrice, storeKey),
                discountPercent: data.deal.discountPercent,
                url: data.url || `https://boardgamegeek.com/boardgame/${gameId}`
            });
        }
    }
    return deals.sort((a, b) => b.discountPercent - a.discountPercent || a.gameName.localeCompare(b.gameName));
}

function buildEmailSubject(diff, summary, currentDeals = []) {
    const defaultPrefix = isLikeToHave
        ? '🎲 Like to Have Stock'
        : '🎲 Stock Update';

    const liveDeals = currentDeals.length > 0 && !(diff.majorDeals && diff.majorDeals.length > 0)
        ? ` · 🔥 ${currentDeals.length} live deal${currentDeals.length > 1 ? 's' : ''}`
        : '';

    if (diff.totalDiffs === 0) {
        return (isLikeToHave
            ? `🎲 Like to Have Stock Check: No changes detected (${summary.inStockCount}/${summary.totalGames} in stock)`
            : `🎲 Board Game Stock Check: No changes detected (${summary.inStockCount}/${summary.totalGames} in stock)`) + liveDeals;
    }

    const parts = [];
    if (diff.majorDeals && diff.majorDeals.length > 0) {
        parts.push(`🔥 ${diff.majorDeals.length} Major Deal${diff.majorDeals.length > 1 ? 's' : ''}`);
    }
    if (diff.newlyAvailable.length > 0) {
        parts.push(`🟢 ${diff.newlyAvailable.length} in stock`);
    }
    if (diff.noLongerAvailable.length > 0) {
        parts.push(`🔴 ${diff.noLongerAvailable.length} out of stock`);
    }
    if (diff.priceChanges.length > 0) {
        parts.push(`🏷️ ${diff.priceChanges.length} price change${diff.priceChanges.length > 1 ? 's' : ''}`);
    }
    if (diff.bggMarketNewListings.length > 0) {
        parts.push(`📦 ${diff.bggMarketNewListings.length} BGG listing${diff.bggMarketNewListings.length > 1 ? 's' : ''}`);
    }
    return `${defaultPrefix}: ${parts.join(', ')}${liveDeals}`;
}

function buildHtmlBody(diff, gamesMap, summary, currentDeals = []) {
    const listTitle = isLikeToHave ? 'Like to Have' : 'Want to Buy';
    const listUrl = isLikeToHave 
        ? 'https://koraytugay.github.io/my-board-game-collection/wishlist.html?list=liketohave' 
        : 'https://koraytugay.github.io/my-board-game-collection/wishlist.html?list=wanttobuy';
    const headerTitle = isLikeToHave 
        ? '🎲 Like to Have Games Stock Update' 
        : '🎲 Board Game Stock Update';

    let html = `
    <!DOCTYPE html>
    <html>
    <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <style>
            body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f4f6f8; color: #2d3748; margin: 0; padding: 20px; line-height: 1.5; }
            .container { max-width: 650px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06); border: 1px solid #e2e8f0; }
            .header { background: #1a202c; color: #ffffff; padding: 24px; text-align: center; }
            .header h1 { margin: 0 0 6px 0; font-size: 1.4rem; font-weight: 700; }
            .header p { margin: 0; font-size: 0.9rem; color: #a0aec0; }
            .content { padding: 24px; }
            .section-title { font-size: 1.1rem; font-weight: 700; margin: 24px 0 12px 0; padding-bottom: 8px; border-bottom: 2px solid #edf2f7; display: flex; align-items: center; gap: 8px; }
            .section-title:first-child { margin-top: 0; }
            .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 14px 16px; margin-bottom: 12px; display: flex; flex-direction: column; gap: 6px; }
            .card-header { display: flex; justify-content: space-between; align-items: center; }
            .game-title { font-weight: 700; font-size: 1rem; color: #1a202c; text-decoration: none; }
            .game-title:hover { text-decoration: underline; color: #2b6cb0; }
            .badge-instock { background: #c6f6d5; color: #22543d; font-size: 0.75rem; font-weight: bold; padding: 3px 8px; border-radius: 9999px; }
            .badge-outofstock { background: #fed7d7; color: #742a2a; font-size: 0.75rem; font-weight: bold; padding: 3px 8px; border-radius: 9999px; }
            .badge-allout { background: #e53e3e; color: #ffffff; font-size: 0.75rem; font-weight: bold; padding: 3px 8px; border-radius: 9999px; }
            .badge-price { background: #e2e8f0; color: #2d3748; font-size: 0.75rem; font-weight: bold; padding: 3px 8px; border-radius: 9999px; }
            .meta-line { font-size: 0.9rem; color: #4a5568; display: flex; justify-content: space-between; align-items: center; }
            .btn { display: inline-block; background: #3182ce; color: #ffffff !important; padding: 6px 14px; font-size: 0.85rem; font-weight: 600; text-decoration: none; border-radius: 6px; margin-top: 4px; text-align: center; }
            .btn:hover { background: #2b6cb0; }
            .footer { background: #edf2f7; color: #718096; padding: 16px; text-align: center; font-size: 0.8rem; border-top: 1px solid #e2e8f0; }
            .footer a { color: #4a5568; text-decoration: underline; }
        </style>
    </head>
    <body>
        <div class="container">
            <div class="header">
                <h1>${headerTitle}</h1>
                <p>${new Date().toUTCString()}</p>
            </div>
            <div class="content">
    `;

    // If no diffs
    if (diff.totalDiffs === 0) {
        html += `
            <div class="card" style="border-left: 4px solid #4a5568; background: #f7fafc; padding: 18px;">
                <h3 style="margin: 0 0 8px 0; color: #2d3748; font-size: 1.05rem;">✅ Stock Check Completed — No Changes</h3>
                <p style="margin: 0 0 10px 0; color: #4a5568; font-size: 0.95rem;">All <strong>${summary.totalGames} ${isLikeToHave ? 'like to have' : 'wanted'} games</strong> were checked across tracked stores. No stock status changes or price updates were detected since the last check.</p>
                <p style="margin: 0; color: #718096; font-size: 0.9rem;">Currently, <strong>${summary.inStockCount} game${summary.inStockCount === 1 ? '' : 's'}</strong> remain in stock across tracked stores.</p>
            </div>
        `;
    }

    // 0. Major Deals
    if (diff.majorDeals && diff.majorDeals.length > 0) {
        html += `<div class="section-title" style="color: #c53030;">🔥 Major Deals (20%+ OFF) (${diff.majorDeals.length})</div>`;
        for (const item of diff.majorDeals) {
            html += `
                <div class="card" style="border-left: 4px solid #dd6b20; background: #fffaf0;">
                    <div class="card-header">
                        <a href="${item.bggUrl}" target="_blank" class="game-title">${item.gameName}</a>
                        <span style="background: #feebc8; color: #c05621; font-size: 0.75rem; font-weight: bold; padding: 3px 8px; border-radius: 9999px;">🔥 -${item.discountPercent}% OFF</span>
                    </div>
                    <div class="meta-line">
                        <span><strong>Store:</strong> ${item.storeName}</span>
                        <span><strong>Price:</strong> <span style="text-decoration: line-through; color: #a0aec0;">${item.oldPrice}</span> &rarr; <strong style="color: #c53030;">${item.newPrice}</strong></span>
                    </div>
                    <div>
                        <a href="${item.url}" target="_blank" class="btn" style="background: #dd6b20;">View Deal & Buy &rarr;</a>
                    </div>
                </div>
            `;
        }
    }

    // 1. Newly Available
    if (diff.newlyAvailable.length > 0) {
        html += `<div class="section-title">🟢 Newly In Stock (${diff.newlyAvailable.length})</div>`;
        for (const item of diff.newlyAvailable) {
            html += `
                <div class="card" style="border-left: 4px solid #38a169;">
                    <div class="card-header">
                        <a href="${item.bggUrl}" target="_blank" class="game-title">${item.gameName}</a>
                        <span class="badge-instock">IN STOCK</span>
                    </div>
                    <div class="meta-line">
                        <span><strong>Store:</strong> ${item.storeName}</span>
                        ${item.price ? `<span><strong>Price:</strong> ${item.price}</span>` : ''}
                    </div>
                    <div>
                        <a href="${item.url}" target="_blank" class="btn">View Store & Buy &rarr;</a>
                    </div>
                </div>
            `;
        }
    }

    // 2. Price Changes
    if (diff.priceChanges.length > 0) {
        html += `<div class="section-title">🏷️ Price Changes (${diff.priceChanges.length})</div>`;
        for (const item of diff.priceChanges) {
            html += `
                <div class="card" style="border-left: 4px solid #3182ce;">
                    <div class="card-header">
                        <a href="${item.bggUrl}" target="_blank" class="game-title">${item.gameName}</a>
                        <span class="badge-price">PRICE UPDATE</span>
                    </div>
                    <div class="meta-line">
                        <span><strong>Store:</strong> ${item.storeName}</span>
                        <span><strong>Price:</strong> <span style="text-decoration: line-through; color: #a0aec0;">${item.oldPrice}</span> &rarr; <strong style="color: #2b6cb0;">${item.newPrice}</strong></span>
                    </div>
                    <div>
                        <a href="${item.url}" target="_blank" class="btn">View Store &rarr;</a>
                    </div>
                </div>
            `;
        }
    }

    // 3. Out of Stock
    if (diff.noLongerAvailable.length > 0) {
        html += `<div class="section-title">🔴 No Longer In Stock (${diff.noLongerAvailable.length})</div>`;
        for (const item of diff.noLongerAvailable) {
            html += `
                <div class="card" style="border-left: 4px solid #e53e3e;">
                    <div class="card-header">
                        <a href="${item.bggUrl}" target="_blank" class="game-title">${item.gameName}</a>
                        ${item.isNowCompletelyOutOfStock ? '<span class="badge-allout">ALL STORES OUT</span>' : '<span class="badge-outofstock">OUT OF STOCK</span>'}
                    </div>
                    <div class="meta-line">
                        <span><strong>Sold out at:</strong> ${item.storeName}</span>
                        ${item.wasPrice ? `<span><strong>Was:</strong> ${item.wasPrice}</span>` : ''}
                    </div>
                    ${item.isNowCompletelyOutOfStock ? '<div style="font-size: 0.8rem; color: #e53e3e; font-weight: 600;">⚠️ This game is now out of stock across all checked stores.</div>' : ''}
                </div>
            `;
        }
    }

    // 4. BGG Market Listings
    if (diff.bggMarketNewListings.length > 0) {
        html += `<div class="section-title">📦 New BGG Market Listings (${diff.bggMarketNewListings.length})</div>`;
        for (const item of diff.bggMarketNewListings) {
            html += `
                <div class="card" style="border-left: 4px solid #dd6b20;">
                    <div class="card-header">
                        <a href="${item.bggUrl}" target="_blank" class="game-title">${item.gameName}</a>
                        <span class="badge-instock">BGG MARKET</span>
                    </div>
                    <div class="meta-line">
                        <span><strong>Seller:</strong> ${item.seller} ${item.condition ? `(${item.condition})` : ''}</span>
                        <span><strong>Price:</strong> ${item.price}</span>
                    </div>
                    <div>
                        <a href="${item.url}" target="_blank" class="btn">View BGG Listing &rarr;</a>
                    </div>
                </div>
            `;
        }
    }

    // 5. Current Deals (every live deal, even if announced before)
    if (currentDeals.length > 0) {
        html += `<div class="section-title" style="color: #c05621;">🔥 Current Deals (${currentDeals.length})</div>
            <p style="margin: 0 0 10px 0; color: #718096; font-size: 0.85rem;">Every in-stock deal of 20% or more right now, including ones announced before.</p>
            <table style="width: 100%; border-collapse: collapse; font-size: 0.9rem;">`;
        for (const item of currentDeals) {
            html += `
                <tr style="border-top: 1px solid #edf2f7;">
                    <td style="padding: 8px 6px 8px 0;"><a href="${item.url}" target="_blank" class="game-title" style="font-size: 0.92rem;">${item.gameName}</a><br><span style="color: #718096; font-size: 0.8rem;">${item.storeName}</span></td>
                    <td style="padding: 8px 0; text-align: right; white-space: nowrap;"><span style="text-decoration: line-through; color: #a0aec0;">${item.previousPrice}</span> <strong style="color: #c53030;">${item.price}</strong><br><span style="background: #feebc8; color: #c05621; font-size: 0.75rem; font-weight: bold; padding: 2px 7px; border-radius: 9999px;">-${item.discountPercent}%</span></td>
                </tr>`;
        }
        html += `</table>`;
    }

    html += `
            </div>
            <div class="footer">
                This automated alert was generated by your Board Game Collection tracker.<br>
                <a href="${listUrl}" target="_blank">View your ${listTitle} List</a>
            </div>
        </div>
    </body>
    </html>
    `;

    return html;
}

function buildTextBody(diff, summary, currentDeals = []) {
    const listTitle = isLikeToHave ? 'Like to Have' : 'Want to Buy';
    const listUrl = isLikeToHave 
        ? 'https://koraytugay.github.io/my-board-game-collection/wishlist.html?list=liketohave' 
        : 'https://koraytugay.github.io/my-board-game-collection/wishlist.html?list=wanttobuy';
    const title = isLikeToHave ? '🎲 Like to Have Games Stock Update' : '🎲 Board Game Stock Update';
    const lines = [`${title} (${new Date().toUTCString()})\n`];

    if (diff.totalDiffs === 0) {
        lines.push('✅ Stock check completed — no changes detected.');
        lines.push(`All ${summary.totalGames} ${isLikeToHave ? 'like to have' : 'wanted'} games were checked across tracked stores.`);
        lines.push(`Currently, ${summary.inStockCount}/${summary.totalGames} games remain in stock.`);
        lines.push('');
    }

    if (diff.majorDeals && diff.majorDeals.length > 0) {
        lines.push(`🔥 MAJOR DEALS (${diff.majorDeals.length}):`);
        for (const item of diff.majorDeals) {
            lines.push(`- ${item.gameName} -${item.discountPercent}%`);
            lines.push(`  Store: ${item.storeName} | Price: ${item.oldPrice} -> ${item.newPrice}`);
            lines.push(`  Link: ${item.url}`);
        }
        lines.push('');
    }

    if (diff.newlyAvailable.length > 0) {
        lines.push(`🟢 NEWLY IN STOCK (${diff.newlyAvailable.length}):`);
        for (const item of diff.newlyAvailable) {
            lines.push(`- ${item.gameName}`);
            lines.push(`  Store: ${item.storeName} | Price: ${item.price || 'N/A'}`);
            lines.push(`  Link: ${item.url}`);
        }
        lines.push('');
    }

    if (diff.priceChanges.length > 0) {
        lines.push(`🏷️ PRICE CHANGES (${diff.priceChanges.length}):`);
        for (const item of diff.priceChanges) {
            lines.push(`- ${item.gameName}`);
            lines.push(`  Store: ${item.storeName} | Price: ${item.oldPrice} -> ${item.newPrice}`);
            lines.push(`  Link: ${item.url}`);
        }
        lines.push('');
    }

    if (diff.noLongerAvailable.length > 0) {
        lines.push(`🔴 NO LONGER IN STOCK (${diff.noLongerAvailable.length}):`);
        for (const item of diff.noLongerAvailable) {
            const extra = item.isNowCompletelyOutOfStock ? ' [COMPLETELY OUT OF STOCK ACROSS ALL STORES]' : '';
            lines.push(`- ${item.gameName} (Sold out at ${item.storeName})${extra}`);
        }
        lines.push('');
    }

    if (diff.bggMarketNewListings.length > 0) {
        lines.push(`📦 NEW BGG MARKET LISTINGS (${diff.bggMarketNewListings.length}):`);
        for (const item of diff.bggMarketNewListings) {
            lines.push(`- ${item.gameName} from seller ${item.seller} for ${item.price}`);
            lines.push(`  Link: ${item.url}`);
        }
        lines.push('');
    }

    if (currentDeals.length > 0) {
        lines.push(`🔥 CURRENT DEALS (${currentDeals.length}), including ones announced before:`);
        for (const item of currentDeals) {
            lines.push(`- ${item.gameName} -${item.discountPercent}% at ${item.storeName}: ${item.previousPrice} -> ${item.price}`);
            lines.push(`  Link: ${item.url}`);
        }
        lines.push('');
    }

    lines.push('---');
    lines.push(`View your ${listTitle} list: ${listUrl}`);
    return lines.join('\n');
}

async function sendNotificationEmail(subject, htmlBody, textBody) {
    const icloudEmail = process.env.ICLOUD_EMAIL;
    const icloudPassword = process.env.ICLOUD_APP_PASSWORD;
    const recipientEmail = process.env.NOTIFICATION_EMAIL || icloudEmail;

    if (!icloudEmail || !icloudPassword) {
        console.log('[INFO] ICLOUD_EMAIL or ICLOUD_APP_PASSWORD secret is not configured. Skipping email dispatch.');
        return true;
    }

    console.log(`[INFO] Preparing email notification via iCloud SMTP (from: ${icloudEmail} to: ${recipientEmail})...`);

    const transporter = nodemailer.createTransport({
        host: 'smtp.mail.me.com',
        port: 587,
        secure: false, // Port 587 uses STARTTLS
        auth: {
            user: icloudEmail,
            pass: icloudPassword
        }
    });

    const mailOptions = {
        from: `"Board Game Collection" <${icloudEmail}>`,
        to: recipientEmail,
        subject: subject,
        text: textBody,
        html: htmlBody
    };

    try {
        const info = await transporter.sendMail(mailOptions);
        console.log(`[SUCCESS] Notification email sent successfully! Message ID: ${info.messageId}`);
        return true;
    } catch (err) {
        console.error(`[ERROR] Failed to send email via iCloud SMTP:`, err.message);
        return false;
    }
}

async function run() {
    console.log('--- Checking for board game stock diffs ---');

    const gamesMap = getGameDetailsMap();
    const prevData = getPreviousAvailability();
    const currData = getCurrentAvailability();

    const prevCount = Object.keys(prevData).length;
    const currCount = Object.keys(currData).length;
    console.log(`Comparing previous availability (${prevCount} games from ${NOTIFIED_SNAPSHOT_FILE}) with current availability (${currCount} games)...`);

    const diff = computeDiff(prevData, currData, gamesMap);
    const summary = getOverallInStockSummary(currData, gamesMap);
    const currentDeals = getCurrentDeals(currData, gamesMap);

    console.log(`Diff results: ${diff.newlyAvailable.length} newly in stock, ${diff.noLongerAvailable.length} out of stock, ${diff.priceChanges.length} price changes, ${diff.bggMarketNewListings.length} BGG listings.`);

    const subject = buildEmailSubject(diff, summary, currentDeals);
    const htmlBody = buildHtmlBody(diff, gamesMap, summary, currentDeals);
    const textBody = buildTextBody(diff, summary, currentDeals);

    console.log(`Subject: ${subject}`);
    const emailSent = await sendNotificationEmail(subject, htmlBody, textBody);

    // Save snapshot of what was notified only if email was sent successfully
    if (emailSent) {
        saveNotifiedSnapshot(currData);
    } else {
        console.warn('[WARN] Notification email failed to send. Preserving previous snapshot so stock changes will be notified on the next run.');
    }
}

run().catch(err => {
    console.error('Fatal error running stock notification:', err);
    // Don't fail the workflow if email fails
    process.exit(0);
});
