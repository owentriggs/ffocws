export * as schema from './schema';
export * from './schema';

import type { accountStatuses, feedbackTypes, emailTokenPurposes, languageCodes, staffRoles } from './schema';
export type AccountStatus = (typeof accountStatuses)[number];
export type FeedbackType = (typeof feedbackTypes)[number];
export type EmailTokenPurpose = (typeof emailTokenPurposes)[number];
export type LanguageCode = (typeof languageCodes)[number];
export type StaffRole = (typeof staffRoles)[number];
