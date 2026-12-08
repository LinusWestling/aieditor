import type { ErrorCode, RpcError } from '@aieditor/shared';

/** Throw from a handler to answer the request with a typed error. */
export class RpcFailure extends Error {
  readonly code: ErrorCode;
  readonly data: unknown;
  constructor(code: ErrorCode, message: string, data?: unknown) {
    super(message);
    this.code = code;
    this.data = data;
  }
  toRpcError(): RpcError {
    return this.data === undefined
      ? { code: this.code, message: this.message }
      : { code: this.code, message: this.message, data: this.data };
  }
}

export const fail = (code: ErrorCode, message: string, data?: unknown): never => {
  throw new RpcFailure(code, message, data);
};
