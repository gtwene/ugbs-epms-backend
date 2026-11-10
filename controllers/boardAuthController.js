const authService = require("../services/authService");

async function login(req, res) {
  try {
    const result = await authService.boardLogin(req.body);
    if (result.boardMember) {
      req.user = {
        id: result.boardMember.id,
        boardMemberId: result.boardMember.id,
        firstName: result.boardMember.name,
        lastName: "",
        name: result.boardMember.name,
        email: result.boardMember.email,
        role: result.boardMember.role || "BOARD_MEMBER",
      };
    }
    res.json(result);
  } catch (err) {
    res.status(401).json({ error: err.message });
  }
}

module.exports = { login };