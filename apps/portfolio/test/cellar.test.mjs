/* Cellar: the wine record, and what the thumbs add up to.
 *
 * Run: node apps/portfolio/test/cellar.test.mjs
 */
import * as W from '../../cellar/js/wine.js';
import { analyze, headline, predict } from '../../cellar/js/taste.js';
import { windowStatus, windowText, drinkList } from '../../cellar/js/window.js';
import * as L from '../../cellar/js/label.js';

let failures = 0, passes = 0;
const ok = (name, cond, extra) => {
  if (cond) { passes++; console.log(`  ok   ${name}`); }
  else { failures++; console.log(`  FAIL ${name}${extra !== undefined ? ' : ' + JSON.stringify(extra) : ''}`); }
};
let id = 0;
const wine = (o) => ({ ...W.cleanWine(o), id: String(++id), createdAt: id });

console.log('\nrecords');
{
  const w = W.cleanWine({ vintage: 'Vintage 2019', type: 'Rosé', grapes: 'Syrah, syrah , Grenache', abv: '13.5', body: 9, tannin: -2, rating: 'meh' });
  ok('year is pulled out of text', w.vintage === '2019');
  ok('non-vintage is NV', W.vintage('Non-Vintage') === 'NV' && W.vintage('nv') === 'NV' && W.vintage('750 ml') === '');
  ok('type accepts accents and phrases', w.type === 'rose' && W.typeKey('Sparkling white wine') === 'sparkling' && W.typeKey('beer') === '');
  ok('grapes are split and deduplicated', w.grapes.join() === 'Syrah,Grenache');
  ok('scales are clamped', w.body === 5 && w.tannin === 0);
  ok('unknown rating is no rating', w.rating === null);
  ok('blank price is unknown, not free', W.money('') === null && W.money(null) === null && W.money('0') === 0);
  ok('price reads dollars and commas', W.money('$1,250.50') === 1250.5 && W.money('abc') === null && W.money('-4') === null);
  ok('an empty record cleans without throwing', W.title(W.cleanWine()) === 'Unnamed wine');
  ok('cleaning twice changes nothing', JSON.stringify(W.cleanWine(w)) === JSON.stringify(w));
}

console.log('\nstock and price');
{
  const w = wine({ drunk: 2, purchases: [{ price: 20, qty: 3 }, { price: 30, qty: 1 }, { price: '', qty: 2 }] });
  ok('on hand is bought less drunk', W.onHand(w) === 4);
  ok('average is per bottle and skips unknown prices', W.avgPaid(w) === 22.5);
  ok('stock never goes negative', W.onHand({ ...w, drunk: 50 }) === 0);
  ok('a glass out has a price but no stock', (() => { const g = wine({ purchases: [{ price: 14, qty: 0 }] }); return W.onHand(g) === 0 && W.avgPaid(g) === 14; })());
  ok('no price at all is null', W.avgPaid(wine({ purchases: [{ qty: 1 }] })) === null);
}

console.log('\nrecognising a wine you already have');
{
  const cellar = [
    wine({ producer: 'Château Margaux', name: 'Pavillon Rouge', vintage: '2015', type: 'red' }),
    wine({ producer: 'La Rioja Alta', name: 'Viña Ardanza Reserva', vintage: '2016', type: 'red' }),
    wine({ producer: 'La Rioja Alta', name: 'Viña Alberdi Reserva', vintage: '2016', type: 'red' }),
  ];
  const m = (o) => W.findMatches(W.cleanWine(o), cellar);
  ok('accents, filler words and word order do not matter', m({ producer: 'Margaux', name: 'Pavillon Rouge 2015', vintage: '2015', type: 'red' }).same === cellar[0]);
  const y = m({ producer: 'La Rioja Alta', name: 'Vina Ardanza Reserva', vintage: '2017' });
  ok('another year is related, not the same', !y.same && y.others.length === 1 && y.others[0] === cellar[1]);
  ok('same producer, different wine is no match', !m({ producer: 'La Rioja Alta', name: 'Gran Reserva 904', vintage: '2016' }).same);
  ok('a blank wine matches nothing', !m({}).same && !m({}).others.length);
  ok('a wine does not match itself', !W.findMatches(cellar[0], cellar).same);
}

