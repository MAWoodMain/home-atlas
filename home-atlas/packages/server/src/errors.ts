export class SafePathError extends Error {
  readonly code = "SAFE_PATH_ERROR";
  readonly statusCode: 400 | 403;

  constructor(message: string, statusCode: 400 | 403 = 403) {
    super(message);
    this.name = "SafePathError";
    this.statusCode = statusCode;
  }
}

export class ValidationError extends Error {
  readonly code = "VALIDATION_ERROR";
  readonly statusCode = 400;
  readonly errors: string[];

  constructor(message: string, errors: string[] = [message]) {
    super(message);
    this.name = "ValidationError";
    this.errors = errors;
  }
}

export class NotFoundError extends Error {
  readonly code = "NOT_FOUND";
  readonly statusCode = 404;

  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}
