import AppKit
import Foundation
import UniformTypeIdentifiers

private struct LaunchFailure: LocalizedError {
    let message: String
    var errorDescription: String? { message }
    init(_ message: String) { self.message = message }
}

// One launcher owns a single child's input pipe. The service also exits when
// the launcher unexpectedly disappears. Only the bundled executables are used.
private let resources = Bundle.main.bundleURL.appendingPathComponent("Contents/Resources")
private let runtime = Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/atlas-node")
private let overrideHome = ProcessInfo.processInfo.environment["ATLAS_HOME"]
private let selectionKey = "atlasWorkspaceDirectory"
private let defaultHome = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
    .appendingPathComponent("Career Atlas")

private func isWorkspace(_ folder: URL) -> Bool {
    ["workspace.id", "workspace.sqlite"].allSatisfy {
        FileManager.default.fileExists(atPath: folder.appendingPathComponent($0).path)
    }
}

private func process(_ home: URL, _ command: [String]) -> Process {
    let task = Process()
    task.executableURL = runtime
    task.currentDirectoryURL = resources
    task.arguments = ["--disable-warning=ExperimentalWarning"] + command
    task.environment = [
        "ATLAS_HOME": home.path, "PATH": "/usr/bin:/bin",
        "HOME": NSHomeDirectory(), "LANG": "en_US.UTF-8"
    ]
    return task
}

private func failure(_ stream: Pipe, fallback: String) -> LaunchFailure {
    let data = stream.fileHandleForReading.readDataToEndOfFile()
    let reason = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    return LaunchFailure(reason.isEmpty ? fallback : String(reason.prefix(350)))
}

private class LocalService {
    let task: Process
    let url: URL
    private let input = Pipe()

    init(home: URL) throws {
        let output = Pipe()
        let errors = Pipe()
        task = process(home, ["src/server.ts", "--desktop"])
        task.standardInput = input
        task.standardOutput = output
        task.standardError = errors
        try task.run()
        let response = output.fileHandleForReading.availableData
        guard let address = String(data: response, encoding: .utf8)?.trimmingCharacters(in: .newlines),
              let endpoint = URL(string: address), let port = endpoint.port, (1024...65535).contains(port),
              address == "http://127.0.0.1:\(port)/" else {
            if task.isRunning { task.terminate() }
            throw failure(errors, fallback: "本機服務未能啟動。請核對應用程式與工作區。")
        }
        url = endpoint
    }

    func stop() {
        task.terminationHandler = nil
        try? input.fileHandleForWriting.close()
        task.waitUntilExit()
    }
}

@MainActor
private final class Atlas: NSObject, NSApplicationDelegate {
    private var service: LocalService?
    private var status: NSStatusItem!
    private var home = defaultHome

