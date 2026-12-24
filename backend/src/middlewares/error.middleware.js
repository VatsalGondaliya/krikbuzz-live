import { ZodError } from "zod";
import { ApiError } from "../utils/ApiError.js";

export function notFoundHandler(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

export function errorHandler(err, _req, res, _next) {
  if (err instanceof ZodError) {
    const details = err.issues.map((i) => ({
      field: i.path.join("."),
      message: i.message,
    }));
    return res.status(400).json({
      error: details[0]?.message || "Validation failed",
      details,
    });
  }

  if (err instanceof ApiError) {
    return res.status(err.statusCode).json({
      error: err.message,
      ...(err.errors?.length ? { details: err.errors } : {}),
    });
  }

  if (err?.code === 11000) {
    return res.status(409).json({
      error: "Resource already exists",
    });
  }

  if (err?.name === "CastError") {
    return res.status(400).json({
      error: "Invalid identifier",
    });
  }

  console.error("[error]", err);
  return res.status(500).json({
    error: "Internal server error",
  });
}