console.log('\nfinding wines');
{
  const c = [
    wine({ name: 'A', type: 'red', region: 'Rhône', rating: 'up', purchases: [{ qty: 1, price: 30 }], vintage: '2010' }),
    wine({ name: 'B', type: 'white', rating: 'down', purchases: [{ qty: 1, price: 10, store: 'Costco' }], drunk: 1 }),
    wine({ name: 'C', type: 'red', purchases: [{ qty: 2 }], vintage: '2005' }),
  ];
  const names = (o) => W.filterWines(c, o).map((w) => w.name).join('');
  ok('newest first by default', names() === 'CBA');
  ok('at home means bottles left', names({ show: 'home' }) === 'CA');
  ok('search ignores accents and covers stores', names({ q: 'rhone' }) === 'A' && names({ q: 'costco' }) === 'B');
  ok('unknown prices sort last both ways', names({ sort: 'priceHigh' }) === 'ABC' && names({ sort: 'priceLow' }) === 'BAC');
  ok('no year sorts last by vintage', names({ sort: 'oldest' }) === 'CAB');
}

console.log('\ntaste');
{
  const many = (n, o) => Array.from({ length: n }, () => wine(o));
  const temp = { grapes: ['Tempranillo'], region: 'Rioja', country: 'Spain', type: 'red', body: 4, tannin: 4 };
  const pinot = { grapes: ['Pinot Noir'], region: 'Sonoma', country: 'USA', type: 'red', body: 2, tannin: 2 };
  ok('nothing is concluded from a few wines', headline(analyze(many(4, { ...temp, rating: 'up' }))) === null && predict(wine(temp), many(4, { ...temp, rating: 'up' })) === null);

  const c = [
    ...many(5, { ...temp, rating: 'up', purchases: [{ qty: 1, price: 18 }] }), ...many(1, { ...temp, rating: 'down' }),
    ...many(3, { ...pinot, rating: 'down', purchases: [{ qty: 1, price: 40 }] }),
    wine({ grapes: ['Gamay'], region: 'Beaujolais', country: 'France', type: 'red', rating: 'up' }),
    wine({ ...temp }),
  ];
  const a = analyze(c), h = headline(a);
  ok('unrated wines are left out', a.rated === 10 && a.up === 6 && a.down === 4);
  ok('5 of 6 outranks 1 of 1', a.dims.grapes[0].label === 'Tempranillo', a.dims.grapes.map((g) => g.label));
  ok('summary names the grape liked and the grape avoided', h.likes[0].label === 'Tempranillo' && h.avoids[0].label === 'Pinot Noir');
  ok('prices compare liked with not', a.likedPrice === 18 && a.dislikedPrice === 40);
  ok('price bands stay in price order', a.dims.prices.map((g) => g.label).join() === '$15 to $25,$40 to $75');
  ok('another Tempranillo is likely', predict(wine(temp), c).verdict === 'likely');
  ok('another Pinot is unlikely', predict(wine(pinot), c).verdict === 'unlikely', predict(wine(pinot), c));
  ok('reasons carry real counts', predict(wine(temp), c).reasons[0].up === 5);
  ok('an unfamiliar wine gets no guess', predict(wine({ grapes: ['Assyrtiko'], region: 'Santorini', country: 'Greece', type: 'white' }), c) === null);
  ok('sharing only the type is not enough', predict(wine({ grapes: ['Malbec'], type: 'red' }), c) === null);

  const ups = headline(analyze(many(6, { ...temp, rating: 'up' })));
  ok('all thumbs up still says something', ups.onlyUps && ups.likes[0].label === 'Tempranillo');
  ok('a grape listed twice counts once', analyze([{ ...wine({ rating: 'up' }), grapes: ['Syrah', 'syrah'] }]).dims.grapes[0].n === 1);
  ok('an empty cellar is fine', analyze([]).rated === 0 && analyze([]).value === 0);
}

