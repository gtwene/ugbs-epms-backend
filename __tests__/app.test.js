const request = require("supertest");
jest.mock("../services/auditService", () => ({
  record: jest.fn().mockResolvedValue(null),
}));

const app = require("../app");

describe("GET /health", () => {
  test("returns status ok", async () => {
    const res = await request(app).get("/health");
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });
});

describe("POST /auth/login validation", () => {
  test("rejects a request missing required fields", async () => {
    const res = await request(app).post("/auth/login").send({});
    expect(res.statusCode).toBe(422);
    expect(res.body.error).toBe("Validation failed");
  });

  test("rejects an invalid email format", async () => {
    const res = await request(app).post("/auth/login").send({ email: "not-an-email", password: "x" });
    expect(res.statusCode).toBe(422);
  });
});

describe("POST /auth/register authorization", () => {
  test("rejects an unauthenticated request before validation even runs", async () => {
    // /auth/register now requires an authenticated HR/CEO caller (previously
    // open to anyone) — an unauthenticated call should fail with 401, not
    // reach the password-length validation. Testing the validation itself
    // would need a real HR/CEO token, which needs a live database — out of
    // scope for this dependency-free suite (see the note on app.test.js below).
    const res = await request(app).post("/auth/register").send({
      staffId: "S001",
      firstName: "Ama",
      lastName: "Owusu",
      email: "ama@ugbs.edu.gh",
      password: "short",
    });
    expect(res.statusCode).toBe(401);
  });
});

describe("POST /auth/refresh and /auth/logout validation", () => {
  test("rejects a missing refreshToken", async () => {
    const res = await request(app).post("/auth/refresh").send({});
    expect(res.statusCode).toBe(422);
  });

  test("rejects a refreshToken that's too short", async () => {
    const res = await request(app).post("/auth/logout").send({ refreshToken: "abc" });
    expect(res.statusCode).toBe(422);
  });
});

describe("Unauthenticated access to protected routes", () => {
  test("rejects /employees without a token", async () => {
    const res = await request(app).get("/employees");
    expect(res.statusCode).toBe(401);
  });

  test("rejects /tasks/me without a token", async () => {
    const res = await request(app).get("/tasks/me");
    expect(res.statusCode).toBe(401);
  });

  test("rejects agency report generation without a token", async () => {
    const res = await request(app).post("/reports/agency/generate").send({});
    expect(res.statusCode).toBe(401);
  });

  test("rejects procurement access without a token", async () => {
    const res = await request(app).get("/procurement");
    expect(res.statusCode).toBe(401);
  });
});
