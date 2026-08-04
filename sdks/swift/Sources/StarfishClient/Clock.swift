import Foundation

/// Server time synchronization and scheduled callbacks.
public final class Clock: @unchecked Sendable {
    struct Sample {
        let offset: TimeInterval
        let rtt: TimeInterval
        let localTime: TimeInterval
    }

    private let connection: Connection
    private let localNow: @Sendable () -> TimeInterval
    private let lock = NSLock()
    private var baseOffset: TimeInterval = 0
    private var baseLocalTime: TimeInterval?
    private var driftRate: TimeInterval = 0
    private var uncertainty = TimeInterval.infinity
    private var resyncTask: Task<Void, Never>?
    private var resyncPaused = false

    static let defaultSampleCount = 5
    static let resyncInterval: TimeInterval = 30

    init(
        connection: Connection,
        localNow: @escaping @Sendable () -> TimeInterval = {
            Date().timeIntervalSince1970 * 1000
        }
    ) {
        self.connection = connection
        self.localNow = localNow
    }

    /// The drift-corrected offset between local and server time, in milliseconds.
    public var offset: TimeInterval {
        lock.lock()
        defer { lock.unlock() }
        return currentOffset(at: localNow())
    }

    /// Estimated uncertainty in milliseconds (approximately half the best RTT).
    public var error: TimeInterval {
        lock.lock()
        defer { lock.unlock() }
        return uncertainty
    }

    /// Whether at least one clock-sync round has completed successfully.
    public var synchronized: Bool {
        lock.lock()
        defer { lock.unlock() }
        return baseLocalTime != nil
    }

    /// Returns the estimated current server time (in ms since epoch).
    public func now() -> Int {
        let local = localNow()
        lock.lock()
        let adjusted = local + currentOffset(at: local)
        lock.unlock()
        return Int(adjusted)
    }

    /// Synchronize using at least five samples and select only the minimum-RTT
    /// sample(s), as recommended by §22.1.
    @discardableResult
    public func sync(samples: Int = 5) async throws -> TimeInterval {
        cancelResync()
        defer { scheduleResyncIfNeeded() }
        var collected: [Sample] = []

        for _ in 0..<max(Self.defaultSampleCount, samples) {
            let t1 = localNow()
            let frame = StarfishFrame(header: StarfishHeader(
                id: connection.idGen.nextId(prefix: "clock"),
                resource: "clock", method: "sync", kind: .request,
                timestamp: Int(t1)
            ))
            let response = try await connection.sendAndWait(frame)
            let t4 = localNow()
            guard let serverTime = response.payloadInt("serverTime") else { continue }

            let serverReceive = response.payloadInt("serverRecvTime")
            let serverSend = response.payloadInt("serverSendTime")
            let rtt: TimeInterval
            let sampleOffset: TimeInterval
            if let serverReceive, let serverSend {
                rtt = t4 - t1 - Double(serverSend - serverReceive)
                sampleOffset = (Double(serverReceive) - t1 + Double(serverSend) - t4) / 2
            } else {
                rtt = t4 - t1
                sampleOffset = Double(serverTime) - (t1 + rtt / 2)
            }
            if rtt.isFinite, rtt >= 0, sampleOffset.isFinite {
                collected.append(Sample(offset: sampleOffset, rtt: rtt, localTime: (t1 + t4) / 2))
            }
        }

        guard !collected.isEmpty else {
            throw StarfishError(code: .clockSyncFailed, message: "Clock sync failed: no valid server-time samples")
        }
        apply(samples: collected)
        return offset
    }

    /// Pause automatic re-sync while the connection is unavailable.
    func pause() {
        lock.lock()
        resyncPaused = true
        lock.unlock()
        cancelResync()
    }

    /// Resume periodic synchronization after reconnecting.
    func resume() {
        lock.lock()
        resyncPaused = false
        lock.unlock()
        scheduleResyncIfNeeded()
    }

    /// Schedule a callback at server time. Past times fire promptly.
    @discardableResult
    public func at(serverTime: Int, callback: @escaping @Sendable () -> Void) -> Unsubscribe {
        lock.lock()
        let rate = max(Double.ulpOfOne, 1 + driftRate)
        lock.unlock()
        let delay = max(0, (Double(serverTime) - Double(now())) / rate)
        let task = Task {
            try? await Task.sleep(nanoseconds: UInt64(delay * 1_000_000))
            guard !Task.isCancelled else { return }
            callback()
        }
        return { task.cancel() }
    }

    func apply(samples: [Sample]) {
        guard let minRtt = samples.map(\.rtt).min() else { return }
        let best = samples.filter { $0.rtt == minRtt }
        let nextOffset = best.map(\.offset).reduce(0, +) / Double(best.count)
        let nextLocal = best.map(\.localTime).reduce(0, +) / Double(best.count)

        lock.lock()
        if let previousLocal = baseLocalTime, nextLocal > previousLocal {
            driftRate = (nextOffset - baseOffset) / (nextLocal - previousLocal)
        }
        baseOffset = nextOffset
        baseLocalTime = nextLocal
        uncertainty = minRtt / 2
        lock.unlock()
    }

    private func currentOffset(at localTime: TimeInterval) -> TimeInterval {
        guard let baseLocalTime else { return baseOffset }
        return baseOffset + (localTime - baseLocalTime) * driftRate
    }

    private func scheduleResyncIfNeeded() {
        lock.lock()
        guard baseLocalTime != nil, !resyncPaused, resyncTask == nil else {
            lock.unlock()
            return
        }
        let task = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(Self.resyncInterval * 1_000_000_000))
            guard !Task.isCancelled, let self else { return }
            self.clearFinishedResyncTask()
            _ = try? await self.sync()
        }
        resyncTask = task
        lock.unlock()
    }

    private func cancelResync() {
        lock.lock()
        let task = resyncTask
        resyncTask = nil
        lock.unlock()
        task?.cancel()
    }

    private func clearFinishedResyncTask() {
        lock.lock()
        resyncTask = nil
        lock.unlock()
    }
}
