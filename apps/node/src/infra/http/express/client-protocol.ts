import { MIN_CLIENT_PROTOCOL_VERSION } from '@core-domain';

/** A plugin that sends no version predates the field: it speaks version 1. */
export function isClientProtocolSupported(
  version: number | undefined,
  minimum: number = MIN_CLIENT_PROTOCOL_VERSION
): boolean {
  return (version ?? 1) >= minimum;
}
