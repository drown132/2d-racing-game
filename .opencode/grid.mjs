import { TrackManager } from "../src/tracks/TrackManager.js";
const tm = new TrackManager();
const b = tm.getBuiltTrack("industrial-circuit");
console.log("grid", b.gridSlots.map(s => ({x:+s.x.toFixed(1), y:+s.y.toFixed(1), angle:+s.angle.toFixed(2)})));
console.log("gate0", b.gates[0]);
console.log("obs", b.obstacles);
const s = b.samples[0];
console.log("sample0", s);
