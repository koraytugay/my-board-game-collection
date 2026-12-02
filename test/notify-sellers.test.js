// Seller notifications: what counts as new, cheaper, pricier or gone.
const test = require('node:test');
const assert = require('node:assert/strict');
const { diffListings, buildReports, buildEmail } = require('../notify-sellers');

const listing = (productId, price, extra = {}) => ({
    productId, objectId: `o${productId}`, name: `Game ${productId}`, version: 'English', condition: 'New',
    price, currency: 'CAD', url: `https://boardgamegeek.com/market/product/${productId}`, ...extra
});

test('new, cheaper, pricier and removed listings are told apart', () => {
    const changes = diffListings(
        [listing('1', 50), listing('2', 50), listing('3', 50), listing('4', 50)],
        [listing('1', 50), listing('2', 40), listing('3', 60), listing('5', 20)]);
    assert.deepEqual(changes.cheaper.map(l => [l.productId, l.oldPrice, l.price]), [['2', 50, 40]]);
    assert.deepEqual(changes.pricier.map(l => l.productId), ['3']);
    assert.deepEqual(changes.added.map(l => l.productId), ['5']);
    assert.deepEqual(changes.removed.map(l => l.productId), ['4']);
});

test('a re-created listing is a price change, not a removal plus a new one', () => {
    const changes = diffListings([listing('1', 50)], [listing('9', 45, { objectId: 'o1' })]);
    assert.equal(changes.cheaper.length, 1);
    assert.equal(changes.added.length, 0);
    assert.equal(changes.removed.length, 0);
});

const checked = '2026-12-02T10:00:00Z';
const now = Date.parse('2026-12-02T11:00:00Z');
const state = listings => ({ sellers: { Someone: { checked, listings } } });

test('nothing changed means no report', () => {
    assert.deepEqual(buildReports(state([listing('1', 5)]), state([listing('1', 5)]), now), []);
});

test('a newly tracked seller is announced without listing everything as new', () => {
    const reports = buildReports({ sellers: {} }, state([listing('1', 5), listing('2', 5)]), now);
    assert.deepEqual(reports, [{ seller: 'Someone', tracking: 2, stale: null }]);
});

test('a seller that has not been checked for days is reported', () => {
    const reports = buildReports(state([]), state([]), Date.parse('2026-12-09T11:00:00Z'));
    assert.equal(reports[0].stale, checked);
});

test('the email summarises the changes and escapes names', () => {
    const reports = buildReports(state([listing('1', 50)]), state([listing('1', 40, { name: 'A <b> & B' })]), now);
    const email = buildEmail(reports);
    assert.match(email.subject, /1 price drop$/);
    assert.match(email.html, /A &lt;b&gt; &amp; B/);
    assert.match(email.text, /50\.00 CAD → 40\.00 CAD/);
});
