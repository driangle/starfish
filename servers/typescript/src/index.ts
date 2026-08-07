export type { StarfishFrame, StarfishError, StarfishHeader, DeliveryOptions } from "./types.js";

export { parseTo, includeSelf, requireAck } from "./types.js";

export {
  ERR_AUTH_REQUIRED,
  ERR_AUTH_FAILED,
  ERR_PROJECT_FORBIDDEN,
  ERR_PROJECT_NOT_FOUND,
  ERR_PROJECT_LOCKDOWN,
  ERR_SESSION_NOT_FOUND,
  ERR_SESSION_AMBIGUOUS_INSTANCE,
  ERR_CLIENT_NOT_FOUND,
  ERR_TOPIC_INVALID,
  ERR_TOPIC_NOT_SUBSCRIBED,
  ERR_TRANSPORT_UNAVAILABLE,
  ERR_RTC_FAILED,
  ERR_STATE_INVALID_OP,
  ERR_STATE_CONFLICT,
  ERR_PAYLOAD_TOO_LARGE,
  ERR_PROTOCOL_INVALID_FRAME,
  ERR_PROTOCOL_UNSUPPORTED_VERSION,
  ERR_POOL_POLICY_NOT_FOUND,
  ERR_POOL_POLICY_REQUIRED,
  ERR_INTERNAL_ERROR,
  createErrorFrame,
} from "./errors.js";

export { DEFAULT_PROJECT, DEFAULT_INSTANCE, sessionKey, poolKey } from "./keys.js";

export { AllowAllAuthenticator, TokenAuthenticator } from "./auth.js";
export type { Authenticator, AuthRequest, AuthResult, HelloAuth } from "./auth.js";

export { InMemoryProjectStore, defaultPolicy, findPolicy } from "./project_store.js";
export type {
  ProjectStore,
  ProjectConfig,
  ProjectInput,
  ProjectPatch,
  ProjectKey,
  MatchmakingPolicy,
  CreateResult,
} from "./project_store.js";

export {
  MAX_WS_MESSAGE_SIZE,
  MAX_PRESENCE_SIZE,
  MAX_STATE_VALUE_SIZE,
  MAX_TOPIC_NAME_LENGTH,
  MAX_CLIENT_META_SIZE,
} from "./limits.js";

export { IDGenerator } from "./id.js";

export type { StarfishConfig, ICEServer } from "./config.js";
export { defaultConfig } from "./config.js";

export { Client, validateFrame } from "./client.js";
export type { ClientInfo, FrameValidation } from "./client.js";

export { Session } from "./session.js";
export type { SessionIdentity } from "./session.js";

export { Handler } from "./handler.js";

export {
  requireSession,
  handleSessionJoin,
  handleSessionLeave,
  removeClientFromSession,
} from "./handler_session.js";

export { handleTopicSubscribe, handleTopicUnsubscribe } from "./handler_topic.js";

export { handleTopicPublish } from "./handler_topic_publish.js";

export { handleClientSend, handleSessionBroadcast } from "./handler_messaging.js";

export { handlePresenceSet } from "./handler_presence.js";

export { PresenceThrottle } from "./presence.js";

export { StarfishServer } from "./starfish_server.js";
