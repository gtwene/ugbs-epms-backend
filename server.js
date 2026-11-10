require("dotenv").config();
const app = require("./app");
const { startReminderJob } = require("./services/scheduleService");

const PORT = process.env.PORT;

app.listen(PORT, () => {
  console.log(`GTDC EPPMS backend running on port ${PORT}`);
  startReminderJob();
});
