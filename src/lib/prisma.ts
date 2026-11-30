import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

const slowQueryMs = Number(
  process.env.PRISMA_SLOW_QUERY_MS ??
    (process.env.NODE_ENV === "development" ? 150 : 0)
);
const enableSlowQueryLog = Number.isFinite(slowQueryMs) && slowQueryMs > 0;

function createPrismaClient(): PrismaClient {
  if (enableSlowQueryLog) {
    const client = new PrismaClient({
      log: [
        { emit: "event", level: "query" },
        ...(process.env.NODE_ENV === "development"
          ? (["error", "warn"] as const)
          : (["error"] as const)),
      ],
    });
    client.$on("query", (e) => {
      if (e.duration >= slowQueryMs) {
        console.warn(
          `[prisma:slow-query] ${e.duration}ms | ${e.query.slice(0, 200)}`
        );
      }
    });
    return client;
  }

  return new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"],
  });
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.prisma = prisma;
}
