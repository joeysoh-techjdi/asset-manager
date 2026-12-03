import { QueryFailedError } from 'typeorm';

/**
 * Helpers for the safety net in the services: if a concurrent request gets past
 * a service's pre-check, the database constraint still fails, and these let the
 * service turn that failure into the right HTTP error instead of a 500.
 */

function sqliteErrorCode(error: unknown): string | undefined {
  if (!(error instanceof QueryFailedError)) return undefined;
  const code = (error.driverError as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** A UNIQUE or PRIMARY KEY constraint failed. */
export function isUniqueViolation(error: unknown): boolean {
  const code = sqliteErrorCode(error);
  return (
    code === 'SQLITE_CONSTRAINT_UNIQUE' ||
    code === 'SQLITE_CONSTRAINT_PRIMARYKEY'
  );
}

/** A FOREIGN KEY constraint failed. */
export function isForeignKeyViolation(error: unknown): boolean {
  return sqliteErrorCode(error) === 'SQLITE_CONSTRAINT_FOREIGNKEY';
}
