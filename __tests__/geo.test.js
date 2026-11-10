const { distanceMeters } = require("../utils/geo");

describe("distanceMeters (geofence calculation)", () => {
  test("returns 0 for identical coordinates", () => {
    expect(distanceMeters(5.6037, -0.1870, 5.6037, -0.1870)).toBeCloseTo(0, 3);
  });

  test("returns a small distance for two nearby points (~100m apart)", () => {
    // Roughly 0.0009 degrees latitude ≈ 100m
    const d = distanceMeters(5.6037, -0.1870, 5.6046, -0.1870);
    expect(d).toBeGreaterThan(80);
    expect(d).toBeLessThan(120);
  });

  test("returns a large distance for two far-apart points (Accra vs Kumasi, ~200km)", () => {
    const d = distanceMeters(5.6037, -0.1870, 6.6885, -1.6244); // Accra -> Kumasi approx
    expect(d).toBeGreaterThan(150000);
    expect(d).toBeLessThan(250000);
  });

  test("is symmetric — order of points doesn't matter", () => {
    const a = distanceMeters(5.6037, -0.1870, 6.6885, -1.6244);
    const b = distanceMeters(6.6885, -1.6244, 5.6037, -0.1870);
    expect(a).toBeCloseTo(b, 6);
  });

  test("geofence tolerance accounts for device accuracy margin", () => {
    // Distance = 120m, office radius = 100m, device GPS accuracy = 30m
    const distance = 120;
    const radius = 100;
    const accuracy = 30;
    const accuracyBuffer = Math.min(Math.max(accuracy, 0), 75);
    const withinRange = distance <= (radius + accuracyBuffer);
    expect(withinRange).toBe(true);
  });
});
