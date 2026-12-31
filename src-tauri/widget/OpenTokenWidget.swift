import SwiftUI
import WidgetKit
import Darwin
import os

private let snapshotLog = Logger(subsystem: "com.opentokenmonitor.desktop.QuotaWidget", category: "snapshot")

struct Quota: Decodable, Identifiable {
    let key: String
    let short: Int?
    let week: Int?
    let fetched: Int
    let stale: Bool
    var id: String { key }
    var name: String {
        switch key {
        case "claude": return "Claude"
        case "codex": return "Codex"
        case "gemini": return "Gemini"
        default: return "Claude/GPT"
        }
    }
    var logo: String {
        switch key {
        case "claude": return "claude-ai-icon"
        case "codex": return "chatgpt-icon"
        default: return "antigravity-icon"
        }
    }
    static let keys = ["claude", "codex", "gemini", "shared"]
}

struct Summary: TimelineEntry {
    let date: Date
    let rows: [Quota]
    let missing: Bool
    static func preview() -> Summary {
        let examples = [(85,64),(70,61),(70,42),(100,100)]
        let rows = Quota.keys.enumerated().map { i, key in
            Quota(key:key,short:examples[i].0,week:examples[i].1,fetched:Int(Date().timeIntervalSince1970),stale:false)
        }
        return Summary(date:Date(),rows:rows,missing:false)
    }
    static func read() -> Summary {
        let empty = Summary(date:Date(),rows:[],missing:true)
        guard let home = getpwuid(getuid())?.pointee.pw_dir else {
            snapshotLog.error("home lookup failed")
            return empty
        }
        let path = URL(fileURLWithPath:String(cString:home)).appendingPathComponent("Library/Application Support/com.opentokenmonitor.desktop/Widget/quota.json")
        let data: Data
        do {
            data = try Data(contentsOf: path)
        } catch {
            let nsErr = error as NSError
            if nsErr.domain == NSCocoaErrorDomain && nsErr.code == CocoaError.fileReadNoSuchFile.rawValue
                || nsErr.domain == NSPOSIXErrorDomain && nsErr.code == Int(ENOENT) {
                snapshotLog.notice("snapshot missing")
            } else if nsErr.domain == NSCocoaErrorDomain && nsErr.code == CocoaError.fileReadNoPermission.rawValue
                || nsErr.domain == NSPOSIXErrorDomain && (nsErr.code == Int(EACCES) || nsErr.code == Int(EPERM)) {
                snapshotLog.error("snapshot permission denied")
            } else {
                snapshotLog.error("snapshot read failed (\(nsErr.domain, privacy: .public)/\(nsErr.code))")
            }
            return empty
        }
        let rows: [Quota]
        do {
            rows = try JSONDecoder().decode([Quota].self, from: data)
        } catch {
            snapshotLog.error("snapshot decode failed")
            return empty
        }
        guard rows.map({$0.key}) == Quota.keys else {
            snapshotLog.error("snapshot key order mismatch")
            return empty
        }
        snapshotLog.info("snapshot loaded")
        return Summary(date:Date(),rows:rows,missing:false)
    }
}
struct Provider: TimelineProvider {
    func placeholder(in context:Context) -> Summary { .preview() }
    func getSnapshot(in context:Context,completion:@escaping (Summary)->Void) {
        completion(context.isPreview ? .preview() : .read())
    }
    func getTimeline(in context:Context,completion:@escaping (Timeline<Summary>)->Void) {
        completion(Timeline(entries:[.read()],policy:.after(Date().addingTimeInterval(900))))
    }
}

