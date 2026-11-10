const ONES = [
  "", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine",
  "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen",
  "Seventeen", "Eighteen", "Nineteen",
];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function threeDigitsToWords(n) {
  let words = "";
  if (n >= 100) {
    words += `${ONES[Math.floor(n / 100)]} Hundred`;
    n %= 100;
    if (n > 0) words += " and ";
  }
  if (n >= 20) {
    words += TENS[Math.floor(n / 10)];
    if (n % 10 > 0) words += `-${ONES[n % 10]}`;
  } else if (n > 0) {
    words += ONES[n];
  }
  return words;
}

function integerToWords(n) {
  if (n === 0) return "Zero";

  const groups = [
    [1_000_000_000, "Billion"],
    [1_000_000, "Million"],
    [1_000, "Thousand"],
    [1, ""],
  ];

  let remaining = n;
  const parts = [];
  for (const [value, label] of groups) {
    const count = Math.floor(remaining / value);
    if (count > 0) {
      parts.push(`${threeDigitsToWords(count)}${label ? " " + label : ""}`.trim());
      remaining %= value;
    }
  }
  return parts.join(", ");
}

// e.g. 1234.5 -> "One Thousand, Two Hundred and Thirty-Four Ghana Cedis
// and Fifty Pesewas Only"
function amountToWords(amount) {
  const cedis = Math.floor(amount);
  const pesewas = Math.round((amount - cedis) * 100);

  let result = `${integerToWords(cedis)} Ghana Cedi${cedis === 1 ? "" : "s"}`;
  if (pesewas > 0) {
    result += ` and ${integerToWords(pesewas)} Pesewa${pesewas === 1 ? "" : "s"}`;
  }
  return result + " Only";
}

module.exports = { amountToWords };