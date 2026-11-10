const { calculateGhanaPAYE, GRA_PAYE_BANDS } = require("../utils/payeCalculator");

describe("Ghana GRA Monthly PAYE Tax Calculator", () => {
  test("Zero or negative income pays 0 tax", () => {
    expect(calculateGhanaPAYE(0).tax).toBe(0);
    expect(calculateGhanaPAYE(-100).tax).toBe(0);
  });

  test("Income within Band 1 (GHS 490) is tax-free", () => {
    const res = calculateGhanaPAYE(450);
    expect(res.tax).toBe(0);
    expect(res.bands.length).toBe(1);
    expect(res.bands[0].rate).toBe(0);
  });

  test("Band 2: GHS 600 taxable income (490 @ 0% + 110 @ 5%)", () => {
    // 490 @ 0% = 0; 110 @ 5% = 5.50
    const res = calculateGhanaPAYE(600);
    expect(res.tax).toBe(5.5);
  });

  test("Band 3: GHS 730 taxable income (490 @ 0% + 110 @ 5% + 130 @ 10%)", () => {
    // 5.50 + 13.00 = 18.50
    const res = calculateGhanaPAYE(730);
    expect(res.tax).toBe(18.5);
  });

  test("Higher income band (e.g., GHS 5,000 taxable income)", () => {
    // 490 @ 0% = 0
    // 110 @ 5% = 5.50
    // 130 @ 10% = 13.00
    // 3,166.67 @ 17.5% = 554.17
    // Remaining = 5000 - 3896.67 = 1103.33 @ 25% = 275.83
    // Total approx = 5.50 + 13.00 + 554.17 + 275.83 = 848.50
    const res = calculateGhanaPAYE(5000);
    expect(res.tax).toBeCloseTo(848.5, 1);
  });
});
