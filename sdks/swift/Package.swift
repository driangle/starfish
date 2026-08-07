// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "StarfishClient",
    platforms: [
        .iOS(.v16),
        .macOS(.v13),
        .tvOS(.v16),
        .watchOS(.v9),
    ],
    products: [
        .library(name: "StarfishClient", targets: ["StarfishClient"]),
    ],
    dependencies: [
        .package(url: "https://github.com/apple/swift-docc-plugin", from: "1.0.0"),
    ],
    targets: [
        .target(
            name: "StarfishClient",
            path: "Sources/StarfishClient"
        ),
        .testTarget(
            name: "StarfishClientTests",
            dependencies: ["StarfishClient"],
            path: "Tests/StarfishClientTests"
        ),
        // End-to-end tests exercising the SDK against a running Starfish server.
        // Guarded by STARFISH_SERVER_URL: a plain `swift test` with no server set
        // compiles them and skips at runtime.
        .testTarget(
            name: "StarfishIntegrationTests",
            dependencies: ["StarfishClient"],
            path: "integration"
        ),
    ]
)
