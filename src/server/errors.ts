/** An error whose message is safe and useful to show in the interface. */
export class AppError extends Error {
  constructor(message: string, public status = 400, public code = "bad_request", public details?: unknown) {
    super(message);
  }
}
export const notFound = (what: string) => new AppError(`${what} was not found.`, 404, "not_found");
