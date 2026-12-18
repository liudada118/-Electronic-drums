// swift-tools-version:5.9
// Unit tests for the parts of the iOS drum module that need no iPhone: the Bluetooth record
// decoder, the hit detector, the zone map and the drum sound rendering.
//
//   cd modules/beatlab-drum/ios && swift test
//
// The app itself is built by CocoaPods from BeatlabDrum.podspec; this package only compiles the
// same source files a second time, so the tests check exactly the code that ships.
import PackageDescription

let package = Package(
  name: "BeatlabDrumCore",
  platforms: [.macOS(.v13)],
  targets: [
    .target(
      name: "BeatlabDrumCore",
      path: "Sources",
      sources: [
        "Protocol/M2P2Parser.swift",
        "Detect/SensorMap.swift",
        "Detect/HitlabAlgorithm.swift",
        "Detect/HitDetector.swift",
        "Audio/DrumSounds.swift",
        "Audio/WavReader.swift",
        "Audio/Resampler.swift",
        "Audio/DrumVoices.swift",
        "Audio/VoiceMixer.swift",
        "DrumSession.swift",
      ]
    ),
    .testTarget(
      name: "BeatlabDrumCoreTests",
      dependencies: ["BeatlabDrumCore"],
      path: "Tests",
      resources: [.copy("samples")]
    ),
  ]
)
