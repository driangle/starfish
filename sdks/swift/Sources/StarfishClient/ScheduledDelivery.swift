import Foundation

/// Holds synchronized cue events until their server-clock surface time (§22.3).
final class ScheduledDelivery: @unchecked Sendable {
    static let maxHorizonMilliseconds = 5 * 60_000

    private let clock: Clock
    private let dispatch: @Sendable (StarfishFrame) -> Void
    private let lock = NSLock()
    private var pending: [UUID: Unsubscribe] = [:]

    init(clock: Clock, dispatch: @escaping @Sendable (StarfishFrame) -> Void) {
        self.clock = clock
        self.dispatch = dispatch
    }

    func handle(_ frame: StarfishFrame) {
        let header = frame.header
        let schedulable =
            (header.resource == "topic" && header.method == "message") ||
            (header.resource == "message" && header.method == "message") ||
            (header.resource == "session" && header.method == "broadcast")

        guard schedulable, let execAt = header.execAt, clock.synchronized else {
            dispatch(frame)
            return
        }
        let current = clock.now()
        guard execAt > current else {
            dispatch(frame)
            return
        }

        let target = min(execAt, current + Self.maxHorizonMilliseconds)
        let id = UUID()
        let cancel = clock.at(serverTime: target) { [weak self] in
            guard let self else { return }
            self.lock.lock()
            self.pending.removeValue(forKey: id)
            self.lock.unlock()
            self.dispatch(frame)
        }
        lock.lock()
        pending[id] = cancel
        lock.unlock()
    }

    func clear() {
        lock.lock()
        let cancellations = Array(pending.values)
        pending.removeAll()
        lock.unlock()
        cancellations.forEach { $0() }
    }
}
