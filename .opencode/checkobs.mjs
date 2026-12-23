import { TrackManager } from "../src/tracks/TrackManager.js";
import { TrackCollision } from "../src/tracks/TrackCollision.js";
const tm = new TrackManager();
for (const id of tm.getTrackIds()) {
  const built = tm.getBuiltTrack(id);
  const col = new TrackCollision(built);
  console.log(id, "lap=", built.lapLength.toFixed(1), "half=", built.roadWidth/2);
  for (const o of built.obstacles) {
    const n = col.nearestCenterlinePoint(o.x, o.y);
    console.log("  ", o.kind, "@", o.x, o.y, "r=", o.radius, "dist=", n.distance.toFixed(1), "edge=", (n.distance - o.radius).toFixed(1), "edge+half=", (n.distance + o.radius - built.roadWidth/2).toFixed(1));
  }
}
