import CoreNFC
import ExpoModulesCore

// Reading an NFC tag, for the tag as a way to unlock (the owner, 2026-11-30:
// an "NFC tag" to earn more time with; src/domain/tag.ts).
//
// iOS reads a tag only while its own "Ready to Scan" sheet is up, and only an
// iPhone has the reader (an iPad says it has none). The app gets the tag's
// serial number and nothing else: nothing on the tag is read, and nothing is
// written to it. The number is compared with the one paired in Settings.
public class PlainlimitTagModule: Module {
  /// The scan in progress. One at a time: the sheet is the phone's own.
  private var reader: TagReader?

  public func definition() -> ModuleDefinition {
    Name("PlainlimitTag")

    // Whether this device can read tags at all.
    Function("available") { () -> Bool in
      return NFCTagReaderSession.readingAvailable
    }

    // Puts up the scan sheet with `message` on it. Answers ["id": the serial
    // number in hex] or ["problem": "cancelled", "unavailable" or "failed"].
    AsyncFunction("scan") { (message: String, promise: Promise) in
      DispatchQueue.main.async {
        guard NFCTagReaderSession.readingAvailable else {
          promise.resolve(["problem": "unavailable"])
          return
        }
        if self.reader != nil {
          promise.resolve(["problem": "failed"])
          return
        }
        let reader = TagReader(message: message) { [weak self] result in
          self?.reader = nil
          promise.resolve(result)
        }
        self.reader = reader
        reader.begin()
      }
    }
  }
}

/// One scan: the sheet, the first tag held against the phone, and its number.
/// The answer is given when the sheet has gone, so that the next scan (pairing
/// reads a tag twice) does not start under it.
final class TagReader: NSObject, NFCTagReaderSessionDelegate {
  private let message: String
  private var finish: (([String: String]) -> Void)?
  private var session: NFCTagReaderSession?
  /// The number of the tag that was read, until the sheet has gone.
  private var found: String?
  /// How often the phone said it was busy with an earlier sheet, and was asked again.
  private var tries = 0

  init(message: String, finish: @escaping ([String: String]) -> Void) {
    self.message = message
    self.finish = finish
    super.init()
  }

  func begin() {
    // Plain stickers and cards (ISO 14443, which NTAG stickers are) and ISO 15693 tags.
    guard let session = NFCTagReaderSession(pollingOption: [.iso14443, .iso15693], delegate: self, queue: DispatchQueue.main) else {
      done(["problem": "unavailable"])
      return
    }
    session.alertMessage = message
    self.session = session
    session.begin()
  }

  func tagReaderSessionDidBecomeActive(_ session: NFCTagReaderSession) {}

  // The sheet is gone, whatever the reason: a tag was read, it was closed, it
  // waited a minute for nothing, or the phone could not put it up.
  func tagReaderSession(_ session: NFCTagReaderSession, didInvalidateWithError error: Error) {
    self.session = nil
    if let id = found {
      done(["id": id])
      return
    }
    let code = (error as? NFCReaderError)?.code
    if code == .readerSessionInvalidationErrorSystemIsBusy && tries < 2 {
      // The sheet of the scan before this one is still on its way out: ask again in a moment.
      tries += 1
      DispatchQueue.main.asyncAfter(deadline: .now() + 1.0) { [weak self] in
        self?.begin()
      }
      return
    }
    done(["problem": code == .readerSessionInvalidationErrorUserCanceled ? "cancelled" : "failed"])
  }

  func tagReaderSession(_ session: NFCTagReaderSession, didDetect tags: [NFCTag]) {
    guard let tag = tags.first, let id = TagReader.identifier(of: tag) else {
      session.invalidate(errorMessage: "This tag can't be read.")
      return
    }
    found = id
    session.alertMessage = "Tag read."
    session.invalidate()
  }

  /// The answer is given once; whatever comes after it is dropped.
  private func done(_ result: [String: String]) {
    guard let finish = finish else { return }
    self.finish = nil
    finish(result)
  }

  /// The tag's serial number as capital hex digits, or nil when it has none.
  static func identifier(of tag: NFCTag) -> String? {
    let data: Data
    switch tag {
    case .miFare(let found): data = found.identifier
    case .iso7816(let found): data = found.identifier
    case .iso15693(let found): data = found.identifier
    case .feliCa(let found): data = found.currentIDm
    @unknown default: return nil
    }
    if data.isEmpty { return nil }
    return data.map { String(format: "%02X", $0) }.joined()
  }
}
