// MeepleTracker: picking listed games, filtering offers, and deciding what to email.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { parseListedGames, isFrenchOffer, selectOffers, removeSkipped } = require('../fetch-meepletracker');
const { buildSnapshot, findChanges } = require('../notify-meepletracker');

test('games from the buying lists are picked, names decoded; Want in Trade alone is left out', () => {
    const item = (id, status, subtype = 'boardgame') =>
        `<item objecttype="thing" objectid="${id}" subtype="${subtype}"><name sortindex="1">Aeon&#039;s ${id}</name><status ${status} /></item>`;
    const xml = item(1, 'wanttobuy="1" want="1"') + item(2, 'wishlist="1" wishlistpriority="4"') + item(3, 'wishlist="1" wishlistpriority="3"')
        + item(4, 'want="0" wanttobuy="0" wanttoplay="1"') + item(5, 'want="1"', 'boardgameaccessory')
        + item(6, 'want="1" wanttobuy="0"');
    assert.deepEqual(parseListedGames(xml), [
        { id: '1', name: "Aeon's 1", lists: ['wanttobuy', 'wantintrade'] },
        { id: '2', name: "Aeon's 2", lists: ['thinkingabout'] },
        { id: '3', name: "Aeon's 3", lists: ['liketohave'] }
    ]);
});

test('French editions are recognised', () => {
    const french = [{ languages: ['fr'] }, { title: 'Happy City (Fr)' }, { title: 'Kronologic [french]' }, { title: 'Illusion VF' },
        { title: 'BLINK', storeCountry: 'FR' }];
    const other = [{ title: 'The Duke', storeCountry: 'CA' }, { languages: ['en', 'fr'] }, { title: 'Game (EN/FR)' },
        { title: 'From the Moon' }, { languages: ['en'], storeCountry: 'FR' }];
    french.forEach(o => assert.equal(isFrenchOffer(o), true, JSON.stringify(o)));
    other.forEach(o => assert.equal(isFrenchOffer(o), false, JSON.stringify(o)));
});

test('offers: in stock only, one per store, cheapest item price first regardless of shipping', () => {
    const offer = (store, itemPrice, total, stock = 'InStock') => ({ store, storeCountry: 'CA', itemPrice, total, stock, title: 'Game' });
    const picked = selectOffers([offer('A', 30, 31), offer('B', 20, 99), offer('A', 25, 40), offer('C', 1, 2, 'OutOfStock')]);
    assert.deepEqual(picked.map(o => [o.store, o.price]), [['B', 20], ['A', 25]]);
});

test('email: newly in stock and 10% drops only; failed checks keep their old snapshot', () => {
    const game = (price, extra = {}) => ({ name: 'G', offers: price === null ? [] : [{ store: 'S', country: 'CA', price }], ...extra });
    const current = { games: { back: game(20), drop: game(90), small: game(95), gone: game(null), fresh: game(10), broken: game(1, { error: 'x' }) } };
    const snapshot = { back: null, drop: 100, small: 100, gone: 50, broken: 40 };
    const changes = findChanges(snapshot, current);
    assert.deepEqual(changes.inStock.map(c => c.price), [20]);
    assert.deepEqual(changes.cheaper.map(c => c.price), [90]);
    assert.deepEqual(buildSnapshot(snapshot, current), { back: 20, drop: 90, small: 95, gone: null, fresh: 10, broken: 40 });
});

test('skipped matches are dropped by store alias and game name or id', () => {
    const offers = [{ store: 'La Pioche' }, { store: 'J&J Cards & Collectibles' }, { store: '401 Games' }];
    const kept = removeSkipped(offers, { id: '7', name: "Hadrian's Wall" }, [['laPioche', "Hadrian's Wall"], ['J&J Cards', '7']]);
    assert.deepEqual(kept, [{ store: '401 Games' }]);
});

test('pages add only offers from stores they do not already show', () => {
    const context = vm.createContext({ console });
    for (const file of ['common.js', 'store-registry.js', 'api.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
    const mt = { 1: { offers: [{ store: 'J&J Cards & Collectibles', price: 20 }, { store: '401 Games', price: 30 }, { store: 'Game Nobody', price: 40 }, { store: 'Junk', price: 2 }] } };
    const own = { availability: { jjCards: { available: true, price: '$19' }, fourZeroOneGames: { available: false } } };
    const added = context.getMeepleTrackerOffers(mt, 1, key => context.isGameInStockAtStore(own, key));
    assert.deepEqual(Array.from(added, o => o.value), ['fourZeroOneGames', 'mt:Game Nobody']);
});

test('email skips games that are only on Like to Have', () => {
    const offers = [{ store: 'S', country: 'CA', price: 20 }];
    const changes = findChanges({ a: null, b: null }, { games: { a: { name: 'A', lists: ['liketohave'], offers }, b: { name: 'B', lists: ['liketohave', 'wantintrade'], offers } } });
    assert.deepEqual(changes.inStock.map(c => c.name), ['B']);
});

test('offers are ordered Canada, BGG, abroad, then by price', () => {
    const context = vm.createContext({ console });
    for (const file of ['common.js', 'store-registry.js', 'api.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, '..', file), 'utf8'), context);
    const chip = (kind, price, html) => ({ kind, price, html });
    const html = context.orderedChipsHtml([chip('abroad', 1, 'f'), chip('bgg', 2, 'd'), chip('ca', null, 'c'), chip('ca', 30, 'b'), chip('bgg', 9, 'e'), chip('ca', 10, 'a'), chip('ca', 1, '')]);
    assert.equal(html, 'abcdef');
});

test('offers from ignored stores are left out', () => {
    const offer = store => ({ store, storeCountry: 'DE', stock: 'InStock', itemPrice: 30, buyUrl: 'u', title: 'T', languages: ['en'] });
    assert.deepEqual(selectOffers([offer('Spiele-Offensive'), offer('Philibert')]).map(o => o.store), ['Philibert']);
});
