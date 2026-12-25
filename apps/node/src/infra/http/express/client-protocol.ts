import { MIN_CLIENT_PROTOCOL_VERSION } from '@core-domain';

/** A plugin that sends no version predates the field: it speaks version 1. */
export function isClientProtocolSupported(
  version: number | undefined,
  minimum: number = MIN_CLIENT_PROTOCOL_VERSION
): boolean {
  return (version ?? 1) >= minimum;
}

/** The declared version, read on its own: the rest of the body may not validate any more. */
export function readClientProtocolVersion(body: unknown): number | undefined {
  const version = (body as { protocolVersion?: unknown } | null | undefined)?.protocolVersion;
  return typeof version === 'number' ? version : undefined;
}
