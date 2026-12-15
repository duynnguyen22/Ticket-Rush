import { TransformFnParams } from 'class-transformer';

/** Emails are stored lowercased, so "Bao@X.test" and "bao@x.test" are one account. */
export function normalizeEmail({ value }: TransformFnParams): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}
