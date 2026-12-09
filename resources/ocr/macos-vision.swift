// Reads the text of one image with the macOS Vision framework (VNRecognizeTextRequest, macOS 10.15 and later), for
// the window capture of Skribly Agent (ADR 0006, step 2). Prints one recognised line per line on stdout. Run with the
// swift interpreter of the Xcode Command Line Tools when it is installed; language correction is off, which reads
// screen and code text better.
import Foundation
import Vision

guard CommandLine.arguments.count > 1 else {
  FileHandle.standardError.write("usage: macos-vision.swift <image>\n".data(using: .utf8)!)
  exit(2)
}
let request = VNRecognizeTextRequest()
request.recognitionLevel = .accurate
request.usesLanguageCorrection = false
if #available(macOS 13.0, *) {
  request.automaticallyDetectsLanguage = true
}
do {
  try VNImageRequestHandler(url: URL(fileURLWithPath: CommandLine.arguments[1])).perform([request])
} catch {
  FileHandle.standardError.write("\(error)\n".data(using: .utf8)!)
  exit(1)
}
for observation in request.results ?? [] {
  if let text = observation.topCandidates(1).first?.string {
    print(text)
  }
}
