import { z } from 'zod';

export const assignProcessingSchema = z.strictObject({
    staffId: z.uuid(),
});
export type AssignProcessingInput = z.infer<typeof assignProcessingSchema>;

export const resolveIssueSchema = z.strictObject({
    resolutionNote: z.string().trim().min(1).max(500),
});
export type ResolveIssueInput = z.infer<typeof resolveIssueSchema>;