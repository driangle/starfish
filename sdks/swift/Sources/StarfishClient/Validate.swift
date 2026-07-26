import Foundation

/// Encodes a StarfishFrame to a JSON string for sending over WebSocket.
func encodeFrame(_ frame: StarfishFrame) throws -> String {
    let encoder = JSONEncoder()
    let data = try encoder.encode(frame)
    guard let string = String(data: data, encoding: .utf8) else {
        throw StarfishError(code: .validationError, message: "Failed to encode frame as UTF-8 string")
    }
    return string
}

/// Decodes a JSON string into a StarfishFrame.
func decodeFrame(_ string: String) throws -> StarfishFrame {
    guard let data = string.data(using: .utf8) else {
        throw StarfishError(code: .validationError, message: "Failed to decode string as UTF-8 data")
    }
    let decoder = JSONDecoder()
    return try decoder.decode(StarfishFrame.self, from: data)
}

/// Encodes an AnyCodable value to a JSON string for size validation.
func encodePayload(_ value: AnyCodable) throws -> String {
    let encoder = JSONEncoder()
    let data = try encoder.encode(value)
    guard let string = String(data: data, encoding: .utf8) else {
        throw StarfishError(code: .validationError, message: "Failed to encode payload as UTF-8 string")
    }
    return string
}

/// Coerces a user payload into the object shape the wire protocol expects.
///
/// The protocol carries the raw application object directly in `payload`
/// (see spec §9.1/§10/§8.3/§11.1). Object payloads are passed through unchanged
/// so Starfish clients interoperate across SDKs. Non-object scalars — which are
/// outside the spec's `Record<string, unknown>` payload shape — fall back to a
/// `{ "data": value }` envelope so they still have a place to live.
func payloadObject(_ payload: AnyCodable) -> [String: AnyCodable] {
    if let dict = payload.value as? [String: Any] {
        return dict.mapValues { AnyCodable($0) }
    }
    return ["data": payload]
}
