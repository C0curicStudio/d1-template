import SwiftUI
import UIKit
import WebKit

enum ImageUtil {
    /// 压到最长边 maxSide、JPEG 体积不超过 maxBytes（服务器单张照片上限约 1.4MB）
    static func jpeg(_ img: UIImage, maxSide: CGFloat = 1280, maxBytes: Int = 1_100_000) -> Data? {
        let s = min(1, maxSide / max(img.size.width, img.size.height))
        let size = CGSize(width: img.size.width * s, height: img.size.height * s)
        let r = UIGraphicsImageRenderer(size: size)
        let small = r.image { _ in img.draw(in: CGRect(origin: .zero, size: size)) }
        var q: CGFloat = 0.75
        var d = small.jpegData(compressionQuality: q)
        while let x = d, x.count > maxBytes, q > 0.3 { q -= 0.1; d = small.jpegData(compressionQuality: q) }
        return d
    }
    static func dataURL(_ d: Data) -> String { "data:image/jpeg;base64," + d.base64EncodedString() }
}

/// 拍照 / 从相册选一张
struct ImagePicker: UIViewControllerRepresentable {
    var camera: Bool
    let onPick: (UIImage) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let p = UIImagePickerController()
        p.sourceType = camera && UIImagePickerController.isSourceTypeAvailable(.camera) ? .camera : .photoLibrary
        p.delegate = context.coordinator
        return p
    }
    func updateUIViewController(_ vc: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coord { Coord(self) }

    final class Coord: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let parent: ImagePicker
        init(_ p: ImagePicker) { parent = p }
        func imagePickerController(_ picker: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let img = info[.originalImage] as? UIImage { parent.onPick(img) }
            parent.dismiss()
        }
        func imagePickerControllerDidCancel(_ picker: UIImagePickerController) { parent.dismiss() }
    }
}

/// 题图：复用网页的画图代码（几何 / 函数 / 电路），在题目下面显示
struct FigView: View {
    let fig: Any
    @State private var h: CGFloat = 150
    var body: some View { FigRep(fig: fig, height: $h).frame(height: h).clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous)) }
}

private struct FigRep: UIViewRepresentable {
    let fig: Any
    @Binding var height: CGFloat

    func makeCoordinator() -> Coord { Coord(self) }

    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        let uc = WKUserContentController()
        uc.add(WeakHandler(context.coordinator), name: "maxnote")
        cfg.userContentController = uc
        // 题图页面直接在软件包里（web/figview.html），不向服务器要；题图数据用脚本注入
        if let d = try? JSONSerialization.data(withJSONObject: fig, options: [.fragmentsAllowed]) {
            let b64 = d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
            uc.addUserScript(WKUserScript(source: "window.__FIG__='\(b64)';", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        }
        let v = WKWebView(frame: .zero, configuration: cfg)
        v.isOpaque = false
        v.backgroundColor = .clear
        v.scrollView.isScrollEnabled = false
        v.scrollView.backgroundColor = .clear
        if let dir = Bundle.main.url(forResource: "web", withExtension: nil) {
            v.loadFileURL(dir.appendingPathComponent("figview.html"), allowingReadAccessTo: dir)
        }
        return v
    }
    func updateUIView(_ v: WKWebView, context: Context) {}

    final class Coord: NSObject, WKScriptMessageHandler {
        let parent: FigRep
        init(_ p: FigRep) { parent = p }
        func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
            guard let d = m.body as? [String: Any], d["type"] as? String == "height", let h = d["h"] as? Double, h > 20 else { return }
            DispatchQueue.main.async { self.parent.height = CGFloat(min(h, 420)) }
        }
    }
}

/// 打印用题图：用软件包里的画图代码在屏外画成高分辨率图（画布约 6 倍、SVG 为矢量），再截成 UIImage 放进 PDF；失败返回 nil（这道题就不带图）
@MainActor
enum FigSnap {
    private final class Loader: NSObject, WKNavigationDelegate {
        var cont: CheckedContinuation<Void, Never>?
        func finish() { cont?.resume(); cont = nil }
        func wait() async {
            await withCheckedContinuation { c in
                cont = c
                DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in self?.finish() }
            }
        }
        func webView(_ w: WKWebView, didFinish n: WKNavigation!) { finish() }
        func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { finish() }
        func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { finish() }
    }

    static func render(_ fig: Any) async -> UIImage? {
        guard let dir = Bundle.main.url(forResource: "web", withExtension: nil),
              let d = try? JSONSerialization.data(withJSONObject: fig, options: [.fragmentsAllowed]),
              let host = Web.top()?.view else { return nil }
        let b64 = d.base64EncodedString().replacingOccurrences(of: "+", with: "-").replacingOccurrences(of: "/", with: "_")
        let cfg = WKWebViewConfiguration()
        cfg.userContentController.addUserScript(WKUserScript(source: "window.__FIG__='\(b64)';window.__HI__=1;", injectionTime: .atDocumentStart, forMainFrameOnly: true))
        let v = WKWebView(frame: CGRect(x: -2000, y: 0, width: 600, height: 420), configuration: cfg) // 挂在屏幕外，WebKit 才会真的画
        v.isOpaque = true
        let loader = Loader()
        v.navigationDelegate = loader
        host.addSubview(v)
        defer { v.removeFromSuperview() }
        v.loadFileURL(dir.appendingPathComponent("figview.html"), allowingReadAccessTo: dir)
        await loader.wait()
        try? await Task.sleep(nanoseconds: 600_000_000) // 等画布画完
        let box: [Double] = await withCheckedContinuation { c in
            v.evaluateJavaScript("(function(){var r=document.getElementById('w').getBoundingClientRect();return [Math.ceil(r.width),Math.ceil(r.height)]})()") { r, _ in
                c.resume(returning: (r as? [Double]) ?? [])
            }
        }
        guard box.count == 2, box[0] > 20, box[1] > 20 else { return nil }
        let sc = WKSnapshotConfiguration()
        sc.rect = CGRect(x: 0, y: 0, width: min(box[0], 600), height: min(box[1], 420))
        sc.snapshotWidth = NSNumber(value: Double(sc.rect.width) * 4) // 4 倍：打印清楚
        let snap: UIImage? = await withCheckedContinuation { c in v.takeSnapshot(with: sc) { img, _ in c.resume(returning: img) } }
        guard let cg = snap?.cgImage else { return nil }
        return UIImage(cgImage: cg, scale: CGFloat(cg.width) / sc.rect.width, orientation: .up) // 逻辑尺寸 = 网页里的大小（1 像素 = 1pt），像素是 4 倍

    }
}
