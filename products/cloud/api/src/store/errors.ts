export class DuplicateResourceError extends Error {
  readonly code = "DUPLICATE_RESOURCE";

  constructor(message: string) {
    super(message);
    this.name = "DuplicateResourceError";
  }
}

export class NotFoundError extends Error {
  readonly code = "NOT_FOUND";

  constructor(message: string) {
    super(message);
    this.name = "NotFoundError";
  }
}
