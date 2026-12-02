// notify-sellers.js
// Emails what changed in the tracked sellers' listings since the last email: new listings, price drops and
// increases, and listings that are gone (sold or taken down).
//
// Compares sellers.json with last-notified-sellers.json. The snapshot only moves forward once the email has
// been sent, so a failed send is reported again on the next run.
//
// Usage:  node notify-sellers.js [--dry-run]
const fs = require('fs');
const path = require('path');

const CURRENT_FILE = path.join(__dirname, 'sellers.json');
const SNAPSHOT_FILE = path.join(__dirname, 'last-notified-sellers.json');
const PAGE_URL = 'https://koraytugay.github.io/my-board-game-collection/sellers.html';
const STALE_HOURS = 72;         // warn when a seller has not been fetched successfully for this long

const sameItem = (a, b) => a.objectId === b.objectId && a.version === b.version && a.condition === b.condition;

// Changes between two listing lists of one seller.
function diffListings(before, after) {
    const oldById = new Map(before.map(l => [l.productId, l]));
    const newIds = new Set(after.map(l => l.productId));
    const gone = before.filter(l => !newIds.has(l.productId));
    const changes = { added: [], cheaper: [], pricier: [], removed: [] };

    for (const listing of after) {
        let old = oldById.get(listing.productId);
        if (!old) {
            // Sellers often delete and re-create a listing to change its price: same game, version and condition.
            const index = gone.findIndex(l => sameItem(l, listing));
            if (index === -1) {
                changes.added.push(listing);
                continue;
            }
            [old] = gone.splice(index, 1);
        }
        if (old.price === listing.price && old.currency === listing.currency) continue;
        const dropped = old.currency === listing.currency && listing.price < old.price;
        changes[dropped ? 'cheaper' : 'pricier'].push({ ...listing, oldPrice: old.price, oldCurrency: old.currency });
    }
    changes.removed = gone;
    return changes;
}

// One report per seller that has something to say.
function buildReports(snapshot, current, now = Date.now()) {
    const reports = [];
    for (const [seller, data] of Object.entries(current.sellers || {})) {
        const previous = snapshot.sellers && snapshot.sellers[seller];
        const hoursOld = (now - Date.parse(data.checked)) / 3600000;
        const stale = hoursOld > STALE_HOURS ? data.checked : null;
        if (!previous) {
            // A newly tracked seller: announce it rather than listing their whole stock as new.
            reports.push({ seller, tracking: data.listings.length, stale });
            continue;
        }
        const changes = diffListings(previous.listings, data.listings);
        if (stale || Object.values(changes).some(list => list.length > 0)) reports.push({ seller, changes, stale });
    }
    return reports;
}

const SECTIONS = [
    ['cheaper', '📉 Price reduced'],
    ['added', '🆕 New listings'],
    ['pricier', '📈 Price increased'],
    ['removed', '❌ No longer listed (sold or removed)']
];

const money = (price, currency) => `${price.toFixed(2)} ${currency}`;
const priceText = l => l.oldPrice === undefined
    ? money(l.price, l.currency)
    : `${money(l.oldPrice, l.oldCurrency)} → ${money(l.price, l.currency)}`;

function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function buildEmail(reports) {
    const totals = Object.fromEntries(SECTIONS.map(([key]) => [key, reports.reduce((n, r) => n + (r.changes ? r.changes[key].length : 0), 0)]));
    const summary = [
        totals.cheaper && `${totals.cheaper} price drop${totals.cheaper === 1 ? '' : 's'}`,
        totals.added && `${totals.added} new`,
        totals.pricier && `${totals.pricier} price increase${totals.pricier === 1 ? '' : 's'}`,
        totals.removed && `${totals.removed} gone`
    ].filter(Boolean).join(', ');
    const subject = `🎲 Seller updates: ${summary || reports.map(r => r.seller).join(', ')}`;

    const html = [];
    const text = [];
    for (const report of reports) {
        html.push(`<h2>${escapeHtml(report.seller)}</h2>`);
        text.push(`== ${report.seller} ==`);
        const note = line => { html.push(`<p>${escapeHtml(line)}</p>`); text.push(line); };
        if (report.stale) note(`⚠️ Could not be checked since ${report.stale.slice(0, 10)}.`);
        if (report.tracking !== undefined) note(`Now tracking, with ${report.tracking} active listings.`);
        for (const [key, title] of SECTIONS) {
            const list = report.changes ? report.changes[key] : [];
            if (list.length === 0) continue;
            html.push(`<h3>${title} (${list.length})</h3><ul>`);
            text.push('', `${title} (${list.length})`);
            for (const l of list) {
                const details = `${priceText(l)}, ${l.condition}`;
                html.push(`<li><a href="${escapeHtml(l.url)}">${escapeHtml(l.name)}</a>: <strong>${escapeHtml(details)}</strong></li>`);
                text.push(`- ${l.name}: ${details} ${l.url}`);
            }
            html.push('</ul>');
        }
        text.push('');
    }
    html.push(`<p><a href="${PAGE_URL}">View all seller listings</a></p>`);
    text.push(PAGE_URL);
    return { subject, html: html.join('\n'), text: text.join('\n') };
}

async function sendEmail({ subject, html, text }) {
    const user = process.env.ICLOUD_EMAIL;
    const pass = process.env.ICLOUD_APP_PASSWORD;
    if (!user || !pass) throw new Error('ICLOUD_EMAIL or ICLOUD_APP_PASSWORD is not configured');
    const transporter = require('nodemailer').createTransport({ host: 'smtp.mail.me.com', port: 587, secure: false, auth: { user, pass } });
    await transporter.sendMail({ from: `"Board Game Collection" <${user}>`, to: process.env.NOTIFICATION_EMAIL || user, subject, html, text });
}

function readJson(file, fallback) {
    if (!fs.existsSync(file)) return fallback;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function saveSnapshot(data) {
    const tmpPath = `${SNAPSHOT_FILE}.tmp.${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
    fs.renameSync(tmpPath, SNAPSHOT_FILE);
}

async function main() {
    const current = readJson(CURRENT_FILE);
    if (!current) throw new Error(`${CURRENT_FILE} not found; run fetch-sellers.js first`);
    const reports = buildReports(readJson(SNAPSHOT_FILE, { sellers: {} }), current);

    if (reports.length === 0) {
        console.log('No changes in seller listings; no email.');
    } else {
        const email = buildEmail(reports);
        console.log(`${email.subject}\n\n${email.text}`);
        if (process.argv.includes('--dry-run')) return;
        await sendEmail(email);
        console.log('Email sent.');
    }
    if (!process.argv.includes('--dry-run')) saveSnapshot(current);
}

module.exports = { diffListings, buildReports, buildEmail };

if (require.main === module) {
    main().catch(error => { console.error(error.message); process.exit(1); });
}
