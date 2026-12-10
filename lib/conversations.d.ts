/** Read-only parsing/classification helpers; no storage or model calls. */
export interface ConversationMessage {
  eventId: string;
  role: string;
  recordedAt: string | null;
  turnId: string;
  content: string;
  contentSha256: string;
  contentStart: number;
  contentEnd: number;
  startLine: number;
  endLine: number;
  validHash: boolean;
  serviceKind: string | null;
  service: boolean;
}
export interface ParsedConversation {
  format?: string;
  sessionId?: string;
  title?: string | null;
  messages: ConversationMessage[];
  errors: string[];
}
export const TRANSCRIPT_PARSER_VERSION: number;
export const SERVICE_CLASSIFICATION_VERSION: number;
export function parseTranscript(source: string): ParsedConversation | null;
export function parseChatgptExport(source: string): ParsedConversation | null;
export function classifyConversationSources(sources: Array<{
  kind?: string;
  conversationId?: string | null;
  messages: Array<Pick<ConversationMessage, 'role' | 'turnId' | 'validHash' | 'serviceKind' | 'service'>>;
}>): void;
