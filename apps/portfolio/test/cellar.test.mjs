/* Cellar: the wine record, and what the thumbs add up to.
 *
 * Run: node apps/portfolio/test/cellar.test.mjs
 */
import * as W from '../../cellar/js/wine.js';
import { analyze, headline, predict } from '../../cellar/js/taste.js';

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

console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
