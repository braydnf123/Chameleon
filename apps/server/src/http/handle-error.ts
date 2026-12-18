import type { ErrorRequestHandler } from "express";
import { log } from "../log.js";
import { HttpError } from "./errors.js";

export const handleError: ErrorRequestHandler = (error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }
  const invalidJson = error instanceof SyntaxError && "body" in error;
  const status =
    error instanceof HttpError ? error.status : invalidJson ? 400 : 500;
  if (status >= 500) {
    log.error("request failed", {
      method: req.method,
      path: req.path,
      detail: error instanceof Error ? error.message : "unknown",
    });
  }
  const message =
    error instanceof HttpError
      ? error.message
      : invalidJson
        ? "Invalid JSON."
        : "Internal error.";
  res.status(status).json({ error: message });
};
