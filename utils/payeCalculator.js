/**
 * Ghana GRA Monthly PAYE Tax Bands (Income Tax Amendment Act 1094 / Act 1111)
 *
 * Band 1: First GHS 490.00 @ 0%
 * Band 2: Next  GHS 110.00 @ 5%
 * Band 3: Next  GHS 130.00 @ 10%
 * Band 4: Next  GHS 3,166.67 @ 17.5%
 * Band 5: Next  GHS 16,000.00 @ 25%
 * Band 6: Next  GHS 30,520.00 @ 30%
 * Band 7: Exceeding GHS 50,416.67 @ 35%
 */
const GRA_PAYE_BANDS = [
  { label: "First GHS 490.00", limit: 490.0, rate: 0.0 },
  { label: "Next GHS 110.00", limit: 110.0, rate: 0.05 },
  { label: "Next GHS 130.00", limit: 130.0, rate: 0.1 },
  { label: "Next GHS 3,166.67", limit: 3166.67, rate: 0.175 },
  { label: "Next GHS 16,000.00", limit: 16000.0, rate: 0.25 },
  { label: "Next GHS 30,520.00", limit: 30520.0, rate: 0.3 },
  { label: "Exceeding GHS 50,416.67", limit: Infinity, rate: 0.35 },
];

/**
 * Calculates monthly Ghana GRA PAYE tax given a taxable income.
 * Taxable Income = Consolidated Salary - Employee SSF (5.5%)
 *
 * @param {number} taxableIncome - The employee's taxable income for the month
 * @returns {{ tax: number, bands: Array<{ label: string, rate: number, taxableAmount: number, tax: number }> }}
 */
function calculateGhanaPAYE(taxableIncome) {
  const taxable = Math.max(0, Number(taxableIncome) || 0);
  let remaining = taxable;
  let totalTax = 0;
  const bandsBreakdown = [];

  for (const band of GRA_PAYE_BANDS) {
    if (remaining <= 0) break;

    const chunk = Math.min(remaining, band.limit);
    const bandTax = Math.round(chunk * band.rate * 100) / 100;

    bandsBreakdown.push({
      label: band.label,
      rate: band.rate,
      taxableAmount: Math.round(chunk * 100) / 100,
      tax: bandTax,
    });

    totalTax += bandTax;
    remaining -= chunk;
  }

  return {
    tax: Math.round(totalTax * 100) / 100,
    bands: bandsBreakdown,
  };
}

module.exports = {
  GRA_PAYE_BANDS,
  calculateGhanaPAYE,
};
