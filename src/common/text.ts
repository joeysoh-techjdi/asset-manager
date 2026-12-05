import { Transform } from 'class-transformer';

/**
 * Text fields are stored trimmed, and the required ones are never blank:
 * " Laptop " is saved as "Laptop", and "   " is refused like "". Serial
 * numbers and brands are stored in upper case too: " sn-001 " is "SN-001".
 */

/**
 * Trims a string field of a request body before it is validated, so
 * `@IsNotEmpty()` refuses one that holds only spaces, and `@MaxLength()`
 * counts the trimmed text. Anything else is left for the validators to refuse.
 * Needs the global `ValidationPipe` with `transform: true`.
 */
export function Trim(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );
}

/**
 * Trims a string field and puts it in upper case, before it is validated, so
 * "sn-001" and "SN-001" are the same value everywhere after it, the duplicate
 * checks included.
 */
export function TrimUpperCase(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toUpperCase() : value,
  );
}

/**
 * Trims an optional field that may be cleared: a blank string becomes
 * `null`, as if the field had been cleared.
 */
export function TrimToNull(): PropertyDecorator {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  );
}

/** The characters SQLite's trim() removes in the checks below. */
const SPACES = 'char(9, 10, 11, 12, 13, 32)';

/**
 * SQL for a CHECK constraint that keeps a text column trimmed and not empty,
 * in case a value reaches the database without going through a DTO (the seed,
 * or a later bug). A NULL passes, so it also suits a nullable column.
 * String.trim() removes more kinds of space than this does, so anything a DTO
 * trimmed passes.
 */
export function trimmedCheck(column: string): string {
  return `"${column}" <> '' AND "${column}" = trim("${column}", ${SPACES})`;
}

/**
 * SQL for a CHECK constraint that keeps a text column in upper case. COLLATE
 * BINARY: on a COLLATE NOCASE column, = would otherwise ignore case and let
 * anything through. SQLite's upper() changes only the letters a to z, so text
 * that toUpperCase() changed passes.
 */
export function upperCaseCheck(column: string): string {
  return `"${column}" COLLATE BINARY = upper("${column}")`;
}
