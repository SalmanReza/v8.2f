import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readText } from './helpers/read-text.js';
import { STARS } from '../src/sky-data/bsc5-stars.js';
import { SKY_NAMES } from '../src/sky-data/names-en-bn.js';
import { CONSTELLATION_LINES } from '../src/sky-data/constellation-lines.js';

import { loadKernel } from '../src/moon-engine.js';
import { skyAt, bodyAt } from '../src/sky-engine.js';
import {
  constellationOf, solarLongitude, solarLongitudeJ2000, solarDeclination, nextSeason, sunSeasonTrend,
  moonDistanceKm, nextApsis, nextMoonPhases, nextMeteorShowers, METEOR_SHOWERS, nextConjunctions, nextOppositions,
  tonightPlan, nextSkyTransition, skyPhaseAt, intervalsWhere, compassOf, GALACTIC_CENTRE, galacticCentreAt
} from '../src/celestial-guide.js';
import { nextEclipse, clearEclipseCache } from '../src/eclipse.js';
import { TIP_TIMING, createTipController } from '../src/plate-tooltip.js';
import { handMarkup, needleColours, nailGeometry, NAIL, NAIL_PATH, NEEDLE_PATH } from '../src/ring-clock.js';
import { chartFade, starChartOpacity, bodyChartOpacity, planetVisibility, CHART_FLOOR, CHART_BELOW } from '../src/sky-brightness.js';
import { plateSVG, prepare as preparePlate, STYLES as PLATE_STYLES, bvColor } from '../src/sky-plate.js';
import { tipStar, tipBody } from '../src/sky-tips.js';
import { palette, APP_THEMES, contrast } from '../src/plate-theme.js';
import { morningBoundary, splitMorning, morningView, phaseKey, morningName } from '../src/morning.js';
import { serializeLocal, restoreArchive, exportRecords, readRecords, inspectRecord, packRecords } from '../src/record-store.js';
import { setCivilZone } from '../src/civil-time.js';
setCivilZone('Asia/Dhaka');

