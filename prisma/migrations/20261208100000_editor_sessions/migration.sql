-- Editor sessions: each login creates a row keyed by the SHA-256 of the cookie
-- token, so a database read does not yield usable cookies. Logout deletes the
-- row; expired rows are pruned on the next login.

CREATE TABLE "Session" (
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("tokenHash")
);
