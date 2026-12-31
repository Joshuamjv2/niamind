/** Shapes the API sends and expects (mirrors the backend's schemas.py files). */

import type { Face } from '@/ui/face';

/** avatar: the face everyone sees (what you made, or your plain face until then). */
type ApiProfile = {
  bio: string;
  about: string;
  link?: string;
  avatar_drawn: Record<string, unknown> | null;
  avatar?: Face & { ours?: boolean };
  posts_shareable?: boolean;
};

export type ApiUser = {
  id: string;
  email: string;
  email_verified: boolean;
  handle: string;
  display_name: string;
  profile: ApiProfile;
  timezone?: string;
  /** the Niamind team: sets up spaces and puts people in charge of them */
  is_staff?: boolean;
};

export type AuthResponse = { access_token: string; expires_in: number; user: ApiUser };

/** One phone or browser you're signed in on. `here`: this one. */
export type ApiSession = {
  id: string;
  name: string;
  kind: 'phone' | 'tablet' | 'computer';
  last_at: string;
  here: boolean;
};

export type SignupInput = {
  email: string;
  password: string;
  handle: string;
  display_name?: string;
  adult_18: true;
  terms_version?: string;
  turnstile_token?: string;
};
/** `keep`: the account is being deleted, and they want it back */
export type LoginInput = { email: string; password: string; keep?: boolean };

export type OAuthProviderId = 'google' | 'apple';
export type OAuthProvider = { id: OAuthProviderId; name: string };
export type OAuthPending = { provider: string; email: string };
export type OAuthCompleteInput = {
  handle: string;
  display_name?: string;
  adult_18: true;
  terms_version?: string;
  turnstile_token?: string;
};
export type ApiIdentities = {
  has_password: boolean;
  identities: { provider: string; email: string | null }[];
};
export type HandleCheck = { handle: string; available: boolean; reason: string | null };

/** url is WebP; avif is the same picture, smaller, when the server made one */
type MediaVariant = { width: number; height: number; url: string; avif?: string | null };
type MediaStatus = 'pending' | 'processing' | 'ready' | 'failed';
export type Media = {
  id: string;
  kind: 'photo' | 'video';
  status: MediaStatus;
  alt_text: string | null;
  width: number | null;
  height: number | null;
  placeholder: string | null;
  variants: MediaVariant[];
  failure_code: string | null;
};
/** The numbers in use; the team can change daily_uploads, max_per_post and space_photos from the app. */
export type MediaLimits = {
  content_types: string[];
  max_bytes: number;
  daily_uploads: number;
  max_per_post: number;
  space_photos?: number;
  sizes: number[];
};
export type UploadTicket = {
  id: string;
  upload: { url: string; method: 'PUT'; headers: Record<string, string>; expires_in: number };
  max_bytes: number;
};
