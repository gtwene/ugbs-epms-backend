const boardAnalyticsService = require("../services/boardAnalyticsService");

async function myAnalytics(req, res) {
  try {
    const analytics = await boardAnalyticsService.getMyBoardAnalytics(req.user.boardMemberId);
    res.json(analytics);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
}

module.exports = { myAnalytics };