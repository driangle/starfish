## 2026-08-04T08:09:26Z

Implemented scheduled delivery + hardened clock sync in the JVM/Kotlin SDK, mirroring the Swift SDK.

Approach:
- Added header.execAt (Frame.kt) and an execAt option on HeaderOptions (Options.kt); FrameBuilder folds it in, so publish/send/broadcast all set it.
- Rewrote Clock.kt: minimum-RTT filtered offset estimator with four-timestamp (serverRecvTime/serverSendTime) support, drift-rate extrapolation in now()/offset, clock.error (~minRtt/2), synced flag, and periodic 30s re-sync with pause()/resume(). Used ReentrantLock (not synchronized{}) to avoid clashing with the 'synced' member.
- New ScheduledDelivery.kt: holds topic/message, message/message, session/broadcast frames carrying execAt until clock.now() >= execAt via clock.at(); caps horizon at 5min; fires on arrival when unsynced or execAt is past/absent.
- Wired into StarfishClient: inbound frames route through scheduledDelivery.handle; clock.resume/pause + scheduledDelivery.clear on connection state transitions.

Tests: ClockTest (min-RTT filter, drift extrapolation, unsynced/error), ScheduledDeliveryTest (hold-until-execAt, unsynced/past/no-execAt fire immediately), plus execAt-on-header assertions in Messaging/TopicsTest.

Verification: ./gradlew compileKotlin ktlintCheck test all exit 0. Clock.kt 178 lines (< 200 limit).
