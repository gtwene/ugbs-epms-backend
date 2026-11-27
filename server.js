require("dotenv").config();
const app = require("./app");
const { startReminderJob } = require("./services/scheduleService");
const { ensureFeedbackSchema } = require("./services/feedbackService");

const PORT = process.env.PORT;

app.listen(PORT, () => {
  console.log(`UGBS EPPMS backend running on port ${PORT}`);
  ensureFeedbackSchema().catch((err) => console.error("Feedback schema bootstrap:", err.message));
  startReminderJob();
});
