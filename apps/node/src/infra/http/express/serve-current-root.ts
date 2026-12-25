import express, { type RequestHandler } from 'express';
import type { ServeStaticOptions } from 'serve-static';

/** `express.static` on a root that changes while the process runs. */
export function serveCurrentRoot(root: () => string, options: ServeStaticOptions): RequestHandler {
  let servedRoot: string | undefined;
  let handler: RequestHandler;
  return (req, res, next) => {
    const current = root();
    if (current !== servedRoot) {
      servedRoot = current;
      handler = express.static(current, options);
    }
    handler(req, res, next);
  };
}
