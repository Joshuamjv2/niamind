import { isApiError } from '@/data/http/errors';

/** Friendly words for the codes the API sends. Anything not listed falls back to the server's own message. */
const MESSAGES: Record<string, string> = {
  invalid_credentials: 'That did not match. Please check your email and password.',
  email_taken: 'That email already has an account. Try signing in instead.',
  handle_taken: 'That handle is taken. Try another one.',
  code_invalid: 'That code did not work. Ask for a new one and try again.',
  bot_check_required: 'Please refresh this page and try again.',
  bot_check_failed: 'We couldn’t tell you’re a person just now. Please try once more.',
  bot_check_blocked:
    'Something is stopping our quick “are you a person” check. Turn off any ad blocker or VPN for this page, or try another browser.',
  account_pending_deletion: 'This account is being deleted.',
  two_step_wrong: 'That code did not match. Try the newest one.',
  forbidden: 'That is not available to you right now.',
  no_password: 'This account signs in with Google or Apple. Use “Forgot your password?” to add a password.',
  network: "We couldn't reach Niamind. Please check your connection and try again.",
  server_error: 'Something went wrong on our side. Please try again in a moment.',
  // photos
  unsupported_type: 'Please use a JPEG, PNG, WebP or HEIC photo.',
  file_too_large: 'That photo is too big.',
  daily_upload_limit: "That's plenty of photos for today. Please try again tomorrow.",
  too_many_pending: 'Please finish the photos you started before adding more.',
  video_not_supported: 'Video is not available yet. Photos only for now.',
  not_an_image: "That file doesn't look like a photo.",
  unsupported_format: 'Please use a JPEG, PNG, WebP or HEIC photo.',
  too_many_pixels: 'That photo is very large. Try a smaller one.',
  processing_failed: 'We could not prepare that photo. Please try another.',
  // signing in with Google or Apple (these arrive in the address, not from a call)
  oauth_denied: 'Sign-in was cancelled. You can try again whenever you like.',
  oauth_state: 'That sign-in took too long or was opened twice. Please try again.',
  oauth_failed: 'We could not sign you in that way. Please try again.',
  oauth_unavailable: 'That way of signing in is not available right now.',
  oauth_email_unverified: 'Google or Apple has not confirmed that email address, so we cannot use it here.',
  oauth_conflict: 'That email is already connected to a different Google or Apple account.',
};

export function messageForCode(code: string, fallback?: string): string {
  return MESSAGES[code] ?? fallback ?? 'Something went wrong. Please try again.';
}

function wait(seconds: number): string {
  if (seconds < 90) return 'a minute';
  return `${Math.ceil(seconds / 60)} minutes`;
}

/** The sentence to show for any error. */
export function describeError(e: unknown): string {
  if (!isApiError(e)) return 'Something went wrong. Please try again.';
  if (e.code === 'rate_limited') return `That's a lot at once. Please wait ${wait(e.retryAfter ?? 60)} and try again.`;
  if (e.code === 'validation_error') return 'Some of that needs another look.';
  return messageForCode(e.code, e.message);
}

/** Messages for specific fields of a 422 (or a 409 that names one), keyed by field. */
export function fieldErrors(e: unknown): Record<string, string> {
  return isApiError(e) ? e.fields : {};
}
