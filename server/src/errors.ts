/** code: for the apps, to react to a particular error. */
export type ErrorCode = 'LOGIN' | 'READ_ONLY' | 'NO_SLOT' | 'UNVERIFIED';

export class HttpError extends Error {
  constructor(public statusCode: number, message: string, public code?: ErrorCode) {
    super(message);
  }
}
