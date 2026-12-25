import { z } from 'zod';

export const FinalizationTicketBodyDto = z.object({ jobId: z.string().min(1) });
