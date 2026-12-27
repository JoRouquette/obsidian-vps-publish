export class BaseNotFoundError extends Error {
  constructor() {
    super('Base file not found');
    this.name = 'BaseNotFoundError';
  }
}
