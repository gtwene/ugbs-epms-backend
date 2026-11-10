jest.mock("../config/mailer", () => ({
  sendEmail: jest.fn().mockResolvedValue({ success: true }),
}));

jest.mock("../config/smsGateway", () => ({
  sendSMS: jest.fn().mockResolvedValue({ success: true }),
  sendSms: jest.fn().mockResolvedValue({ success: true }),
}));

const {
  encrypt,
  decrypt,
  maskAccountNumber,
  maskChequeNumber,
} = require("../utils/encryption");
const security2faService = require("../services/security2faService");
const voucherService = require("../services/voucherService");
const prisma = require("../config/prisma");

jest.setTimeout(20000);

describe("Financial 2FA & Voucher Security Suite", () => {
  afterAll(async () => {
    await prisma.$disconnect();
  });
  describe("AES-256-GCM Encryption Utility", () => {
    it("should encrypt and decrypt cheque and account numbers faithfully", () => {
      const sensitiveAccount = "0123456789012";
      const sensitiveCheque = "CHQ-88991122";

      const encAccount = encrypt(sensitiveAccount);
      const encCheque = encrypt(sensitiveCheque);

      expect(encAccount).not.toBe(sensitiveAccount);
      expect(encAccount.startsWith("enc:gcm:")).toBe(true);

      expect(decrypt(encAccount)).toBe(sensitiveAccount);
      expect(decrypt(encCheque)).toBe(sensitiveCheque);
    });

    it("should safely handle plaintext (backward compatibility)", () => {
      const rawText = "UNENCRYPTED_LEGACY_NUMBER";
      expect(decrypt(rawText)).toBe(rawText);
    });

    it("should correctly mask account and cheque numbers for unauthorized viewers", () => {
      const acc = "9876543210";
      const encAcc = encrypt(acc);
      expect(maskAccountNumber(encAcc)).toBe("•••• •••• 3210");

      const chq = "CHQ-00567";
      const encChq = encrypt(chq);
      expect(maskChequeNumber(encChq)).toBe("•••• 0567");
    });
  });

  describe("Classification Lock (DEBIT/CREDIT)", () => {
    it("should throw error if attempting to change classification after creation", async () => {
      // updateClassification should reject
      await expect(
        voucherService.updateClassification({ voucherId: 99999, entryType: "CREDIT" })
      ).rejects.toThrow("Changing classification between DEBIT and CREDIT is strictly prohibited");

      // batchUpdateClassification should reject
      await expect(
        voucherService.batchUpdateClassification({ voucherIds: [99999], entryType: "DEBIT" })
      ).rejects.toThrow("Changing classification between DEBIT and CREDIT is strictly prohibited");
    });
  });

  describe("Security 2FA Service OTP Lifecycle", () => {
    let testEmployee;

    beforeAll(async () => {
      testEmployee = await prisma.employee.findFirst({
        where: { active: true },
      });
    });

    it("should generate OTP and allow successful verification", async () => {
      if (!testEmployee) {
        console.warn("No active employee found for full DB test; skipping live user test.");
        return;
      }

      const sendResult = await security2faService.generateAndSendOtp(
        testEmployee.id,
        "FINANCIAL_2FA"
      );
      expect(sendResult.success).toBe(true);

      // Fetch the latest OTP generated in DB
      const latestOtp = await prisma.securityOtp.findFirst({
        where: {
          employeeId: testEmployee.id,
          purpose: "FINANCIAL_2FA",
          used: false,
        },
        orderBy: { createdAt: "desc" },
      });

      expect(latestOtp).toBeTruthy();
      expect(latestOtp.code.length).toBe(6);

      // Verify the OTP
      const verifyResult = await security2faService.verifyOtp(
        testEmployee.id,
        latestOtp.code,
        "FINANCIAL_2FA"
      );

      expect(verifyResult.verified).toBe(true);
      expect(verifyResult.token).toBeTruthy();

      // Check token validation
      const decoded = security2faService.verify2FaToken(verifyResult.token, testEmployee.id);
      expect(decoded).toBeTruthy();
      expect(decoded.employeeId).toBe(testEmployee.id);
      expect(decoded.purpose).toBe("FINANCIAL_2FA");

      // OTP should now be marked as used and cannot be reused
      await expect(
        security2faService.verifyOtp(testEmployee.id, latestOtp.code, "FINANCIAL_2FA")
      ).rejects.toThrow("Invalid or expired verification code");
    });
  });
});
