import { TrackManager } from "../src/tracks/TrackManager.js";
import { TrackCollision } from "../src/tracks/TrackCollision.js";
const tm = new TrackManager();
const b = tm.getBuiltTrack("industrial-circuit");
const c = new TrackCollision(b);
for (const o of b.obstacles) {
  const n = c.nearestCenterlinePoint(o.x,o.y);
  const dx = o.x-n.x, dy=o.y-n.y;
  const cross = n.tangentX*dy - n.tangentY*dx;
  console.log(o.kind, "arc", n.arcLength.toFixed(1), "side", cross>0?"right(outer? cw)":"left", "dist", n.distance.toFixed(1), "sample", n.sampleIndex);
}
console.log("total", b.lapLength.toFixed(1));
