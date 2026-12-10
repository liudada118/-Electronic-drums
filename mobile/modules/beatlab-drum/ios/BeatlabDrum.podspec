require 'json'

package = JSON.parse(File.read(File.join(__dir__, '..', 'package.json')))

Pod::Spec.new do |s|
  s.name           = 'BeatlabDrum'
  s.version        = package['version']
  s.summary        = 'BEATLAB drum module: Bluetooth mat input, hit detection and native drum sound.'
  s.description    = 'Reads the M2P2 stream of the sensor drum mat over Bluetooth LE, turns it into hits and plays them natively.'
  s.license        = 'UNLICENSED'
  s.author         = 'BEATLAB'
  s.homepage       = 'https://music.jq-industries.com'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/liudada118/-Electronic-drums.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = 'Sources/**/*.swift'

  # The pages keep their folder structure (the WebView asks for assets/music/... by path), and the
  # drum recordings are read by file name from the bundle. Both survive as folder and file resources.
  s.resources = [
    'Resources/beatlab-web',
    'Resources/samples/*.wav'
  ]

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
