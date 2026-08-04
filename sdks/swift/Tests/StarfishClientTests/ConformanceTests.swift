import Foundation
import XCTest

@testable import StarfishClient

/// Conformance round-trip against the shared language-neutral vector corpus at
/// protocol/schema/vectors/. For every vector, decoding its canonical frame and
/// re-encoding it must reproduce the vector's `encoded` wire form (compared as
/// parsed JSON via `NSDictionary`, so key order is not significant).
///
/// This is the frame/envelope guard: it exercises the Swift header's `CodingKeys`
/// mapping (`version`->`v`, `timestamp`->`ts`), the `FrameTarget` string|[string]
/// union, and null-omission of optional fields — the places the Swift wire layer
/// can drift from the other SDKs.
final class ConformanceTests: XCTestCase {
    private func vectorsDir() -> URL {
        // #filePath: sdks/swift/Tests/StarfishClientTests/ConformanceTests.swift
        // Walk up 5 components to the repo root, then into the corpus.
        var url = URL(fileURLWithPath: #filePath)
        for _ in 0..<5 { url.deleteLastPathComponent() }
        return url.appendingPathComponent("protocol/schema/vectors")
    }

    private func vectorFiles() -> [URL] {
        let dir = vectorsDir()
        guard
            let enumerator = FileManager.default.enumerator(
                at: dir, includingPropertiesForKeys: nil)
        else { return [] }
        return enumerator
            .compactMap { $0 as? URL }
            .filter { $0.pathExtension == "json" }
            .sorted { $0.path < $1.path }
    }

    func testConformanceVectorsRoundTrip() throws {
        let files = vectorFiles()
        XCTAssertFalse(files.isEmpty, "no vectors found under \(vectorsDir().path)")

        for file in files {
            let data = try Data(contentsOf: file)
            let vector = try XCTUnwrap(
                JSONSerialization.jsonObject(with: data) as? [String: Any])
            let expected = try XCTUnwrap(vector["encoded"] as? [String: Any])

            for form in ["decoded", "encoded"] {
                let src = try XCTUnwrap(vector[form] as? [String: Any])
                let srcString = String(
                    data: try JSONSerialization.data(withJSONObject: src), encoding: .utf8)!
                let frame = try decodeFrame(srcString)
                let reString = try encodeFrame(frame)
                let reObject = try XCTUnwrap(
                    JSONSerialization.jsonObject(with: Data(reString.utf8)) as? [String: Any])
                XCTAssertEqual(
                    reObject as NSDictionary, expected as NSDictionary,
                    "\(file.lastPathComponent) [\(form)] round-trip mismatch")
            }
        }
    }
}
