// A small app for tests/mac.test.js. How it answers a request to quit is set by
// "Behaviour" in its Info.plist. It writes what happens to a log.
import AppKit

final class Delegate: NSObject, NSApplicationDelegate {
    let behaviour = Bundle.main.object(forInfoDictionaryKey: "Behaviour") as? String ?? "polite"

    func log(_ event: String) {
        let path = Bundle.main.object(forInfoDictionaryKey: "LogFile") as! String
        let line = "\(event) \(ProcessInfo.processInfo.processIdentifier)\n"
        if !FileManager.default.fileExists(atPath: path) { FileManager.default.createFile(atPath: path, contents: nil) }
        let handle = FileHandle(forWritingAtPath: path)!
        handle.seekToEndOfFile()
        handle.write(line.data(using: .utf8)!)
        handle.closeFile()
    }

    func applicationDidFinishLaunching(_ notification: Notification) { log("opened") }
    func applicationWillTerminate(_ notification: Notification) { log("closed") }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        log("asked")
        switch behaviour {
        case "refuses":
            return .terminateCancel
        case "saves":
            // Like someone who takes a few seconds to answer a save question.
            let timer = Timer(timeInterval: 5, repeats: false) { _ in sender.reply(toApplicationShouldTerminate: true) }
            RunLoop.main.add(timer, forMode: .common)
            return .terminateLater
        default:
            return .terminateNow
        }
    }
}

let app = NSApplication.shared
let delegate = Delegate()
app.delegate = delegate
app.setActivationPolicy(Bundle.main.object(forInfoDictionaryKey: "LSUIElement") as? Bool == true ? .accessory : .regular)
app.run()