private let cyan = Color(red:0.27,green:0.96,blue:1)
private let pink = Color(red:1,green:0.43,blue:0.77)
struct Backdrop: View {
    var body: some View {
        ZStack {
            Color(red:0.025,green:0.045,blue:0.098)
            RadialGradient(colors:[cyan.opacity(0.17),.clear],center:.topLeading,startRadius:0,endRadius:165)
            RadialGradient(colors:[pink.opacity(0.14),.clear],center:.bottomTrailing,startRadius:0,endRadius:154)
        }
    }
}
struct Meter: View {
    let value: Int?
    let tint: Color
    var body: some View {
        VStack(spacing:2) {
            Text(value.map { "\($0)%" } ?? "—")
                .font(.system(size:14,weight:.bold,design:.rounded)).monospacedDigit()
                .foregroundStyle(value == nil ? Color.gray : tint)
                .shadow(color:tint.opacity(value == nil ? 0 : 0.6),radius:4)
            GeometryReader { g in
                ZStack(alignment:.leading) {
                    Capsule().fill(.white.opacity(0.11))
                    Capsule().fill(tint).frame(width:g.size.width*CGFloat(value ?? 0)/100)
                }
            }.frame(height:2)
        }.frame(width:58)
    }
}
struct DoubleRing: View {
    let item: Quota
    var body: some View {
        HStack(spacing:4) {
            ZStack {
                ForEach(0..<2,id:\.self) { index in
                    let percent = index == 0 ? item.short : item.week
                    let color = index == 0 ? cyan : pink
                    Circle().stroke(color.opacity(0.14),lineWidth:2.5).padding(CGFloat(index)*4)
                    Circle().trim(from:0,to:CGFloat(percent ?? 0)/100)
                        .stroke(color,style:StrokeStyle(lineWidth:2.5,lineCap:.round))
                        .rotationEffect(.degrees(-90)).padding(CGFloat(index)*4)
                        .shadow(color:color.opacity(0.6),radius:2)
                }
            }.frame(width:25,height:25)
            VStack(alignment:.leading,spacing:1) {
                Text(item.short.map{"\($0)%"} ?? "—").foregroundStyle(cyan)
                Text(item.week.map{"\($0)%"} ?? "—").foregroundStyle(pink)
            }.font(.system(size:10,weight:.bold,design:.rounded)).monospacedDigit()
        }
    }
}
struct QuotaView: View {
    let entry: Summary
    let compact: Bool
    var body: some View {
        VStack(spacing:compact ? 3 : 4) {
            HStack(spacing:4) {
                Text(compact ? "剩余" : "OpenToken · 剩余").font(.system(size:compact ? 11:13,weight:.bold))
                Spacer(minLength:1)
                Text("5小时").foregroundStyle(cyan).frame(width:compact ? 32:58)
                Text("每周").foregroundStyle(pink).frame(width:compact ? 26:58)
            }.font(.system(size:10,weight:.medium))
            if entry.missing {
                Spacer()
                Image(systemName:"chart.bar.fill").foregroundStyle(cyan)
                Text("请打开 OpenTokenMonitor\n刷新本机额度").multilineTextAlignment(.center).font(.caption)
                Spacer()
            } else {
                if compact {
                    Grid(horizontalSpacing:6,verticalSpacing:4) {
                        ForEach([0,2],id:\.self) { offset in
                            GridRow {
                                ForEach(Array(entry.rows[offset..<(offset+2)])) { item in
                                    VStack(spacing:2) {
                                        DoubleRing(item:item)
                                        Text(item.name).font(.system(size:9,weight:.semibold)).lineLimit(1)
                                    }.frame(maxWidth:.infinity).opacity(item.stale ? 0.5:1)
                                }
                            }
                        }
                    }.frame(maxHeight:.infinity)
                } else {
                    ForEach(entry.rows) { item in
                        HStack(spacing:4) {
                            if let path = Bundle.main.url(forResource:item.logo,withExtension:"png"),
                               let icon = NSImage(contentsOf:path) {
                                Image(nsImage:icon).resizable().scaledToFit().padding(1).frame(width:16,height:16).background(.white,in:Circle())
                            }
                            Text(item.name).font(.system(size:12,weight:.semibold)).lineLimit(1)
                            if item.key=="shared" || item.key=="gemini" { Text("AG").font(.system(size:8,weight:.bold)).foregroundStyle(.secondary) }
                            Spacer(minLength:0)
                            Meter(value:item.short,tint:cyan)
                            Meter(value:item.week,tint:pink)
                        }.frame(maxHeight:.infinity).opacity(item.stale ? 0.55:1)
                    }
                }
                if let last=entry.rows.map({$0.fetched}).max(),last>0 {
                    HStack(spacing:3) {
                        Text(entry.rows.contains(where:{$0.stale}) ? "含缓存 · 最近读取" : "最近读取")
                        Text(Date(timeIntervalSince1970:Double(last)),style:.time)
                    }.font(.system(size:9)).foregroundStyle(.secondary)
                } else { Text("暂无额度").font(.caption2) }
            }
        }.foregroundStyle(.white).padding(.horizontal,compact ? 11:15).padding(.vertical,compact ? 10:11)
    }
}
#if !PREVIEW
struct Content: View {
    @Environment(\.widgetFamily) var family
    let entry: Summary
    var body: some View {
        QuotaView(entry:entry,compact:family == .systemSmall)
            .containerBackground(for:.widget) { Backdrop() }
    }
}
@main
struct OpenTokenWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind:"OpenTokenQuota",provider:Provider()) { entry in Content(entry:entry) }
            .configurationDisplayName("OpenToken 剩余额度")
            .description("查看 Claude、Codex 和 Antigravity 的本机剩余额度。青色为 5 小时，粉色为每周。")
            .supportedFamilies([.systemSmall,.systemMedium])
            .contentMarginsDisabled()
    }
}
#endif
