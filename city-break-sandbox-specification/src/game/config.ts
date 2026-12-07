// EVERY tunable number lives here (City Break v5.1 — Port Meridian 3.24 km²).

export const SCALE_TABLE = {
  humanH: 1.8,
  humanW: 0.55,
  floorH: 3.2,
  slabT: 0.45,
  doorH: 2.2,
  laneW: 3.5,
  sidewalkW: 2.4,
  car:   { w: 1.9, h: 1.5, l: 4.4 },
  bus:   { w: 2.5, h: 3.0, l: 10.8 },
  truck: { w: 2.5, h: 3.1, l: 8.6 },
  tank:  { w: 3.6, h: 2.4, l: 6.6 },
  bridgeClearance: 7.5,
  bridgeDeckY: 1.2,
  bridgeW: 16,
  spireH: 142,
  texelsPerMetre: 64,
  nearPlane: 0.6,
  farPlane: 4800,
  dynamicClearance: 0.015, // 1.5 cm inward shrink on dynamic release
};

export const WORLD = {
  size: 1800, // 1800 x 1800 m = 3.24 km² (9.0x pre-v3.0 0.36 km²)
  gravity: -9.81, // v5.0 Appendix F: true Earth gravity (never tweaked up)
  step: 1 / 60,
  maxDt: 0.1,
  cell: 12, // spatial hash cell size for standing pieces
  debrisCap: 1200, // constitutional awake/dynamic piece budget (V6 6.17)
  fixedFloorH: 3.2,
  slabT: 0.45,
  water: { x0: 320, x1: 900, z0: -900, z1: -440, floor: -4, level: -0.5 },
  river: { x0: -900, x1: 900, z0: 370, z1: 450, floor: -4, level: -0.5 },
  bridgesX: [-720, -480, -240, 0, 240, 480, 720],
  bounds: 900,
  stream: {
    promoteDist: 460, // LOD1 -> LOD0 + static colliders
    demoteDist: 620,  // LOD0 -> LOD1 (160 m hysteresis band — prevents thrashing)
    maxOpsPerFrame: 28,
  },
};

// Material table: real v6.0 densities (kg/m^3 -> density in t/m^3) & per-material response.
export const MATERIALS: Record<string, any> = {
  glass:    { tough: 26,  density: 2.50, densityKg: 2500, L: 2, chunk: 3.0, dust: 0xbfe6f2, dustB: 0xb8e0ff, color: 0x6fa9c8, rate: 22000, snd: 'shatter', rigid: false, restitution: 0.35, friction: 0.20, linearDamping: 0.04, angularDamping: 0.25, acousticTailS: 0.20 },
  concrete: { tough: 85,  density: 2.40, densityKg: 2400, L: 2, chunk: 5.2, dust: 0xb9b4aa, dustB: 0xd8d2c4, color: 0xa9a59b, rate: 9000,  snd: 'rumble',  rigid: false, restitution: 0.08, friction: 0.75, linearDamping: 0.12, angularDamping: 0.52, acousticTailS: 0.40 },
  brick:    { tough: 45,  density: 1.90, densityKg: 1900, L: 3, chunk: 3.4, dust: 0xc7835c, dustB: 0xe0a07a, color: 0xb5603f, rate: 6000,  snd: 'crumble', rigid: false, restitution: 0.10, friction: 0.70, linearDamping: 0.15, angularDamping: 0.56, acousticTailS: 0.30 },
  steel:    { tough: 150, density: 7.85, densityKg: 7850, L: 6, chunk: 4.0, dust: 0x8c95a3, dustB: 0xb4bcc8, color: 0x6a7380, rate: 12000, snd: 'clang',   rigid: true,  restitution: 0.25, friction: 0.45, linearDamping: 0.06, angularDamping: 0.36, acousticTailS: 1.80 },
  wood:     { tough: 8,   density: 0.60, densityKg: 600,  L: 2, chunk: 2.0, dust: 0x9b7a4c, dustB: 0x6f8f3a, color: 0x7b5a35, rate: 800,   snd: 'crumble', rigid: false, restitution: 0.20, friction: 0.55, linearDamping: 0.10, angularDamping: 0.45, acousticTailS: 0.35 },
  leaf:     { tough: 6,   density: 0.25, densityKg: 250,  L: 1, chunk: 2.0, dust: 0x4f8f3a, dustB: 0x7ab648, color: 0x3f8a3c, rate: 500,   snd: 'crumble', rigid: false, restitution: 0.12, friction: 0.65, linearDamping: 0.28, angularDamping: 0.70, acousticTailS: 0.15 },
  tank:     { tough: 45,  density: 1.20, densityKg: 1200, L: 2, chunk: 4.0, dust: 0xd8d8d8, dustB: 0xffffff, color: 0xcfd3d6, rate: 14000, snd: 'clang',   rigid: false, restitution: 0.20, friction: 0.48, linearDamping: 0.08, angularDamping: 0.40, acousticTailS: 1.40 },
};

