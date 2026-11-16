/** A failure that should be reported to the caller as a tool error. */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolError";
  }
}

/** A lookup that completed but found no matching documentation. */
export class NotFoundError extends ToolError {
  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}