console.log('\nwhen to drink');
{
  const st = (from, to) => windowStatus(wine({ drinkFrom: from, drinkTo: to }), 2026);
  ok('before the window is hold', st(2027, 2035) === 'hold');
  ok('inside it is ready', st(2020, 2030) === 'ready' && st(2026, 2030) === 'ready');
  ok('the last two years are drink soon', st(2020, 2027) === 'soon' && st(2020, 2026) === 'soon');
  ok('just over is past, long over is too old', st(2015, 2025) === 'past' && st(2010, 2015) === 'gone');
  ok('long-lived wines get longer before being written off', st(1990, 2020) === 'past' && st(2014, 2020) === 'gone');
  ok('no years is no answer', st(0, 0) === null && st('', '') === null);
  ok('one end is enough', st(2030, '') === 'hold' && st(2020, '') === 'ready' && st('', 2020) === 'gone');
  ok('reversed years are put right', (() => { const w = wine({ drinkFrom: 2030, drinkTo: 2024 }); return w.drinkFrom === 2024 && w.drinkTo === 2030; })());
  ok('years read naturally', windowText({ drinkFrom: 2024, drinkTo: 2030 }) === '2024 to 2030' && windowText({ drinkTo: 2030 }) === 'by 2030');
  const b = (o) => wine({ purchases: [{ qty: 1 }], ...o });
  const l = drinkList([b({ name: 'late', drinkFrom: 2032, drinkTo: 2040 }), b({ name: 'early', drinkFrom: 2028, drinkTo: 2040 }), b({ name: 'soon', drinkTo: 2026 }), b({ name: 'none' }), wine({ name: 'drunk', drinkTo: 2026 })], 2026);
  ok('coming up is in order of when', l.groups.hold.map((w) => w.name).join() === 'early,late');
  ok('only bottles at home are listed', l.groups.soon.length === 1 && l.unknown.length === 1);
}

console.log('\nshelf spots and labels');
{
  ok('spots are tidied and unique', wine({ spots: ' a1, A1 ,b-2,<x>' }).spots.join() === 'A1,B-2,X');
  const w = wine({ purchases: [{ qty: 2 }], spots: ['A1', 'A2'] });
  const one = W.openOne(w, 'A1');
  ok('opening from a spot frees that spot', one.drunk === 1 && one.spots.join() === 'A2');
  ok('a stacked spot stays while bottles remain', W.openOne({ ...w, spots: ['A1'] }, 'A1').spots.join() === 'A1');
  ok('the last bottle frees every spot', W.openOne({ ...w, drunk: 1 }).spots.length === 0);
  ok('ranges count inclusively and are capped', L.spotRange('a', 1, 24).length === 24 && L.spotRange('a', 1, 24)[23] === 'A24' && L.spotRange('A', 1, 9999).length === 300);
  ok('bad ranges are empty', !L.spotRange('A', 5, 1).length && !L.spotRange('A', 'x', 3).length);
  const hash = L.readCode(L.spotUrl('RACK B 7', 'abcdefghijkl'));
  ok('a printed label scans back', hash === '#/spot/RACK%20B%207/abcdefgh');
  ok('wine labels scan back', L.readCode(L.wineUrl('xYz1')) === '#/wine/xYz1');
  ok('other codes are refused', !L.readCode('https://evil.com/cellar#/spot/A1') && !L.readCode('hello') && !L.readCode('https://www.joshcocciardi.com/cellar#/edit/x') && !L.readCode('javascript:alert(1)'));
  ok('menus need a main', W.menu({ starter: 'soup' }) === null && W.menu({ main: 'lamb' }).main === 'lamb');
  ok('cleaning still settles', JSON.stringify(W.cleanWine(w)) === JSON.stringify(W.cleanWine(W.cleanWine(w))));
}

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
