'use strict';
// Footprints come from OSM. Heights, roof forms and materials are illustrative.
window.appendBuildingMesh = function (buildings, world, push, metreScale = 0.00012) {
  const cross = (a, b, c) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
  function triangles(poly) {
    const area = poly.reduce(
      (s, p, i) =>
        s + p[0] * poly[(i + 1) % poly.length][2] - poly[(i + 1) % poly.length][0] * p[2],
      0,
    );
    const sign = area < 0 ? -1 : 1,
      indices = poly.map((_, i) => i),
      out = [];
    const inside = (p, a, b, c) =>
      sign * cross(a, b, p) >= -1e-14 &&
      sign * cross(b, c, p) >= -1e-14 &&
      sign * cross(c, a, p) >= -1e-14;
    while (indices.length > 3) {
      let found = false;
      for (let j = 0; j < indices.length; j++) {
        const a = indices[(j + indices.length - 1) % indices.length],
          b = indices[j],
          c = indices[(j + 1) % indices.length];
        if (sign * cross(poly[a], poly[b], poly[c]) <= 1e-14) continue;
        if (
          indices.some(
            (k) => k !== a && k !== b && k !== c && inside(poly[k], poly[a], poly[b], poly[c]),
          )
        )
          continue;
        out.push([a, b, c]);
        indices.splice(j, 1);
        found = true;
        break;
      }
      // Invalid/self-intersecting footprints must not produce a roof outside the footprint.
      if (!found) return [];
    }
    if (indices.length === 3) out.push(indices.slice());
    return out;
  }
  const roofs = [
    [0.58, 0.29, 0.21],
    [0.46, 0.49, 0.46],
    [0.64, 0.42, 0.31],
    [0.37, 0.45, 0.47],
    [0.68, 0.53, 0.39],
  ];
  const walls = [0.79, 0.77, 0.66];
  function face(poly, colour, facade = false, floorY = 0) {
    const a = poly[0],
      b = poly[1],
      c = poly[2];
    const n = [
      (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
      (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
      (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
    ];
    if (n[1] < 0) for (let i = 0; i < 3; i++) n[i] = -n[i];
    const len = Math.hypot(...n) || 1,
      light = 0.58 + 0.48 * Math.abs((n[0] * -0.45 + n[1] * 0.8 + n[2] * -0.4) / len);
    const origin = poly[0],
      edge = [b[0] - a[0], b[2] - a[2]],
      length = Math.hypot(...edge) || 1;
    for (let i = 1; i < poly.length - 1; i++)
      for (const p of [poly[0], poly[i], poly[i + 1]]) {
        const u = facade
          ? ((p[0] - origin[0]) * edge[0] + (p[2] - origin[2]) * edge[1]) / length / 0.0003
          : 0;
        const v = facade ? (p[1] - floorY) / (3 * metreScale) : 0;
        push(p, u, v, light, facade ? 5 : 5.5, colour);
      }
  }
  let count = 0;
  for (let index = 0; index < buildings.length; index++) {
    const building = buildings[index],
      raw = building.coords;
    if (raw.some((p) => !p || p[2] == null)) continue;
    const base = raw.map((p) => world(...p));
    if (Math.hypot(base[0][0] - base.at(-1)[0], base[0][2] - base.at(-1)[2]) < 1e-10) base.pop();
    if (base.length < 3) continue;
    const roofTriangles = triangles(base);
    if (!roofTriangles.length) continue;
    // Keep buildings in proportion to their footprints; only the DEM relief is exaggerated.
    const floorY = Math.max(...base.map((p) => p[1])),
      topY = floorY + 6 * metreScale;
    const top = base.map((p) => [p[0], topY, p[2]]),
      roof = roofs[index % roofs.length];
    building.meshRoofY = topY;
    for (let i = 0; i < base.length; i++) {
      const j = (i + 1) % base.length;
      face([base[i], base[j], top[j], top[i]], walls, true, floorY);
    }
    // A pitched roof only fits a four-corner, approximately rectangular footprint.
    let rectangular = base.length === 4;
    for (let i = 0; rectangular && i < 4; i++) {
      const a = base[i],
        b = base[(i + 1) % 4],
        c = base[(i + 2) % 4],
        u = [b[0] - a[0], b[2] - a[2]],
        v = [c[0] - b[0], c[2] - b[2]];
      rectangular =
        Math.abs(u[0] * v[0] + u[1] * v[1]) < 0.18 * Math.hypot(...u) * Math.hypot(...v);
    }
    if (rectangular) {
      if (
        Math.hypot(top[1][0] - top[0][0], top[1][2] - top[0][2]) <
        Math.hypot(top[2][0] - top[1][0], top[2][2] - top[1][2])
      )
        top.push(top.shift());
      const mid = (a, b) => [(a[0] + b[0]) / 2, topY + 2 * metreScale, (a[2] + b[2]) / 2];
      const r0 = mid(top[0], top[3]),
        r1 = mid(top[1], top[2]);
      face([top[0], top[1], r1, r0], roof);
      face([top[3], r0, r1, top[2]], roof);
      face([top[0], r0, top[3]], walls);
      face([top[1], top[2], r1], walls);
    } else
      for (const ids of roofTriangles)
        face(
          ids.map((i) => top[i]),
          roof,
        );
    count++;
  }
  return count;
};
