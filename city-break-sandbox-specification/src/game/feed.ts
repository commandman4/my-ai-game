// @ts-nocheck
// Simulated social feed. Event queue, never a timer. Max 3 posts/s, 40 visible, >6 pending collapses to one summary.
import { bus, rnd } from './core';
import { ui } from './store';
import { DISTRICTS } from './config';

const DISTRICT_LABEL = Object.fromEntries(DISTRICTS.map((d) => [d.id, d.name]));

const pick = (a: any[]) => a[Math.floor(rnd() * a.length)];
const HANDLES = ['@kestrel_dan', '@marlowmaps', '@portmeridian_now', '@sunnyside_pam', '@noodle_clerk', '@harbourhawk', '@tomwhatsit', '@lowtide_lou', '@jessa.on.the.8', '@dispatchbot', '@grumpyferry', '@m_okafor', '@bridgewatcher', '@quietstreet', '@vivian_vlogs', '@sixthfloorsteve'];
const NEWS = ['@MeridianMorning', '@PortCityWire', '@Channel9Harbour', '@TheDailyTide'];
const GRIFT = ['@HotDealsHarry', '@CrispyCrypto', '@LegalEagleLaw', '@AcmeGlassRepair', '@DustAway_Cleaning', '@RoofRight'];
const OFFICIAL = ['@PMCityHall', '@PMEmergency', '@PMTransit', '@PMWeatherOffice'];
const NOUNS = ['tower', 'building', 'block', 'office', 'warehouse', 'flats', 'depot'];

