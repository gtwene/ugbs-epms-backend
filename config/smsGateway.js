// SMS delivery via mNotify / BMS.
// Re-exports unified sendSms from config/sms.js for backward compatibility.
const { sendSms } = require("./sms");

async function sendSMS({ to, message, msg, sender }) {
  return sendSms({ to, message: message || msg, sender });
}

module.exports = { sendSMS, sendSms };
