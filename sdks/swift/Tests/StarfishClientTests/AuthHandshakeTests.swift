import XCTest
@testable import StarfishClient

/// Handshake auth tests (spec §3.4): the client sends credentials in
/// `client.hello`, and an auth-required server that rejects the handshake with a
/// welcome-error frame (`resource: "client"`, `payload.status: "error"`) must
/// surface the `auth.*` code to the caller of `connect()`.
final class AuthHandshakeTests: XCTestCase {

    func testConnectSucceedsWithValidToken() async throws {
        let mock = AuthWelcomeTransport(expectedToken: "s3cret")
        let conn = makeConnection(mock, auth: AuthOptions(type: "token", token: "s3cret"))

        let welcome = try await conn.connect()

        XCTAssertEqual(conn.state$.value, .connected)
        XCTAssertEqual(conn.clientId, "test-client-id")
        XCTAssertEqual(welcome.header.method, "welcome")

        // The auth envelope is sent verbatim in the hello (spec §3.4.1).
        let hello = mock.sentFrames.first { $0.header.method == "hello" }
        let auth = hello?.payloadValue("auth") as? [String: Any]
        XCTAssertEqual(auth?["type"] as? String, "token")
        XCTAssertEqual(auth?["token"] as? String, "s3cret")
    }

    func testConnectThrowsAuthRequiredWhenNoCredentialsSent() async {
        let mock = AuthWelcomeTransport(expectedToken: "s3cret")
        // No `auth` option -> client sends `{ type: "none" }`, which the server rejects.
        let conn = makeConnection(mock, auth: nil)

        await XCTAssertThrowsErrorAsync(try await conn.connect()) { error in
            let starfish = error as? StarfishError
            XCTAssertEqual(starfish?.serverErrorCode, .authRequired)
        }
        XCTAssertEqual(conn.state$.value, .disconnected)
    }

    func testConnectThrowsAuthFailedWhenTokenIsWrong() async {
        let mock = AuthWelcomeTransport(expectedToken: "s3cret")
        let conn = makeConnection(mock, auth: AuthOptions(type: "token", token: "wrong"))

        await XCTAssertThrowsErrorAsync(try await conn.connect()) { error in
            let starfish = error as? StarfishError
            XCTAssertEqual(starfish?.serverErrorCode, .authFailed)
        }
        XCTAssertEqual(conn.state$.value, .disconnected)
    }

    // MARK: - Helpers

    private func makeConnection(_ mock: AuthWelcomeTransport, auth: AuthOptions?) -> Connection {
        let options = StarfishClientOptions(
            server: URL(string: "ws://localhost:8080/starfish")!,
            auth: auth,
            reconnect: ReconnectOptions(enabled: false),
            webSocketFactory: { _ in mock }
        )
        return Connection(options: options)
    }
}

/// A transport standing in for an auth-required server (spec §3.4.3): it admits
/// the expected token, rejects a missing/`none` credential with `auth.required`,
/// and a non-matching token with `auth.failed`.
private final class AuthWelcomeTransport: WebSocketTransport, @unchecked Sendable {
    private let expectedToken: String
    private let lock = NSLock()
    private var sentMessages: [String] = []
    private var receiveQueue: [String] = []
    private var receiveContinuation: CheckedContinuation<String, Error>?
    private var closed = false

    init(expectedToken: String) {
        self.expectedToken = expectedToken
    }

    var sentFrames: [StarfishFrame] {
        lock.lock()
        defer { lock.unlock() }
        return sentMessages.compactMap { try? decodeFrame($0) }
    }

    func send(_ string: String) async throws {
        lock.lock()
        sentMessages.append(string)
        lock.unlock()

        guard let hello = try? decodeFrame(string),
              hello.header.resource == "client", hello.header.method == "hello"
        else { return }

        inject(try! encodeFrame(response(to: hello)))
    }

    /// Build the welcome (or welcome-error) reply for a hello frame.
    private func response(to hello: StarfishFrame) -> StarfishFrame {
        let auth = hello.payloadValue("auth") as? [String: Any]
        let type = auth?["type"] as? String
        let token = auth?["token"] as? String

        if type == nil || type == "none" || token == nil {
            return errorReplyTo(hello, code: "auth.required", message: "Authentication required.")
        }
        if token != expectedToken {
            return errorReplyTo(hello, code: "auth.failed", message: "Authentication failed.")
        }

        return StarfishFrame(
            header: StarfishHeader(
                id: "welcome_1",
                resource: "client",
                method: "welcome",
                kind: .response,
                replyTo: hello.header.id
            ),
            payload: [
                "clientId": AnyCodable("test-client-id"),
                "heartbeatInterval": AnyCodable(15000),
            ]
        )
    }

    /// A welcome-error frame (spec §3.4.3): the originating `client` resource with
    /// a `status: "error"` payload carrying the nested error object.
    private func errorReplyTo(_ hello: StarfishFrame, code: String, message: String) -> StarfishFrame {
        StarfishFrame(
            header: StarfishHeader(
                id: "welcome_1",
                resource: "client",
                method: "welcome",
                kind: .response,
                replyTo: hello.header.id
            ),
            payload: [
                "status": AnyCodable("error"),
                "error": AnyCodable([
                    "code": code,
                    "message": message,
                    "resource": "client",
                    "retry": false,
                ] as [String: Any]),
            ]
        )
    }

    func receive() async throws -> String {
        try await withCheckedThrowingContinuation { continuation in
            lock.lock()
            if !receiveQueue.isEmpty {
                let msg = receiveQueue.removeFirst()
                lock.unlock()
                continuation.resume(returning: msg)
            } else if closed {
                lock.unlock()
                continuation.resume(throwing: StarfishError(code: .disconnected, message: "Connection closed"))
            } else {
                receiveContinuation = continuation
                lock.unlock()
            }
        }
    }

    func close(code: URLSessionWebSocketTask.CloseCode) async {
        lock.lock()
        closed = true
        let cont = receiveContinuation
        receiveContinuation = nil
        lock.unlock()
        cont?.resume(throwing: StarfishError(code: .disconnected, message: "Connection closed"))
    }

    private func inject(_ message: String) {
        lock.lock()
        if let cont = receiveContinuation {
            receiveContinuation = nil
            lock.unlock()
            cont.resume(returning: message)
        } else {
            receiveQueue.append(message)
            lock.unlock()
        }
    }
}

/// Async counterpart to `XCTAssertThrowsError` — awaits the throwing expression
/// and routes the thrown error to the caller-provided handler.
private func XCTAssertThrowsErrorAsync<T>(
    _ expression: @autoclosure () async throws -> T,
    _ handler: (Error) -> Void,
    file: StaticString = #filePath,
    line: UInt = #line
) async {
    do {
        _ = try await expression()
        XCTFail("Expected an error to be thrown", file: file, line: line)
    } catch {
        handler(error)
    }
}
