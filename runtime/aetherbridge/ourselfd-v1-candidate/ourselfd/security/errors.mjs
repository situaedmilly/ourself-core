export class ServiceError extends Error {
  constructor(code, status, message = code) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function deny(code, status, message) {
  throw new ServiceError(code, status, message);
}