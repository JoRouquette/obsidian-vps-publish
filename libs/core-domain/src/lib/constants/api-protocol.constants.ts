/**
 * Version of the publication API contract between the plugin and the server, sent both ways
 * by `/api/session/start`. Raise it when the contract changes in a way the other side must
 * know about. A side that sends no version predates the field and counts as 1.
 */
export const API_PROTOCOL_VERSION = 1;

/** Oldest plugin contract the server still accepts. */
export const MIN_CLIENT_PROTOCOL_VERSION = 1;
