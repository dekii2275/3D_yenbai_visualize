// Run from any directory: node scripts/check_building_mesh.cjs
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname, '..');
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(root, 'web/building-mesh.js'), 'utf8'), context);
const mesh = context.window.appendBuildingMesh;
const metre = 0.00012;
function build(coords) {
  const vertices = [];
  const count = mesh(
    [{ coords }],
    (x, z, h) => [x, h, z],
    (...v) => vertices.push(v),
    metre,
  );
  assert.equal(count, 1);
  assert.ok(
    vertices.every(
      (v) =>
        v[0].every(Number.isFinite) &&
        v.slice(1, 5).every(Number.isFinite) &&
        v[5].every(Number.isFinite),
    ),
  );
  assert.equal(vertices.length % 3, 0);
  return vertices;
}
const rectangular = build([
  [0, 0, 0],
  [0.01, 0, 0],
  [0.01, 0.02, 0],
  [0, 0.02, 0],
  [0, 0, 0],
]);
assert.ok(
  Math.abs(Math.max(...rectangular.map((v) => v[0][1])) - 8 * metre) < 1e-10,
  'Pitched roof should rise 2 m above the illustrative 6 m walls',
);
const concave = [
  [0, 0, 0],
  [0.03, 0, 0],
  [0.03, 0.01, 0],
  [0.01, 0.01, 0],
  [0.01, 0.03, 0],
  [0, 0.03, 0],
  [0, 0, 0],
];
for (const polygon of [concave, [...concave].reverse()]) {
  const vertices = build(polygon),
    roofs = [];
  for (let i = 0; i < vertices.length; i += 3) {
    const triangle = vertices.slice(i, i + 3).map((v) => v[0]);
    if (triangle.every((p) => Math.abs(p[1] - 6 * metre) < 1e-8)) roofs.push(triangle);
  }
  const area = roofs.reduce(
    (s, [a, b, c]) =>
      s + Math.abs((b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0])) / 2,
    0,
  );
  assert.ok(
    Math.abs(area - 0.0005) < 1e-10,
    'Concave roofs must cover their footprint without filling the concavity',
  );
}
assert.equal(
  mesh(
    [
      {
        coords: [
          [0, 0, 0],
          [0, 0, 0],
          [0, 0, 0],
        ],
      },
    ],
    (x, z, h) => [x, h, z],
    () => {},
  ),
  0,
);
const data = JSON.parse(fs.readFileSync(path.join(root, 'web/assets/data.json'), 'utf8'));
let vertexCount = 0;
const count = mesh(
  data.layers.buildings,
  (lon, lat, h) => [
    (lon - data.terrain.west) / (data.terrain.east - data.terrain.west),
    h * 0.00065,
    ((lat - data.terrain.south) / (data.terrain.north - data.terrain.south)) * 0.78,
  ],
  (p, ...attrs) => {
    assert.ok(p.every(Number.isFinite) && attrs.slice(0, 4).every(Number.isFinite));
    vertexCount++;
  },
);
assert.equal(
  count,
  data.layers.buildings.length,
  'Every supplied valid building footprint must be rendered',
);
assert.equal(data.terrain.width, data.terrain.sourceWidth);
assert.equal(data.terrain.height, data.terrain.sourceHeight);
assert.equal(data.terrain.sampleStep, 1);
console.log(
  `PASS: concave/reversed/degenerate footprints, roof proportions, ${count} buildings (${vertexCount} vertices), full ${data.terrain.width} × ${data.terrain.height} DEM`,
);