// Exact non-overlapping partition of [-900, 900] x [-900, 900] (8 districts, 3.24 km²)
export const DISTRICTS = [
  { id: 'downtown',    name: 'Downtown',         rect: [-300, -300, 300, 0],    ground: 0x7d8794, road: 0x2c3138, plaza: 0x9aa4b0 },
  { id: 'harbour',     name: 'Harbour',          rect: [300, -900, 900, 0],     ground: 0x9a9684, road: 0x34363a, plaza: 0xb2ad98 },
  { id: 'old',         name: 'Old Quarter',      rect: [-300, 0, 0, 300],       ground: 0x8a6b55, road: 0x3b3430, plaza: 0xa88467 },
  { id: 'industrial',  name: 'Industrial',       rect: [0, 0, 900, 300],        ground: 0x575c55, road: 0x25272a, plaza: 0x6c716a },
  { id: 'residential', name: 'Bayside Heights',  rect: [-900, -300, -300, 300], ground: 0x64805c, road: 0x34383d, plaza: 0xa6a49a },
  { id: 'airport',     name: 'Meridian Airport', rect: [-900, -900, -300, -300],ground: 0x6d7569, road: 0x2a2e33, plaza: 0x8f9499 },
  { id: 'spire',       name: 'The Spire',        rect: [-300, -900, 300, -300], ground: 0x858d99, road: 0x282d34, plaza: 0xb6bec8 },
  { id: 'riverford',   name: 'Riverford',        rect: [-900, 300, 900, 900],   ground: 0x6f7f67, road: 0x30343a, plaza: 0x9ba096 },
];

export const DISTRICT_BY_ID: Record<string, any> = Object.fromEntries(DISTRICTS.map((d) => [d.id, d]));

export type TimeOfDay = 'overcast' | 'dawn' | 'noon' | 'dusk' | 'night';
export type WeatherMode = 'clear' | 'rain' | 'storm';

export const DEFAULT_SETTINGS = {
  volume: 0.7, shake: 1, particles: 1, shadows: true, bloom: true, quality: 'auto',
  feed: true, reducedMotion: false, cbSafe: false, feedSize: 13, vignette: true,
  tod: 'overcast' as TimeOfDay,
  weather: 'clear' as WeatherMode,
  responders: true,
  combat: false,
};

export type ToolCat = 'placed' | 'delivered' | 'exotic' | 'disaster' | 'vehicle';

export const CATS: { id: ToolCat; name: string }[] = [
  { id: 'placed', name: 'Placed' }, { id: 'delivered', name: 'Delivered' }, { id: 'exotic', name: 'Exotic' },
  { id: 'disaster', name: 'Disasters' }, { id: 'vehicle', name: 'Vehicles' },
];

