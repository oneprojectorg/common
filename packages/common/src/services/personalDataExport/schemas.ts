import { z } from 'zod';

const PERSONAL_DATA_EXPORT_SECTIONS = [
  'posts',
  'postReactions',
  'proposals',
  'attachments',
  'customFormSubmissions',
] as const;

export type PersonalDataExportSection =
  (typeof PERSONAL_DATA_EXPORT_SECTIONS)[number];

export const personalDataExportRecordSchema = z.object({
  exportId: z.string().uuid(),
  // UUID-only because the storage path is built from it.
  userId: z.string().uuid(),
  status: z.enum(['pending', 'processing', 'completed', 'failed']),
  fileName: z.string().optional(),
  createdAt: z.string(),
  completedAt: z.string().optional(),
  // Any name, so a stored record outlives the removal of a section.
  truncatedSections: z.array(z.string()).optional(),
});

export type PersonalDataExportStatusData = z.infer<
  typeof personalDataExportRecordSchema
>;

export const personalDataExportResponseSchema = z.union([
  z.object({ status: z.literal('not_found') }),
  // signed on each read, never stored
  personalDataExportRecordSchema.extend({ signedUrl: z.string().optional() }),
]);
