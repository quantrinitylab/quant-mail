/**
 * Shared contract between the suite shell (MailApp: top bar + app rail) and the
 * module apps rendered in its main area (Calendar, People, Files).
 */
import type { ComposePrefill } from '@/components/ComposeModal';
import type { NotifyKind } from '@/components/ThreadView';

export type SuiteModule = 'mail' | 'calendar' | 'people' | 'files';

export const SUITE_MODULES: readonly SuiteModule[] = ['mail', 'calendar', 'people', 'files'];

export interface SuiteAppProps {
  /** Signed-in mailbox address (account email or handle@quantmail.in). */
  ownerEmail: string;
  /** Display name of the signed-in user, when known. */
  userName?: string;
  /** Opens the shared compose window (e.g. "Email attendees", "Send email" on a contact, "Share file"). */
  onCompose?: (prefill: ComposePrefill) => void;
  /** Shared toast. */
  onNotify?: (message: string, kind?: NotifyKind) => void;
  /** Switches the suite to another module (e.g. People -> Mail search for a contact). */
  onNavigate?: (module: SuiteModule, options?: { query?: string }) => void;
}