    func applicationDidFinishLaunching(_ notice: Notification) {
        status = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        status.button?.title = " Atlas"
        status.button?.image = NSImage(systemSymbolName: "map", accessibilityDescription: "Career Atlas")
        status.button?.imagePosition = .imageLeading
        let menu = NSMenu()
        func item(_ title: String, _ action: Selector, _ key: String = "") {
            menu.addItem(withTitle: title, action: action, keyEquivalent: key).target = self
        }
        item("開啟 Career Atlas", #selector(openAtlas), "o")
        item("顯示目前工作區資料夾", #selector(showFolder))
        menu.addItem(.separator())
        item("開啟其他工作區…", #selector(chooseFolder))
        item("從本機備份還原副本…", #selector(recover))
        menu.addItem(.separator())
        item("使用指南", #selector(help))
        item("結束 Career Atlas", #selector(quit), "q")
        status.menu = menu

        if let directory = overrideHome ?? UserDefaults.standard.string(forKey: selectionKey) {
            guard directory.hasPrefix("/") else {
                alert("工作區路徑無效", "ATLAS_HOME 必須是絕對路徑。")
                return
            }
            home = URL(fileURLWithPath: directory, isDirectory: true)
            if overrideHome == nil && !isWorkspace(home) {
                alert("找不到上次的工作區", "請從選單列的 Atlas 選擇原有工作區或還原備份。原有路徑為 \(directory)")
                return
            }
        }
        start(home)
    }

    private func alert(_ heading: String, _ detail: String) {
        NSApp.activate(ignoringOtherApps: true)
        let panel = NSAlert()
        panel.messageText = heading
        panel.informativeText = detail
        panel.runModal()
    }

    private func start(_ directory: URL) {
        do {
            let next = try LocalService(home: directory)
            service?.stop()
            home = directory
            service = next
            if overrideHome == nil { UserDefaults.standard.set(directory.path, forKey: selectionKey) }
            next.task.terminationHandler = { [weak self] task in
                DispatchQueue.main.async {
                    guard let self, self.service?.task === task else { return }
                    self.service = nil
                    self.alert("本機服務已停止", "請從選單列再次開啟 Career Atlas。")
                }
            }
            NSWorkspace.shared.open(next.url)
        } catch {
            alert("未能開啟工作區", error.localizedDescription)
        }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows: Bool) -> Bool {
        openAtlas()
        return true
    }

    @objc private func openAtlas() {
        if let current = service, current.task.isRunning {
            NSWorkspace.shared.open(current.url)
        } else if isWorkspace(home) {
            start(home)
        } else {
            alert("找不到工作區", "請從選單列選擇原有工作區或從備份還原。")
        }
    }

    @objc private func showFolder() {
        if FileManager.default.fileExists(atPath: home.path) {
            NSWorkspace.shared.open(home)
        } else { alert("找不到工作區", home.path) }
    }

    private func confirmSwitch(_ directory: URL) -> Bool {
        let panel = NSAlert()
        panel.messageText = "要開啟這個工作區嗎？"
        panel.informativeText = "\(directory.path)\n\n請只使用親自建立的工作區。切換會停止目前服務，舊分頁將無法儲存。請先保存草稿。"
        panel.addButton(withTitle: "開啟工作區")
        panel.addButton(withTitle: "取消")
        return panel.runModal() == .alertFirstButtonReturn
    }

    @objc private func chooseFolder() {
        NSApp.activate(ignoringOtherApps: true)
        let panel = NSOpenPanel()
        panel.title = "選擇現有 Atlas 工作區"
        panel.canChooseFiles = false
        panel.canChooseDirectories = true
        panel.directoryURL = defaultHome.deletingLastPathComponent()
        guard panel.runModal() == .OK, let directory = panel.url else { return }
        guard isWorkspace(directory) else {
            alert("找不到完整的工作區", "請選擇含 workspace.id 和 workspace.sqlite 的資料夾。外部資料請在網頁中匯入 Atlas JSON。")
            return
        }
        if directory.standardizedFileURL == home.standardizedFileURL && service != nil { openAtlas(); return }
        if confirmSwitch(directory) { start(directory) }
    }

    @objc private func recover() {
        NSApp.activate(ignoringOtherApps: true)
        let open = NSOpenPanel()
        open.title = "從本機備份還原副本"
        open.message = "請選擇親自建立的 Atlas SQLite 備份。還原會保留履歷版本，網站案例需重新批准。"
        open.directoryURL = home.appendingPathComponent("backups")
        if let type = UTType(filenameExtension: "sqlite") { open.allowedContentTypes = [type] }
        guard open.runModal() == .OK, let file = open.url else { return }
        let save = NSSavePanel()
        save.title = "選擇新工作區位置"
        save.message = "請指定全新資料夾。原有工作區及備份將會保留。"
        save.directoryURL = defaultHome.deletingLastPathComponent()
        save.nameFieldStringValue = "Career Atlas 恢復副本"
        guard save.runModal() == .OK, let target = save.url else { return }
        let errors = Pipe()
        let task = process(home, ["src/cli.ts", "restore", file.path, target.path])
        task.standardOutput = FileHandle.nullDevice
        task.standardError = errors
        do {
            try task.run()
            task.waitUntilExit()
            if task.terminationStatus != 0 { throw failure(errors, fallback: "備份未能還原。") }
            if confirmSwitch(target) { start(target) }
        } catch { alert("還原未完成", error.localizedDescription) }
    }

    @objc private func help() { NSWorkspace.shared.open(resources.appendingPathComponent("Guide.txt")) }
    @objc private func quit() { NSApp.terminate(nil) }
    func applicationWillTerminate(_ notice: Notification) { service?.stop() }
}

// Producers can use the very same CLI and exchange rules without installing
// Node. Keep relative file arguments relative to the caller, not the bundle.
let arguments = CommandLine.arguments.dropFirst()
if arguments.first == "--cli" {
    do {
        let chosen = overrideHome ?? UserDefaults.standard.string(forKey: selectionKey)
        let path = chosen ?? defaultHome.path
        guard path.hasPrefix("/") else { throw LaunchFailure("ATLAS_HOME 必須是絕對路徑。") }
        let directory = URL(fileURLWithPath: path, isDirectory: true)
        let commands = Array(arguments.dropFirst())
        let offline = ["help", "--help", "-h", "schema", "example", "validate", "where", "restore"]
        if overrideHome == nil && chosen != nil && !offline.contains(commands.first ?? "help") && !isWorkspace(directory) {
            throw LaunchFailure("找不到上次的工作區，請先從 Atlas 選單核對資料夾或還原備份。")
        }
        let task = process(directory, [resources.appendingPathComponent("src/cli.ts").path] + commands)
        task.currentDirectoryURL = URL(fileURLWithPath: FileManager.default.currentDirectoryPath, isDirectory: true)
        task.standardInput = FileHandle.standardInput
        task.standardOutput = FileHandle.standardOutput
        task.standardError = FileHandle.standardError
        try task.run()
        task.waitUntilExit()
        exit(task.terminationStatus)
    } catch {
        FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
        exit(1)
    }
}

// A packaging test can exercise the real launch protocol without opening a
// browser, modifying saved preferences or accessing the default user folder.
if arguments.first == "--check-launch" {
    guard let home = overrideHome, home.hasPrefix("/") else { exit(2) }
    do {
        let service = try LocalService(home: URL(fileURLWithPath: home, isDirectory: true))
        FileHandle.standardOutput.write(Data((service.url.absoluteString + "\n").utf8))
        _ = readLine()
        service.stop()
        exit(service.task.terminationStatus)
    } catch {
        FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
        exit(1)
    }
}

MainActor.assumeIsolated {
    let delegate = Atlas()
    NSApplication.shared.delegate = delegate
    NSApplication.shared.setActivationPolicy(.accessory)
    withExtendedLifetime(delegate) { NSApplication.shared.run() }
}