const T: Record<string, any> = {
  building_down: {
    chaos: ['THE {B} JUST CAME DOWN. floor by floor.', 'is this real?? {B} is GONE', 'did anyone else feel that. {B}.', 'WHERE DID {B} GO', 'I was literally just in {B} yesterday', 'whole {B} folded like a deck of cards'],
    official: ['The City is aware of the loss of {B}. Residents are asked not to stand under things.', 'A structural review of {B} has been scheduled. It will be brief.', 'Please direct all {B} queries to the Department of Things That Fell.'],
    grift: ['Lost your office? Sublet on our new pop-up app. @OfficeNow', 'Dust in the lungs? Try Breathe-Easy. Ask your doctor, or do not.'],
    news: ['BREAKING: {B} has collapsed in {D}. More soon.', 'Live from {D}: where {B} used to be.'],
  },
  blast: {
    chaos: ['explosion in {D}!!', 'that was NOT thunder', 'my windows. my WINDOWS.', 'big boom over in {D}', 'ok that one shook my coffee'],
    official: ['An incident is under way in {D}. Please remain calm and slightly indoors.'],
    grift: ['Boom? Bang? Insurance? Ask Gary.'],
    news: ['Explosion reported in {D}.'],
  },
  nuke: {
    chaos: ['THE SKY WENT WHITE', 'is this the end of the pier', 'mushroom cloud. mushroom cloud. MUSHROOM CLOUD.', 'saw the light first and then the wall came. I am under a table'],
    official: ['Residents of {D} are advised to continue with their day, calmly, from another city.'],
    grift: ['Bunker memberships 40% off today only. Ask about the lifetime plan.'],
    news: ['BREAKING: enormous blast over {D}. Cloud visible from every district.'],
  },
  meteor: {
    chaos: ['something fell out of the sky', 'meteor!!! actual meteor!!', 'it went RIGHT through it'],
    official: ['The Weather Office wishes to note that this was not in the forecast.'],
    grift: ['Space rocks make great paperweights. Fresh crater stock available.'],
    news: ['Object from orbit strikes {D}. Officials confirm it is a rock.'],
  },
  quake: {
    chaos: ['EARTHQUAKE', 'the whole street is moving', 'tall buildings are swaying, get out of tall buildings'],
    official: ['Please step away from tall structures and stand somewhere with fewer ceilings.'],
    grift: ['Shaky ground? Try our firm mattress.'],
    news: ['Earthquake rattles Port Meridian. Skyscrapers swaying.'],
  },
  tornado: { chaos: ['TORNADO in {D}', 'a cow just went past. no it was a van', 'it is eating the street'], official: ['The tornado is advised to proceed to the Parks Department for a permit.'], grift: ['Wind-proof hats. Limited stock, probably.'], news: ['Tornado touches down near {D}.'] },
  volcano: { chaos: ['we have a VOLCANO now??', 'lava in {D}, nobody told me', 'the hill I walk my dog on is erupting'], official: ['The Geology Office had not planned for this and apologises.'], grift: ['Hot rocks. Cheap rocks.'], news: ['Volcano erupts in {D}. Residents asked not to roast anything.'] },
  storm: { chaos: ['this storm is aiming', 'lightning is hitting the cranes, the lamps, everything', 'thunder thunder THUNDER'], official: ['Please do not be the tallest thing.'], grift: ['Lightning rods. Be the second tallest thing.'], news: ['Violent thunderstorm lashes the city.'] },
  tsunami: { chaos: ['THE WATER IS COMING INSIDE', 'wave wave wave WAVE', 'harbour is gone. just gone.'], official: ['Move to higher ground. Or any ground, really.'], grift: ['Waterproof everything. Waterproof socks!'], news: ['Wall of water sweeps across the harbour.'] },
  fire: { chaos: ['fire in {D}', 'smoke everywhere, cannot see the street', 'it is spreading to the next one'], official: ['Fire crews are tired but attending.'], grift: ['Fire sale! Everything must go. Literally.'], news: ['Fires spreading in {D}.'] },
  vehicle: { chaos: ['a car just flew past my window', 'did that bus just explode', 'cars everywhere, all wrong side up'], official: ['Vehicles are reminded to remain on the ground.'], grift: ['Need a new car? So do a lot of people today.'], news: ['Vehicles destroyed on {D} streets.'] },
  hijack: { chaos: ['someone is DRIVING THE {V}', 'that is not the bus driver', 'the {V} is going the wrong way. very fast.'], official: ['Unauthorised vehicle operation has been noted.'], grift: ['Hire a driver. Any driver.'], news: ['Stolen {V} seen in {D}.'] },
  emp: { chaos: ['all the lights just died', 'traffic lights off. everyone is honking.', 'my car just stopped. everyone is stopped.'], official: ['Traffic signals are down. Treat every junction as a negotiation.'], grift: ['Battery-free everything.'], news: ['Widespread power failure hits {D}.'] },
  prop: { chaos: ['they hit the billboard', 'bus stop is gone'], official: ['The bus stop will be reinstated at an unspecified time.'], grift: ['Advertise here! The old spot is vacant.'], news: ['Street furniture reported missing in {D}.'] },
  achievement: { chaos: ['okay that was impressive'], official: [], grift: [], news: [] },
  summary: { chaos: ['multiple explosions reported across {D}', 'it is all happening at once in {D}', 'cannot keep up with {D}. so many things.'], official: ['Multiple incidents reported. The City is updating this page.'], grift: [], news: ['Multiple incidents across {D}.'] },
  grief: ['Thinking of everyone in {D} tonight.', 'Please be safe out there.', 'Quiet streets in {D}. Stay together.', 'Hoping everyone made it home.'],
};
const TYPOS = [['the', 'teh'], ['building', 'buliding'], ['explosion', 'explostion'], ['definitely', 'definately']];
let pid = 1;
const queue: any[] = [];
let tokens = 3, wired = false;
let districtName = 'the city';
const VNAME: any = { car: 'car', bus: 'bus', truck: 'lorry', tank: 'tank', heli: 'helicopter', plane: 'plane', saucer: 'saucer', gunship: 'gunship' };

function compose(ev: any) {
  const tpl = T[ev.type] || T.blast;
  const mag = ev.mag || 1;
  let reg: string, text: string;
  const r = rnd();
  if (ev.type === 'grief') { reg = 'grief'; text = pick(T.grief); }
  else if (mag > 3 && r < 0.3 && tpl.news.length) { reg = 'news'; text = pick(NEWS) + ' ' + pick(tpl.news); }
  else if (r < 0.58 || (!tpl.official.length && !tpl.news.length)) { reg = 'chaos'; text = pick(tpl.chaos); }
  else if (r < 0.78 && tpl.official.length) { reg = 'official'; text = pick(OFFICIAL) + ' ' + pick(tpl.official); }
  else if (r < 0.88 && tpl.grift.length) { reg = 'grifter'; text = pick(GRIFT) + ' ' + pick(tpl.grift); }
  else if (tpl.news.length) { reg = 'news'; text = pick(NEWS) + ' ' + pick(tpl.news); }
  else { reg = 'chaos'; text = pick(tpl.chaos); }
  text = text.replace(/\{B\}/g, ev.name || pick(NOUNS)).replace(/\{D\}/g, ev.district || districtName).replace(/\{V\}/g, VNAME[ev.v] || 'vehicle');
  if (reg === 'chaos' && rnd() < 0.07) { const [a, b] = pick(TYPOS); text = text.replace(a, b); }
  const hand = reg === 'chaos' || reg === 'grief' ? pick(HANDLES) : '';
  return { text: (hand ? hand + '  ' : '') + text, reg, big: mag > 3 };
}

