import cookieParser from "cookie-parser";
import express, { type ErrorRequestHandler } from "express";
import helmet from "helmet";
import { pinoHttp } from "pino-http";
import swaggerUi from "swagger-ui-express";
import { randomUUID } from "node:crypto";
import { workspaceScope } from "./lib/access";
import { requireAuth, sameOrigin } from "./lib/auth";
import { db, log } from "./lib/core";
import { isProd, env } from "./lib/env";
import { AppError, notFound } from "./lib/errors";
import { flushOutbox } from "./lib/events";
import { authRouter } from "./modules/auth";
import { automationRouter } from "./modules/automations";
import { documentRouter } from "./modules/documents";
import { externalRouter, publicRouter, webhookRouter } from "./modules/external";
import { avatarRouter, fileRouter } from "./modules/files";
import { inboxRouter } from "./modules/inbox";
import { messagingRouter } from "./modules/messaging";
import { planningRouter } from "./modules/planning";
import { projectRouter } from "./modules/projects";
import { taskRouter } from "./modules/tasks";
import { templateRouter } from "./modules/templates";
import { workspaceRootRouter, workspaceRouter } from "./modules/workspaces";
import { openApiDocument } from "./openapi";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY_HOPS);
  app.use(
    pinoHttp({
      logger: log,
      genReqId: (_req, res) => {
        const id = randomUUID();
        res.setHeader("x-request-id", id);
        return id;
      },
      autoLogging: { ignore: (req) => req.url === "/health" },
      serializers: {
        // Share and reset tokens travel in paths and queries; keep them out of logs.
        req: (req) => ({
          id: req.id,
          method: req.method,
          url: String(req.url)
            .split("?")[0]!
            .replace(/(roadmap\/)[^/]+/, "$1[redacted]"),
        }),
        res: (res) => ({ status: res.statusCode }),
      },
    }),
  );

  app.get("/health", (_req, res) => void res.json({ status: "ok" }));
  app.get("/ready", async (_req, res) => {
    try {
      await db.$queryRaw`SELECT 1`;
      res.json({ status: "ready" });
    } catch {
      res.status(503).json({ status: "database unavailable" });
    }
  });

  if (!isProd) app.use("/api/docs", swaggerUi.serve, swaggerUi.setup(openApiDocument()));
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } } }));

  // Publish committed events right after any write.
  app.use((req, res, next) => {
    if (req.method !== "GET") res.on("finish", () => void flushOutbox());
    next();
  });

  const v1 = express.Router();
  v1.use(webhookRouter); // needs the raw body, so it sits before the JSON parser
  v1.use(express.json({ limit: "256kb" }));
  v1.use(cookieParser());
  v1.use((_req, res, next) => {
    res.setHeader("cache-control", "no-store");
    next();
  });
  v1.use(publicRouter);
  v1.use(sameOrigin);
  v1.use("/auth", authRouter);
  v1.use(avatarRouter);
  v1.use(workspaceRootRouter);
  v1.use(
    "/w/:workspaceId",
    requireAuth,
    workspaceScope,
    workspaceRouter,
    projectRouter,
    templateRouter,
    taskRouter,
    planningRouter,
    documentRouter,
    messagingRouter,
    fileRouter,
    automationRouter,
    inboxRouter,
    externalRouter,
  );
  app.use("/api/v1", v1);

  app.use(() => {
    throw notFound("Route");
  });

  const errors: ErrorRequestHandler = (err, req, res, _next) => {
    const requestId = String(req.id ?? "");
    let status = 500;
    let code = "INTERNAL";
    let message = "Something went wrong on our side";
    let details: unknown;
    if (err instanceof AppError) ({ status, code, message, details } = err);
    else if (err?.type === "entity.parse.failed")
      [status, code, message] = [400, "BAD_JSON", "The request body is not valid JSON"];
    else if (err?.type === "entity.too.large") [status, code, message] = [413, "TOO_LARGE", "The request is too large"];
    else if (err?.code === "P2002") [status, code, message] = [409, "CONFLICT", "That already exists"];
    else if (err?.code === "P2025") [status, code, message] = [404, "NOT_FOUND", "Resource not found"];
    else req.log.error({ err }, "unhandled error"); // detail goes to logs, never to the client
    if (res.headersSent) return;
    res.status(status).json({ error: { code, message, details, requestId } });
  };
  app.use(errors);
  return app;
}
