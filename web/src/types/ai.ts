export interface ChatCitation {
  sourceType: 'note' | 'artifact' | 'web';
  id: string;
  title: string;
  linkLabel?: string | null;
  pageLabel?: string | null;
  url?: string | null;
}

export interface ChatAttachment {
  id: string;
  fileName: string;
  contentType: string;
  kind: 'image' | 'ics' | 'document';
  sizeBytes: number;
  summary?: string | null;
  url: string;
  createdAt: string;
}

export interface AiProvider {
  id: string;
  name: string;
  baseUrl: string;
  hasApiKey: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AiModel {
  id: string;
  providerId: string;
  providerName: string;
  modelId: string;
  displayName: string;
  supportsVision: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

export type WebSearchProviderKind = 'duckduckgo' | 'tavily' | 'brave' | 'searxng';

export interface WebSearchConfig {
  provider: WebSearchProviderKind;
  url?: string | null;
  hasApiKey: boolean;
}

export interface HouseholdAiSharing {
  isOwner: boolean;
  shareWithHousehold: boolean;
  ownerSharingAvailable: boolean;
  usingOwnerConfig: boolean;
  ownerDisplayName?: string | null;
}

export interface AiConfig {
  providers: AiProvider[];
  models: AiModel[];
  defaultModelId: string | null;
  defaultVisionModelId: string | null;
  defaultFastModelId?: string | null;
  webSearch: WebSearchConfig;
  sharing: HouseholdAiSharing;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string | null;
  citations?: ChatCitation[];
  attachments?: ChatAttachment[];
  learnPageIndex?: number | null;
  learnEventKind?: string | null;
  error?: boolean;
  createdAt?: string;
}

export interface ChatThreadSummary {
  id: string;
  courseId: string | null;
  courseLabel?: string | null;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
}

export interface ChatThreadDetail extends ChatThreadSummary {
  messages: ChatMessage[];
  lastModelId?: string | null;
}

export type DesktopChatMode = 'spotlight' | 'sidecar' | 'studio';

export interface ChatScope {
  courseId: string | null;
  courseLabel?: string | null;
}

export interface ChatMutationEvent {
  domain: 'notes' | 'calendar' | 'tasks' | 'university' | 'learning';
  id: string;
  title: string;
}

export interface StudyGuideJob {
  threadId: string | null;
  status: 'generating' | 'done' | 'error';
  statusText?: string | null;
  error?: string | null;
}

export type TtsProviderKind = 'browser' | 'elevenlabs' | 'openai_compatible';
export type SttProviderKind = 'browser' | 'openai_compatible';

export interface VoiceConfig {
  ttsProvider: TtsProviderKind;
  ttsBaseUrl: string | null;
  hasTtsApiKey: boolean;
  ttsModel: string | null;
  ttsVoice: string | null;
  ttsRate: number;
  sttProvider: SttProviderKind;
  sttBaseUrl: string | null;
  hasSttApiKey: boolean;
  sttModel: string | null;
  sttLanguage: string | null;
  usingOwnerConfig: boolean;
}

export interface UpdateVoiceConfigInput {
  ttsProvider?: TtsProviderKind | null;
  ttsBaseUrl?: string | null;
  ttsApiKey?: string | null;
  clearTtsApiKey?: boolean;
  ttsModel?: string | null;
  ttsVoice?: string | null;
  ttsRate?: number | null;
  sttProvider?: SttProviderKind | null;
  sttBaseUrl?: string | null;
  sttApiKey?: string | null;
  clearSttApiKey?: boolean;
  sttModel?: string | null;
  sttLanguage?: string | null;
}

export interface ElevenLabsVoice {
  voiceId: string;
  name: string;
  category: string | null;
  previewUrl: string | null;
}