export const feed = {
  push(type: string, o: any = {}) {
    if (!ui.get().settings.feed) return;
    queue.push({ type, mag: 1, ...o, t: performance.now() });
  },
  // called every frame: events are consumed on the frame they resolve
  update(dt: number) {
    if (dt <= 0) return;
    tokens = Math.min(3, tokens + dt * 3);
    if (!queue.length) return;
    if (queue.length > 6) {
      if (tokens < 1) {
        const d = queue[queue.length - 1].district || districtName;
        queue.length = 0;
        queue.push({ type: 'summary', district: d, mag: 4, t: performance.now() });
        return;
      }
      const d = queue[queue.length - 1].district || districtName;
      queue.length = 0;
      tokens -= 1;
      emit(compose({ type: 'summary', district: d, mag: 4 }));
      return;
    }
    // biggest recent event dominates; small events are sometimes ignored entirely
    queue.sort((a, b) => b.mag - a.mag);
    while (queue.length && tokens >= 1) {
      const ev = queue.shift();
      if (ev.mag < 1.2 && rnd() < 0.5) continue;
      tokens -= 1; emit(compose(ev));
    }
    if (queue.length > 3) queue.length = 3;
  },
  setDistrict(n: string) { districtName = n; },
  clear() { queue.length = 0; tokens = 3; ui.set({ posts: [] }); },
};
function emit(p: any) {
  const posts = [...ui.get().posts, { id: pid++, ...p, t: Date.now() }].slice(-40);
  ui.set({ posts });
}
export function wireFeed(getDistrict: (x: number, z: number) => string) {
  if (wired) return;
  wired = true;
  const D = (e: any) => (e && e.x !== undefined ? getDistrict(e.x, e.z) : undefined);
  bus.on('building_down', (e) => feed.push('building_down', { name: e.b.name, district: getDistrict(e.b.cx, e.b.cz), mag: 3 + Math.min(4, e.b.pieces.length / 80) }));
  bus.on('blast', (e) => { if (e.src === 'nuke') return; feed.push(e.src === 'volcano' ? 'volcano' : 'blast', { district: D(e), mag: Math.min(4, e.power / 80) }); });
  bus.on('nuke', (e) => feed.push('nuke', { district: D(e), mag: 9 }));
  bus.on('meteor', (e) => feed.push('meteor', { district: D(e), mag: 6 }));
  for (const t of ['quake', 'tornado', 'volcano', 'storm', 'tsunami']) bus.on(t, (e) => feed.push(t, { district: D(e), mag: 6 }));
  bus.on('fire', (e) => feed.push('fire', { district: D(e), mag: 1.5 }));
  bus.on('vehicle_down', (e) => feed.push('vehicle', { district: getDistrict(e.v.pos.x, e.v.pos.z), mag: e.v.def.hp > 150 ? 2.2 : 1 }));
  bus.on('hijack', (e) => feed.push('hijack', { v: e.v.kind, district: getDistrict(e.v.pos.x, e.v.pos.z), mag: 1.6 }));
  bus.on('emp', (e) => feed.push('emp', { district: D(e), mag: 3 }));
  bus.on('prop', (e) => { if (e.kind !== 'tree') feed.push('prop', { district: D(e), mag: 1.3 }); });
  bus.on('flattened', (e) => feed.push('building_down', { name: 'the last building', district: DISTRICT_LABEL[e.district] || e.district, mag: 7 }));
  bus.on('bridge_down', (e) => feed.push('building_down', { name: e?.b?.name || 'a Riverford bridge', district: 'Riverford', mag: 7 }));
  bus.on('spire_hollowed', () => feed.push('building_down', { name: 'The Grand Spire shell (core still standing!)', district: 'The Spire', mag: 8 }));
  bus.on('peds', (e) => { if (rnd() < 0.35) feed.push('grief', { district: D(e), mag: 2 }); });
}