// radius (m) and power are the 1.0x values. The power slider scales both (and fragment spread).
export const TOOLS: any[] = [
  { id: 'hammer', name: 'Hammer', cat: 'placed', radius: 3, power: 1, desc: 'Removes one structural member cleanly. Cladding has no structural effect.', best: 'testing support paths, reading roles', worst: 'wide blocks', icon: 'M14 4l6 6-3 3-6-6zM11 7L3 15l2 2 8-8zM5 17l-2 4 4-2' },
  { id: 'shaped', name: 'Shaped Charge', cat: 'placed', radius: 3.5, power: 1, desc: 'Clean directional cut through a single beam, column, or wall segment.', best: 'precision notches, lean-to hinges', worst: 'open ground', icon: 'M12 3l8 16H4zM12 9v5M12 16h.01' },
  { id: 'incendiary', name: 'Incendiary', cat: 'placed', radius: 4, power: 1, desc: 'Ignites a structural member on the 100 ms thermal clock (4 stages, spalling).', best: 'weakening columns over time', worst: 'instant drops', icon: 'M12 2c2 4 6 6 6 11a6 6 0 1 1-12 0c0-3 2-5 3-7 0 2 1 3 2 3 0-3 0-5 1-7z' },
  { id: 'extinguisher', name: 'Extinguisher', cat: 'placed', radius: 10, power: 1, desc: 'Quenches fire and removes heat. Restores zero structural condition.', best: 'stopping fire before stage 4', worst: 'repairing damage', icon: 'M9 7h6v13H9zM11 4h2v3h-2zM13 5h5l2 2M6 10l3-2' },
  { id: 'tnt', name: 'TNT', cat: 'placed', radius: 13, power: 95, desc: 'Place a charge. Detonate with the button, or hit it.', best: 'a small target, precisely', worst: 'an entire block', icon: 'M5 8h14v10H5zM9 5h6v3H9zM12 2v3M8 12h8M8 15h8' },
  { id: 'c4', name: 'C4', cat: 'placed', radius: 12, power: 90, desc: 'Sticky charges. One button fires them all in a cascade.', best: 'a planned multi-point hit', worst: 'a moving target', icon: 'M4 9h16v8H4zM7 12h4v2H7zM15 11v4M13 13h4M12 9V5l3-2' },
  { id: 'mine', name: 'Mine', cat: 'placed', radius: 11, power: 85, desc: 'Triggers on contact. Directional blast upward.', best: 'traffic, chokepoints', worst: 'structures', icon: 'M4 16h16l-2-4H6zM12 12V7M9 8l3-2 3 2M3 19h18' },
  { id: 'rocket', name: 'Rocket', cat: 'placed', radius: 10, power: 85, desc: 'Fired from the sky line with real travel time.', best: 'a single elevated target', worst: 'a field of debris', icon: 'M12 2c3 3 4 7 3 12h-6c-1-5 0-9 3-12zM9 14l-3 5 4-2M15 14l3 5-4-2M12 16v5' },
  { id: 'crane', name: 'Wrecking Crane', cat: 'placed', radius: 14, power: 130, desc: 'Drops a swinging steel wrecking ball rig that batters facades.', best: 'controlled side-wall demolition', worst: 'speed', icon: 'M4 20V5h12M16 5v7M16 15m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0' },
  { id: 'missile', name: 'Missile Strike', cat: 'delivered', radius: 16, power: 150, desc: 'Arrives vertically on a single point, any height.', best: 'one specific building', worst: 'area denial', icon: 'M12 1v16M8 13l4 5 4-5M7 21h10M9 6h6' },
  { id: 'nuke', name: 'Nuke', cat: 'delivered', radius: 95, power: 950, desc: 'Flash, then the pressure wave. Under the roof or at the base.', best: 'everything', worst: 'subtlety, and the frame rate', icon: 'M12 12m-2 0a2 2 0 1 0 4 0a2 2 0 1 0-4 0M12 3a9 9 0 0 1 7.8 4.5L15 10M4.2 7.5A9 9 0 0 1 12 3l0 5.5M12 21a9 9 0 0 1-7.8-4.5L9 14M19.8 16.5A9 9 0 0 1 12 21V15.5' },
  { id: 'meteor', name: 'Meteor', cat: 'delivered', radius: 38, power: 480, desc: 'A visible trajectory. Punches to the ground and leaves a crater.', best: 'a single tower, vertically', worst: 'wide districts', icon: 'M20 4L8 12M17 3L5 11M9 13a5 5 0 1 0 7 7a5 5 0 0 0-7-7z' },
  { id: 'laser', name: 'Orbital Laser', cat: 'delivered', radius: 5, power: 40, desc: 'Click and drag to sweep a cutting beam across a block.', best: 'cutting a line, sweeping', worst: 'a solid steel frame', icon: 'M12 2v14M9 16h6M7 20h10M10 4l-3-2M14 4l3-2' },
  { id: 'tunneler', name: 'Tunneler', cat: 'delivered', radius: 18, power: 190, desc: 'Subterranean mole charge carving a line of sequential sinkhole blasts.', best: 'undermining an avenue or bridge piers', worst: 'upper floors', icon: 'M2 16h20M5 16c1-6 4-9 7-9s6 3 7 9M9 16v4M15 16v4' },
  { id: 'blackhole', name: 'Black Hole', cat: 'exotic', radius: 42, power: 1, desc: 'Pulls in everything. Deletes it. Ends in an implosion.', best: 'removing a building whole', worst: 'making debris', icon: 'M12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0M12 4a8 8 0 1 0 8 8M12 7a5 5 0 1 0 5 5' },
  { id: 'emp', name: 'EMP', cat: 'exotic', radius: 55, power: 1, desc: 'Kills electronics. Vehicles stop and become hijackable wrecks.', best: 'vehicles, electronics', worst: 'buildings, entirely', icon: 'M13 2L5 14h6l-1 8 8-12h-6z' },
  { id: 'blade', name: 'Spinning Blade', cat: 'exotic', radius: 14, power: 1, desc: 'Click a tower to slice that exact floor. Scroll height is aimed by the click.', best: 'one floor of a tower', worst: 'anything on the ground', icon: 'M12 12m-8 0a8 8 0 1 0 16 0a8 8 0 1 0-16 0M12 4l2 8-2 8M4 12h16' },
  { id: 'tesla', name: 'Tesla', cat: 'exotic', radius: 40, power: 60, desc: 'Chained arcs hop between conductive things. Supercharged in rain/storm.', best: 'clusters, wet streets', worst: 'isolated targets', icon: 'M12 2v6M8 8h8l-1 4H9zM12 12l-3 4 4 1-2 5M5 20h14' },
  { id: 'levitator', name: 'Levitator', cat: 'exotic', radius: 34, power: 1, desc: 'Anti-gravity dome lifts debris, cars, and loose chunks, then drops them hard.', best: 'rubble rain and chain crushes', worst: 'anchored skyscrapers', icon: 'M12 19V5M7 10l5-5 5 5M4 21h16' },
  { id: 'reverser', name: 'Reverser', cat: 'exotic', radius: 60, power: 1, desc: 'Rewinds recent destruction back to the previous saved snapshot (3 deep).', best: 'replaying a perfect collapse', worst: 'permanence', icon: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5' },
  { id: 'quake', name: 'Earthquake', cat: 'disaster', radius: 900, power: 1, desc: 'Shakes every grounded piece, taller buildings fail first.', best: 'tall buildings, wide area', worst: 'low masonry', icon: 'M2 12h4l2-6 3 12 3-9 2 3h6' },
  { id: 'tornado', name: 'Tornado', cat: 'disaster', radius: 26, power: 1, desc: 'A moving vortex that strips buildings piece by piece.', best: 'light structures, debris', worst: 'reinforced steel frames', icon: 'M3 4h18M5 8h14M7 12h10M9 16h6M11 20h2' },
  { id: 'volcano', name: 'Volcano', cat: 'disaster', radius: 60, power: 1, desc: 'A vent that erupts for a while and lobs burning rock.', best: 'long duration, fire spread', worst: 'instant demolition', icon: 'M3 20l6-12h6l6 12zM10 8l-2-4M14 8l2-5M12 8V3' },
  { id: 'storm', name: 'Thunderstorm', cat: 'disaster', radius: 120, power: 1, desc: 'A cloud that throws lightning at conductive targets.', best: 'tall conductive things', worst: 'low targets', icon: 'M6 14a4 4 0 0 1 1-7.9A5 5 0 0 1 17 7a3.5 3.5 0 0 1 0 7zM12 14l-2 4h3l-2 4' },
  { id: 'tsunami', name: 'Tsunami', cat: 'disaster', radius: 160, power: 1, desc: 'A wall of water crossing the map. Washes debris away.', best: 'coastal blocks, debris cull', worst: 'inland targets', icon: 'M2 16c3-6 6-6 8-2s4 2 5-3c1 3 4 4 7 1M2 20h20' },
  { id: 'tank', name: 'Tank', cat: 'vehicle', radius: 8, power: 120, desc: 'Heavy. Cursor aims the turret. Crushes cars.', best: 'ground targets', worst: 'air', icon: 'M3 15h18l-2 4H5zM7 11h9v4H7zM16 12h6' },
  { id: 'heli', name: 'Helicopter', cat: 'vehicle', radius: 7, power: 90, desc: 'Agile gunship: cannon plus missiles.', best: 'chasing targets', worst: 'precision', icon: 'M3 6h18M12 6v4M7 10h9l3 3-3 3H7a3 3 0 0 1 0-6zM19 13h3M8 19h8' },
  { id: 'gunship', name: 'Gunship', cat: 'vehicle', radius: 8, power: 130, desc: 'Does not move. 105 mm x1, 40 mm x10, 20 mm x100.', best: 'sustained fire', worst: 'being mobile', icon: 'M2 12h20M6 9l4-4h4l4 4M6 15l4 4h4l4-4M12 8v8' },
  { id: 'plane', name: 'Plane', cat: 'vehicle', radius: 20, power: 160, desc: 'Fast flight, zoom and thermal vision. Guns and bombs.', best: 'long strafing runs', worst: 'tight spaces', icon: 'M12 2l2 8 8 4v2l-8-2-1 6 3 2v1l-4-1-4 1v-1l3-2-1-6-8 2v-2l8-4z' },
  { id: 'saucer', name: 'Saucer', cat: 'vehicle', radius: 20, power: 140, desc: 'Tractor beam, plus a charged plasma beam.', best: 'mischief', worst: 'patience', icon: 'M2 14c0-3 4-5 10-5s10 2 10 5-4 4-10 4S2 17 2 14zM8 9a4 4 0 0 1 8 0M7 20l-2 3M17 20l2 3M12 20v3' },
];

export const TOOL_BY_ID: Record<string, any> = Object.fromEntries(TOOLS.map((t) => [t.id, t]));

export const QUALITY_TIERS = [
  { name: 'high', pixelRatio: 2,   particles: 1,    debris: 1400, bloom: true,  promoteDist: 460, demoteDist: 620 },
  { name: 'med',  pixelRatio: 1.5, particles: 0.65, debris: 950,  bloom: true,  promoteDist: 390, demoteDist: 550 },
  { name: 'low',  pixelRatio: 1,   particles: 0.4,  debris: 620,  bloom: true,  promoteDist: 320, demoteDist: 480 },
  { name: 'min',  pixelRatio: 1,   particles: 0.22, debris: 380,  bloom: false, promoteDist: 260, demoteDist: 420 },
];

export const CAMERA = {
  minDist: 6, maxDist: 1550, fovNear: 36, fovFar: 68, damp: 9, orbitDamp: 8, inertia: 0.92,
  pitchMin: 0.12, pitchMax: 1.5, keyPan: 1.1, keyRot: 1.6,
  near: SCALE_TABLE.nearPlane, far: SCALE_TABLE.farPlane,
};

export const COLORBLIND_DUST = { fire: 0xffd23a, smoke: 0x9aa4b4 };