const app = readText('../src/app.js', import.meta.url);
const html = readText('../index.html', import.meta.url);
const NOW = Date.parse('2026-12-22T13:26:00Z');
const DAY = 86400000;
const LAT = 23.9181, LON = 90.2507;
let loaded = false;
function kernel() {
  if (loaded) return;
  const buf = Buffer.concat([1, 2].map(i => readFileSync(new URL('../kernel-part' + i + '/de442s.bsp.00' + i, import.meta.url))));
  loadKernel(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  loaded = true;
}

test('v8.1.0 tooltip timing: no delay on appearance, switch or dismissal, 3 px tolerance', () => {
  assert.deepEqual({ ...TIP_TIMING }, { appear: 0, switch: 0, dismiss: 0, tolerance: 3 });
  let clock = 0, seq = 0;
  const timers = new Map();
  const setTimer = (fn, ms) => { const id = ++seq; timers.set(id, { at: clock + ms, fn }); return id; };
  const clearTimer = id => timers.delete(id);
  const advance = ms => { const end = clock + ms; for (;;) { let next = null; for (const [id, t] of timers) if (t.at <= end && (!next || t.at < next.t.at)) next = { id, t }; if (!next) break; timers.delete(next.id); clock = next.t.at; next.t.fn(); } clock = end; };
  const shows = [], hides = [];
  const tip = createTipController({ setTimer, clearTimer, onShow: h => shows.push(h.key), onHide: h => hides.push(h.key) });
  const A = { key: 'star:1' }, B = { key: 'con:Ori' };
  // A hit shows in the same move, with no timer at all.
  tip.move(A, 10, 10);
  assert.equal(tip.shown.key, 'star:1'); assert.deepEqual(shows, ['star:1']); assert.equal(timers.size, 0);
  // Pointer jitter inside 3 px keeps the same target and does not fire a second show.
  tip.move(A, 12, 11); advance(500); assert.deepEqual(shows, ['star:1']);
  // A different target switches at once.
  tip.move(B, 40, 40); assert.equal(tip.shown.key, 'con:Ori'); assert.deepEqual(shows, ['star:1', 'con:Ori']);
  // Moving back to the first target switches at once too.
  tip.move(A, 10, 10); assert.equal(tip.shown.key, 'star:1');
  // Leaving dismisses at once, with no timer left behind.
  const before = shows.length;
  tip.move(null, 80, 80); assert.equal(tip.shown, null); assert.equal(timers.size, 0);
  advance(500); assert.equal(shows.length, before, 'no delayed re-appearance after leaving');
  // A tiny move off the target inside the tolerance keeps the shown card.
  tip.move(A, 10, 10); tip.move(null, 11, 10); assert.equal(tip.shown.key, 'star:1');
  tip.leave(); assert.equal(tip.shown, null);
  // refresh() keeps the same target open after a live redraw and closes for another target.
  tip.move(A, 10, 10); tip.refresh({ key: 'star:1' }, 10, 10); assert.equal(tip.shown.key, 'star:1');
  tip.refresh({ key: 'star:2' }, 10, 10); assert.equal(tip.shown, null);
  // A caller can still request a delay; the injected timer path stays testable.
  const delayed = createTipController({ timing: { appear: 120, switch: 120 }, setTimer, clearTimer, onShow: h => shows.push('d:' + h.key) });
  delayed.move(A, 10, 10); assert.equal(delayed.shown, null); advance(120); assert.equal(delayed.shown.key, 'star:1');
  delayed.move(B, 40, 40); assert.equal(delayed.shown.key, 'star:1'); advance(120); assert.equal(delayed.shown.key, 'con:Ori');
});

test('v8.1.1 clout-nail hand: white with a black border on dark themes, black with a white border on light themes', () => {
  for (const theme of APP_THEMES) {
    const T = palette(theme, 0.5), c = needleColours(T), svg = handMarkup(NOW, T);
    const [fill, edge] = T.dark ? ['#FFFFFF', '#000000'] : ['#0B0B0D', '#FFFFFF'];
    assert.match(svg, /class="rc-hand now-tip" pointer-events="none" transform="rotate\(/, 'one needle, pointer-transparent');
    assert.equal(c.fill, fill, 'fixed fill for ' + theme[0]); assert.equal(c.edge, edge, 'fixed border for ' + theme[0]);
    assert.ok(svg.includes(`fill="${fill}"`) && svg.includes(`stroke="${edge}"`), 'colourway is painted for ' + theme[0]);
    assert.equal(c.edgeW, 3.6, 'slim border for ' + theme[0]);
    assert.equal((svg.match(/<path/g) || []).length, 1, 'one solid shape for ' + theme[0]);
    assert.equal((svg.match(/<circle/g) || []).length, 0, 'no detached dot for ' + theme[0]);
    assert.doesNotMatch(svg, /rc-hand-halo/, 'no halo for ' + theme[0]);
    assert.ok(contrast(c.fill, c.edge) >= 10, 'fill and border differ by at least 10:1 for ' + theme[0]);
  }
  assert.equal(APP_THEMES.filter(t => palette(t, 0.5).dark).length, 10, 'ten dark themes use white with a black border');
  assert.equal(APP_THEMES.filter(t => !palette(t, 0.5).dark).length, 10, 'ten light themes use black with a white border');
  assert.deepEqual({ ...needleColours(null) }, { ...needleColours(palette('Abyss', 0.5)) }, 'fallback is white with a black border');
});

test('v8.2.0 slim nail: head and border no wider than one minute division, point at r 250 and one closed path', () => {
  const g = nailGeometry(), p = NAIL;
  assert.equal(NAIL_PATH, 'M492 99.66 A16 16 0 1 1 508 99.66 L500 250 Z', 'slim needle design');
  assert.equal(NEEDLE_PATH, NAIL_PATH);
  assert.equal(p.headR, 16); assert.equal(p.halfJoin, 8); assert.equal(p.edgeW, 3.6);
  assert.deepEqual(g.P0, { x: 492, y: 99.66 }); assert.deepEqual(g.P1, { x: 508, y: 99.66 });
  assert.ok(Math.abs(Math.hypot(g.P0.x - g.H.x, g.P0.y - g.H.y) - p.headR) < 1e-9, 'left chord end on the head circle');
  assert.ok(Math.abs(Math.hypot(g.P1.x - g.H.x, g.P1.y - g.H.y) - p.headR) < 1e-9, 'right chord end on the head circle');
  assert.ok(Math.abs(g.H.y - (99.66 + Math.sqrt(16 ** 2 - 8 ** 2))) < 1e-9, 'head centre below the chord, so the large arc sweeps up');
  assert.ok(Math.abs(g.H.y - 113.516) < 0.001);
  assert.ok(Math.abs((500 - g.topY) - 402.484) < 0.001, 'top of head at r 402.5 on the main band');
  assert.ok(Math.abs(500 - g.H.y - 386.484) < 0.001, 'head centre at r 386.5');
  const minuteArc = 6 * Math.PI / 180 * (500 - g.H.y); // one small tick division (6°) at the head radius
  assert.ok(2 * p.headR + p.edgeW <= minuteArc, 'nail width ' + (2 * p.headR + p.edgeW).toFixed(1) + ' fits one minute division ' + minuteArc.toFixed(1));
  assert.ok(2 * p.halfJoin + p.edgeW <= minuteArc, 'shaft join fits one minute division');
  assert.deepEqual(g.tip, { x: 500, y: 250 }); assert.equal(500 - g.tip.y, p.rTip, 'point at r 250');
  assert.equal((p.d.match(/Z/g) || []).length, 1, 'one closed shape');
  assert.doesNotMatch(p.d, /NaN|undefined/);
  const hand = handMarkup(Date.parse('2026-12-22T13:26:00Z'), palette('Abyss', 0.5));
  assert.match(hand, /rotate\([0-9.]+ 500 500\)/);
  assert.equal((hand.match(/<path/g) || []).length, 1, 'single path, no halo and no dot');
  assert.equal((hand.match(/<circle/g) || []).length, 0, 'no detached dot');
  assert.match(hand, /fill="#FFFFFF" stroke="#000000" stroke-width="3\.6" stroke-linejoin="round"/);
  assert.match(handMarkup(NOW, palette('Parchment', 1)), /fill="#0B0B0D" stroke="#FFFFFF" stroke-width="3\.6" stroke-linejoin="round"/);
  // The app turns this one element every animation frame and rebuilds the hand only with the ring.
  assert.match(app, /rc\.handEl = \$\('clockRings'\)\.firstElementChild/);
  assert.match(app, /rc\.handEl\.setAttribute\('transform', `rotate\(\$\{angle\.toFixed\(3\)\} \$\{RC\.C\} \$\{RC\.C\}\)`\)/);
  assert.doesNotMatch(app, /rc\.handEl\.innerHTML/, 'the hand is not rebuilt per frame or per minute');
});

test('v8.1.1 astrolabe chart: sky-brightness fade keeps every object visible in daylight and below the horizon', () => {
  kernel();
  assert.equal(chartFade({ zenithMag: 21.8 }), 1, 'natural dark sky: full chart brightness');
  assert.ok(chartFade({ zenithMag: -6 }) >= CHART_FLOOR && chartFade({ zenithMag: -6 }) <= CHART_FLOOR + 0.05, 'full daylight approaches the chart floor, not zero');
  assert.ok(chartFade({ zenithMag: 4 }) > CHART_FLOOR && chartFade({ zenithMag: 4 }) < 0.6, 'bright daylight stays above the floor');
  assert.equal(starChartOpacity(-1.46, { fade: 1 }), 1, 'brightest stars at full weight at night');
  const faint = starChartOpacity(6.5, { fade: 1 });
  assert.ok(faint > 0.55 && faint < 0.7, 'faint stars keep a lower weight: ' + faint);
  assert.ok(starChartOpacity(2, { below: true, fade: 1 }) < starChartOpacity(2, { fade: 1 }), 'below the horizon: reduced brightness');
  assert.ok(starChartOpacity(6.5, { below: true, fade: 0.5 }) >= 0.15, 'daylight below-horizon stars stay identifiable');
  assert.ok(Math.abs(CHART_BELOW - 0.62) < 1e-9);
  assert.equal(bodyChartOpacity({ mag: -26.7 }, { sun: true }), 1, 'the Sun stays full above the horizon');
  assert.equal(bodyChartOpacity({ mag: -26.7 }, { sun: true, below: true, fade: 0.4 }), 1, 'the Sun stays opaque on the chart');
  assert.equal(bodyChartOpacity({ mag: -12.7 }, { moon: true, fade: 0.6 }), 1, 'the Moon is opaque, so stars never show through its disc');
  assert.equal(bodyChartOpacity({ mag: -12.7 }, { moon: true, below: true, fade: 0.6 }), 1, 'the Moon stays opaque below the horizon too');
  assert.ok(bodyChartOpacity({ mag: -4.4 }, { fade: 0.5 }) > bodyChartOpacity({ mag: 0.7 }, { fade: 0.5 }), 'brighter planets hold more weight in daylight');
  assert.ok(bodyChartOpacity({ mag: -2.5 }, { fade: 1 }) > bodyChartOpacity({ mag: -2.5 }, { fade: 0.5 }) && bodyChartOpacity({ mag: -2.5 }, { fade: 0.5 }) > 0, 'twilight/day fades gradually but never to zero');

  const dayS = skyAt(Date.parse('2026-12-22T07:00:00Z'), LAT, LON, STARS);     // 13:00 Dhaka
  const nightS = skyAt(Date.parse('2026-12-22T16:30:00Z'), LAT, LON, STARS);   // 22:30 Dhaka
  const twMs = dayS.day.twilight[-6].dusk;
  const twS = skyAt(twMs, LAT, LON, STARS);
  const fDay = chartFade(dayS.bright), fTw = chartFade(twS.bright), fNight = chartFade(nightS.bright);
  assert.ok(fNight > fTw && fTw > fDay, 'brightness falls from night through twilight to day: ' + [fNight.toFixed(2), fTw.toFixed(2), fDay.toFixed(2)]);
  assert.ok(fDay >= CHART_FLOOR && fNight <= 1);
  assert.ok(twS.now.sun.alt < -3 && twS.now.sun.alt > -9, 'twilight sample is near the Sun altitude -6° crossing: ' + twS.now.sun.alt.toFixed(1));

  const render = (S, lang = 'en') => {
    const D = { N: { ...SKY_NAMES, lang, hm: () => '13:00' }, lines: { lines: CONSTELLATION_LINES } };
    preparePlate(S, D);
    return plateSVG(S, palette('Abyss', 0.5), PLATE_STYLES.B, D, { lang });
  };
  const BODIES = ['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn'];
  const views = { day: render(dayS), twilight: render(twS), night: render(nightS) };
  assert.equal(views.day.starsXY.length, views.night.starsXY.length, 'the same stars are charted in daylight as at night');
  for (const [label, out] of Object.entries(views)) {
    const svg = out.svg;
    assert.ok(!/NaN|undefined/.test(svg), label + ': clean SVG');
    for (const n of BODIES) {
      const m = svg.match(new RegExp('<g class="bd[^"]*" data-horizon="(above|below)"[^>]*data-body="' + n + '"[^>]*opacity="([.\\d]+)"'));
      assert.ok(m, label + ': ' + n + ' is charted');
      const op = Number(m[2]);
      assert.ok(op > 0 && op <= 1, label + ': ' + n + ' opacity ' + op);
      assert.equal(m[1], (views[label] && (label === 'day' ? dayS : label === 'twilight' ? twS : nightS)).now[n].alt <= 0 ? 'below' : 'above', label + ': ' + n + ' horizon flag matches its calculated position');
    }
    // Every charted star has a live marker; below-horizon stars keep colour, magnitude size and reduced brightness.
    const stars = [...svg.matchAll(/<circle class="sp-star( is-below)?" data-star="(\d+)" data-horizon="(above|below)" cx="([.\d-]+)" cy="([.\d-]+)" r="([.\d]+)" fill="(#[0-9a-f]{6})" opacity="([.\d]+)"/g)];
    assert.equal(stars.length, out.starsXY.length, label + ': every charted star is drawn and hoverable');
    const S = label === 'day' ? dayS : label === 'twilight' ? twS : nightS;
    const below = stars.filter(m => m[3] === 'below');
    assert.ok(below.length > 100, label + ': below-horizon stars present');
    for (const m of below) {
      const s = S.stars[+m[2]];
      assert.equal(m[1], ' is-below');
      assert.ok(Number(m[8]) > 0.1, label + ': below-horizon star stays visible');
      assert.equal(m[7], bvColor(s.bv), label + ': below-horizon star keeps its B−V colour');
      assert.ok(Math.abs(Number(m[6]) - Math.max(0.76, Math.min(4.1, (2.14 - s.v * 0.289) * (436 / 252)))) < 0.02, label + ': magnitude sets star size above and below');
    }
    // Every constellation figure keeps its line layer and hover target.
    assert.ok((svg.match(/class="con-hit"/g) || []).length > 50, label + ': constellation hover targets present');
  }
  // The below-horizon layer is dimmer than the same stars above the horizon in the same view.
  const svgNight = views.night.svg;
  const nightStars = [...svgNight.matchAll(/<circle class="sp-star( is-below)?"[^>]*opacity="([.\d]+)"/g)];
  const avg = below => { const xs = nightStars.filter(m => (m[1] === ' is-below') === below).map(m => Number(m[2])); return xs.reduce((a, b) => a + b, 0) / xs.length; };
  assert.ok(avg(true) < avg(false), 'below-horizon stars are dimmer on average');

  // Hover: position and real-world observability are separate, accurate statements.
  const N = { ...SKY_NAMES, lang: 'en', hm: () => '13:00' };
  const belowStar = dayS.stars.find(s => s.alt < 0 && s.dec >= -35);
  assert.ok(belowStar);
  const belowStarTip = tipStar(dayS, belowStar, N).join('\n');
  assert.match(belowStarTip, /below the horizon/i, 'hover names the horizon state');
  assert.match(belowStarTip, /Altitude −/, 'hover still gives the calculated altitude');
  const dayStar = dayS.stars.find(s => s.alt > 20 && s.v < 4);
  assert.match(tipStar(dayS, dayStar, N).join('\n'), /sky too bright/i, 'daylight hover says the sky hides it now');
  const belowPlanet = ['mercury', 'venus', 'mars', 'jupiter', 'saturn'].find(n => dayS.now[n].alt <= 0);
  assert.ok(belowPlanet);
  assert.equal(planetVisibility(dayS, dayS.now[belowPlanet]), 0, 'below the horizon is not observable');
  assert.match(tipBody(dayS, belowPlanet, N).join('\n'), /below the horizon/i);
  assert.match(tipBody(dayS, 'sun', N).join('\n'), /Above the horizon/);
  assert.match(tipBody(nightS, 'moon', N).join('\n'), /Likely visible/i);
  const raw = render(twS, 'bn').svg;
  assert.match(raw, /data-body="sun"/, 'Bangla chart renders');
});

test('v8.1.0 tooltip targeting: star before constellation, nearest body, only the target is highlighted', () => {
  const hit = app.slice(app.indexOf('function plateTipHitAt'), app.indexOf('function paintPlateTip'));
  const starAt = hit.indexOf("key: 'star:' + best[2]");
  const conAt = hit.indexOf("closest?.('.con-hit')");
  assert.ok(starAt > 0 && conAt > starAt, 'stars are tested before constellation lines');
  assert.match(hit, /let best = null, bd = reach \* reach;/, 'nearest star wins inside the reach');
  assert.match(hit, /const reach = 14 \/ cssPerUnit;/, 'star reach is 14 CSS pixels converted through the rendered plate width');
  const hl = app.slice(app.indexOf('function clearPlateHover'), app.indexOf('function plateTipHitAt'));
  assert.match(hl, /querySelectorAll\('#skyPlateArt \.is-hovered, #skyPlateArt \.is-soft-hovered'\)/);
  assert.match(hl, /if \(el\) el\.classList\.add\('is-hovered'\)/);
  assert.match(hl, /hit\.star && hit\.con/, 'a hovered star carries its constellation');
  assert.match(hl, /classList\.add\('is-soft-hovered'\)/, 'a hovered star lights its constellation figure softly');
  assert.match(hit, /con: conCode/, 'the star hit keeps the constellation code for the tip and highlight');
  assert.match(readText('../src/styles.css', import.meta.url), /#skyPlateArt \.sp-con\.is-hovered/);
});

test('v8.1.0 constellation lookup follows IAU (Roman 1987) boundaries', () => {
  kernel();
  assert.equal(constellationOf(37.9546, 89.2641), 'UMi', 'Polaris');
  assert.equal(constellationOf(101.2872, -16.7161), 'CMa', 'Sirius');
  assert.equal(constellationOf(279.2347, 38.7837), 'Lyr', 'Vega');
  const sun = bodyAt('sun', NOW, 0, 0);
  assert.equal(constellationOf(sun.ra, sun.dec), 'Sgr', 'the Sun on 22 December 2026 is in Sagittarius');
  const moon = bodyAt('moon', NOW, 0, 0);
  assert.ok(constellationOf(moon.ra, moon.dec), 'the Moon always has a constellation');
  const seen = new Set();
  for (let dec = -89; dec <= 89; dec += 4) for (let ra = 0; ra < 360; ra += 4) { const c = constellationOf(ra, dec); if (c) seen.add(c); }
  assert.equal(seen.size, 88, 'every IAU constellation is reachable');
});

test('v8.1.0 Sun guide: apparent longitude, published season instants, declination trend', () => {
  kernel();
  const dec = nextSeason(Date.parse('2026-11-01T00:00:00Z'));
  assert.equal(dec.key, 'decemberSolstice');
  assert.ok(Math.abs(dec.at - Date.parse('2026-12-21T20:50:00Z')) < 15 * 60000, 'December solstice 2026 ~ 20:50 UTC, got ' + new Date(dec.at).toISOString());
  const mar = nextSeason(NOW);
  assert.equal(mar.key, 'marchEquinox');
  assert.ok(Math.abs(mar.at - Date.parse('2027-03-20T20:25:00Z')) < 15 * 60000, 'March equinox 2027 ~ 20:25 UTC, got ' + new Date(mar.at).toISOString());
  const lon = solarLongitude(NOW);
  assert.ok(lon > 270.6 && lon < 271.0, 'apparent solar longitude on 22 Dec 2026: ' + lon);
  const trend = sunSeasonTrend(NOW);
  assert.equal(trend.rising, true, 'declination rises after the December solstice');
  assert.ok(Math.abs(trend.declination + 23.43) < 0.06);
  assert.match(trend.season.en, /Northern winter/);
  assert.match(trend.season.bn, /উত্তর গোলার্ধে শীত/);
  const atSolstice = solarDeclination(dec.at);
  assert.ok(Math.abs(atSolstice + 23.435) < 0.01, 'maximum southern declination at the December solstice');
});

test('v8.1.0 Moon guide: phases, perigee/apogee and distance are self-consistent', () => {
  kernel();
  const phases = nextMoonPhases(NOW);
  assert.equal(phases.length, 4);
  const targetLon = { newMoon: 0, firstQuarter: 90, fullMoon: 180, lastQuarter: 270 };
  const full = phases.find(p => p.key === 'fullMoon');
  assert.ok(Math.abs(full.at - Date.parse('2026-12-24T01:28:00Z')) < 20 * 60000, 'full moon 24 Dec 2026 ~ 01:28 UTC, got ' + new Date(full.at).toISOString());
  const byKey = Object.fromEntries(phases.map(p => [p.key, p.at]));
  assert.ok(byKey.fullMoon < byKey.lastQuarter && byKey.lastQuarter < byKey.newMoon && byKey.newMoon < byKey.firstQuarter, 'chronological from late December 2026 to mid January 2027');
  for (const p of phases) {
    assert.ok(p.at > NOW && p.at < NOW + 40 * DAY, p.key);
    // The phase angle itself (independent bodies) at the returned instant equals the target.
    const m = bodyAt('moon', p.at, 0, 0), s = bodyAt('sun', p.at, 0, 0);
    const rad = Math.PI / 180, eps = 23.4392911 * rad;
    const ecl = (ra, dec) => Math.atan2(Math.sin(ra * rad) * Math.cos(eps) + Math.tan(dec * rad) * Math.sin(eps), Math.cos(ra * rad)) / rad;
    const diff = ((ecl(m.ra, m.dec) - ecl(s.ra, s.dec)) % 360 + 360) % 360;
    const off = Math.abs(((diff - targetLon[p.key] + 540) % 360) - 180);
    assert.ok(off < 0.05, `${p.key} phase angle ${diff} at ${new Date(p.at).toISOString()}`);
  }
  const { perigee, apogee } = nextApsis(NOW);
  assert.ok(perigee && apogee);
  assert.ok(perigee.at > NOW && perigee.at < NOW + 35 * DAY);
  assert.ok(apogee.at > NOW && apogee.at < NOW + 35 * DAY);
  assert.ok(perigee.km < 362000 && apogee.km > 403000, `${perigee.km} / ${apogee.km}`);
  assert.ok(moonDistanceKm(perigee.at - 3600000) > perigee.km && moonDistanceKm(perigee.at + 3600000) > perigee.km, 'perigee is a distance minimum');
  assert.ok(moonDistanceKm(apogee.at - 3600000) < apogee.km && moonDistanceKm(apogee.at + 3600000) < apogee.km, 'apogee is a distance maximum');
  const d = moonDistanceKm(NOW);
  assert.ok(d > 350000 && d < 410000);
});

test('v8.1.0 Upcoming events: meteor showers, conjunctions and oppositions come from the bundled sources', () => {
  kernel();
  assert.equal(METEOR_SHOWERS.length, 16);
  const showers = nextMeteorShowers(NOW, LAT, LON, 3);
  assert.equal(showers.length, 3);
  for (const s of showers) {
    assert.ok(s.at > NOW && s.at < NOW + 400 * DAY);
    const src = METEOR_SHOWERS.find(m => m.code === s.code);
    const lonAt = solarLongitudeJ2000(s.at);
    const diff = Math.abs(((lonAt - src.lambda + 540) % 360) - 180);
    assert.ok(diff < 0.05, `${s.code} solar longitude ${lonAt} vs ${src.lambda}`);
    assert.ok(['good', 'fair', 'poor', 'low', 'none'].includes(s.quality));
    assert.ok(s.maxAlt >= -90 && s.maxAlt <= 90);
  }
  assert.ok(showers[0].at <= showers[1].at && showers[1].at <= showers[2].at, 'chronological');
  const names = showers.map(s => s.en);
  assert.ok(names.includes('Ursids') && names.includes('Quadrantids'), 'Ursids (22 Dec) then Quadrantids (3 Jan): ' + names.join(', '));
  const conj = nextConjunctions(NOW, LAT, LON, 3);
  assert.equal(conj.length, 3);
  for (const c of conj) { assert.ok(c.at > NOW && c.sep <= 3.05, `${c.nameEn} ${c.sep}`); assert.ok(c.nameEn && c.nameBn); }
  assert.ok(conj[0].at <= conj[1].at);
  const opp = nextOppositions(NOW);
  assert.ok(opp.length >= 1);
  for (const o of opp) {
    assert.ok(o.at > NOW && o.at < NOW + 950 * DAY);
    const at = bodyAt(o.id, o.at, 0, 0).elong, before = bodyAt(o.id, o.at - 2 * DAY, 0, 0).elong, after = bodyAt(o.id, o.at + 2 * DAY, 0, 0).elong;
    assert.ok(at > 165 && at >= before && at >= after, `${o.id} opposition elongation ${at}`);
  }
});

test('v8.1.0 Tonight plan, sky phases and galactic centre stay inside the local day', () => {
  kernel();
  const sky = skyAt(NOW, LAT, LON, STARS);
  const plan = tonightPlan(sky, NOW, LAT, LON);
  const { from, to } = plan.window;
  assert.equal(to - from, DAY);
  const sum = plan.darkness.intervals.reduce((s, i) => s + (i.end - i.start), 0);
  assert.equal(plan.darknessMs, sum);
  for (const i of plan.darkness.intervals) assert.ok(i.start >= from && i.end <= to && i.end > i.start);
  for (const m of plan.moonless) assert.ok(m.start >= from && m.end <= to);
  if (plan.best) assert.ok(plan.darkness.intervals.some(d => plan.best.start >= d.start && plan.best.end <= d.end));
  assert.ok(plan.peakStars > 0 && plan.peakStars < STARS.length);
  assert.ok(['none', 'low', 'moderate', 'high'].includes(plan.moonLevel));
  assert.ok(plan.moonLevel !== 'none', 'a 98% Moon interferes tonight');
  assert.equal(plan.mwBest, null, 'galactic centre is not observable during darkness at Dhaka in late December');
  for (const [alt, phase] of [[5, 'day'], [-1, 'civil'], [-8, 'nautical'], [-15, 'astronomical'], [-20, 'night']]) assert.equal(skyPhaseAt(alt), phase);
  assert.equal(skyPhaseAt(-0.833), 'civil');
  const tr = plan.transition;
  assert.ok(tr.at > NOW && tr.at <= NOW + 30 * 3600000);
  const before = skyPhaseAt(bodyAt('sun', tr.at - 60000, LAT, LON).alt), after = skyPhaseAt(bodyAt('sun', tr.at + 60000, LAT, LON).alt);
  assert.notEqual(before, after, 'a real phase change at the transition instant');
  const gc = galacticCentreAt(NOW, LAT, LON);
  assert.ok(gc.alt < -20, 'the galactic centre is far below the evening horizon in late December: ' + gc.alt.toFixed(1));
  assert.ok(gc.az >= 0 && gc.az < 360);
  const gcMid = galacticCentreAt(Date.parse('2027-06-21T18:00:00Z'), LAT, LON);
  assert.ok(gcMid.alt > 25 && gcMid.alt < 40, 'south of the zenith at local midnight in June: ' + gcMid.alt.toFixed(1));
  assert.equal(compassOf(0), 'N'); assert.equal(compassOf(90), 'E'); assert.equal(compassOf(90, true), 'পূ');
  assert.ok(Math.abs(GALACTIC_CENTRE.ra - 266.41683) < 1e-6);
  const intervals = intervalsWhere(t => t, () => true, 0, 1000, 100);
  assert.deepEqual(intervals, [{ start: 0, end: 1000 }]);
});

test('v8.1.0 local eclipses: the kind filter returns only the requested eclipse type', () => {
  kernel();
  clearEclipseCache();
  const from = new Date('2026-12-23T00:00:00Z');
  const solar = nextEclipse(from, LAT, LON, { kind: 'solar' });
  const lunar = nextEclipse(from, LAT, LON, { kind: 'lunar' });
  if (solar) { assert.equal(solar.kind, 'solar'); assert.ok(solar.covered > 0 && solar.covered <= 1); assert.ok(solar.peak >= from); assert.ok(solar.end > solar.start); }
  if (lunar) { assert.equal(lunar.kind, 'lunar'); assert.ok(lunar.covered > 0 && lunar.covered <= 1); assert.ok(lunar.peak >= from); }
  clearEclipseCache();
  const solarAtLondon = nextEclipse(new Date('2027-08-01T00:00:00Z'), 51.5074, -0.1278, { kind: 'solar' });
  assert.ok(solarAtLondon, 'the 2 August 2027 total solar eclipse is visible from London');
  assert.equal(solarAtLondon.peak.toISOString().slice(0, 10), '2027-08-02', 'the 2 August 2027 eclipse, got ' + solarAtLondon.peak.toISOString());
  assert.ok(solarAtLondon.covered > 0.2, 'London sees a partial eclipse, covered fraction ' + solarAtLondon.covered);
});

test('v8.1.0 Ishraq and Duha: one record-aware state decides the morning phase', () => {
  const sunrise = Date.parse('2026-12-23T00:38:15Z');       // 06:38:15 Dhaka
  const noon = Date.parse('2026-12-23T05:58:04Z');          // 11:58:04 Dhaka
  const zawal = Date.parse('2026-12-23T05:56:53Z');
  const ishraqStart = Date.parse('2026-12-23T01:01:54Z');
  const cut = morningBoundary({ sunrise: new Date(sunrise), solarRise: new Date(sunrise), solarNoon: new Date(noon), ishraqStart: new Date(ishraqStart), zawalStart: new Date(zawal) }).getTime();
  assert.equal(cut, Math.round((sunrise + noon) / 2), 'midpoint between sunrise and solar noon');
  assert.equal(cut, Date.parse('2026-12-23T03:18:09.500Z'));
  const event = { key: 'duha', kind: 'voluntary', start: new Date(ishraqStart), end: new Date(zawal), earlyEnd: new Date(cut) };
  const phases = splitMorning(event);
  assert.deepEqual(phases.map(p => p.phase), ['ishraq', 'duha']);
  assert.equal(phases[0].start.getTime(), ishraqStart); assert.equal(phases[0].end.getTime(), cut);
  assert.equal(phases[1].start.getTime(), cut); assert.equal(phases[1].end.getTime(), zawal);
  assert.equal(phases[0].key, 'duha');
  // Just before, exactly at, and just after the boundary, with and without a recorded Ishraq.
  for (const [t, done, phase, active] of [[cut - 1, false, 'ishraq', true], [cut, false, 'duha', true], [cut + 1, false, 'duha', true], [cut - 1, true, 'duha', false], [cut, true, 'duha', true], [cut + 1, true, 'duha', true]]) {
    const view = morningView(event, t, done);
    assert.equal(view.phase, phase, `${new Date(t).toISOString()} done=${done}`);
    assert.equal(view.start.getTime(), phase === 'ishraq' ? ishraqStart : cut);
    assert.equal(view.end.getTime(), phase === 'ishraq' ? cut : zawal);
    assert.equal(view.start.getTime() <= t && t < view.end.getTime(), active, 'an early-recorded Ishraq leaves no open voluntary window before Duha begins');
    assert.equal(morningName(view.phase, 'en'), phase === 'ishraq' ? 'Ishraq' : 'Duha');
    assert.equal(morningName(view.phase, 'bn'), phase === 'ishraq' ? 'ইশরাক' : 'দুহা');
    const other = morningView(event, t, done);
    assert.equal(phaseKey(other, t), phase);
  }
  // Routes in the interface carry that one state.
  assert.match(app, /const earlyDone = !\!\(raw\?\.key === 'duha' && dayRecord\(raw\.date, false\)\.morning\?\.ishraq\);/);
  assert.match(app, /let active = morningView\(raw, now, earlyDone\);\n  if \(active && now < active\.start\) active = null;/);
  assert.match(app, /data-live-phase="\$\{event\.phase\}"/);
  assert.match(app, /openPrayerPage\(phase \|\| button\.dataset\.liveDescription\.split\(':'\)\[1\], new Date\(\), \!\!phase\)/);
  assert.match(app, /if \(ev && \(phase === 'ishraq' \|\| now >= ev\.earlyEnd\)\)/);
  assert.match(app, /due\.key==="duha"\|\|due\.key==="ishraq"\?morningName\(due\.key,lang\(\)\):prayerName\(due\.key\)/);
  assert.match(app, /const key=morning&&\!fixedPhase\?infoPhase\(infoDay\):prayerPageKey;/);
});

test('v8.1.0 Prayer History calendar: five views, four layer filters, Hijri dates, existing storage only', () => {
  assert.match(html, /<main id="historyView"/);
  for (const id of ['historyBack', 'historyViews', 'historyPrev', 'historyNext', 'historyToday', 'historyPeriod', 'historyFilters', 'historyPick', 'historyStats', 'historyBody']) assert.ok(html.includes(`id="${id}"`), id);
  assert.match(html, /id="openPrayerHistory"[^>]*>[\s\S]*?<span>Prayer History<\/span>/);
  assert.match(app, /const HISTORY_VIEWS = \[\['day', 'Day', 'দিন'\], \['week', 'Week', 'সপ্তাহ'\], \['month', 'Month', 'মাস'\], \['year', 'Year', 'বছর'\], \['all', 'All records', 'সব রেকর্ড'\]\]/);
  assert.match(app, /const HISTORY_FILTERS = \[\['fard', 'Fard', 'ফরজ'\], \['sunnah', 'Sunnah', 'সুন্নাত'\], \['nafl', 'Nafl', 'নফল'\], \['voluntary', 'Voluntary', 'নফল ইবাদত'\]\]/);
  const section = app.slice(app.indexOf('/* ---------- v8.1.0 I: dedicated Prayer History calendar'), app.indexOf("/* Settings > Calculation profile keeps today's prohibited intervals"));
  assert.ok(section.length > 8000);
  assert.doesNotMatch(section, /state\.history\s*\[[^\]]*\]\s*=/, 'the calendar never writes a second copy of history');
  assert.doesNotMatch(section, /\bsave\(\)/, 'history views do not persist anything');
  assert.match(section, /hijriParts\(date\)/);
  assert.match(section, /histRecordedAt/);
  assert.doesNotMatch(section, /toISOString\(\)\.slice\(0, 10\)/, 'no fabricated timestamps');
  assert.match(section, /figureSvg\(layers\.flags/);
  assert.match(section, /openWeeklyDay\(key\)/, 'existing day record and corrections stay reachable');
  // Home record: compact header only.
  const home = html.slice(html.indexOf('weekly-progress-heading'), html.indexOf('id="weeklyReview"'));
  assert.doesNotMatch(home, /recordScale|recordPeriod|recordPrev|recordNext|recordNow|recordDate/);
  assert.doesNotMatch(app, /week-foot/);
});

test('v8.1.0 a century of records: compact archive, lossless restore and gzip backup', async () => {
  const start = Date.UTC(1926, 0, 1, 12), end = Date.UTC(2025, 11, 31, 12);
  const history = {};
  let count = 0;
  for (let t = start; t <= end; t += DAY) {
    const k = new Date(t).toISOString().slice(0, 10);
    const i = count % 7;
    history[k] = i === 0
      ? { fard: { fajr: true, dhuhr: true, asr: true, maghrib: true, isha: true }, rakahs: { fajr: 4, dhuhr: 6 }, at: { 'fard:fajr': [8, 330], 'fard:dhuhr': [20, 760] } }
      : i === 3 ? { fard: { fajr: true, dhuhr: true }, voluntary: { duha: true }, morning: { ishraq: { time: t - 20000000, count: 2 } } }
      : { fard: { fajr: true, maghrib: true } };
    count++;
  }
  assert.equal(count, 36525, '100 years including 25 leap days');
  const cutoff = '2026-11-07';
  const t0 = process.hrtime.bigint();
  const packed = serializeLocal({ history }, cutoff);
  const packedMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const raw = JSON.stringify({ history });
  assert.ok(packed.length * 3 < raw.length, `packed ${packed.length} vs raw ${raw.length}`);
  const parsed = JSON.parse(packed);
  assert.ok(parsed.archive && parsed.archive.version === 1);
  assert.ok(parsed.archive.shapes.length <= 4, 'a century with three record shapes needs at most three shape strings');
  const archivedDays = Object.keys(parsed.archive.days).length;
  const recentDays = Object.keys(parsed.history).length;
  assert.equal(archivedDays + recentDays, count, 'no day is lost or duplicated');
  const restored = restoreArchive(parsed.history, parsed.archive, true);
  assert.equal(Object.keys(restored).length, count);
  const sample = '1955-06-15', other = '2001-03-04';
  assert.deepEqual(inspectRecord(restored, sample), history[sample]);
  assert.deepEqual(inspectRecord(restored, other), history[other]);
  assert.equal(typeof Object.getOwnPropertyDescriptor(restored, sample).get, 'function', 'archived days load on demand');
  let sum = 0;
  for (const k of Object.keys(restored)) { const r = inspectRecord(restored, k); sum += r.fard ? Object.keys(r.fard).filter(x => r.fard[x]).length : 0; }
  let expect = 0;
  for (const k of Object.keys(history)) expect += Object.keys(history[k].fard).filter(x => history[k].fard[x]).length;
  assert.equal(sum, expect, 'every archived day decodes to the original record');
  // Backup file: gzip, full round trip, same records, smaller than the raw archive.
  const file = await exportRecords({ history }, {}, '8.1.0');
  const magic = new Uint8Array(await file.slice(0, 2).arrayBuffer());
  if (globalThis.CompressionStream) { assert.equal(magic[0], 31); assert.equal(magic[1], 139, 'gzip backup'); }
  const back = await readRecords(file);
  assert.equal(back.appVersion, '8.1.0');
  assert.equal(Object.keys(back.data.history).length, count);
  assert.deepEqual(inspectRecord(back.data.history, '1926-01-01'), history['1926-01-01']);
  assert.deepEqual(inspectRecord(back.data.history, '2025-12-31'), history['2025-12-31']);
  assert.ok(file.size * 10 < raw.length, `backup ${file.size} bytes vs raw ${raw.length}`);
  // A second pack of the restored century is stable (no growth, no duplicates).
  const again = packRecords(restored, cutoff);
  assert.equal(Object.keys(again.archive.days).length + Object.keys(again.history).length, count);
  assert.ok(packedMs < 15000, 'packing 100 years stays interactive: ' + packedMs.toFixed(0) + ' ms');
});

test('v8.1.0 localisation and settings structure: twelve sections, no sidebar, bilingual labels', () => {
  const dict = app.slice(app.indexOf('const BN_TEXT = {'));
  for (const key of ['Location', 'Prayer calculation', 'Appearance', 'Language and fonts', 'Sound and completion feedback', 'Time adjustments', 'Windows and reminders', 'Reward messages', 'Prayer recovery', 'Backup and reset', 'Qur’an reading', 'Sources and licences', 'LOCATION', 'PRAYER CALCULATION', 'LANGUAGE AND FONTS', 'SOUND AND COMPLETION FEEDBACK', 'WINDOWS AND REMINDERS', 'REWARD MESSAGES', 'PRAYER RECOVERY', 'BACKUP AND RESET', 'QUR’AN READING', 'SOURCES AND LICENCES', 'Prayer History']) {
    const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.match(dict, new RegExp(`['"]${esc}['"]\\s*:\\s*['"][^'"]*[\\u0980-\\u09FF]`), key);
  }
  const sections = [...html.matchAll(/<section class="settings-card panel[^"]*"[^>]*>([\s\S]*?)<\/section>/g)].map(m => (m[1].match(/<h2>([^<]+)<\/h2>/) || [])[1]);
  assert.deepEqual(sections, ['Location', 'Prayer calculation', 'Appearance', 'Language and fonts', 'Sound and completion feedback', 'Time adjustments', 'Windows and reminders', 'Reward messages', 'Prayer recovery', 'Backup and reset', 'Qur’an reading', 'Sources and licences']);
  for (const id of ['themePreview', 'languageSelect', 'enFontSelect', 'uiFontSelect', 'compactToggle', 'clockFormatSelect', 'tempUnitSelect', 'soundToggle', 'tickSoundToggle', 'tickStyleSelect', 'adjustmentGrid', 'hijriAdjustSelect', 'startupToggle', 'notificationsToggle', 'eventReminderSettings', 'preReminderSettings', 'prefReminders', 'showRewardText', 'voluntarySeconds', 'recoveryHold', 'exportData', 'replaceBackup', 'mergeBackup', 'resetData', 'blessedSettings', 'aboutSources']) assert.ok(html.includes(`id="${id}"`), id);
  assert.equal(html.includes('preferencesIndex'), false);
  assert.equal(html.includes('preferences-layout'), false);
  assert.equal(app.includes('syncPreferenceIndex'), false);
  assert.doesNotMatch(html, /themeMode|smoothToggle|themeFadeToggle|fontDemo/, 'no theme mode, smooth-transition switch or font demonstration panel');
  assert.match(html, /Theme transitions stay on\./);
  assert.equal(readText('../src/desktop.css', import.meta.url).includes('preferencesIndex'), false, 'no sidebar rules remain in desktop.css');
});
