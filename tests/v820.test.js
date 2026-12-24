import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readText } from './helpers/read-text.js';
import { loadKernel, preciseSunPosition } from '../src/moon-engine.js';
import { solarWindows } from '../src/solar-windows.js';
import { calculatePrayerTimes } from '../src/prayer-engine.js';
import { prohibitedIntervals } from '../src/forbidden-times.js';
import { morningBoundary } from '../src/morning.js';
import { skyAt } from '../src/sky-engine.js';
import { celestialSky } from '../src/celestial-guide.js';
import { STARS } from '../src/sky-data/bsc5-stars.js';
import { CONSTELLATION_LINES } from '../src/sky-data/constellation-lines.js';
import { setCivilZone, CivilDate as Date } from '../src/civil-time.js';
import { rollingRing, NAIL, nailGeometry } from '../src/ring-clock.js';
import { palette } from '../src/plate-theme.js';
setCivilZone('Asia/Dhaka');

const app = readText('../src/app.js', import.meta.url);
const html = readText('../index.html', import.meta.url);
const css = readText('../src/styles.css', import.meta.url);
const plateSrc = readText('../src/sky-plate.js', import.meta.url);
const LAT = 23.9181, LON = 90.2507;
let loaded = false;
function kernel() {
  if (loaded) return;
  const buf = Buffer.concat([1, 2].map(i => readFileSync(new URL('../kernel-part' + i + '/de442s.bsp.00' + i, import.meta.url))));
  loadKernel(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  loaded = true;
}
const apparent = alt => alt + 1.02 / Math.tan((alt + 10.3 / (alt + 5.11)) * Math.PI / 180) / 60;
const day = new Date(2026, 11, 24);

test('v8.2.0: sunrise and sunset forbidden windows use one paired 3.5° apparent altitude and last 15–22 minutes in Dhaka', () => {
  kernel();
  const times = calculatePrayerTimes(day, LAT, LON);
  const list = prohibitedIntervals(times);
  const sunriseWin = list.find(w => w.key === 'sunrise'), sunsetWin = list.find(w => w.key === 'sunset');
  assert.ok(Math.abs(apparent(preciseSunPosition(times.ishraqStart, LAT, LON).altitude) - 3.5) < 0.01, 'sunrise prohibition ends at 3.5° apparent altitude');
  assert.ok(Math.abs(apparent(preciseSunPosition(times.ghurubStart, LAT, LON).altitude) - 3.5) < 0.01, 'sunset prohibition starts at 3.5° apparent altitude');
  const mins = w => (w.end - w.start) / 60000;
  assert.ok(mins(sunriseWin) >= 15 && mins(sunriseWin) <= 22, 'sunrise window ' + mins(sunriseWin).toFixed(1) + ' min');
  assert.ok(mins(sunsetWin) >= 15 && mins(sunsetWin) <= 22, 'sunset window ' + mins(sunsetWin).toFixed(1) + ' min');
});

test('v8.2.0: the Ishraq/Duha cut is the morning crossing of the Sun at its Asr altitude (sky engine)', () => {
  kernel();
  const times = calculatePrayerTimes(day, LAT, LON);
  assert.ok(times.morningCut instanceof Date, 'morningCut is present');
  assert.ok(times.morningCut > times.ishraqStart && times.morningCut < times.zawalStart, 'cut lies inside the morning window');
  const atCut = apparent(preciseSunPosition(times.morningCut, LAT, LON).altitude);
  const atAsr = preciseSunPosition(times.asr, LAT, LON).altitude;
  assert.ok(Math.abs(atCut - atAsr) < 0.2, 'apparent Sun altitude at the cut ' + atCut.toFixed(3) + ' matches its altitude at Asr ' + atAsr.toFixed(3));
  const before = times.solarNoon - times.morningCut, after = times.asr - times.solarNoon;
  assert.ok(Math.abs(before - after) < 5 * 60000, 'cut mirrors Asr around solar noon within 5 minutes (' + Math.round((before - after) / 1000) + ' s)');
  assert.equal(morningBoundary(times).getTime(), times.morningCut.getTime(), 'morningBoundary uses the sky-engine cut');
  const fallback = morningBoundary({ solarRise: new Date('2026-12-24T00:38:00Z'), solarNoon: new Date('2026-12-24T05:58:00Z'), ishraqStart: new Date('2026-12-24T01:02:00Z'), zawalStart: new Date('2026-12-24T05:56:00Z') });
  assert.equal(fallback.getTime(), Date.parse('2026-12-24T03:18:00Z'), 'midpoint falls back only when the engine gives no crossing');
  const windows = solarWindows(+times.solarNoon, LAT, LON);
  assert.ok(windows.ishraq != null && windows.evening != null && windows.ishraq < windows.evening);
});

test('v8.2.0: sky-engine transit is refined to the second, not a 10-minute sample', () => {
  kernel();
  const noonMs = +new Date(2026, 11, 24, 12);
  const S = skyAt(noonMs, LAT, LON, []);
  const transit = S.day.rts.sun.transit.at;
  const sun = preciseSunPosition(transit, LAT, LON);
  assert.ok(Math.abs(sun.hourAngle) < 0.02, 'Sun is on the meridian at the transit, hour angle ' + sun.hourAngle.toFixed(4) + '°');
  const times = calculatePrayerTimes(day, LAT, LON);
  assert.ok(Math.abs(transit - times.solarNoon) < 60000, 'transit agrees with solar noon within one minute');
});

test('v8.2.0: real-time astrolabe, hover, font list, left-aligned ticks and Quran spelling', () => {
  assert.match(app, /Math\.floor\(now\.getTime\(\) \/ 1000\), L, state\.lat/, 'sky plate rebuilds every second');
  assert.match(app, /const key = `\$\{Math\.floor\(now\.getTime\(\) \/ 1000\)\}\|\$\{lang\(\)\}`/, 'astro readouts refresh every second');
  assert.match(app, /con: conCode/, 'star hover carries its constellation');
  assert.match(app, /classList\.add\('is-soft-hovered'\)/, 'star hover lights the constellation figure');
  assert.match(plateSrc, /class="con-hit"[^>]*stroke-width="22"/, 'constellation hit stroke is wider');
  assert.match(html, /class="font-picker-list" role="listbox"/, 'custom font list');
  assert.match(css, /\.font-picker-option\s*\{[^}]*\}/, 'options are styled');
  assert.match(app, /value\.style\.fontFamily = stack\(current\.id\)/, 'selected font shown in its own typeface');
  assert.match(app, /style="font-family:\$\{escapeHtml\(stack\(f\.id\)\)\}"/, 'each option uses its own typeface');
  assert.match(css, /body \.live-event \.prayer-parts,\s*body \.live-event-tracking \.prayer-parts \{ justify-content: flex-start !important; \}/, 'home tick circles are left aligned');
  const data = JSON.parse(readText('../src/quran/data.json', import.meta.url));
  assert.equal(data.bn.filter(t => t.includes('পলাবন')).length, 0, 'no "পলাবন" in the Bangla Quran text');
  assert.ok(data.bn.filter(t => t.includes('প্লাবন')).length >= 3, 'the three flood verses read "প্লাবন"');
  assert.match(app, /astroDayKey = `\$\{dateKey\(now\)\}\|\$\{lang\(\)\}`/);
  assert.match(app, /root\.style\.setProperty\('--home-fold-h'/, 'the home board measures the space under the instruments');
  assert.match(css, /min-height: var\(--home-fold-h, 24rem\);/, 'the home board fills the window height');
  assert.match(app, /expandingUntil = Date\.now\(\) \+ 680/, 'forced plate redraws wait during a page glide');
});

test('v8.2.0: the nail and its border fit one minute division of the dial', () => {
  const g = nailGeometry(), p = NAIL;
  const minuteArc = 6 * Math.PI / 180 * (500 - g.H.y);
  assert.ok(2 * p.headR + p.edgeW <= minuteArc);
  assert.ok(2 * p.halfJoin + p.edgeW <= minuteArc);
  assert.ok(p.edgeW < 4.8, 'border is thinner than the old 4.8');
});

test('v8.2.0: both expanded pages keep the same lower card height; astrolabe cards have seven aligned rows and no repeated fact', () => {
  assert.match(css, /body:is\(\.clock-expanded,\.astro-expanded\) \{ --expanded-pair-h: [^}]+\}/, 'one shared pair height for both pages');
  assert.match(css, /html body:is\(\.clock-expanded,\.astro-expanded\) :is\(#timeCards,#astroCards\) > \.page-card \{[\s\S]*?min-height: var\(--expanded-pair-h\) !important/, 'both lower card pairs use that height');
  const panel = app.slice(app.indexOf('function paintCelestialGuide'), app.indexOf('function renderWeather('));
  const start = panel.indexOf('const tonightRows = [');
  const tonight = panel.slice(start, panel.indexOf('];', start));
  assert.equal((tonight.match(/cgRow\(/g) || []).length, 7, 'seven Tonight rows');
  assert.doesNotMatch(panel, /Milky Way observation interval|Time until seasonal event|cgRow\(T\('Next conjunction'/);
  assert.doesNotMatch(tonight, /moonIllum|% /, 'the Moon illumination stays only in the Moon table');
  assert.match(tonight, /T\('Moonlight interference'[^)]*\), CG_MOON\[tonight\.moonLevel\]/, 'moonlight interference is a level only');
  const upcoming = app.slice(app.indexOf('function cgUpcoming('), app.indexOf('function paintCelestialGuide('));
  assert.match(upcoming, /picked\.slice\(0, 7\)/, 'the Upcoming card is capped at seven rows');
  assert.match(upcoming, /class="upc-when"[\s\S]*?class="upc-title"[\s\S]*?class="upc-detail"/, 'one-line upcoming rows');
  assert.match(upcoming, /Searching…[\s\S]*?None visible in the next 2 years/, 'the eclipse row reports searching and absence');
  assert.match(css, /#astroCards \.sky-cat-row-list,\s*html body\.astro-expanded #astroCards \.upc-list \{\s*flex: 1 1 auto;\s*display: grid;\s*grid-auto-rows: 1fr;/, 'equal rows fill both astrolabe cards');
});

test('v8.2.0: guide data gives the astrolabe unique observatory facts from the sky engine', () => {
  kernel();
  const ms = +new Date(2026, 11, 25, 12);
  const sky = skyAt(ms, LAT, LON, STARS);
  const cs = celestialSky(sky, ms, LAT, LON, null, CONSTELLATION_LINES);
  assert.ok(Number.isFinite(cs.sun.noonAlt) && cs.sun.noonAlt > 40 && cs.sun.noonAlt < 45, 'noon altitude ' + cs.sun.noonAlt);
  const transit = sky.day.rts.moon.transit;
  assert.ok(transit && Number.isFinite(transit.at), 'sky engine finds the Moon transit in the local day');
  assert.equal(cs.moon.transit, transit.at, 'Moon meridian transit comes from the sky engine');
  assert.equal(typeof cs.moon.nextNew, 'number');
  if (cs.planets.highest) assert.ok(cs.planets.observable.includes(cs.planets.highest), 'highest planet is observable');
});

test('v8.2.0: a tiny window touching the now line gets no inset text on the dial face', () => {
  const ms = Date.parse('2026-12-24T00:00:00Z');
  const minutes = 60000, hours = 3600000;
  const measure = { width: (s, fs) => [...String(s)].length * fs * 0.58, ink: (s, fs) => ({ asc: fs * 0.8, desc: fs * 0.2 }) };
  const segments = [
    { k: 'isha', start: ms - 30 * minutes, end: ms + 2 * minutes },
    { k: 'fajr', start: ms + 2 * minutes, end: ms + 5 * hours },
    { k: 'dhuhr', start: ms + 5 * hours, end: ms + 8 * hours },
    { k: 'asr', start: ms + 8 * hours, end: ms + 12 * hours }
  ];
  const R = rollingRing(ms, palette('Abyss', 0.5), 'en', segments, measure, { uid: 't', clock: '24h', labelScale: 1.5 });
  assert.ok(!R.svg.includes('inset-label'), 'no abbreviation is placed inside the face beside the hand');
  assert.ok(R.pieces.length > 0);
});

test('v8.2.0: reading cards share one alignment — headings and labels left, values and details right', () => {
  assert.match(css, /html body\.astro-expanded #astroCards \.upc-when \{ text-align: left !important;/, 'upcoming dates read from the left');
  assert.match(css, /html body\.astro-expanded #astroCards \.upc-detail \{ text-align: right !important;/, 'upcoming details read from the right');
  assert.match(css, /html body\.astro-expanded #astroCards \.upc-row \{ grid-template-columns: 8\.2rem minmax\(0, 1fr\) max-content !important; \}/, 'one date column width for every upcoming row');
  assert.match(css, /html body\.clock-expanded #timeCards > \.page-card > \.fact-list > li \{ justify-content: space-between !important;/, 'Sky now rows use label left / value right');
  assert.match(css, /html body #instrumentRow #skyPanel \.sky-observatory-title,[\s\S]*?text-align: left !important;/, 'home astrolabe title reads from the left');
  assert.match(css, /html body #instrumentRow #skyPanel \.sky-pos-line small,[\s\S]*?text-align: right !important;/, 'home astrolabe values read from the right');
  assert.match(css, /html body #clockCard #weatherPane \.wx-readings > \.wx-summary \{[\s\S]*?grid-template-columns: minmax\(0, 1fr\) !important/, 'weather summary rows span the card');
  assert.match(css, /html body #clockCard #weatherPane \.wx-readings :is\(\.wx-summary,\.wx-tiles\) \.wx-tile \{[\s\S]*?min-height: 1\.72rem !important;/, 'every weather tile has one height');
  const upcoming = app.slice(app.indexOf('function cgUpcoming('), app.indexOf('function paintCelestialGuide('));
  assert.match(upcoming, /cgDate\(r\.at, bn, true\)/, 'every upcoming date carries its year, so the date column has one width');
  const wx = app.slice(app.indexOf('function renderWeather('), app.indexOf('// expanded (v5.8.0)'));
  assert.match(wx, /wx-compact-head/, 'compact weather title and live state share one header row');
  assert.match(wx, /class="wx-summary"[\s\S]*?tile\(location, place \|\| '—'\)[\s\S]*?tile\(temperature[\s\S]*?wx-aqi-card wx-tile-wide/, 'Location, Temperature and Air quality use the same tile as every other reading');
});
