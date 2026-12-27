// Optional macOS fallback for image-only issuer notices. Cache text separately.
import Foundation
import Vision
import PDFKit
for argument in CommandLine.arguments.dropFirst() {
    let file = URL(fileURLWithPath: argument)
    let result = file.deletingPathExtension().appendingPathExtension("ocr")
    guard let pdf = PDFDocument(url: file), !FileManager.default.fileExists(atPath: result.path) else { continue }
    var text = ""
    for n in 0..<min(3,pdf.pageCount) {
        try autoreleasepool {
            guard let page = pdf.page(at: n) else { return }
            let img = page.thumbnail(of: CGSize(width:1900,height:2600), for:.mediaBox)
            guard let cg = img.cgImage(forProposedRect:nil,context:nil,hints:nil) else { return }
            let request = VNRecognizeTextRequest()
            request.recognitionLanguages = ["zh-Hans","en-US"]
            request.usesLanguageCorrection = false
            request.recognitionLevel = .accurate
            try VNImageRequestHandler(cgImage:cg).perform([request])
            for box in request.results ?? [] {
                if let line = box.topCandidates(1).first {text += line.string+"\n"}
            }
        }
    }
    try text.write(to:result,atomically:true,encoding:.utf8)
    print(argument,text.count)
}
