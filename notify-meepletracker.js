// notify-meepletracker.js
// Emails what changed in meepletracker.json since the last email: games that came into stock at a Canadian
// store, and games whose cheapest Canadian price (without shipping) fell by 10% or more.
//
// Compares with last-notified-meepletracker.json. The first run only saves that snapshot. After that the
// snapshot moves forward only once there is nothing to send or the email has been sent.
//
// Usage:  node notify-meepletracker.js [--dry-run]
const fs = require('fs');
const path = require('path');

const CURRENT_FILE = path.join(__dirname, 'meepletracker.json');
const SNAPSHOT_FILE = path.join(__dirname, 'last-notified-meepletracker.json');
const PAGE_URL = 'https://koraytugay.github.io/my-board-game-collection/meepletracker.html';
const DROP_PERCENT = 10;

const cheapestCanadian = game => (game.offers || []).filter(o => o.country === 'CA').sort((a, b) => a.price - b.price)[0] || null;

// { gameId: cheapest Canadian price or null } for every game checked successfully; failed checks keep their old entry.
function buildSnapshot(previous, current) {
    const snapshot = {};
    for (const [id, game] of Object.entries(current.games)) {
        if (!game.error) snapshot[id] = cheapestCanadian(game)?.price ?? null;
        else if (previous && id in previous) snapshot[id] = previous[id];
    }
    return snapshot;
}

// Games only on Like to Have are fetched for that page but not emailed about.
const isLikeToHaveOnly = game => game.lists?.length === 1 && game.lists[0] === 'liketohave';

// Games new to the lists are only recorded, not announced.
function findChanges(snapshot, current) {
    const changes = { inStock: [], cheaper: [] };
    for (const [id, game] of Object.entries(current.games)) {
        if (game.error || isLikeToHaveOnly(game) || !(id in snapshot)) continue;
        const best = cheapestCanadian(game);
        if (!best) continue;
        const before = snapshot[id];
        const change = { name: game.name, store: best.store, price: best.price, before, url: best.url };
        if (before === null) changes.inStock.push(change);
        else if (best.price <= before * (1 - DROP_PERCENT / 100)) changes.cheaper.push(change);
    }
    return changes;
}

const escapeHtml = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = value => `$${value.toFixed(2)}`;

function buildEmail(changes) {
    const sections = [['inStock', '🟢 Now in stock in Canada'], ['cheaper', `📉 Price down ${DROP_PERCENT}% or more`]]
        .filter(([key]) => changes[key].length > 0);
    const subject = `🎲 MeepleTracker: ${sections.map(([key]) => `${changes[key].length} ${key === 'inStock' ? 'in stock' : 'cheaper'}`).join(', ')}`;
    const line = c => `${c.before === null ? money(c.price) : `${money(c.before)} → ${money(c.price)}`} at ${c.store}`;
    const text = sections.map(([key, title]) => `${title}\n${changes[key].map(c => `- ${c.name}: ${line(c)}\n  ${c.url}`).join('\n')}`).join('\n\n')
        + `\n\nPrices are without shipping, in CAD.\n${PAGE_URL}\n`;
    const html = sections.map(([key, title]) => `<h3>${title}</h3><ul>${changes[key]
        .map(c => `<li><a href="${escapeHtml(c.url)}">${escapeHtml(c.name)}</a>: ${escapeHtml(line(c))}</li>`).join('')}</ul>`).join('')
        + `<p>Prices are without shipping, in CAD. <a href="${PAGE_URL}">Open the MeepleTracker page</a></p>`;
    return { subject, text, html };
}

async function sendEmail(email) {
    const { ICLOUD_EMAIL, ICLOUD_APP_PASSWORD, NOTIFICATION_EMAIL } = process.env;
    if (!ICLOUD_EMAIL || !ICLOUD_APP_PASSWORD) throw new Error('ICLOUD_EMAIL and ICLOUD_APP_PASSWORD must be set');
    const transporter = require('nodemailer').createTransport({
        host: 'smtp.mail.me.com', port: 587, secure: false, auth: { user: ICLOUD_EMAIL, pass: ICLOUD_APP_PASSWORD }
    });
    await transporter.sendMail({ from: `"Board Game Collection" <${ICLOUD_EMAIL}>`, to: NOTIFICATION_EMAIL || ICLOUD_EMAIL, ...email });
}

async function main() {
    const dryRun = process.argv.includes('--dry-run');
    const current = JSON.parse(fs.readFileSync(CURRENT_FILE, 'utf8'));
    const previous = fs.existsSync(SNAPSHOT_FILE) ? JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8')) : null;

    if (!previous) {
        console.log('No snapshot yet: saving a baseline, no email.');
    } else {
        const changes = findChanges(previous, current);
        if (changes.inStock.length + changes.cheaper.length === 0) {
            console.log('No changes to email.');
        } else {
            const email = buildEmail(changes);
            console.log(`${email.subject}\n\n${email.text}`);
            if (!dryRun) await sendEmail(email);
        }
    }
    if (dryRun) return console.log('Dry run: nothing sent or saved.');
    fs.writeFileSync(SNAPSHOT_FILE, JSON.stringify(buildSnapshot(previous, current), null, 2) + '\n');
}

if (require.main === module) {
    main().catch(error => {
        console.error(error.message);
        process.exit(1);
    });
}

module.exports = { buildSnapshot, findChanges, buildEmail };
